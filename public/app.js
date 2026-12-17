import { SCOPES, chunk, missing, isCopyable, entryUri, b64url } from './lib.js';

const API = 'https://api.spotify.com/v1';
const REDIRECT_URI = `${location.origin}/callback`;
const LIBRARY_BATCH = 40; // PUT /me/library max
const PLAYLIST_BATCH = 100; // POST /playlists/{id}/items max
const SIDES = { source: 'ancien compte', target: 'nouveau compte' };

const $ = (sel) => document.querySelector(sel);
const store = {
  get: (key) => JSON.parse(localStorage.getItem(key) ?? 'null'),
  set: (key, value) => localStorage.setItem(key, JSON.stringify(value)),
  del: (key) => localStorage.removeItem(key),
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const plural = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;
const decodeHtml = (s) => new DOMParser().parseFromString(s, 'text/html').documentElement.textContent;

class QuotaError extends Error {}

// ---------- UI helpers ----------

function showError(message) {
  $('#error').textContent = message;
  $('#error').hidden = !message;
  if (message) console.error('[spotify-transfer]', message);
}

function log(message, kind = '') {
  const li = document.createElement('li');
  li.textContent = message;
  if (kind) li.className = kind;
  $('#log').append(li);
  li.scrollIntoView({ block: 'nearest' });
  console.log('[spotify-transfer]', message); // readable by an AI driving the browser
}

let progress = { done: 0, total: 0 };
function advance(n, status) {
  progress.done += n;
  $('#bar').max = progress.total || 1;
  $('#bar').value = progress.done;
  if (status) $('#status').textContent = status;
}

// ---------- OAuth (Authorization Code + PKCE, no client secret) ----------

async function connect(side) {
  const clientId = $('#client-id').value.trim();
  if (!/^[0-9a-f]{32}$/i.test(clientId)) {
    $('#client-id').focus();
    return showError('Colle d\'abord le Client ID de ton app Spotify (32 caractères hexadécimaux).');
  }
  store.set('clientId', clientId);
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(64)));
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  const state = b64url(crypto.getRandomValues(new Uint8Array(16)));
  sessionStorage.setItem('pkce', JSON.stringify({ verifier, state, side }));
  location.href = `https://accounts.spotify.com/authorize?${new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: REDIRECT_URI,
    code_challenge_method: 'S256',
    code_challenge: challenge,
    scope: SCOPES,
    state,
    show_dialog: 'true', // shows "Not you?" so the second account can be picked
  })}`;
}

async function handleCallback() {
  if (location.pathname !== '/callback') return;
  const params = new URLSearchParams(location.search);
  history.replaceState(null, '', '/');
  const pkce = JSON.parse(sessionStorage.getItem('pkce') ?? 'null');
  sessionStorage.removeItem('pkce');
  if (params.get('error')) throw new Error(`Connexion refusée par Spotify : ${params.get('error')}.`);
  if (!pkce || params.get('state') !== pkce.state) throw new Error('Retour de connexion invalide. Relance la connexion.');

  store.set(pkce.side, await requestToken({
    grant_type: 'authorization_code',
    code: params.get('code'),
    redirect_uri: REDIRECT_URI,
    code_verifier: pkce.verifier,
  }));
  const me = await api(pkce.side, '/me');
  const other = store.get(`${pkce.side === 'source' ? 'target' : 'source'}:me`);
  if (other?.id === me.id) {
    disconnect(pkce.side);
    throw new Error(`Ce compte (${me.display_name ?? me.id}) est déjà connecté de l'autre côté. Sur la page Spotify, clique « Ce n'est pas vous ? » pour choisir l'autre compte.`);
  }
  store.set(`${pkce.side}:me`, { id: me.id, name: me.display_name || me.id });
}

async function requestToken(params) {
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: store.get('clientId'), ...params }),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`Jeton refusé par Spotify : ${json.error_description ?? json.error}.`);
  return {
    access: json.access_token,
    refresh: json.refresh_token ?? params.refresh_token,
    expiresAt: Date.now() + (json.expires_in - 60) * 1000,
  };
}

async function accessToken(side) {
  let token = store.get(side);
  if (!token) throw new Error(`Le ${SIDES[side]} n'est pas connecté.`);
  if (Date.now() > token.expiresAt) {
    token = await requestToken({ grant_type: 'refresh_token', refresh_token: token.refresh });
    store.set(side, token);
  }
  return token.access;
}

function disconnect(side) {
  store.del(side);
  store.del(`${side}:me`);
}

// ---------- Web API ----------

