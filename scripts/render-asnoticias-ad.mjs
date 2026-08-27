import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const root = path.resolve(new URL('..', import.meta.url).pathname);
const outDir = path.resolve(root, '../../outputs/asnoticias-campaign');
const logoPath = path.join(root, 'public/brand/asnoticias-logo-positive.png');
const outPath = path.join(outDir, 'asnoticias-no-te-enteres-tarde-feed.png');

const W = 1080;
const H = 1350;

const svg = `
<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" fill="none" xmlns="http://www.w3.org/2000/svg">
  <rect width="${W}" height="${H}" fill="#F7FAFC"/>
  <rect x="0" y="0" width="${W}" height="18" fill="#087EA4"/>
  <path d="M-70 1115 C180 990 353 1004 545 1108 C747 1218 910 1235 1168 1100" stroke="#087EA4" stroke-width="78" stroke-linecap="round" opacity=".10"/>
  <path d="M-85 1202 C197 1042 387 1055 604 1177 C799 1287 964 1287 1170 1167" stroke="#087EA4" stroke-width="34" stroke-linecap="round" opacity=".18"/>
  <g opacity=".055" transform="translate(575 220) rotate(-8)">
    <path d="M42 13H422C490 13 543 67 543 135V502C543 570 490 624 422 624H266L163 707C149 718 129 708 131 690L137 624H42C-26 624-80 570-80 502V135C-80 67-26 13 42 13Z" stroke="#071923" stroke-width="36"/>
    <text x="45" y="430" font-family="Montserrat, Arial, sans-serif" font-size="300" font-weight="900" fill="#071923">AS</text>
  </g>

  <text x="80" y="196" font-family="Montserrat, Arial, sans-serif" font-size="30" font-weight="800" fill="#087EA4" letter-spacing="0">AS NOTICIAS</text>
  <text x="80" y="256" font-family="Montserrat, Arial, sans-serif" font-size="26" font-weight="700" fill="#071923" opacity=".68">Archena y la zona, al momento</text>

  <text x="78" y="438" font-family="Montserrat, Arial, sans-serif" font-size="88" font-weight="900" fill="#071923">No te</text>
  <text x="78" y="542" font-family="Montserrat, Arial, sans-serif" font-size="88" font-weight="900" fill="#071923">enteres</text>
  <rect x="72" y="584" width="490" height="116" rx="18" fill="#087EA4"/>
  <text x="98" y="671" font-family="Montserrat, Arial, sans-serif" font-size="88" font-weight="900" fill="#FFFFFF">tarde</text>
  <text x="78" y="805" font-family="Montserrat, Arial, sans-serif" font-size="78" font-weight="900" fill="#071923">de lo que</text>
  <text x="78" y="898" font-family="Montserrat, Arial, sans-serif" font-size="78" font-weight="900" fill="#071923">pasa cerca.</text>

  <text x="82" y="1006" font-family="Montserrat, Arial, sans-serif" font-size="32" font-weight="700" fill="#24343C">Noticias, agenda, avisos y actualidad local</text>
  <text x="82" y="1053" font-family="Montserrat, Arial, sans-serif" font-size="32" font-weight="700" fill="#24343C">para saber qué está pasando hoy.</text>

  <rect x="80" y="1156" width="920" height="112" rx="56" fill="#071923"/>
  <text x="134" y="1226" font-family="Montserrat, Arial, sans-serif" font-size="34" font-weight="900" fill="#FFFFFF">Síguenos en Instagram</text>
  <text x="650" y="1226" font-family="Montserrat, Arial, sans-serif" font-size="34" font-weight="900" fill="#6ED7F0">@asnoticias.es</text>
  <text x="80" y="1310" font-family="Montserrat, Arial, sans-serif" font-size="28" font-weight="800" fill="#087EA4">asnoticias.es</text>
</svg>`;

await fs.mkdir(outDir, { recursive: true });

const base = await sharp(Buffer.from(svg)).png().toBuffer();
const logo = await sharp(logoPath)
  .resize({ width: 142, height: 150, fit: 'inside' })
  .png()
  .toBuffer();

await sharp(base)
  .composite([{ input: logo, left: 858, top: 72 }])
  .png({ compressionLevel: 9 })
  .toFile(outPath);

console.log(outPath);
