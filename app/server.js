'use strict';
// ============================================================================
// server.js — Arcade's two web servers (codename Rosings).
//
//   WEB_PORT (8087): the pages you use — search, game pages, My games,
//   settings — plus a little JSON for progress bars.
//
//   CONTENT_PORT (8089): the games themselves, Ruffle, and the player page.
//   Games are old code from all over the web, so they run from a different
//   port: browsers treat it as a different site, so a game's scripts can't
//   read or click anything on the app's pages.
//
// Both answer only home-network and VPN (Tailscale) addresses unless
// ALLOW_PUBLIC=true. The pages need a sign-in with a WebMail account (see
// lib/signin.js); everyone shares one "My games". Settings are for the
// administrator (the WebMail admin password). The game files on CONTENT_PORT
// need no sign-in, so games can load them.
// ============================================================================
const http = require('http');
const fs = require('fs');
const path = require('path');
const { Transform } = require('stream');
const config = require('./lib/config');
const store = require('./lib/store');
const util = require('./lib/util');
const fp = require('./lib/flashpoint');
const games = require('./lib/games');
const ruffle = require('./lib/ruffle');
const views = require('./lib/views');
const signin = require('./lib/signin');
const servers = require('./lib/servers');   // game servers (Minecraft and others)
const classics = require('./lib/classics'); // the "Popular classics" shelves

const { html, json, send, redirect, esc, isUuid } = util;

// Sign-in with your WebMail account (any WebMail user may play).
const auth = signin.create({
  updates: { repo: 'Dalexen/rosings-arcade' },
  appName: config.APP_NAME, cookie: 'ra_session', dataDir: config.DATA_DIR, webmailUrl: config.WEBMAIL_URL, accountsUrl: config.ACCOUNTS_URL, appId: 'arcade',
  page: (title, inner) => views.signinPage(title, inner),
  // The first-use screens when Arcade runs on its own (see lib/signin.js).
  welcome: {
    about: 'Play Flash and HTML5 games from the Flashpoint archive in your browser. Games you play are saved on this server, so they start instantly next time.',
    next: [
      { href: '/browse?platform=Flash&sort=dateAdded', label: 'Browse games', text: 'search Flashpoint by name, genre or platform' },
      { href: '/random', label: 'Surprise me', text: 'a handful of games picked at random' },
      { href: '/settings', label: 'Settings', text: 'where games are saved and how much space they may use' },
    ],
  },
});

// ---------- Static files ----------
const PUBLIC = path.join(__dirname, 'public');
const STATIC = {
  '/classic.css': 'text/css; charset=utf-8',
  '/style.css': 'text/css; charset=utf-8',
  '/icons.js': 'text/javascript; charset=utf-8',
  '/dialog.js': 'text/javascript; charset=utf-8',
  '/app.js': 'text/javascript; charset=utf-8',
  '/icon.svg': 'image/svg+xml',
};

// Messages shown after an action, picked by ?done=<code>.
const DONE = {
  saving: ['Saving to My games. It downloads in the background.', 'ok'],
  removed: ['Removed, and its files deleted.', 'ok'],
  retrying: ['Trying the download again.', 'ok'],
  settings: ['Settings saved.', 'ok'],
  ruffle: ['Ruffle is up to date.', 'ok'],
};

// Ruffle's state for the settings page.
const ruffleState = { error: '' };

// ---------- Helpers ----------

// The host name the browser used to reach us, without the port (for the game frame's address).
function requestHost(req) {
  const h = String(req.headers.host || '').trim();
  const m = /^(\[[0-9a-f:.]+\]|[a-z0-9.-]+)(:\d+)?$/i.exec(h);
  return m ? m[1] : 'localhost';
}
// The address this page of the app was opened at, e.g. "http://arcade.local"
// or "http://192.168.12.220:8087": where the games page's "Back to Arcade" goes.
function appOrigin(req) {
  const h = String(req.headers.host || '').trim();
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https' ? 'https' : 'http';
  return /^(\[[0-9a-f:.]+\]|[a-z0-9.-]+)(:\d+)?$/i.test(h) ? `${proto}://${h}` : `http://localhost:${config.WEB_PORT}`;
}
// Outside addresses (PUBLIC_CONTENT): [{ app: 'arcade.example.com', content: 'https://arcade-games.example.com', contentHost }]
const OUTSIDE = String(config.PUBLIC_CONTENT || '').split(/[\s,]+/).filter(Boolean).map((pair) => {
  const i = pair.indexOf('=');
  if (i < 1) return null;
  try {
    const u = new URL(pair.slice(i + 1));
    if (!/^https?:$/.test(u.protocol)) return null;
    return { app: pair.slice(0, i).trim().toLowerCase(), content: u.origin, contentHost: u.hostname.toLowerCase() };
  } catch { return null; }
}).filter(Boolean);
// Where games are served from, as the browser should see it.
function contentBase(req) {
  const pub = OUTSIDE.find((x) => x.app === requestHost(req).toLowerCase());
  if (pub) return pub.content;
  return config.CONTENT_URL ? config.CONTENT_URL.replace(/\/+$/, '') : `http://${requestHost(req)}:${config.CONTENT_PORT}`;
}
// A game's details: from My games if saved, otherwise from the catalogue.
async function lookup(id) {
  const g = games.get(id);
  if (g) return { meta: g.meta, g };
  const meta = await fp.game(id);
  return meta ? { meta, g: null } : null;
}