async function api(side, path, { method = 'GET', body } = {}) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(path.startsWith('http') ? path : API + path, {
      method,
      headers: {
        Authorization: `Bearer ${await accessToken(side)}`,
        ...(body && { 'Content-Type': 'application/json' }),
      },
      body: body && JSON.stringify(body),
    });
    if (res.status === 429) {
      const wait = Number(res.headers.get('Retry-After')) || 2 ** attempt;
      const json = await res.json().catch(() => ({}));
      if (json.reason === 'QUOTA_EXCEEDED' || json.error?.reason === 'QUOTA_EXCEEDED' || attempt >= 5) {
        throw new QuotaError(`Quota Spotify atteint. Réessaie dans ${Math.ceil(wait / 60)} min : relancer le transfert reprend là où il s'est arrêté, sans doublon.`);
      }
      log(`Spotify demande une pause de ${wait} s…`, 'muted');
      await sleep(wait * 1000);
      continue;
    }
    if (res.status === 401 && attempt === 0) {
      store.set(side, { ...store.get(side), expiresAt: 0 }); // force a refresh, then retry once
      continue;
    }
    if (!res.ok) {
      const json = await res.json().catch(() => null);
      const hint = res.status === 403
        ? ' Vérifie que ce compte est ajouté dans User Management de l\'app Spotify (e-mail exact) et que le propriétaire de l\'app a Premium.'
        : '';
      throw new Error(`${method} ${path.replace(API, '')} → ${res.status} ${json?.error?.message ?? ''}.${hint}`);
    }
    return res.json().catch(() => null); // some writes answer with an empty body
  }
}

// Follows `next` links: works for offset paging and for the cursor paging of /me/following.
async function fetchAll(side, path, key) {
  const items = [];
  for (let url = path; url; ) {
    const json = await api(side, url);
    const page = key ? json[key] : json;
    items.push(...page.items);
    url = page.next;
  }
  return items;
}

// ---------- Scan the old account ----------

let inventory = null;

async function scan() {
  const me = store.get('source:me');
  $('#scan-status').textContent = 'Lecture de l\'ancien compte…';
  const [tracks, albums, artists, shows, episodes, playlists] = await Promise.all([
    fetchAll('source', '/me/tracks?limit=50'),
    fetchAll('source', '/me/albums?limit=50'),
    fetchAll('source', '/me/following?type=artist&limit=50', 'artists'),
    fetchAll('source', '/me/shows?limit=50'),
    fetchAll('source', '/me/episodes?limit=50'),
    fetchAll('source', '/me/playlists?limit=50'),
  ]);
  const uris = (list, key) => list.map((x) => x[key]?.uri).filter(Boolean);
  const valid = playlists.filter(Boolean);
  inventory = {
    // API returns newest first; save oldest first so the newest ends up on top.
    tracks: uris(tracks, 'track').filter(isCopyable).reverse(),
    albums: uris(albums, 'album').reverse(),
    artists: artists.map((a) => a.uri),
    shows: uris(shows, 'show').reverse(),
    episodes: uris(episodes, 'episode').filter(isCopyable).reverse(),
    owned: valid.filter((p) => p.owner?.id === me.id),
    followed: valid.filter((p) => p.owner?.id !== me.id),
  };
  const ownedItems = inventory.owned.reduce((n, p) => n + ((p.items ?? p.tracks)?.total ?? 0), 0);
  const counts = {
    tracks: plural(inventory.tracks.length, 'titre'),
    owned: `${plural(inventory.owned.length, 'playlist')}, ${plural(ownedItems, 'titre')}`,
    followed: plural(inventory.followed.length, 'playlist'),
    albums: plural(inventory.albums.length, 'album'),
    artists: plural(inventory.artists.length, 'artiste'),
    shows: plural(inventory.shows.length, 'podcast'),
    episodes: plural(inventory.episodes.length, 'épisode'),
  };
  for (const [key, text] of Object.entries(counts)) $(`[data-count="${key}"]`).textContent = text;
  $('#scan-status').textContent = '';
  $('#choices').hidden = false;
}

// ---------- Transfer to the new account ----------

async function saveToLibrary(label, uris, batch = LIBRARY_BATCH) {
  if (!uris.length) return;
  let done = 0;
  try {
    for (const part of chunk(uris, batch)) {
      await api('target', `/me/library?uris=${encodeURIComponent(part.join(','))}`, { method: 'PUT' });
      done += part.length;
      advance(part.length, `${label} : ${done}/${uris.length}`);
    }
    log(`✓ ${label} : ${uris.length}`, 'ok');
  } catch (err) {
    if (err instanceof QuotaError) throw err;
    advance(uris.length - done);
    log(`✗ ${label} : ${done}/${uris.length}, ${err.message}`, 'err'); // one failing category must not block the others
  }
}

