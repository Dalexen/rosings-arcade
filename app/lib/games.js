'use strict';
// ============================================================================
// games.js — "My games": saving games from Flashpoint onto this server,
// removing them, and finding the files a game asks for while it plays.
//
// Two kinds of Flashpoint entry:
//   • GameZIP entries (most of them): one ZIP holds every file the game needs.
//     We download it once to /data/games/<id>.zip and check its SHA-256.
//   • Legacy entries (older ones, no ZIP): the files sit loose on Flashpoint's
//     "Legacy" file server. We fetch each file the first time the game asks
//     for it and keep it in /data/legacy/<id>/<host>/<path>.
// A GameZIP game that asks for a file its ZIP doesn't have also falls back to
// the Legacy server, as the Flashpoint launcher itself does.
// ============================================================================
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pipeline } = require('stream/promises');
const { Readable, Transform } = require('stream');
const config = require('./config');
const store = require('./store');
const fp = require('./flashpoint');
const zip = require('./zip');
const { fmtSize, isUuid } = require('./util');

const GAMES_DIR = path.join(config.DATA_DIR, 'games');     // <id>.zip
const LEGACY_DIR = path.join(config.DATA_DIR, 'legacy');   // <id>/<host>/<path>
const IMAGES_DIR = path.join(config.DATA_DIR, 'images');   // logo-<id>.jpg, shot-<id>.jpg
const LEGACY_MAX = 512 * 1024 * 1024;                       // biggest single loose file we'll fetch

const zipPath = (id) => path.join(GAMES_DIR, `${id}.zip`);

// ---------- The library ----------

// Every saved game, newest first.
function list() {
  return Object.entries(store.load().games)
    .map(([id, g]) => ({ id, ...g }))
    .sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)));
}
// One saved game, or null.
function get(id) {
  const g = store.load().games[id];
  return g ? { id, ...g } : null;
}
// Change some fields of a saved game.
function patch(id, fields) {
  store.update((s) => { if (s.games[id]) Object.assign(s.games[id], fields); });
}

// ---------- Downloading ----------