// ---------- The app's pages (WEB_PORT) ----------

async function appRoutes(req, res, url) {
  const p = url.pathname;
  const csrf = util.csrfToken(req, res);
  const done = DONE[url.searchParams.get('done')] || [];

  if (req.method === 'GET' && STATIC[p]) {
    return send(res, 200, fs.readFileSync(path.join(PUBLIC, p.slice(1))), { 'Content-Type': STATIC[p], 'Cache-Control': 'no-cache' });
  }
  if (p === '/health') return send(res, 200, 'ok\n', { 'Content-Type': 'text/plain' });

  // Sign in / out, then everything else needs a signed-in person.
  if (await auth.handle(req, res, url)) return undefined;
  const who = auth.guard(req, res, url);
  if (!who) return undefined;
  res.signinHeader = auth.headerHtml(who, auth.csrf(req, res));

  // Every form post must carry the CSRF token.
  let form = {};
  if (req.method === 'POST') {
    form = await util.readForm(req);
    if (!util.csrfOk(req, form.csrf)) return send(res, 403, 'This form has expired. Go back, reload the page and try again.\n', { 'Content-Type': 'text/plain; charset=utf-8' });
  }

  // Home.
  if (req.method === 'GET' && p === '/') {
    const recent = games.list().filter((g) => g.status === 'ready')
      .sort((a, b) => String(b.lastPlayed || b.savedAt).localeCompare(String(a.lastPlayed || a.savedAt))).slice(0, 8);
    let newest = [];
    let error = '';
    try {
      const [flash, html5] = await Promise.all([
        fp.search({ platform: 'Flash', sort: 'dateAdded', dir: 'desc', limit: 10 }),
        fp.search({ platform: 'HTML5', sort: 'dateAdded', dir: 'desc', limit: 10 }),
      ]);
      newest = [...flash.games, ...html5.games].sort((a, b) => String(b.dateAdded).localeCompare(String(a.dateAdded)));
    } catch (e) { error = `Couldn't reach the Flashpoint catalogue: ${e.message}`; }
    return html(res, views.homePage({ csrf, recent, newest, games: store.load().games, error, flashMsg: done[0], flashKind: done[1], shelves: classics.shelves(), finding: classics.finding() }));
  }
  if (req.method === 'GET' && p === '/classics') {
    return html(res, views.classicsPage({ csrf, shelves: classics.shelves(), games: store.load().games, finding: classics.finding() }));
  }

  // ---- Game servers ----
  if (p === '/servers' || p.startsWith('/servers/')) return gameServers(req, res, url, p, who, csrf, form, done);

  // Search results, and the "Surprise me" random picks.
  if (req.method === 'GET' && (p === '/browse' || p === '/random')) {
    // Only values from the fixed lists are used (nothing else from the URL reaches the catalogue).
    const pick = (name, allowed, fallback = '') => (allowed.includes(url.searchParams.get(name)) ? url.searchParams.get(name) : fallback);
    const search = {
      q: (url.searchParams.get('q') || '').trim().slice(0, 200),
      platform: pick('platform', Object.keys(views.PLATFORM_CHOICES), 'playable'),
      genre: pick('genre', views.GENRES),
      type: pick('type', Object.keys(views.TYPES)),
      sort: pick('sort', Object.keys(views.SORTS)),
      random: p === '/random',
    };
    if (search.random) search.active = 'random';
    else if (!search.q && !search.genre && search.sort === 'dateAdded' && search.platform === 'Flash') search.active = 'flash';
    else if (!search.q && !search.genre && search.sort === 'dateAdded' && search.platform === 'HTML5') search.active = 'html5';
    let result = null;
    let error = '';
    try {
      result = await fp.search({
        query: search.q, platform: search.platform === 'all' ? '' : search.platform, tag: search.genre, type: search.type,
        sort: search.sort, page: url.searchParams.get('page') || 1, random: search.random, limit: search.random ? 20 : undefined,
      });
    } catch (e) { error = `Couldn't reach the Flashpoint catalogue: ${e.message}`; }
    const title = search.random ? 'Some games picked at random' : search.active === 'flash' ? 'Newest Flash games' : search.active === 'html5' ? 'Newest HTML5 games' : '';
    return html(res, views.browsePage({ csrf, search, result, games: store.load().games, error, title }));
  }

  // One game: /game/<id>, and its actions /game/<id>/<action>.
  let m = /^\/game\/([0-9a-f-]{36})(?:\/(save|play|remove|retry))?$/.exec(p);
  if (m && isUuid(m[1])) {
    const [, id, action] = m;
    if (req.method === 'GET' && !action) {
      let found;
      try { found = await lookup(id); } catch (e) { return html(res, views.errorPage({ csrf, title: 'Not available', message: `Couldn't reach the Flashpoint catalogue: ${e.message}` }), 502); }
      if (!found) return html(res, views.errorPage({ csrf, title: 'Not found', message: 'Flashpoint has no game with that id.' }), 404);
      return html(res, views.gamePage({ csrf, ...found, flashMsg: done[0], flashKind: done[1] }));
    }
    if (req.method === 'POST' && (action === 'save' || action === 'play')) {
      const found = await lookup(id);
      if (!found) return redirect(res, '/');
      try {
        if (!found.g || found.g.status === 'error') games.save(found.meta);
      } catch (e) { return html(res, views.errorPage({ csrf, title: 'Can\u2019t save this', message: e.message }), 400); }
      return redirect(res, action === 'play' ? `/play/${id}` : `/game/${id}?done=saving`);
    }
    if (req.method === 'POST' && action === 'remove') { games.remove(id); return redirect(res, '/library?done=removed'); }
    if (req.method === 'POST' && action === 'retry') { games.retry(id); return redirect(res, form.back === 'play' ? `/play/${id}` : `/game/${id}?done=retrying`); }
  }

  // Playing. While the game is being fetched, a page that waits (and reloads
  // itself when it's ready). Once it's ready, a page that moves straight on to
  // the game's own page on the games port, which fills the window (see
  // playerHtml). Games open there rather than in a frame on this page:
  // browsers may block a frame from another port, and a whole window is nicer
  // to play in anyway. It's a page with a script, not a redirect, because the
  // Play button is a form, and browsers don't let a form's redirects lead to
  // another port (form-action 'self').
  m = /^\/play\/([0-9a-f-]{36})$/.exec(p);
  if (req.method === 'GET' && m && isUuid(m[1])) {
    const id = m[1];
    const g = games.get(id);
    if (!g) return redirect(res, `/game/${id}`);           // not saved yet: the game page has the Play button
    if (!fp.playable(g.meta)) return redirect(res, `/game/${id}`);
    if (g.status === 'ready') {
      games.markPlayed(id);
      return html(res, views.startPage({ csrf, meta: g.meta, url: `${contentBase(req)}/play/${id}?from=${encodeURIComponent(appOrigin(req))}` }));
    }
    return html(res, views.playPage({ csrf, meta: g.meta, g }));
  }

  // My games.
  if (req.method === 'GET' && p === '/library') {
    const q = (url.searchParams.get('q') || '').trim().toLowerCase();
    const list = games.list().filter((g) => !q || `${g.meta.title} ${g.meta.developer} ${g.meta.alternateTitles}`.toLowerCase().includes(q));
    return html(res, views.libraryPage({ csrf, list, usage: games.usage(), q, flashMsg: done[0], flashKind: done[1] }));
  }

  // Settings.
  if (p === '/settings' && req.method === 'GET') {
    return html(res, views.settingsPage({ csrf, settings: store.load().settings, ruffle: { version: ruffle.version(), error: ruffleState.error }, usage: games.usage(), flashMsg: done[0], flashKind: done[1] }));
  }
  // Changing settings is for the administrator.
  if ((p === '/settings' || p === '/settings/ruffle') && req.method === 'POST' && !who.admin) {
    return html(res, views.errorPage({ csrf, title: 'Administrator only', message: 'Only the administrator can change settings. Sign out, then sign in as admin with the WebMail admin password.' }), 403);
  }
  if (p === '/settings' && req.method === 'POST') {
    store.update((s) => {
      const n = Number(form.pageSize);
      if ([20, 40, 60, 100].includes(n)) s.settings.pageSize = n;
    });
    return redirect(res, '/settings?done=settings');
  }
  if (p === '/settings/ruffle' && req.method === 'POST') {
    try { await ruffle.install(); ruffleState.error = ''; } catch (e) { ruffleState.error = `Couldn't update Ruffle: ${e.message}`; return redirect(res, '/settings'); }
    return redirect(res, '/settings?done=ruffle');
  }

  // Help.
  if (req.method === 'GET' && p === '/about') return html(res, views.aboutPage({ csrf }));

  // Pictures, through our cache: /img/logo/<id> and /img/shot/<id>.
  m = /^\/img\/(logo|shot)\/([0-9a-f-]{36})$/.exec(p);
  if (req.method === 'GET' && m) {
    const file = await games.image(m[1], m[2]);
    if (!file) return send(res, 302, '', { Location: '/icon.svg' });   // no picture: show our logo instead
    return send(res, 200, fs.readFileSync(file), { 'Content-Type': 'image/jpeg', 'Cache-Control': 'max-age=86400' });
  }

  // Title suggestions for the search box: /api/suggest?q=run
  if (req.method === 'GET' && p === '/api/suggest') {
    try { return json(res, { titles: await fp.suggest(String(url.searchParams.get('q') || '').slice(0, 100)) }); } catch { return json(res, { titles: [] }); }
  }

  // Progress for the bars on the page: /api/progress?ids=a,b,c
  if (req.method === 'GET' && p === '/api/progress') {
    const ids = String(url.searchParams.get('ids') || '').split(',').filter(isUuid).slice(0, 200);
    const out = {};
    for (const id of ids) {
      const g = games.get(id);
      out[id] = g ? { status: g.status, progress: g.progress || 0, error: g.error || '' } : { status: 'none' };
    }
    return json(res, out);
  }

  return html(res, views.errorPage({ csrf, title: 'Not found', message: 'There\u2019s no page at this address.' }), 404);
}

