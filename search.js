export function normalizeSearch(value) {
  return String(value ?? '').normalize('NFKD').toLowerCase()
    .replace(/[’']/gu, '')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function rankRecordings(recordings, query) {
  const words = query.split(' ').filter(Boolean);
  if (!words.length) return [];
  const seen = new Set();
  return recordings.flatMap(recording => {
    const title = normalizeSearch(recording.title);
    const artist = normalizeSearch(recording.artist);
    const combined = `${title} ${artist}`;
    const terms = combined.split(' ');
    if (!words.every(word => terms.some(term => term.startsWith(word)))) return [];

    const identity = `${title}|${artist}|${normalizeSearch(recording.album)}`;
    if (seen.has(identity)) return [];
    seen.add(identity);

    const exact = query === combined || query === `${artist} ${title}`;
    const fieldMatch = query === title || query === artist;
    const titleInQuery = ` ${query} `.includes(` ${title} `);
    const completeTerms = words.filter(word => terms.includes(word)).length;
    const score = Number(exact) * 100 + Number(fieldMatch) * 50 + Number(titleInQuery) * 10 + completeTerms;
    return [{ recording, score }];
  }).sort((a, b) => b.score - a.score).map(({ recording }) => recording);
}
