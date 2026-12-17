// Pure helpers, no DOM: imported by app.js and by lib.test.mjs.

export const SCOPES = [
  'user-library-read',
  'user-library-modify',
  'user-follow-read',
  'user-follow-modify',
  'user-read-playback-position', // needed by GET /me/episodes
  'playlist-read-private',
  'playlist-read-collaborative',
  'playlist-modify-public',
  'playlist-modify-private',
].join(' ');

export function chunk(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

// Items of `wanted` not yet in `present`, duplicates counted, source order kept.
// Lets a re-run finish a half-copied playlist without adding anything twice.
export function missing(wanted, present) {
  const left = new Map();
  for (const uri of present) left.set(uri, (left.get(uri) ?? 0) + 1);
  return wanted.filter((uri) => {
    const n = left.get(uri);
    if (!n) return true;
    left.set(uri, n - 1);
    return false;
  });
}

// Local files (spotify:local:...) and removed tracks (null) cannot be added elsewhere.
export const isCopyable = (uri) => typeof uri === 'string' && /^spotify:(track|episode):/.test(uri);

// Playlist entries expose `item` since Feb 2026, `track` before.
export const entryUri = (entry) => (entry.item ?? entry.track)?.uri;

export function b64url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
