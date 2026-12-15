// Widens a real news photo with OpenAI so the person ends up centred in a 3:2 frame (1536x1024).
// The model only fills the side bands; afterwards the original pixels of the photo are pasted back
// over the centre, so the person's face, body and clothes are never changed by the model.
// The result goes to the post-images bucket; the caption must say the framing was widened with AI.
//
// SOURCE_URL: photo URL, optionally ending in #crop=left,top,width,height (fractions) to keep only one person.
// OUTPUT_NAME: file name (without extension) in STORAGE_FOLDER.
// SUBJECT: short description of the scene, used in the prompt (e.g. "a woman receiving an award on a stage").
// SUBJECT_CENTER: where the person's centre is across the (cropped) photo, 0 to 1; the photo is shifted so
// the person ends up in the middle of the frame. Default 0.5.
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { createClient } from '@supabase/supabase-js';

function readEnv(...names) {
  for (const name of names) {
    const value = String(process.env[name] || '').trim().replace(/^['"]|['"]$/g, '');
    if (value) return value;
  }
  return '';
}

const OPENAI_API_KEY = readEnv('OPENAI_API_KEY');
const OPENAI_IMAGE_MAIN_MODEL = readEnv('OPENAI_IMAGE_MAIN_MODEL') || 'gpt-6-luna';
const OPENAI_IMAGE_MODEL = readEnv('OPENAI_IMAGE_MODEL') || 'gpt-image-2.5-flare';
const SUPABASE_URL = readEnv('SUPABASE_URL').replace(/\/+$/, '');
const SUPABASE_SERVICE_ROLE_KEY = readEnv('SUPABASE_SERVICE_ROLE_KEY');
const SOURCE_URL = readEnv('SOURCE_URL');
const OUTPUT_NAME = readEnv('OUTPUT_NAME').replace(/[^a-z0-9-]/gi, '-');
const SUBJECT = readEnv('SUBJECT') || 'a person at a public event';
const STORAGE_FOLDER = readEnv('STORAGE_FOLDER') || 'manual/ai-reframe';
const SUBJECT_CENTER = Math.min(1, Math.max(0, Number(readEnv('SUBJECT_CENTER') || '0.5')));
const OUT_DIR = readEnv('OUT_DIR') || path.join(process.cwd(), '.asnoticias-portal', 'reframe');
// DRY_RUN=1 builds the canvas and the final composite locally, without calling OpenAI or uploading.
const DRY_RUN = readEnv('DRY_RUN') === '1';

const required = DRY_RUN ? { SOURCE_URL, OUTPUT_NAME } : { OPENAI_API_KEY, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SOURCE_URL, OUTPUT_NAME };
for (const [name, value] of Object.entries(required)) {
  if (!value) throw new Error(`${name} ausente.`);
}

const WIDTH = 1536;
const HEIGHT = 1024;
const FEATHER = 28;

async function download(url) {
  const response = await fetch(url, { headers: { 'User-Agent': 'AS Noticias editorial/1.0' }, signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`Foto indisponível (${response.status}): ${url}`);
  return Buffer.from(await response.arrayBuffer());
}

async function cropSource(url) {
  const [address, fragment = ''] = url.split('#');
  const image = sharp(await sharp(await download(address)).rotate().toBuffer());
  const crop = fragment.match(/^crop=([\d.]+),([\d.]+),([\d.]+),([\d.]+)$/);
  if (!crop) return image.png().toBuffer();
  const { width, height } = await image.metadata();
  const [left, top, cropWidth, cropHeight] = crop.slice(1).map(Number);
  const box = {
    left: Math.round(width * left),
    top: Math.round(height * top),
    width: Math.min(Math.round(width * cropWidth), width - Math.round(width * left)),
    height: Math.min(Math.round(height * cropHeight), height - Math.round(height * top)),
  };
  return image.extract(box).png().toBuffer();
}

// The centre photo with its left and right edges fading out, so the seam with the filled bands is soft.
async function featheredCentre(buffer) {
  const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let y = 0; y < info.height; y += 1) {
    for (let x = 0; x < FEATHER; x += 1) {
      const alpha = Math.round((255 * (x + 1)) / (FEATHER + 1));
      data[(y * info.width + x) * 4 + 3] = alpha;
      data[(y * info.width + (info.width - 1 - x)) * 4 + 3] = alpha;
    }
  }
  return sharp(data, { raw: info }).png().toBuffer();
}

const cropped = await cropSource(SOURCE_URL);
const meta = await sharp(cropped).metadata();
const centreWidth = Math.min(WIDTH, Math.round((meta.width * HEIGHT) / meta.height));
const centre = await sharp(cropped).resize(centreWidth, HEIGHT, { kernel: 'lanczos3' }).sharpen({ sigma: 0.6 }).png().toBuffer();
const offset = Math.min(WIDTH - centreWidth, Math.max(0, Math.round(WIDTH / 2 - SUBJECT_CENTER * centreWidth)));
// The side bands are left empty (transparent): the model has to paint them, not copy a placeholder.
const canvas = await sharp({ create: { width: WIDTH, height: HEIGHT, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite([{ input: centre, left: offset, top: 0 }]).png().toBuffer();

// Mask for the model: transparent where it may paint (the side bands), opaque over the real photo.
const mask = await sharp({ create: { width: WIDTH, height: HEIGHT, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite([{ input: { create: { width: centreWidth, height: HEIGHT, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } } }, left: offset, top: 0 }])
  .png().toBuffer();

await fs.mkdir(OUT_DIR, { recursive: true });
await fs.writeFile(path.join(OUT_DIR, `${OUTPUT_NAME}-input.png`), canvas);

const prompt = [
  `This is a real news photograph of ${SUBJECT}, placed in the centre of a wider 3:2 canvas.`,
  'The transparent areas around it are empty: outpaint them (generative expansion).',
  'Fill every transparent area with a natural, sharp, photographic continuation of the same scene: the same stage, backdrop or screen, lighting, floor and colours, so the result reads as one single wider photograph with no visible seam.',
  'Keep the central photograph exactly as it is: same person, face, hair, pose, hands, clothes and objects.',
  'If the background is a large projection screen or a backdrop, continue it with the same sharpness, colour and light, plain, without text or faces.',
  'Do not add any people, hands, arms, faces, text, letters, logos or new objects in the side bands. Background only.',
].join(' ');

async function generate() {
  if (DRY_RUN) return canvas;
  const request = (withMask) => fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { Authorization: `Bearer ${OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(240000),
    body: JSON.stringify({
      model: OPENAI_IMAGE_MAIN_MODEL,
      input: [{
        role: 'user',
        content: [
          { type: 'input_text', text: prompt },
          { type: 'input_image', image_url: `data:image/png;base64,${canvas.toString('base64')}`, detail: 'high' },
        ],
      }],
      tools: [{
        type: 'image_generation', model: OPENAI_IMAGE_MODEL, action: 'edit', size: `${WIDTH}x${HEIGHT}`, quality: 'high', output_format: 'png',
        ...(withMask ? { input_image_mask: { image_url: `data:image/png;base64,${mask.toString('base64')}` } } : {}),
      }],
      tool_choice: { type: 'image_generation' },
    }),
  });
  let response = await request(true);
  if (response.status === 400) {
    const text = await response.text().catch(() => '');
    console.warn(`OpenAI recusou a máscara, tentando sem ela: ${text.slice(0, 300)}`);
    response = await request(false);
  }
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`OpenAI ${response.status}: ${text.slice(0, 400)}`);
  }
  const payload = await response.json();
  const call = (payload.output || []).find((item) => item?.type === 'image_generation_call');
  if (!call?.result) throw new Error('A OpenAI não devolveu imagem.');
  return Buffer.from(call.result, 'base64');
}

const generated = await sharp(await generate()).resize(WIDTH, HEIGHT, { fit: 'fill' }).png().toBuffer();
await fs.writeFile(path.join(OUT_DIR, `${OUTPUT_NAME}-openai.png`), generated);

// Paste the original photo back over the centre: only the side bands come from the model.
const final = await sharp(generated)
  .composite([{ input: await featheredCentre(centre), left: offset, top: 0 }])
  .webp({ quality: 86 })
  .toBuffer();
await fs.writeFile(path.join(OUT_DIR, `${OUTPUT_NAME}.webp`), final);
if (DRY_RUN) {
  console.log(`DRY_RUN: arquivos em ${OUT_DIR}`);
  process.exit(0);
}

const storage = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const objectPath = `${STORAGE_FOLDER}/${OUTPUT_NAME}.webp`;
const { error } = await storage.storage.from('post-images').upload(objectPath, final, { contentType: 'image/webp', upsert: true });
if (error) throw new Error(`Falha ao subir ${objectPath}: ${error.message}`);
const url = storage.storage.from('post-images').getPublicUrl(objectPath).data.publicUrl;
const summary = `- ${OUTPUT_NAME}: ${url} (centro original ${centreWidth}px, laterais pela IA)\n`;
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) await fs.appendFile(process.env.GITHUB_STEP_SUMMARY, summary);
