import fs from 'node:fs/promises';
import path from 'node:path';
const manifestPath = process.env.GENERATED_ARTICLE_MANIFEST || path.join(process.cwd(), '.asnoticias-portal/latest-generated-post.json');
let manifest;
try { manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8')); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
const outcome = !manifest ? 'No article manifest: inspect the failed or preflight step.'
  : manifest.skipped ? `No article published: ${manifest.reason || 'reason_missing'}`
    : `Article generated: ${manifest.title || manifest.id}. Publication and distribution are separate steps; verify their results below.`;
console.log(outcome);
if (manifest?.skipped && /cover|guard|quota|failed|insufficient/.test(manifest.reason || '')) {
  console.log(`::warning::${outcome.replace(/%/g,'%25').replace(/[\r\n]/g,' ')}`);
}
if (process.env.GITHUB_STEP_SUMMARY) {
  await fs.appendFile(process.env.GITHUB_STEP_SUMMARY, `\n## Editorial Outcome\n\n${outcome.replace(/[<>]/g,'')}\n\n${manifest?.slug ? `https://asnoticias.es/noticia/${manifest.slug}\n` : ''}`);
}