// ---------- Game servers (lib/servers.js) ----------
// Everyone sees them; administrators set them up, start, stop and change them.
const SERVER_DONE = { started: 'Starting it. Players can join in a minute or two.', stopped: 'Stopped.', restarted: 'Restarting it.', saved: 'Saved.', removed: 'The server was removed.', added: 'Setting it up: the first start takes a few minutes.' };
async function gameServers(req, res, url, p, who, csrf, form) {
  const T = servers.TEMPLATES;
  const host = config.SERVER_ADDRESS || requestHost(req);
  const msg = SERVER_DONE[url.searchParams.get('done')] || '';
  const err = url.searchParams.get('error') ? String(url.searchParams.get('error')).slice(0, 300) : '';
  const back = (to, done, error) => redirect(res, `${to}?${error ? `error=${encodeURIComponent(error)}` : `done=${done}`}`);
  if (req.method === 'GET' && p === '/servers') {
    const items = await Promise.all(servers.list().map(async (s) => ({ s, st: await servers.status(s) })));
    return html(res, views.serversPage({ csrf, admin: who.admin, items, T, host, docker: await servers.available(), flashMsg: err || msg, flashKind: err ? 'error' : 'ok' }));
  }
  if (!who.admin && req.method !== 'GET') return html(res, views.errorPage({ csrf, title: 'Administrator only', message: 'Only an administrator can set up, start or stop game servers.' }), 403);
  if (p === '/servers/new') {
    if (!who.admin) return redirect(res, '/servers');
    const kind = Object.prototype.hasOwnProperty.call(T, url.searchParams.get('kind') || form.kind) ? (url.searchParams.get('kind') || form.kind) : '';
    if (!kind) return redirect(res, '/servers');
    const t = T[kind];
    if (req.method === 'GET') return html(res, views.newServerPage({ csrf, kind, t, port: servers.freePort(kind) }));
    const again = (error) => html(res, views.newServerPage({ csrf, kind, t, port: servers.freePort(kind), error, form }), 400);
    const name = String(form.name || '').trim().slice(0, 40);
    if (!name) return again('Give it a name.');
    if (t.eula && form.eula !== '1') return again(`Tick the box to accept the ${t.eula.name}: the server won't run without it.`);
    const memory = Math.round(Number(form.memory));
    if (!Number.isFinite(memory) || memory < 512 || memory > 16384) return again('Memory: from 512 to 16384 MB.');
    const port = Math.round(Number(form.port));
    if (!Number.isFinite(port) || port < 1024 || port + t.ports.length > 65000) return again('Port: from 1024 to 65000.');
    if ([config.WEB_PORT, config.CONTENT_PORT].includes(port)) return again(`Port ${port} is Arcade's own.`);
    const used = servers.portsInUse();
    if (t.ports.some((x, i) => used.has(`${port + i}/${x.proto}`))) return again(`Another game server here uses port ${port}.`);
    const o = servers.cleanOptions(kind, form);
    if (o.error) return again(o.error);
    if (!(await servers.available()).ok) return again('Arcade can’t reach Docker, which game servers need.');
    const s = servers.add({ template: kind, name, memory, port, options: o.options });
    console.log(`${who.displayName || who.username} set up the game server ${name} (${t.name})`);
    return back(`/servers/${s.id}`, 'added');
  }
  const m = /^\/servers\/([0-9a-f]{8})(?:\/(start|stop|restart|retry|settings|remove))?$/.exec(p);
  const s = m && servers.get(m[1]);
  if (!s || !T[s.template]) return html(res, views.errorPage({ csrf, title: 'Not found', message: 'There’s no game server here.' }), 404);
  const t = T[s.template];
  const b = `/servers/${s.id}`;
  if (req.method === 'GET' && !m[2]) {
    const [st, logs] = await Promise.all([servers.status(s), servers.logs(s)]);
    return html(res, views.serverPage({ csrf, admin: who.admin, s, t, st, host, logs, size: servers.worldSize(s), flashMsg: err || msg, flashKind: err ? 'error' : 'ok' }));
  }
  if (req.method !== 'POST') return redirect(res, b);
  try {
    if (m[2] === 'start') { await servers.start(s); return back(b, 'started'); }
    if (m[2] === 'stop') { await servers.stop(s); return back(b, 'stopped'); }
    if (m[2] === 'restart') { await servers.restart(s); return back(b, 'restarted'); }
    if (m[2] === 'retry') { servers.remove(s).catch(() => {}); const again = servers.add({ template: s.template, name: s.name, memory: s.memory, port: s.port, options: s.options }); return back(`/servers/${again.id}`, 'added'); }
    if (m[2] === 'settings') {
      const name = String(form.name || '').trim().slice(0, 40) || s.name;
      const memory = Math.round(Number(form.memory));
      if (!Number.isFinite(memory) || memory < 512 || memory > 16384) return back(b, '', 'Memory: from 512 to 16384 MB.');
      // A secret left empty keeps the saved one.
      const f2 = { ...form };
      for (const o of t.options) if (o.secret && !String(f2[`opt_${o.key}`] || '').trim()) f2[`opt_${o.key}`] = s.options[o.key];
      const o = servers.cleanOptions(s.template, f2);
      if (o.error) return back(b, '', o.error);
      await servers.change(s, { name, memory, options: o.options });
      return back(b, 'saved');
    }
    if (m[2] === 'remove') { await servers.remove(s, { deleteWorld: form.world === '1' }); return back('/servers', 'removed'); }
  } catch (e) { return back(b, '', e.message); }
  return redirect(res, b);
}

