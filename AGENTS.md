# AGENTS.md

Instructions for an AI agent (Claude Code, Codex…) that sets up and runs this tool for a user,
usually with browser control (Claude in Chrome, Playwright…).

## What this is

A local page that copies a Spotify library from an **old** account (source) to a **new** account
(target): liked songs, owned playlists (recreated), followed playlists, saved albums, followed
artists, saved podcasts and episodes. Nothing is deleted from either account.

- `server.mjs`: zero-dependency static server on `http://127.0.0.1:8888` (`PORT` env to change).
- `public/app.js`: OAuth (Authorization Code + PKCE, no client secret) and the transfer logic.
- `public/lib.js`: pure helpers, tested by `lib.test.mjs` (`npm test`).
- No build, no `npm install`. Node ≥ 20.11.

## Setup, step by step

The user must be logged into Spotify in the browser you drive. Pause and ask the user for any
password, 2FA or captcha: never type credentials yourself.

### 1. Create the Spotify app (once, ~2 min)

Constraint (Spotify Personal tier, 2026): **the app owner needs Spotify Premium**. Create the app
on whichever of the two accounts has Premium (usually the new one). The owner is always allowed;
the other account must be added in step 2.

1. Open `https://developer.spotify.com/dashboard` (accept the developer terms on first visit).
2. Click **Create app** and fill in:
   - App name: `Transfert Spotify`
   - App description: `Personal library transfer between my two accounts`
   - Redirect URIs: `http://127.0.0.1:8888/callback`, then click **Add**.
     Use the IP `127.0.0.1`, never `localhost` (Spotify rejects it).
   - Which API/SDKs: check **Web API**.
   - Check the Developer Terms box, then **Save**.
3. On the app page, open **Settings** and copy the **Client ID** (32 hex chars). The client secret
   is not needed.

### 2. Allow the second account (~30 s)

In the app, open the **User Management** tab. Add the account that is **not** the owner:
Full name (anything) and **the exact e-mail of that Spotify account**, then **Add user**.
A wrong e-mail makes every API call for that account return `403`.

### 3. Run

```bash
nice -n 10 npm start        # prints http://127.0.0.1:8888
```

Open `http://127.0.0.1:8888`, then:

1. Paste the Client ID in the first field (saved in localStorage).
2. **Ancien compte → Connecter**: log in with the old account, accept.
3. **Nouveau compte → Connecter**: Spotify shows the account already logged in; click
   « Ce n'est pas vous ? » / "Not you?" and log in with the other account.
   The page refuses the same account on both sides.
4. The page scans the old account and shows counts. Uncheck what the user does not want, click
   **Transférer**.
5. Follow progress in the page or in the browser console: every log line is mirrored with the
   prefix `[spotify-transfer]` (filter console messages on it).
6. Stop the server when done.

## Behaviour worth knowing

- **Idempotent**: re-running only adds what is missing. Playlists are matched by name on the
  target (owned by the target), and missing items are appended. Library saves are idempotent.
- **Liked songs order**: saved oldest first in batches of 40, so the newest end up on top; order
  inside a batch of 40 is not guaranteed. The "Ordre exact" option saves one track per request
  (much slower, uses more quota).
- **Quota**: Personal-tier apps share an unpublished quota per developer. On `429` the page waits
  `Retry-After` and retries; on `QUOTA_EXCEEDED` it stops with a message. Re-run later: it resumes.
- **Not transferable**: local files, tracks removed from Spotify, playlist cover images, play
  history, the "followers" of a playlist. Spotify-owned editorial playlists are followed, not copied.
- **API version**: written against the Web API after the February 2026 changes
  (`PUT /me/library` max 40 URIs, `GET|POST /playlists/{id}/items`, `POST /me/playlists`) and the
  December 2026 changelog. If an endpoint returns 404/410, check
  `https://developer.spotify.com/documentation/web-api/references/changes` first.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `INVALID_CLIENT: Invalid redirect URI` | URI not registered exactly | Register `http://127.0.0.1:8888/callback` |
| `403` on every call for one account | Not in User Management, or e-mail mismatch, or owner lost Premium | Fix the allowlist / subscription |
| Same account connected twice | Spotify session cookie | Use "Not you?" on the Spotify page |
| Port 8888 taken | Another process | `PORT=8899 npm start` (any loopback port works with PKCE, same `/callback` path) |
