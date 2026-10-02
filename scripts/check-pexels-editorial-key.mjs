const key = String(process.env.PEXELS_API_KEY || '').trim();
if (!key) throw new Error('PEXELS_API_KEY ausente: fotografia real obrigatoria.');
const response = await fetch('https://api.pexels.com/v1/search?query=rain&per_page=1', {
  headers: { Authorization: key },
  signal: AbortSignal.timeout(20000),
});
if (!response.ok) throw new Error(`Pexels indisponivel (HTTP ${response.status}); nenhuma imagem sintetica sera criada.`);
const result = await response.json();
if (!result.photos?.length) throw new Error('Pexels nao retornou fotografias.');
console.log('Pexels: autenticacao e busca de fotografias reais confirmadas.');