// ---------- Games, Ruffle and the player (CONTENT_PORT) ----------

// File types for game files, by extension.
const TYPES = {
  html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css',
  json: 'application/json', xml: 'text/xml', txt: 'text/plain', swf: 'application/x-shockwave-flash', wasm: 'application/wasm',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', ico: 'image/x-icon', webp: 'image/webp', bmp: 'image/bmp',
  mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4', mp4: 'video/mp4', webm: 'video/webm', flv: 'video/x-flv',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', unity3d: 'application/vnd.unity', dcr: 'application/x-director',
};
const typeOf = (name) => TYPES[(String(name).split('.').pop() || '').toLowerCase()] || 'application/octet-stream';

// What a file without a known extension really is, from its first bytes.
// Many HTML5 games start from an address like ".../play" or ".../game.php";
// sent as "application/octet-stream", the browser would download the page
// (as a file called "play") instead of opening it. Returns a type or null.
function sniff(found) {
  return new Promise((resolve) => {
    let src;
    try { src = found.open(); } catch { resolve(null); return; }
    let done = false;
    const finish = (t) => { if (done) return; done = true; try { src.destroy(); } catch { /* already closed */ } resolve(t); };
    src.once('data', (chunk) => {
      const head = Buffer.from(chunk).subarray(0, 512);
      const magic = head.subarray(0, 3).toString('latin1');
      if (/^[CFZ]WS$/.test(magic)) return finish(TYPES.swf);                    // Flash
      if (head[0] === 0x89 && magic.slice(1) === 'PN') return finish(TYPES.png);
      if (magic === 'GIF') return finish(TYPES.gif);
      if (head[0] === 0xff && head[1] === 0xd8) return finish(TYPES.jpg);
      if (head.subarray(0, 4).toString('latin1') === '\0asm') return finish(TYPES.wasm);
      const text = head.toString('utf8').replace(/^\uFEFF/, '').trimStart().toLowerCase();
      if (/^<\?xml/.test(text)) return finish(/<html|<svg/.test(text) ? (/<svg/.test(text) ? TYPES.svg : TYPES.html) : TYPES.xml);
      if (/^<(!doctype html|html|head|body|script|meta|title|link|style|iframe|div|p[ >]|center|table|embed|object|frameset|!--)/.test(text)) return finish(TYPES.html);
      return finish(null);
    });
    src.once('error', () => finish(null));
    src.once('end', () => finish(null));
  });
}