// Fetch `url` into `dest`, through a ".part" file that is renamed only when
// complete. Checks the SHA-256 if one is given and reports progress.
async function fetchToFile(url, dest, { signal, sha256, maxBytes, onProgress } = {}) {
  let res;
  try {
    res = await fetch(url, { headers: { 'User-Agent': config.USER_AGENT }, signal, redirect: 'follow' });
  } catch (e) {
    // Node says only "fetch failed"; the reason (no such host, refused, certificate…) is in e.cause.
    if (signal && signal.aborted) throw e;
    const why = e.cause ? (e.cause.code || e.cause.message || String(e.cause)) : e.message;
    throw Object.assign(new Error(`Couldn't reach ${new URL(url).host} (${why}).`), { unavailable: true });
  }
  if (res.status === 404) throw Object.assign(new Error(`${new URL(url).host} doesn't have this file.`), { notFound: true });
  // 5xx means the server itself is having trouble (marked so a fallback can be tried).
  if (!res.ok || !res.body) throw Object.assign(new Error(`Download failed (the server answered ${res.status}).`), { unavailable: res.status >= 500 });
  const total = Number(res.headers.get('content-length')) || 0;
  if (maxBytes && total > maxBytes) throw new Error(`The file is too large (${fmtSize(total)}).`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const part = dest + '.part';
  const hash = crypto.createHash('sha256');
  let received = 0;
  let lastReport = 0;
  // A pass-through step that counts bytes, feeds the checksum and reports progress.
  const meter = new Transform({
    transform(chunk, _enc, done) {
      received += chunk.length;
      if (maxBytes && received > maxBytes) return done(new Error('The file is too large.'));
      hash.update(chunk);
      if (onProgress && Date.now() - lastReport > 500) { lastReport = Date.now(); onProgress(received, total); }
      done(null, chunk);
    },
  });
  try {
    await pipeline(Readable.fromWeb(res.body), meter, fs.createWriteStream(part));
  } catch (e) {
    fs.rmSync(part, { force: true });
    throw e;
  }
  const digest = hash.digest('hex');
  if (sha256 && digest !== sha256.toLowerCase()) {
    fs.rmSync(part, { force: true });
    throw new Error('The download was damaged (its checksum didn\'t match). Try again.');
  }
  fs.renameSync(part, dest);
  return { size: received, sha256: digest };
}

// fetchToFile from the first of several servers that works. A server that
// can't be reached, or doesn't have the file, makes it try the next one.
// If every server fails, the error says what happened with each.
async function fetchFromAny(urls, dest, opts = {}) {
  const errors = [];
  for (const url of urls) {
    try {
      return await fetchToFile(url, dest, opts);
    } catch (e) {
      if ((opts.signal && opts.signal.aborted) || !(e.notFound || e.unavailable)) throw e; // a real failure: stop
      errors.push(e);
    }
  }
  if (errors.every((e) => e.notFound)) throw Object.assign(new Error('Flashpoint\'s servers don\'t have this file.'), { notFound: true });
  const hosts = urls.map((u) => new URL(u).host).join(', ');
  throw Object.assign(new Error(`Couldn't download from Flashpoint (${hosts}): ${errors.map((e) => e.message).join(' ')}`), { unavailable: true });
}

// Free space on the disk holding `dir`, in bytes (Infinity if unknown).
function freeSpace(dir) {
  try { fs.mkdirSync(dir, { recursive: true }); const s = fs.statfsSync(dir); return s.bavail * s.bsize; } catch { return Infinity; }
}

// One download at a time, in the order they were asked for.
const queue = [];
const controllers = new Map();   // id → AbortController of the running download
let working = false;

function enqueue(id) {
  if (!queue.includes(id)) queue.push(id);
  if (!working) work();
}
async function work() {
  working = true;
  while (queue.length) {
    const id = queue.shift();
    if (get(id) && get(id).status === 'queued') await downloadOne(id);
  }
  working = false;
}

// Download one game's data.
async function downloadOne(id) {
  const ac = new AbortController();
  controllers.set(id, ac);
  patch(id, { status: 'downloading', progress: 0, received: 0, error: '' });
  try {
    // Ask the catalogue again first: the game may have a newer data pack since it was saved.
    let meta = get(id).meta;
    try { const fresh = await fp.game(id); if (fresh) { meta = fresh; patch(id, { meta }); } } catch { /* offline: use what we have */ }
    let size = 0;
    let note = '';
    let packageError = null;
    if (meta.zip) {
      if (freeSpace(GAMES_DIR) < meta.zip.size + 200e6) throw new Error(`Not enough free disk space (this game needs ${fmtSize(meta.zip.size)}).`);
      try {
        const done = await fetchFromAny(fp.zipUrls(meta), zipPath(id), {
          signal: ac.signal,
          sha256: meta.zip.sha256,
          onProgress: (got, total) => patch(id, { received: got, progress: Math.floor((got / (total || meta.zip.size || got)) * 100) }),
        });
        zip.index(zipPath(id));   // make sure it opens before calling it ready
        size = done.size;
      } catch (e) {
        // Only a server we couldn't reach (or a missing package) gets a second
        // chance below; a damaged download or a full disk is a real failure.
        if (ac.signal.aborted || !(e.notFound || e.unavailable)) throw e;
        packageError = e;
      }
    }
    if (!meta.zip || packageError) {
      // Legacy entry, or the package server is down: fetch the file the game
      // starts from on Flashpoint's older file server, so we know it exists.
      // The game's other files are fetched from there as it asks for them.
      if (!/^https?:\/\//i.test(meta.launchUrl || '')) throw packageError || new Error('Flashpoint has no downloadable files for this entry.');
      const u = new URL(meta.launchUrl);
      let f = null;
      try {
        f = await legacyFetch(id, u.hostname, u.pathname.endsWith('/') ? u.pathname + 'index.html' : u.pathname, ac.signal);
      } catch (e) {
        if (ac.signal.aborted || !packageError) throw e;
      }
      if (!f) throw packageError || new Error('Flashpoint\'s server doesn\'t have the files for this game.');
      size = fs.statSync(f).size;
      if (packageError) note = 'Flashpoint\'s game-package servers couldn\'t be reached, so this game is using its older file server instead. If the game doesn\'t work, press "Download again".';
    }
    patch(id, { status: 'ready', progress: 100, received: size, size, note, finishedAt: new Date().toISOString() });
  } catch (e) {
    if (ac.signal.aborted) return;                     // cancelled: cancel() tidies up
    patch(id, { status: 'error', error: e.message });
  } finally {
    controllers.delete(id);
  }
}

// ---------- Saving and removing ----------

// Add a game (catalogue record from flashpoint.js) and start downloading it.
function save(meta) {
  if (!isUuid(meta.id)) throw new Error('Not a Flashpoint game id.');
  if (fp.isAdult(meta)) throw new Error('Adults-only games aren\'t available here.');
  const existing = get(meta.id);
  if (existing && existing.status !== 'error') return existing;
  store.update((s) => {
    s.games[meta.id] = {
      ...(s.games[meta.id] || { plays: 0, lastPlayed: '' }),
      meta, savedAt: new Date().toISOString(), status: 'queued', progress: 0, received: 0, size: 0, error: '',
    };
  });
  enqueue(meta.id);
  return get(meta.id);
}

// Try a failed download again.
function retry(id) {
  if (!get(id)) return;
  patch(id, { status: 'queued', progress: 0, error: '' });
  enqueue(id);
}

// Delete a game's files and forget it.
function remove(id) {
  if (!isUuid(id)) return;
  const ac = controllers.get(id);
  if (ac) ac.abort();
  const i = queue.indexOf(id);
  if (i >= 0) queue.splice(i, 1);
  fs.rmSync(zipPath(id), { force: true });
  fs.rmSync(zipPath(id) + '.part', { force: true });
  fs.rmSync(path.join(LEGACY_DIR, id), { recursive: true, force: true });
  zipCache.delete(id);
  store.update((s) => { delete s.games[id]; });
}

// Note that a game was played.
function markPlayed(id) {
  patch(id, { plays: ((get(id) || {}).plays || 0) + 1, lastPlayed: new Date().toISOString() });
}

// Space used by saved games, and free space left.
function usage() {
  let used = 0;
  for (const g of list()) used += g.size || g.received || 0;
  return { used, free: freeSpace(GAMES_DIR), count: list().length };
}

// ---------- Finding a game's files ----------

// A URL path split into decoded pieces, or null if any piece is unsafe
// (empty, ".", "..", or containing a slash, backslash or NUL).
function safeSegments(pathname) {
  const parts = String(pathname).split('/').slice(1);
  const out = [];
  for (const raw of parts) {
    let p;
    try { p = decodeURIComponent(raw); } catch { p = raw; }
    if (!p || p === '.' || p === '..' || /[\\/\0]/.test(p)) return null;
    out.push(p);
  }
  return out.length ? out : null;
}
// A host name we're willing to use as a folder name.
const safeHost = (h) => /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/i.test(h) && h.length < 254;

// Fetch one loose file from Flashpoint's Legacy server into the game's folder.
// Returns its path, or null if Flashpoint doesn't have it. Misses are
// remembered for 10 minutes so a game probing for files doesn't cause a storm.
const misses = new Map();
const inflight = new Map();
async function legacyFetch(id, host, pathname, signal) {
  const segs = safeSegments(pathname);
  if (!segs || !safeHost(host)) return null;
  const dest = path.join(LEGACY_DIR, id, host.toLowerCase(), ...segs);
  if (fs.existsSync(dest)) return dest;
  const key = `${host}/${segs.join('/')}`.toLowerCase();
  if (Date.now() - (misses.get(key) || 0) < 10 * 60e3) return null;
  if (inflight.has(dest)) return inflight.get(dest);
  const urls = config.FP_LEGACY.map((base) => base + host.toLowerCase() + '/' + segs.map(encodeURIComponent).join('/'));
  const job = fetchFromAny(urls, dest, { maxBytes: LEGACY_MAX, signal })
    .then(() => dest)
    .catch((e) => { if (e.notFound) { misses.set(key, Date.now()); return null; } throw e; })
    .finally(() => inflight.delete(dest));
  inflight.set(dest, job);
  return job;
}

// Each saved ZIP's table of contents, kept in memory for the 20 most recent games.
const zipCache = new Map();
function zipEntries(id) {
  if (zipCache.has(id)) { const e = zipCache.get(id); zipCache.delete(id); zipCache.set(id, e); return e; }
  const entries = zip.index(zipPath(id));
  zipCache.set(id, entries);
  if (zipCache.size > 20) zipCache.delete(zipCache.keys().next().value);
  return entries;
}

// The sites a saved game's files came from (the folders under content/ in its
// ZIP), or null for a game without a ZIP.
function hosts(id) {
  const g = get(id);
  if (!g || !g.meta.zip || !fs.existsSync(zipPath(id))) return null;
  const set = new Set();
  for (const name of zipEntries(id).keys()) {
    const m = /^content\/([^/]+)\//.exec(name);
    if (m) set.add(m[1]);
  }
  return set;
}

// Find the file a playing game asked for: http://<host><pathname>.
// Returns { size, open() } or null. Names are matched ignoring case, because
// these games were mostly made on Windows servers that ignored case too.
async function resolve(id, host, pathname) {
  const g = get(id);
  if (!g || g.status !== 'ready') return null;
  const tries = pathname.endsWith('/') ? [pathname + 'index.html', pathname + 'index.htm'] : [pathname];
  if (g.meta.zip && fs.existsSync(zipPath(id))) {
    const entries = zipEntries(id);
    for (const p of tries) {
      const segs = safeSegments(p);
      if (!segs) continue;
      const e = entries.get(['content', host, ...segs].join('/').toLowerCase());
      if (e) return { size: e.size, name: segs[segs.length - 1], open: () => zip.openEntry(zipPath(id), e) };
    }
  }
  for (const p of tries) {
    let f = null;
    try { f = await legacyFetch(id, host, p); } catch { f = null; }
    if (f) return { size: fs.statSync(f).size, name: path.basename(f), open: (opts) => fs.createReadStream(f, opts) };
  }
  return null;
}

// ---------- Pictures (logos and screenshots) ----------

// Cached copy of a game's logo or screenshot, fetched from Flashpoint the
// first time (as JPEG, which is smaller). Returns a path or null.
const imageMisses = new Map();
async function image(kind, id) {
  if (!isUuid(id) || !['logo', 'shot'].includes(kind)) return null;
  const file = path.join(IMAGES_DIR, `${kind}-${id}.jpg`);
  if (fs.existsSync(file)) return file;
  if (Date.now() - (imageMisses.get(file) || 0) < 24 * 3600e3) return null;
  if (inflight.has(file)) return inflight.get(file);
  const folder = kind === 'logo' ? 'Logos' : 'Screenshots';
  const urls = config.FP_IMAGES.map((base) => `${base}${folder}/${id.slice(0, 2)}/${id.slice(2, 4)}/${id}.png?type=jpg`);
  const job = fetchFromAny(urls, file, { maxBytes: 10e6, signal: AbortSignal.timeout(30000) })
    .then(() => file)
    .catch(() => { imageMisses.set(file, Date.now()); return null; })
    .finally(() => inflight.delete(file));
  inflight.set(file, job);
  return job;
}
// Keep the picture cache from growing for ever: pictures of games that aren't
// saved are deleted, oldest first, once there are more than 3000.
function pruneImages() {
  let files;
  try { files = fs.readdirSync(IMAGES_DIR); } catch { return; }
  const saved = new Set(Object.keys(store.load().games));
  const spare = files
    .filter((f) => !saved.has(f.slice(f.indexOf('-') + 1, -4)))
    .map((f) => ({ f, t: fs.statSync(path.join(IMAGES_DIR, f)).mtimeMs }))
    .sort((a, b) => a.t - b.t);
  for (const { f } of spare.slice(0, Math.max(0, spare.length - 3000))) fs.rmSync(path.join(IMAGES_DIR, f), { force: true });
}

// ---------- Start-up ----------

// After a restart: downloads that were waiting or running start again, and
// half-written files are cleared away.
// Also: adults-only games saved by an older version are deleted, and
// downloads that failed only because a server couldn't be reached (such as
// the old download.unstable.life) are tried again, as are games that fell
// back to the older file server for the same reason.
function startup() {
  fs.mkdirSync(GAMES_DIR, { recursive: true });
  for (const f of fs.readdirSync(GAMES_DIR)) if (f.endsWith('.part')) fs.rmSync(path.join(GAMES_DIR, f), { force: true });
  let removed = 0;
  for (const g of list()) {
    if (fp.isAdult(g.meta)) { remove(g.id); removed += 1; continue; }
    const serverTrouble = /couldn.t (reach|download)|server answered 5/i.test(g.error || '');
    const fellBack = g.status === 'ready' && g.meta.zip && !fs.existsSync(zipPath(g.id)) && /package server/i.test(g.note || '');
    if (g.status === 'queued' || g.status === 'downloading' || (g.status === 'error' && serverTrouble) || fellBack) {
      patch(g.id, { status: 'queued', error: '', note: '' });
      enqueue(g.id);
    }
  }
  if (removed) console.log(`Removed ${removed} adults-only game(s) from My games.`);
  pruneImages();
  setInterval(pruneImages, 3600e3).unref();
}

module.exports = { list, get, save, retry, remove, markPlayed, usage, resolve, hosts, image, startup, safeSegments };
