import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { cachedCatalog } from './catalog-cache.mjs';
import { normalizeSearch, rankRecordings } from './search.js';
import { pitchOf } from './music.js';
import { youtubeId } from './youtube.js';

const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/styles.css', ['styles.css', 'text/css']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/music.js', ['music.js', 'text/javascript']],
  ['/songs.js', ['songs.js', 'text/javascript']],
  ['/search.js', ['search.js', 'text/javascript']],
  ['/youtube.js', ['youtube.js', 'text/javascript']],
  ['/video-player.js', ['video-player.js', 'text/javascript']],
  ['/audio-analysis.js', ['audio-analysis.js', 'text/javascript']],
  ['/audio-recorder.js', ['audio-recorder.js', 'text/javascript']],
  ['/icons.woff2', ['icons.woff2', 'font/woff2']],
  ['/vendor/alphaTab.mjs', ['node_modules/@coderline/alphatab/dist/alphaTab.min.mjs', 'text/javascript']],
  ['/vendor/alphaTab.core.min.mjs', ['node_modules/@coderline/alphatab/dist/alphaTab.core.min.mjs', 'text/javascript']],
  ['/vendor/font/Bravura.woff2', ['node_modules/@coderline/alphatab/dist/font/Bravura.woff2', 'font/woff2']],
  ['/vendor/font/Bravura.woff', ['node_modules/@coderline/alphatab/dist/font/Bravura.woff', 'font/woff']],
]);
const songFinder = 'https://songfinder.dev';
const deezer = 'https://api.deezer.com';
const musicBrainz = 'https://musicbrainz.org';
const acousticBrainz = 'https://acousticbrainz.org';
let nextMusicBrainzRequest = 0;
const validIsrc = value => /^[A-Z0-9]{12}$/i.test(value ?? '');
const validMbid = value => /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value ?? '');
const coverUrl = value => typeof value === 'string' && value.startsWith('https://cdn-images.dzcdn.net/images/cover/') ? value : undefined;
const day = 24 * 60 * 60 * 1000;
const shortTtl = 15 * 60 * 1000;
const sourceTtl = data => (Array.isArray(data) ? data.length : data) ? day : shortTtl;