// A whole file from a saved game, as one Buffer (for pages that get changed).
function readAll(found) {
  return new Promise((resolve, reject) => {
    const parts = [];
    const src = found.open();
    src.on('data', (c) => parts.push(Buffer.from(c)));
    src.on('end', () => resolve(Buffer.concat(parts)));
    src.on('error', reject);
  });
}

// A saved game's page, changed so the files it asks for come from the saved
// copy on this port instead of the game's old website (which the browser
// would otherwise try to reach, and which is often gone):
//   <base href="//site/dir/">        -> <base href="/c/<id>/site/dir/">
//   src="http://site/x", "//site/x"  -> "/c/<id>/site/x"  (sites in the saved copy)
//   src="/x" (from the site's root)  -> "/c/<id>/<site>/x"
// host and rest are where the page came from; known is the set of sites in
// the saved copy (null if unknown). The text is the page's bytes as latin1,
// so other encodings come through untouched.
const URL_ATTRS = /(\s(?:src|href|data|action|poster|background)\s*=\s*)(["'])([^"']*)\2/gi;
function rewriteHtml(text, id, host, rest, known) {
  let pageUrl;
  try { pageUrl = new URL(`http://${host}${rest}`); } catch { return text; }
  let siteHost = host;
  const mine = `/c/${id}/`;
  const local = (u) => `${mine}${u.hostname.toLowerCase()}${u.pathname}${u.search}${u.hash}`;
  text = text.replace(/<base\b[^>]*>/i, (tag) => tag.replace(/(\shref\s*=\s*)(["']?)([^"'\s>]*)\2/i, (all, pre, q, val) => {
    let u;
    try { u = new URL(val.trim(), pageUrl); } catch { return all; }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return all;
    siteHost = u.hostname.toLowerCase();
    return `${pre}${q || '"'}${local(u)}${q || '"'}`;
  }));
  return text.replace(URL_ATTRS, (all, pre, q, val) => {
    const v = val.trim();
    if (v.startsWith('//') || /^https?:\/\//i.test(v)) {
      let u;
      try { u = new URL(v, 'http://x'); } catch { return all; }
      if (!known || !known.has(u.hostname.toLowerCase())) return all;
      return `${pre}${q}${local(u)}${q}`;
    }
    if (v.startsWith('/') && !v.startsWith(mine)) return `${pre}${q}${mine}${siteHost}${v}${q}`;
    return all;
  });
}

// The game and site of the page that asked for a file (its Referer), when
// that page is one of our /c/<id>/<site>/... pages on this same port.
function refererGame(req) {
  let u;
  try { u = new URL(String(req.headers.referer || '')); } catch { return null; }
  if (u.host.toLowerCase() !== String(req.headers.host || '').toLowerCase()) return null;
  const m = /^\/c\/([0-9a-f-]{36})\/([a-z0-9.-]+(?::\d+)?)\//i.exec(u.pathname);
  return m && isUuid(m[1]) ? { id: m[1], host: m[2].toLowerCase() } : null;
}

// Keep only bytes start..end (inclusive) of a stream: for "Range" requests on
// files read out of a ZIP, which can't seek.
function slice(start, end) {
  let pos = 0;
  return new Transform({
    transform(chunk, _enc, done) {
      const from = Math.max(0, start - pos);
      const to = Math.min(chunk.length, end - pos + 1);
      pos += chunk.length;
      done(null, from < to ? chunk.subarray(from, to) : undefined);
    },
  });
}

// Where the games page's "Back to Arcade" goes: the app address it was opened
// from (?from=, set by the app), if that's on this same host; otherwise the
// app's usual port on this host. Never another site.
function backTo(req, url) {
  const host = requestHost(req);
  const pub = OUTSIDE.find((x) => x.contentHost === host.toLowerCase());   // opened at an outside games address
  try {
    const u = new URL(url.searchParams.get('from') || '');
    const h = u.hostname.toLowerCase();
    if ((u.protocol === 'http:' || u.protocol === 'https:') && (h === host.toLowerCase() || (pub && h === pub.app))
      && u.pathname === '/' && !u.search && !u.username) return u.origin;
  } catch { /* missing or not an address */ }
  return pub ? `https://${pub.app}` : `http://${host}:${config.WEB_PORT}`;
}

// The games page: a slim Arcade bar (back, title, Restart, Full screen) above
// the game, which fills the rest of the window.
//   Flash: Ruffle; public/player.js tells it where the game is and points its
//          requests at this server.
//   HTML5: the game's start page from the saved copy, in a frame from this
//          same port.
function playerHtml(meta, how, back) {
  const id = esc(meta.id);
  let stage = `<div id="player" data-id="${id}" data-launch="${esc(meta.launchUrl)}"></div>`;
  if (how === 'html') {
    const u = new URL(meta.launchUrl);
    stage = `<iframe id="game" src="/c/${id}/${esc(u.hostname)}${esc(u.pathname)}${esc(u.search)}" title="${esc(meta.title)}" allow="fullscreen; autoplay; gamepad"></iframe>`;
  }
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(meta.title)} - Arcade</title>
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<style>
html,body{margin:0;height:100%;background:#000;overflow:hidden}
body{display:flex;flex-direction:column;font:13px "Segoe UI",Tahoma,Arial,sans-serif}
#bar{flex:none;display:flex;align-items:center;gap:8px;height:34px;padding:0 10px;color:#fff;background:linear-gradient(#5a9be0,#2d6ab7);border-bottom:1px solid #1d4f91}
#bar .t{flex:1;min-width:0;font-weight:bold;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-shadow:0 1px 0 rgba(0,0,0,.3)}
#bar .b{font:inherit;color:#1d3f6e;text-decoration:none;padding:3px 10px;border:1px solid #9bb8dc;border-radius:3px;background:linear-gradient(#fff,#dfe9f5);cursor:pointer;white-space:nowrap}
#bar .b:hover{background:linear-gradient(#fff,#cfe0f5)}
#stage{flex:1;min-height:0;background:#000}
#player,#game{display:block;width:100%;height:100%;border:0}
#player p{color:#fff;padding:20px}
</style>
</head><body>
<header id="bar">
  <a class="b" href="${esc(back)}/game/${id}">&#9664; Back to Arcade</a>
  <span class="t">${esc(meta.title)}</span>
  <button class="b" type="button" data-restart>Restart</button>
  <button class="b" type="button" data-fullscreen>Full screen</button>
</header>
<main id="stage">${stage}</main>
<script src="/player.js"></script>
${how === 'flash' ? '<script src="/ruffle/ruffle.js"></script>\n' : ''}</body></html>`;
}
// A short message page on the games port, with the way back.
function messageHtml(text, back) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Arcade</title></head>
<body style="font:14px 'Segoe UI',Tahoma,sans-serif;padding:20px"><p>${esc(text)}</p><p><a href="${esc(back)}/">Back to Arcade</a></p></body></html>`;
}

// Send a response without the app's security headers: games must be allowed
// to be framed by the app's pages and to run WebAssembly (Ruffle) and old scripts.
function raw(res, status, body, headers = {}) {
  res.writeHead(status, headers);
  res.end(body);
}

async function contentRoutes(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return raw(res, 405, '', { Allow: 'GET, HEAD' });
  const p = url.pathname;

  // The games page and its script and icon.
  let m = /^\/play\/([0-9a-f-]{36})$/.exec(p);
  if (m) {
    const back = backTo(req, url);
    const page = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' };
    const g = games.get(m[1]);
    const how = g && fp.playable(g.meta);
    if (!g || g.status !== 'ready' || !how) return raw(res, 404, messageHtml('This game isn\u2019t saved on this server yet. Open it in Arcade and press Play.', back), page);
    if (how === 'flash' && !ruffle.version()) return raw(res, 503, messageHtml('Ruffle (the Flash player) is still being installed. Try again in a minute.', back), page);
    return raw(res, 200, playerHtml(g.meta, how, back), page);
  }
  if (p === '/icon.svg') return raw(res, 200, fs.readFileSync(path.join(PUBLIC, 'icon.svg')), { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'max-age=86400' });
  if (p === '/player.js' || p === '/watch.js') return raw(res, 200, fs.readFileSync(path.join(PUBLIC, p.slice(1))), { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });

  // Ruffle's files: /ruffle/<name>
  m = /^\/ruffle\/([A-Za-z0-9._-]+)$/.exec(p);
  if (m) {
    const file = ruffle.file(m[1]);
    if (!file) return raw(res, 404, '', {});
    return raw(res, 200, fs.readFileSync(file), { 'Content-Type': typeOf(file), 'Cache-Control': 'max-age=3600' });
  }

  // A game's files: /c/<id>/<original host>/<original path>
  m = /^\/c\/([0-9a-f-]{36})\/([^/]+)(\/.*)$/.exec(p);
  if (m && isUuid(m[1])) {
    const [, id, host, rest] = m;
    const found = await games.resolve(id, host.toLowerCase(), rest);
    if (!found) return raw(res, 404, 'Not found\n', { 'Content-Type': 'text/plain' });
    let type = typeOf(found.name);
    if (type === 'application/octet-stream' && found.size > 0) type = (await sniff(found)) || type;
    // Pages are sent whole, changed to load the game's files from here.
    if (type.startsWith('text/html') && found.size > 0 && found.size < 8 * 1024 * 1024) {
      const text = (await readAll(found)).toString('latin1');
      // watch.js (first thing in the page) tells the Arcade bar if the game's scripts fail.
      // Added after rewriteHtml, which would otherwise move its address into the game's files.
      const rewritten = rewriteHtml(text, id, host.toLowerCase(), rest + url.search, games.hosts(id));
      const tag = '<script src="/watch.js"></script>';
      const body = Buffer.from(/<head\b[^>]*>/i.test(rewritten) ? rewritten.replace(/<head\b[^>]*>/i, (h) => h + tag) : tag + rewritten, 'latin1');
      return raw(res, 200, req.method === 'HEAD' ? '' : body, { 'Content-Type': type, 'Content-Length': String(body.length), 'Cache-Control': 'no-cache', 'Access-Control-Allow-Origin': '*' });
    }
    const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'max-age=3600', 'Access-Control-Allow-Origin': '*' };
    let start = 0;
    let end = found.size - 1;
    let status = 200;
    const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (r && (r[1] || r[2]) && found.size > 0) {
      if (r[1]) { start = Number(r[1]); if (r[2]) end = Math.min(Number(r[2]), end); } else start = Math.max(0, found.size - Number(r[2]));
      if (start > end) return raw(res, 416, '', { 'Content-Range': `bytes */${found.size}` });
      status = 206;
      headers['Content-Range'] = `bytes ${start}-${end}/${found.size}`;
    }
    headers['Content-Length'] = String(Math.max(0, end - start + 1));
    res.writeHead(status, headers);
    if (req.method === 'HEAD') return res.end();
    const src = found.open();
    src.on('error', () => res.destroy());
    (status === 206 ? src.pipe(slice(start, end)) : src).pipe(res);
    return undefined;
  }

  // A file a game's script asked for from its site's root ("/data/level1.json"),
  // which lands outside the game's folder here: the page that asked says which
  // game and site it belongs to.
  const ref = refererGame(req);
  if (ref && p !== '/') {
    const found = await games.resolve(ref.id, ref.host, p);
    if (found) return raw(res, 302, '', { Location: `/c/${ref.id}/${ref.host}${p}${url.search}`, 'Cache-Control': 'no-store' });
  }
  return raw(res, 404, 'Not found\n', { 'Content-Type': 'text/plain' });
}

// ---------- Start ----------

// Wrap a route handler: refuse outsiders, catch errors.
function serve(handler) {
  return async (req, res) => {
    if (!config.ALLOW_PUBLIC && !util.isPrivate(util.clientIp(req))) {
      return send(res, 403, `${config.APP_NAME} only answers devices on your home network or VPN.\n`, { 'Content-Type': 'text/plain' });
    }
    try {
      await handler(req, res, new URL(req.url, 'http://localhost'));
    } catch (e) {
      console.error(new Date().toISOString(), req.method, req.url, e);
      if (!res.headersSent) send(res, e.status || 500, 'Something went wrong. Try again.\n', { 'Content-Type': 'text/plain' });
      else res.destroy();
    }
  };
}

games.startup();
servers.resume();        // finish setting up game servers cut short by a restart
classics.shelves();      // find the "Popular classics" (in the background) if due
// Install Ruffle on first start (in the background; the pages work meanwhile).
if (!ruffle.version()) ruffle.install().catch((e) => { ruffleState.error = `Couldn't install Ruffle: ${e.message}`; console.error(ruffleState.error); });
process.on('SIGTERM', () => { store.save(); process.exit(0); });

http.createServer(serve(appRoutes)).listen(config.WEB_PORT, () => console.log(`${config.APP_NAME}: pages on port ${config.WEB_PORT}`));
http.createServer(serve(contentRoutes)).listen(config.CONTENT_PORT, () => console.log(`${config.APP_NAME}: games on port ${config.CONTENT_PORT}`));