async function copyPlaylists(playlists) {
  const targetId = store.get('target:me').id;
  // Same-name playlists already on the new account: reused, so a re-run only fills the gaps.
  const existing = new Map();
  for (const p of await fetchAll('target', '/me/playlists?limit=50')) {
    if (p?.owner?.id !== targetId) continue;
    existing.set(p.name, [...(existing.get(p.name) ?? []), p]);
  }

  // Oldest first: new playlists land on top of the list, so the final order matches the old account.
  for (const p of [...playlists].reverse()) {
    const total = (p.items ?? p.tracks)?.total ?? 0;
    try {
      const entries = await fetchAll('source', `/playlists/${p.id}/items?limit=100&additional_types=track,episode`);
      const uris = entries.map(entryUri).filter(isCopyable);
      const skipped = entries.length - uris.length;

      // Both lists are top-first and we walk the source bottom-up: take same-name matches from the bottom too.
      let target = existing.get(p.name)?.pop();
      let toAdd = uris;
      if (target) {
        const present = (await fetchAll('target', `/playlists/${target.id}/items?limit=100&additional_types=track,episode`)).map(entryUri);
        toAdd = missing(uris, present);
      } else {
        target = await api('target', '/me/playlists', {
          method: 'POST',
          body: {
            name: p.name,
            ...(p.description && { description: decodeHtml(p.description) }),
            public: p.collaborative ? false : (p.public ?? false),
            collaborative: !!p.collaborative,
          },
        });
      }
      for (const part of chunk(toAdd, PLAYLIST_BATCH)) {
        await api('target', `/playlists/${target.id}/items`, { method: 'POST', body: { uris: part } });
        advance(0, `Playlist « ${p.name} » : ${part.length} titres ajoutés`);
      }
      advance(total);
      const note = skipped ? `, ${plural(skipped, 'ignoré')} (fichier local ou titre indisponible)` : '';
      log(`✓ « ${p.name} » : ${plural(toAdd.length, 'ajouté')}, ${plural(uris.length - toAdd.length, 'déjà présent')}${note}`, 'ok');
    } catch (err) {
      if (err instanceof QuotaError) throw err;
      advance(total);
      log(`✗ « ${p.name} » : ${err.message}`, 'err');
    }
  }
}

async function transfer() {
  const pick = (key) => $(`#choices input[name="${key}"]`).checked;
  progress = { done: 0, total: 0 };
  $('#log').replaceChildren();
  $('#progress').hidden = false;
  $('#start').disabled = true;
  showError('');

  const library = [
    ['Titres likés', 'tracks', $('#exact-order').checked ? 1 : LIBRARY_BATCH],
    ['Albums', 'albums'],
    ['Artistes suivis', 'artists'],
    ['Podcasts', 'shows'],
    ['Épisodes', 'episodes'],
  ].filter(([, key]) => pick(key));
  const followed = pick('followed') ? inventory.followed : [];
  const owned = pick('owned') ? inventory.owned : [];
  progress.total = library.reduce((n, [, key]) => n + inventory[key].length, 0)
    + followed.length
    + owned.reduce((n, p) => n + ((p.items ?? p.tracks)?.total ?? 0), 0);

  try {
    for (const [label, key, batch] of library) await saveToLibrary(label, inventory[key], batch);
    if (owned.length) await copyPlaylists(owned);
    await saveToLibrary('Playlists suivies', followed.map((p) => p.uri));
    const failed = $('#log .err') !== null;
    advance(0, failed ? 'Terminé, avec des erreurs (voir ci-dessous).' : 'Terminé.');
    log(`Transfert terminé vers ${store.get('target:me').name}.`, 'ok');
  } catch (err) {
    $('#status').textContent = 'Arrêté.';
    log(err.message, 'err');
    showError(err.message);
  } finally {
    $('#start').disabled = false;
  }
}

// ---------- Wiring ----------

function render() {
  for (const side of Object.keys(SIDES)) {
    const me = store.get(`${side}:me`);
    const card = $(`[data-side="${side}"]`);
    card.querySelector('.who').textContent = me ? me.name : 'Non connecté';
    card.classList.toggle('connected', !!me);
    card.querySelector('.connect').textContent = me ? 'Changer' : 'Connecter';
    card.querySelector('.connect').classList.toggle('primary', !me);
    card.querySelector('.logout').hidden = !me;
  }
  const ready = store.get('source:me') && store.get('target:me');
  $('#inventory').hidden = !ready;
  if (ready) $('#target-name').textContent = store.get('target:me').name;
  return ready;
}

$('#redirect-uri').textContent = REDIRECT_URI;
$('#client-id').value = store.get('clientId') ?? '';
for (const side of Object.keys(SIDES)) {
  const card = $(`[data-side="${side}"]`);
  card.querySelector('.connect').addEventListener('click', () => connect(side).catch((e) => showError(e.message)));
  card.querySelector('.logout').addEventListener('click', () => { disconnect(side); render(); });
}
$('#copy-redirect').addEventListener('click', () => navigator.clipboard.writeText(REDIRECT_URI));
$('#start').addEventListener('click', transfer);

try {
  await handleCallback();
} catch (err) {
  showError(err.message);
}
if (render()) scan().catch((err) => { $('#scan-status').textContent = ''; showError(err.message); });
