// Storrito reads video from the custom element's src, not a nested HTML video.
export function buildStorritoVideoStoryHtml(mediaUrl, stickerMarkup = '') {
  const url = new URL(String(mediaUrl || ''));
  if (url.protocol !== 'https:') throw new Error('Stories require a public HTTPS video.');
  const src = url.href.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  return `<insta-story src="${src}">${stickerMarkup}</insta-story>`;
}