function send(response, status, body, mime = 'application/json') {
  response.writeHead(status, {
    'Content-Type': mime.startsWith('font/') ? mime : `${mime}; charset=utf-8`,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  response.end(body);
}

async function getCatalog(origin, path) {
  if (origin === musicBrainz) {
    const start = Math.max(Date.now(), nextMusicBrainzRequest);
    nextMusicBrainzRequest = start + 1050;
    if (start > Date.now()) await new Promise(resolve => setTimeout(resolve, start - Date.now()));
  }
  const response = await fetch(new URL(path, origin), {
    headers: { Accept: 'application/json', 'User-Agent': 'Fretless/1.0 (local guitar practice; http://127.0.0.1:5174)' },
    signal: AbortSignal.timeout(origin === songFinder ? 9000 : 6500),
  });
  if (response.status === 404 && (origin === musicBrainz || origin === acousticBrainz)) return null;
  if (response.status === 429) throw Object.assign(new Error('The catalog is busy. Try again in a moment.'), { status: 429 });
  if (!response.ok) throw new Error('Catalog request failed');
  const payload = await response.json();
  if (payload.error || (origin === songFinder && payload.code !== 0)) throw new Error('Catalog returned an error');
  return origin === songFinder ? payload.data : payload;
}

async function searchMusicBrainz(query) {
  const expression = query.split(' ').slice(0, 12).map(word => `(recording:${word}* OR artist:${word}*)`).join(' AND ');
  const params = new URLSearchParams({ query: expression, fmt: 'json', limit: '16' });
  const results = await getCatalog(musicBrainz, `/ws/2/recording?${params}`);
  return (results?.recordings ?? []).flatMap(track => {
    if (!track.title || !validMbid(track.id) || !track['artist-credit']?.length) return [];
    const artist = track['artist-credit'].map(credit => `${credit.name ?? credit.artist?.name ?? ''}${credit.joinphrase ?? ''}`).join('');
    const release = track.releases?.find(item => item.date === track['first-release-date']) ?? track.releases?.[0];
    return [{
      mbid: track.id, isrc: track.isrcs?.find(validIsrc), title: track.title, artist, album: release?.title,
      releaseYear: track['first-release-date']?.slice(0, 4),
      catalog: { label: 'MusicBrainz', url: `${musicBrainz}/recording/${track.id}` },
    }];
  });
}

async function searchTracks(query) {
  const encoded = encodeURIComponent(query);
  let result;
  let matches = [];
  try {
    result = await getCatalog(deezer, `/search?q=${encoded}&limit=12`);
  } catch {
    // Song Finder can supply recording matches when Deezer is unreachable.
  }
  if (result?.data?.length) {
    matches = rankRecordings(result.data.filter(track => track.title && track.artist?.name && Number.isSafeInteger(track.id)).map(track => ({
      trackId: track.id, title: track.title, artist: track.artist.name, album: track.album?.title,
      artworkUrl: coverUrl(track.album?.cover_medium),
      catalog: { label: 'Deezer', url: `https://www.deezer.com/track/${track.id}` },
    })), query);
    if (matches.length >= 4 || matches.some(track => [track.title, track.artist, `${track.title} ${track.artist}`, `${track.artist} ${track.title}`]
      .some(value => normalizeSearch(value) === query))) return matches;
  }
  const fallbacks = await Promise.allSettled([
    searchMusicBrainz(query),
    getCatalog(songFinder, `/api/track/search?q=${encoded}`).then(data =>
      (Array.isArray(data) ? data : []).filter(track => track.title && track.artist && validIsrc(track.isrc))
        .map(({isrc, title, artist, album, releaseYear, artworkUrl}) => ({isrc, title, artist, album, releaseYear, artworkUrl: coverUrl(artworkUrl), catalog: { label: 'Song Finder', url: 'https://songfinder.dev/developers' }}))),
  ]);
  if (!result && fallbacks.every(provider => provider.status === 'rejected')) throw fallbacks[0].reason;
  return rankRecordings([...matches, ...fallbacks.flatMap(provider => provider.status === 'fulfilled' ? provider.value : [])], query).slice(0, 12);
}

const tempo = value => typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : null;

function songFinderKey(isrc) {
  return cachedCatalog(`songfinder:${isrc}`, async () => {
    const data = await getCatalog(songFinder, `/api/track/detail?${new URLSearchParams({ isrc })}`);
    const key = data?.features?.key;
    const root = Number.isInteger(key?.pitchClass) && key.pitchClass >= 0 && key.pitchClass < 12 ? key.pitchClass : null;
    const mode = /\bminor\b/i.test(key?.name ?? '') ? 'minor' : /\bmajor\b/i.test(key?.name ?? '') ? 'major' : null;
    if (root === null || !mode) return null;
    return { label: 'Song Finder', url: 'https://songfinder.dev/developers', root, mode, bpm: tempo(data?.features?.tempo), estimated: true };
  }, sourceTtl);
}

function acousticKey(mbid) {
  return cachedCatalog(`acoustic:${mbid}`, async () => {
    const data = await getCatalog(acousticBrainz, `/api/v1/${mbid}/low-level`);
    const name = data?.tonal?.key_key;
    const mode = data?.tonal?.key_scale;
    if (!/^[A-G][#b]?$/.test(name ?? '') || !['major', 'minor'].includes(mode)) return null;
    return { label: 'AcousticBrainz', url: `${acousticBrainz}/${mbid}`, root: pitchOf(name.replace('#', '♯').replace('b', '♭')), mode, bpm: tempo(data.rhythm?.bpm), estimated: true };
  }, sourceTtl);
}

function recordingMbid(isrc) {
  return cachedCatalog(`musicbrainz:isrc:${isrc}`, async () => {
    const matches = await getCatalog(musicBrainz, `/ws/2/isrc/${isrc}?fmt=json`);
    return matches?.recordings?.find(recording => validMbid(recording.id))?.id ?? null;
  }, sourceTtl);
}

function deezerIsrc(trackId) {
  return cachedCatalog(`deezer:isrc:${trackId}`, async () => {
    const track = await getCatalog(deezer, `/track/${trackId}`);
    const isrc = track?.isrc?.toUpperCase();
    return validIsrc(isrc) ? isrc : null;
  }, sourceTtl);
}

async function keySources(isrc, mbid) {
  const acoustic = async () => {
    const recording = mbid || await recordingMbid(isrc);
    return recording ? acousticKey(recording) : null;
  };
  const results = await Promise.allSettled([isrc ? songFinderKey(isrc) : Promise.resolve(null), acoustic()]);
  const sources = results.flatMap(result => result.status === 'fulfilled' && result.value ? [result.value] : []);
  if (!sources.length && results.some(result => result.status === 'rejected')) throw new Error('Key lookup unavailable');
  return sources;
}

async function recordingVideo(mbid, isrc, trackId, title, artist) {
  const code = isrc || (trackId ? await deezerIsrc(trackId).catch(() => null) : null);
  let recording = mbid || (code ? await recordingMbid(code).catch(() => null) : null);
  if (!recording && title && artist) {
    const matches = await searchMusicBrainz(`${title} ${artist}`);
    recording = matches.find(match => normalizeSearch(match.title) === title && normalizeSearch(match.artist) === artist)?.mbid;
  }
  if (!recording) return null;
  const data = await getCatalog(musicBrainz, `/ws/2/recording/${recording}?fmt=json&inc=url-rels+recording-rels`);
  const relations = data?.relations ?? [];
  const directVideo = relations.filter(link => !link.ended).map(link => youtubeId(link.url?.resource)).find(Boolean);
  if (directVideo) return directVideo;
  const related = relations.find(link => link.type === 'music video' && link.direction === 'forward' && validMbid(link.recording?.id));
  if (!related) return null;
  const video = await getCatalog(musicBrainz, `/ws/2/recording/${related.recording.id}?fmt=json&inc=url-rels`);
  return (video?.relations ?? []).filter(link => !link.ended).map(link => youtubeId(link.url?.resource)).find(Boolean) ?? null;
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://localhost');
  if (request.method !== 'GET') return send(response, 405, JSON.stringify({ error: 'GET required' }));
  const asset = assets.get(url.pathname);
  if (asset) {
    try {
      const contents = await readFile(new URL(asset[0], import.meta.url));
      return send(response, 200, contents, asset[1]);
    } catch {
      return send(response, 500, 'Unable to load the application.', 'text/plain');
    }
  }

  try {
    if (url.pathname === '/api/search') {
      const supplied = url.searchParams.get('q') ?? '';
      const query = normalizeSearch(supplied);
      if (!query || supplied.length > 120) return send(response, 400, JSON.stringify({ error: 'Enter a song title or artist (up to 120 characters).' }));
      const matches = await cachedCatalog(`search:v2:${query}`, () => searchTracks(query), sourceTtl);
      return send(response, 200, JSON.stringify(matches));
    }

    if (url.pathname === '/api/key') {
      const isrc = url.searchParams.get('isrc')?.toUpperCase();
      const trackId = url.searchParams.get('track');
      const mbid = url.searchParams.get('mbid')?.toLowerCase();
      if (trackId && /^\d{1,15}$/.test(trackId) && !isrc && !mbid) {
        const trackIsrc = await deezerIsrc(trackId);
        return send(response, 200, JSON.stringify({ sources: trackIsrc ? await keySources(trackIsrc) : [] }));
      }
      if ((!validIsrc(isrc) && !validMbid(mbid)) || (isrc && !validIsrc(isrc)) || (mbid && !validMbid(mbid))) return send(response, 400, JSON.stringify({ error: 'Invalid recording ID.' }));
      return send(response, 200, JSON.stringify({ sources: await keySources(isrc, mbid) }));
    }

    if (url.pathname === '/api/video') {
      const mbid = url.searchParams.get('mbid')?.toLowerCase();
      const isrc = url.searchParams.get('isrc')?.toUpperCase();
      const track = url.searchParams.get('track');
      const title = normalizeSearch((url.searchParams.get('title') ?? '').slice(0, 120));
      const artist = normalizeSearch((url.searchParams.get('artist') ?? '').slice(0, 120));
      if ((mbid && !validMbid(mbid)) || (isrc && !validIsrc(isrc)) || (track && !/^\d{1,15}$/.test(track))) {
        return send(response, 400, JSON.stringify({ error: 'Invalid recording ID.' }));
      }
      const cacheId = mbid || isrc || track || `${title}|${artist}`;
      const videoId = await cachedCatalog(`video:${cacheId}`, () => recordingVideo(mbid, isrc, track, title, artist), sourceTtl);
      return send(response, 200, JSON.stringify({ videoId }));
    }
  } catch (error) {
    const message = url.pathname === '/api/key' ? 'Key lookup unavailable for this recording. Try again or choose a root manually.'
      : error.status === 429 ? error.message : 'Song search is temporarily unavailable. Built-in arrangements still work.';
    return send(response, error.status ?? 502, JSON.stringify({ error: message }));
  }

  return send(response, 404, JSON.stringify({ error: 'Page not found.' }));
});

const port = Number(process.env.PORT ?? 5174);
server.listen(port, '127.0.0.1', () => console.log(`Fretless is running at http://127.0.0.1:${server.address().port}`));
