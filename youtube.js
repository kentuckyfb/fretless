const videoId = /^[A-Za-z0-9_-]{11}$/;

export function youtubeId(value) {
  const input = typeof value === 'string' ? value.trim() : '';
  if (videoId.test(input)) return input;
  let url;
  try {
    url = new URL(input.includes('://') ? input : `https://${input}`);
  } catch {
    return null;
  }
  if (!['https:', 'http:'].includes(url.protocol)) return null;
  const host = url.hostname.replace(/^www\./, '');
  const [page, part] = url.pathname.split('/').filter(Boolean);
  let id;
  if (host === 'youtu.be') id = page;
  else if (['youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com'].includes(host)) {
    if (page === 'watch') id = url.searchParams.get('v');
    else if (['embed', 'shorts', 'live'].includes(page)) id = part;
  }
  return typeof id === 'string' && videoId.test(id) ? id : null;
}

export const youtubeWatch = id => `https://www.youtube.com/watch?v=${id}`;

export function videoTimestamp(value) {
  const input = value.trim();
  if (!input) return null;
  if (!/^\d+(?::\d{1,2}){0,2}(?:\.\d{1,3})?$/.test(input)) return NaN;
  const parts = input.split(':').map(Number);
  if (parts.slice(1).some(part => part >= 60)) return NaN;
  const seconds = parts.reduce((total, part) => total * 60 + part, 0);
  return Number.isFinite(seconds) ? seconds : NaN;
}
