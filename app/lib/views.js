'use strict';
// ============================================================================
// views.js — the HTML for every page, built as template strings.
// Everything that came from the catalogue or a person goes through esc() so
// it can't inject HTML. Styling: public/classic.css (the shared "Classic
// Live" theme) and public/style.css (the arcade's own parts).
// ============================================================================
const { esc, fmtSize } = require('./util');
const icons = require('./icons');
const config = require('./config');
const fp = require('./flashpoint');

const BRAND = config.APP_NAME;            // "Arcade" (Rosings is only the codename)
const LOGO = icons.logo('arcade');        // the glossy orange joystick orb

// The platforms offered in the search box. "playable" (the default) = Flash and
// HTML5, the ones that play in a browser here; "all" = every platform.
const PLATFORMS = ['Flash', 'HTML5', 'Shockwave', 'Unity', 'Java', 'Silverlight', '3D Groove GX', 'ActiveX', 'VRML'];
const PLATFORM_CHOICES = { playable: 'Plays here (Flash & HTML5)', all: 'All platforms', ...Object.fromEntries(PLATFORMS.map((p) => [p, p])) };
// The orders offered in the search box.
const SORTS = { '': 'Best match', title: 'Title A\u2013Z', dateAdded: 'Newest in Flashpoint', releaseDate: 'Release date', developer: 'Developer' };
// Games or animations.
const TYPES = { '': 'Games & animations', games: 'Games only', animations: 'Animations only' };
const GENRES = fp.GENRES;

// Logo + name; a two-word name shows its second word smaller.
function brandHtml() {
  const [first, ...rest] = BRAND.split(' ');
  return `${LOGO}<span>${esc(first)}${rest.length ? ` <small>${esc(rest.join(' '))}</small>` : ''}</span>`;
}

// A whole HTML document.
function page(title, body) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} - ${esc(BRAND)}</title>
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/classic.css">
<link rel="stylesheet" href="/style.css">
</head>
<body>
${body}
<script src="/dialog.js"></script>
<script src="/app.js"></script>
</body>
</html>`;
}

// A coloured notice (kind: info, ok, warn, error); nothing without a message.
function flash(msg, kind = 'info') {
  if (!msg) return '';
  return `<div class="cl-note ${kind === 'info' ? '' : esc(kind)}" role="status">${esc(msg)}</div>`;
}
// "Dec 17, 2026"
function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? esc(iso) : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}
// A form with one button that posts to `action` (with the CSRF token).
function postButton(action, csrf, label, { cls = 'cl-btn', confirm = '', icon = '' } = {}) {
  return `<form method="post" action="${esc(action)}" class="ra-inline"${confirm ? ` data-confirm="${esc(confirm)}"` : ''}>
    <input type="hidden" name="csrf" value="${esc(csrf)}"><button class="${cls}" type="submit">${icon ? icons.svg(icon) + ' ' : ''}${esc(label)}</button></form>`;
}

// ---------- The main layout ----------

// Header, toolbar with the search box, navigation pane and content.
function shell(title, active, inner, csrf, { search = {} } = {}) {
  const item = (href, id, label, icon, count) => `<a class="cl-item${active === id ? ' active' : ''}" href="${href}">${icons.svg(icon)}<span class="cl-name">${label}</span>${count ? `<span class="cl-count">${count}</span>` : ''}</a>`;
  const saved = Object.keys(require('./store').load().games).length;
  const opt = (v, label, cur) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(label)}</option>`;
  return page(title, `
<div class="cl-app" data-csrf="${esc(csrf)}">
  <header class="cl-header">
    <a class="cl-brand" href="/">${brandHtml()}</a>
    <div class="cl-header-links"><!--signin--><a href="/about">Help</a></div>
  </header>
  <div class="cl-toolbar">
    <form class="ra-search" method="get" action="/browse" role="search">
      <input class="cl-input" type="search" name="q" value="${esc(search.q || '')}" placeholder="Search 200,000 games and animations" aria-label="Search" list="ra-suggest" autocomplete="off" data-suggest>
      <datalist id="ra-suggest"></datalist>
      <select class="cl-input" name="platform" aria-label="Platform">${Object.entries(PLATFORM_CHOICES).map(([v, l]) => opt(v, l, search.platform || 'playable')).join('')}</select>
      <select class="cl-input" name="genre" aria-label="Genre">${opt('', 'Any genre', search.genre || '')}${GENRES.map((g) => opt(g, g, search.genre || '')).join('')}</select>
      <select class="cl-input" name="type" aria-label="Type">${Object.entries(TYPES).map(([v, l]) => opt(v, l, search.type || '')).join('')}</select>
      <select class="cl-input" name="sort" aria-label="Order">${Object.entries(SORTS).map(([v, l]) => opt(v, l, search.sort || '')).join('')}</select>
      <button class="cl-tool cl-strong" type="submit">${icons.svg('search')}<span class="cl-label">Search</span></button>
    </form>
    <span class="cl-spacer"></span>
    <a class="cl-tool" href="/random">${icons.svg('star')}<span class="cl-label">Surprise me</span></a>
  </div>
  <div class="cl-body">
    <nav class="cl-nav">
      <div class="cl-nav-head">Arcade</div>
      <div class="cl-navlist">
        ${item('/', 'home', 'Home', 'game')}
        ${item('/library', 'library', 'My games', 'folder', saved)}
        ${item('/browse?platform=Flash&sort=dateAdded', 'flash', 'Newest Flash games', 'play')}
        ${item('/browse?platform=HTML5&sort=dateAdded', 'html5', 'Newest HTML5 games', 'play')}
        ${item('/random', 'random', 'Surprise me', 'star')}
        ${item('/classics', 'classics', 'Popular classics', 'star')}
      </div>
      <div class="cl-nav-head">Play together</div>
      <div class="cl-navlist">
        ${item('/servers', 'servers', 'Game servers', 'server')}
      </div>
      <div class="cl-nav-head">Options</div>
      <div class="cl-navlist">
        ${item('/settings', 'settings', 'Settings', 'settings')}
        ${item('/about', 'about', 'What can I play?', 'computer')}
      </div>
    </nav>
    <main class="cl-main">${inner}</main>
  </div>
  <footer class="cl-footer"><span>${esc(BRAND)}</span> &middot; <span>Games from <a href="https://flashpointarchive.org/" rel="noopener noreferrer" target="_blank">Flashpoint Archive</a></span> &middot; <span>Flash by <a href="https://ruffle.rs/" rel="noopener noreferrer" target="_blank">Ruffle</a></span></footer>
</div>`);
}

// ---------- Small pieces ----------

// A game's logo picture, through our own cache (/img/logo/<id>).
const thumb = (id, cls = 'ra-thumb') => `<span class="${cls}"><img src="/img/logo/${esc(id)}" alt="" loading="lazy"></span>`;

// Whether a game plays here, as a pill.
function playPill(meta) {
  const how = fp.playable(meta);
  if (how === 'flash') return '<span class="cl-pill ok" title="Plays here with Ruffle">Plays here</span>';
  if (how === 'html') return '<span class="cl-pill ok" title="Plays directly in the browser">Plays here</span>';
  return `<span class="cl-pill wait" title="${esc(meta.platform)} needs the Flashpoint launcher on a PC">Download only</span>`;
}

// The state of a saved game: a progress bar while downloading, a pill otherwise.
function savedState(g) {
  if (!g) return '';
  if (g.status === 'downloading') {
    return `<div class="ra-busy" data-state="downloading" data-progress-for="${esc(g.id)}"><div class="cl-progress blue"><i style="width:${Number(g.progress) || 0}%"></i></div>
      <span class="cl-small cl-muted" data-progress-text>Downloading ${Number(g.progress) || 0}%</span></div>`;
  }
  const pill = { ready: ['ok', 'Saved'], queued: ['wait', 'Waiting to download'], error: ['bad', 'Problem'] }[g.status] || ['wait', g.status];
  return `<span class="cl-pill ${pill[0]}" data-state="${esc(g.status)}" data-progress-for="${esc(g.id)}">${pill[1]}</span>`;
}

// The buttons for a game in a list.
function gameActions(meta, g, csrf) {
  const how = fp.playable(meta);
  const out = [];
  if (how) out.push(postButton(`/game/${meta.id}/play`, csrf, 'Play', { cls: 'cl-btn cl-btn-primary cl-btn-small' }));
  if (!g) out.push(postButton(`/game/${meta.id}/save`, csrf, 'Save', { cls: 'cl-btn cl-btn-small' }));
  return out.join(' ');
}

// One row of a results list.
function gameRow(meta, g, csrf) {
  const year = (meta.releaseDate || '').slice(0, 4);
  const by = [meta.developer, year, meta.platform].filter(Boolean).map(esc).join(' &middot; ');
  return `<tr data-status="${esc(g ? g.status : '')}">
    <td class="ra-thumb-cell"><a href="/game/${esc(meta.id)}" tabindex="-1">${thumb(meta.id)}</a></td>
    <td><a href="/game/${esc(meta.id)}"><b>${esc(meta.title)}</b></a>
      ${meta.library === 'theatre' ? ' <span class="cl-pill wait">Animation</span>' : ''}
      ${by ? `<div class="cl-small cl-muted">${by}</div>` : ''}
      ${meta.tags.length ? `<div class="cl-small ra-tags">${meta.tags.slice(0, 4).map(esc).join(', ')}</div>` : ''}</td>
    <td class="nowrap ra-col-platform">${esc(meta.platform)}</td>
    <td class="nowrap">${g ? savedState(g) : playPill(meta)}</td>
    <td class="actions">${gameActions(meta, g, csrf)}</td>
  </tr>`;
}
// A results table.
function gameTable(list, games, csrf) {
  return `<table class="cl-table ra-games">
    <thead><tr><th></th><th>Title</th><th class="ra-col-platform">Platform</th><th>Status</th><th></th></tr></thead>
    <tbody>${list.map((m) => gameRow(m, games[m.id] ? { id: m.id, ...games[m.id] } : null, csrf)).join('')}</tbody>
  </table>`;
}

// "Previous · Page 2 of 40 · Next" links that keep the search.
function pager(search, page, pages) {
  if (pages <= 1) return '';
  const link = (n, label) => {
    const p = new URLSearchParams({ ...search, page: String(n) });
    return `<a class="cl-btn cl-btn-small" href="/browse?${esc(p.toString())}">${label}</a>`;
  };
  return `<div class="ra-pager">${page > 1 ? link(page - 1, '&lsaquo; Previous') : ''}
    <span class="cl-muted">Page ${page.toLocaleString('en-US')} of ${pages.toLocaleString('en-US')}</span>
    ${page < pages ? link(page + 1, 'Next &rsaquo;') : ''}</div>`;
}

// ---------- Pages ----------

// Home: recently played saved games, then the newest additions to Flashpoint.
// A row of game tiles (the Home page's shelves).
function shelfTiles(list, games) {
  return `<div class="ra-tiles">${list.map((m) => {
    const g = games[m.id];
    return `<a class="ra-tile" href="/game/${esc(m.id)}">${thumb(m.id, 'ra-tile-img')}<span class="ra-tile-name">${esc(m.title)}</span>
      <span class="cl-small cl-muted">${g && g.status === 'ready' ? 'Saved' : esc(m.platform || '')}</span></a>`;
  }).join('')}</div>`;
}
// The "Popular classics" shelves (Home shows the first two; /classics shows all).
function classicsHtml(shelves, games, { limit = 0, finding = false } = {}) {
  const names = Object.keys(shelves).filter((k) => (shelves[k] || []).length);
  if (!names.length) return `<div class="cl-box-body"><p class="cl-muted">${finding ? 'Finding the classics in the Flashpoint catalogue&hellip; they’ll be here in a minute.' : 'The classics will appear once the Flashpoint catalogue answers.'}</p></div>`;
  return (limit ? names.slice(0, limit) : names).map((k) => `<div class="cl-box-body"><h3 class="ra-shelf">${esc(k)}</h3>${shelfTiles(shelves[k], games)}</div>`).join('');
}
function classicsPage({ csrf, shelves, games, finding }) {
  return shell('Popular classics', 'classics', `
<div class="cl-box">
  <div class="cl-box-title">Popular classics</div>
  <div class="cl-box-body cl-small cl-muted">Well-known web games that play right here. Press one to see it, then Play.</div>
  ${classicsHtml(shelves, games, { finding })}
</div>`, csrf);
}

function homePage({ csrf, recent, newest, games, error, flashMsg, flashKind, shelves = {}, finding = false }) {
  const tiles = recent.map((g) => `
    <a class="ra-tile" href="/game/${esc(g.id)}">${thumb(g.id, 'ra-tile-img')}<span class="ra-tile-name">${esc(g.meta.title)}</span>
      <span class="cl-small cl-muted">${g.lastPlayed ? 'Played ' + fmtDate(g.lastPlayed) : 'Saved ' + fmtDate(g.savedAt)}</span></a>`).join('');
  return shell('Home', 'home', `
${flash(flashMsg, flashKind)}
<div class="cl-box">
  <div class="cl-box-title">${recent.length ? 'Jump back in' : 'Welcome'}</div>
  <div class="cl-box-body">${recent.length ? `<div class="ra-tiles">${tiles}</div>`
    : `<p>Search the Flashpoint Archive&rsquo;s collection of web games and animations above. <b>Save</b> a game to keep a copy on this server, or press <b>Play</b> to save it and start it straight away. Flash and HTML5 games play right here in your browser.</p>`}</div>
</div>
<div class="cl-box">
  <div class="cl-box-title">Popular classics <a class="cl-small" href="/classics">See them all &rsaquo;</a></div>
  ${classicsHtml(shelves, games, { limit: 2, finding })}
</div>
<div class="cl-box">
  <div class="cl-box-title">Newest Flash and HTML5 additions to Flashpoint</div>
  ${error ? `<div class="cl-box-body">${flash(error, 'error')}</div>` : gameTable(newest, games, csrf)}
</div>`, csrf);
}

// Search results.
function browsePage({ csrf, search, result, games, error, title }) {
  // The search, as link parameters for the page links (empty ones left out).
  const s = { q: search.q || '', platform: search.platform && search.platform !== 'playable' ? search.platform : '', genre: search.genre || '', type: search.type || '', sort: search.sort || '' };
  for (const k of Object.keys(s)) if (!s[k]) delete s[k];
  const heading = title || (search.q ? `Results for \u201c${search.q}\u201d` : search.genre ? `${search.genre} games` : 'All games');
  const count = result ? (search.q ? `${result.total.toLocaleString('en-US')} best matches` : `${result.total.toLocaleString('en-US')} found`) : '';
  return shell(heading, search.active || 'browse', `
${error ? flash(error, 'error') : ''}
<div class="cl-box">
  <div class="cl-box-title">${esc(heading)}${count ? ` <span class="cl-muted">&middot; ${count}</span>` : ''}</div>
  ${result && result.capped ? '<div class="cl-box-body cl-small cl-muted">Lots of games match. The best matches are shown first; add another word, or pick a genre, to narrow it down.</div>' : ''}
  ${result && result.games.length ? gameTable(result.games, games, csrf)
    : `<div class="cl-box-body"><p>${error ? 'Try again in a moment.' : `Nothing matched. Check the spelling, try fewer words${search.platform !== 'all' ? ', or choose <b>All platforms</b>' : ''}.`}</p></div>`}
</div>
${result && !search.random ? pager(s, result.page, result.pages) : ''}
${search.random ? '<p><a class="cl-btn" href="/random">Show me some more</a></p>' : ''}`, csrf, { search });
}

// One game's page.
function gamePage({ csrf, meta, g, flashMsg, flashKind }) {
  const how = fp.playable(meta);
  const row = (k, v) => (v ? `<tr><th>${k}</th><td>${v}</td></tr>` : '');
  const tags = meta.tags.map(esc).join(', ');
  let actions = '';
  if (how) actions += postButton(`/game/${meta.id}/play`, csrf, g && g.status === 'ready' ? 'Play' : 'Save and play', { cls: 'cl-btn cl-btn-primary', icon: 'play' });
  if (!g) actions += ' ' + postButton(`/game/${meta.id}/save`, csrf, 'Save to my games', { icon: 'download' });
  if (g && g.status === 'error') actions += ' ' + postButton(`/game/${meta.id}/retry`, csrf, 'Try again', { icon: 'refresh' });
  if (g) actions += ' ' + postButton(`/game/${meta.id}/remove`, csrf, g.status === 'downloading' || g.status === 'queued' ? 'Cancel download' : 'Remove from my games', { cls: 'cl-btn cl-btn-danger', confirm: `Remove ${meta.title} and its files from this server?`, icon: 'delete' });
  return shell(meta.title, 'browse', `
${flash(flashMsg, flashKind)}
${g && g.status === 'error' ? flash(g.error, 'error') : ''}
${g && g.status === 'ready' && g.note ? flash(g.note, 'warn') + postButton(`/game/${meta.id}/retry`, csrf, 'Download again', { icon: 'refresh' }) : ''}
${!how ? flash(`${meta.platform || 'This platform'} can't run in today's web browsers. You can still save this game here, and play it on a PC with the Flashpoint launcher.`, 'warn') : ''}
<div class="ra-game">
  <div class="cl-box ra-game-main">
    <div class="cl-box-title">${esc(meta.title)}</div>
    <div class="cl-box-body">
      <div class="ra-game-pics">
        <img class="ra-logo" src="/img/logo/${esc(meta.id)}" alt="Logo">
        <img class="ra-shot" src="/img/shot/${esc(meta.id)}" alt="Screenshot">
      </div>
      ${meta.description ? `<p class="ra-desc">${esc(meta.description).replace(/\n/g, '<br>')}</p>` : ''}
      <div class="ra-actions">${actions}</div>
      ${g ? `<p class="cl-small cl-muted">${savedState(g)} ${g.size ? fmtSize(g.size) + ' on this server' : meta.zip ? fmtSize(meta.zip.size) : ''}${g.plays ? ` &middot; played ${g.plays} time${g.plays === 1 ? '' : 's'}` : ''}</p>` : meta.zip ? `<p class="cl-small cl-muted">Download size ${fmtSize(meta.zip.size)}</p>` : ''}
    </div>
  </div>
  <div class="cl-box ra-game-facts">
    <div class="cl-box-title">Details</div>
    <table class="cl-table ra-facts">
      ${row('Alternate titles', esc(meta.alternateTitles))}
      ${row('Series', esc(meta.series))}
      ${row('Developer', esc(meta.developer))}
      ${row('Publisher', esc(meta.publisher))}
      ${row('Released', esc(meta.releaseDate))}
      ${row('Platform', esc(meta.platform) + ' ' + playPill(meta))}
      ${row('Type', meta.library === 'theatre' ? 'Animation' : 'Game')}
      ${row('Play mode', esc(meta.playMode))}
      ${row('Status', esc(meta.status))}
      ${row('Language', esc(meta.language))}
      ${row('Tags', tags)}
      ${row('Notes', esc(meta.notes))}
      ${row('Original address', `<span class="cl-code">${esc(meta.source)}</span>`)}
      ${row('Added to Flashpoint', fmtDate(meta.dateAdded))}
      ${row('Flashpoint', `<a href="${esc(config.FP_VIEW + meta.id)}" target="_blank" rel="noopener noreferrer">View on flashpointarchive.org</a>`)}
    </table>
  </div>
</div>`, csrf);
}

// The player page. While the game is still downloading it shows progress and
// app.js reloads the page when it's ready.
// The moment before a game opens: public/app.js moves on to `url` (the game's
// page on the games port) straight away; the button is there in case it doesn't.
function startPage({ csrf, meta, url }) {
  return shell('Playing ' + meta.title, 'browse', `
<div class="cl-box">
  <div class="cl-box-title">${esc(meta.title)}</div>
  <div class="cl-box-body">
    <p>Starting <b>${esc(meta.title)}</b>&hellip;</p>
    <p><a class="cl-btn cl-btn-primary" href="${esc(url)}" data-go>${icons.svg('play')} Start the game</a>
      <a class="cl-btn" href="/game/${esc(meta.id)}">Details</a></p>
  </div>
</div>`, csrf);
}

// Shown while a game is being fetched (or if fetching failed). Once it's
// ready, /play/<id> sends the browser to the game's own page on the games port.
function playPage({ csrf, meta, g }) {
  return shell('Playing ' + meta.title, 'browse', `
<div class="cl-box ra-player-box">
  <div class="cl-box-title ra-player-title">
    <span>${esc(meta.title)}</span>
    <span class="ra-player-tools">
      <a class="cl-btn cl-btn-small" href="/game/${esc(meta.id)}">Details</a>
    </span>
  </div>
  ${g && g.status === 'error'
      ? `<div class="cl-box-body">${flash(g.error, 'error')}${postButton(`/game/${meta.id}/retry`, csrf, 'Try again', { icon: 'refresh' })}</div>`
      : `<div class="cl-box-body ra-wait" data-wait-for="${esc(meta.id)}">
          <p>Getting <b>${esc(meta.title)}</b> from Flashpoint${meta.zip ? ` (${fmtSize(meta.zip.size)})` : ''}. It will start by itself when it&rsquo;s ready.</p>
          ${savedState(g || { id: meta.id, status: 'queued' })}
        </div>`}
</div>
<p class="cl-small cl-muted">${fp.playable(meta) === 'flash' ? 'Flash games run in Ruffle, an open-source Flash Player. If a game misbehaves, try Restart; some newer Flash games aren\u2019t supported by Ruffle yet.' : 'This game runs directly in your browser.'}</p>`, csrf);
}

// My games.
function libraryPage({ csrf, list, usage, q, flashMsg, flashKind }) {
  const rows = list.map((g) => {
    const m = g.meta;
    return `<tr data-status="${esc(g.status)}">
      <td class="ra-thumb-cell"><a href="/game/${esc(g.id)}" tabindex="-1">${thumb(g.id)}</a></td>
      <td><a href="/game/${esc(g.id)}"><b>${esc(m.title)}</b></a>
        <div class="cl-small cl-muted">${[m.developer, m.platform].filter(Boolean).map(esc).join(' &middot; ')}</div>
        ${g.status === 'error' ? `<div class="cl-small ra-error">${esc(g.error)}</div>` : ''}</td>
      <td class="num">${g.size ? fmtSize(g.size) : m.zip ? fmtSize(m.zip.size) : ''}</td>
      <td class="nowrap">${g.lastPlayed ? fmtDate(g.lastPlayed) : '<span class="cl-muted">Never</span>'}</td>
      <td class="nowrap">${savedState(g)}</td>
      <td class="actions">
        ${fp.playable(m) && g.status === 'ready' ? `<a class="cl-btn cl-btn-primary cl-btn-small" href="/play/${esc(g.id)}">Play</a>` : ''}
        ${g.status === 'error' ? postButton(`/game/${g.id}/retry`, csrf, 'Try again', { cls: 'cl-btn cl-btn-small' }) : ''}
        ${postButton(`/game/${g.id}/remove`, csrf, 'Remove', { cls: 'cl-btn cl-btn-small cl-btn-danger', confirm: `Remove ${m.title} and its files from this server?` })}
      </td>
    </tr>`;
  }).join('');
  return shell('My games', 'library', `
${flash(flashMsg, flashKind)}
<div class="cl-box">
  <div class="cl-box-title">My games <span class="cl-muted">&middot; ${usage.count} saved, ${fmtSize(usage.used)} used${Number.isFinite(usage.free) ? `, ${fmtSize(usage.free)} free` : ''}</span></div>
  <div class="cl-box-body ra-filter">
    <form method="get" action="/library"><input class="cl-input" type="search" name="q" value="${esc(q)}" placeholder="Find in my games"> <button class="cl-btn cl-btn-small" type="submit">Find</button></form>
  </div>
  ${list.length ? `<table class="cl-table ra-games">
    <thead><tr><th></th><th>Title</th><th class="num">Size</th><th>Last played</th><th>Status</th><th></th></tr></thead>
    <tbody>${rows}</tbody></table>`
    : `<div class="cl-box-body"><p>${q ? 'None of your games match.' : 'You haven&rsquo;t saved any games yet. Search for one above and press <b>Save</b> or <b>Play</b>.'}</p></div>`}
</div>`, csrf);
}

// Settings.
function settingsPage({ csrf, settings, ruffle, usage, flashMsg, flashKind }) {
  const size = (n) => `<option value="${n}"${settings.pageSize === n ? ' selected' : ''}>${n}</option>`;
  return shell('Settings', 'settings', `
${flash(flashMsg, flashKind)}
<div class="cl-grid">
<div class="cl-box">
  <div class="cl-box-title">Searching</div>
  <div class="cl-box-body">
  <form method="post" action="/settings">
    <input type="hidden" name="csrf" value="${esc(csrf)}">
    <label class="cl-field"><span>Results per page:</span><select name="pageSize">${[20, 40, 60, 100].map(size).join('')}</select></label>
    <p class="cl-small cl-muted">Adults-only games are never shown or saved here.</p>
    <p><button class="cl-btn cl-btn-primary" type="submit">Save</button></p>
  </form>
  </div>
</div>
<div class="cl-box">
  <div class="cl-box-title">Flash player (Ruffle)</div>
  <div class="cl-box-body">
    <p>${ruffle.version ? `Ruffle <b>${esc(ruffle.version)}</b> is installed.` : 'Ruffle isn\u2019t installed yet. It downloads by itself on first start.'}
      ${ruffle.error ? `<br><span class="ra-error">${esc(ruffle.error)}</span>` : ''}</p>
    <p class="cl-small cl-muted">Ruffle improves often. Updating fetches the newest version from the npm registry.</p>
    ${postButton('/settings/ruffle', csrf, ruffle.version ? 'Update Ruffle' : 'Install Ruffle', { icon: 'download' })}
  </div>
</div>
<div class="cl-box cl-wide">
  <div class="cl-box-title">Storage</div>
  <div class="cl-box-body">
    <p>${usage.count} saved game${usage.count === 1 ? '' : 's'} use ${fmtSize(usage.used)}${Number.isFinite(usage.free) ? `; ${fmtSize(usage.free)} is free on this disk` : ''}.</p>
    <p class="cl-small cl-muted">Games are kept in <span class="cl-code">${esc(config.DATA_DIR)}/games</span> inside the app. Remove games from <a href="/library">My games</a> to free space.</p>
  </div>
</div>
</div>`, csrf);
}

// Help: what plays where, and where things come from.
function aboutPage({ csrf }) {
  return shell('What can I play?', 'about', `
<div class="cl-box">
  <div class="cl-box-title">What can I play here?</div>
  <div class="cl-box-body">
    <table class="cl-table">
      <thead><tr><th>Platform</th><th>In this browser?</th><th>How</th></tr></thead>
      <tbody>
        <tr><td>Flash</td><td><span class="cl-pill ok">Yes, most</span></td><td>Ruffle, an open-source Flash Player written in Rust. Older (ActionScript 1 and 2) games work best; many newer ones work too.</td></tr>
        <tr><td>HTML5</td><td><span class="cl-pill ok">Yes</span></td><td>Directly in the browser. A few games that load files from other websites may not work.</td></tr>
        <tr><td>Shockwave, Unity, Java, Silverlight and others</td><td><span class="cl-pill wait">No</span></td><td>Browsers dropped these plug-ins. Save the game here, then play it on a Windows PC with the free <a href="https://flashpointarchive.org/downloads" target="_blank" rel="noopener noreferrer">Flashpoint launcher</a>.</td></tr>
      </tbody>
    </table>
  </div>
</div>
<div class="cl-box">
  <div class="cl-box-title">How it works</div>
  <div class="cl-box-body">
    <ol class="cl-steps">
      <li>Searching asks the Flashpoint Archive&rsquo;s public catalogue.</li>
      <li><b>Save</b> downloads the game&rsquo;s files from Flashpoint to this server, once. After that it plays from here, even if Flashpoint is offline.</li>
      <li><b>Play</b> opens the game. Flash games run in Ruffle; the game thinks it&rsquo;s on its original website, and this server hands it the saved files.</li>
    </ol>
  </div>
</div>
<div class="cl-box">
  <div class="cl-box-title">Thanks</div>
  <div class="cl-box-body">
    <p>The games, pictures and descriptions come from <a href="https://flashpointarchive.org/" target="_blank" rel="noopener noreferrer">Flashpoint Archive</a>, a volunteer project preserving web games and animations. Please consider supporting them. Flash games are played with <a href="https://ruffle.rs/" target="_blank" rel="noopener noreferrer">Ruffle</a> (MIT / Apache-2.0). This Arcade app is an independent open-source project and isn&rsquo;t made by either.</p>
  </div>
</div>`, csrf);
}

// A simple error page (not found and the like).
function errorPage({ csrf, title, message }) {
  return shell(title, '', `${flash(message, 'error')}<p><a href="/">Back to the arcade</a></p>`, csrf);
}

// The sign-in page design, used by lib/signin.js for its forms.
function signinPage(title, inner) {
  return page(title, `
<div class="cl-signin-page">
  <div class="cl-signin-brand">${brandHtml()}</div>
  <div class="cl-signin-card">
    <h1>${esc(title)}</h1>
    <div class="cl-box-body">${inner}</div>
  </div>
  <div class="cl-signin-foot">Web games and animations from Flashpoint Archive &middot; ${esc(BRAND)}</div>
</div>`);
}

// ---------- Game servers ----------
const STATE_TEXT = { running: ['On', 'ok'], stopped: ['Off', ''], restarting: ['Keeps restarting', 'bad'], pulling: ['Getting ready (downloading)', 'busy'], error: ['Couldn’t be set up', 'bad'], missing: ['Off', ''], unknown: ['Unknown', 'bad'] };
const statePill = (st) => { const [t, k] = STATE_TEXT[st.state] || [st.state, '']; return `<span class="ra-state ${k}">${esc(t)}</span>`; };
function serverAddress(s, host, T) {
  const t = T[s.template];
  return `<span class="cl-code">${esc(host)}${s.port === t.ports[0].port && s.template === 'minecraft' ? '' : `:${esc(s.port)}`}</span>`;
}

function serversPage({ csrf, admin, items, T, host, docker, flashMsg, flashKind }) {
  const rows = items.map(({ s, st }) => `<tr>
    <td><a href="/servers/${esc(s.id)}"><b>${esc(s.name)}</b></a><div class="cl-small cl-muted">${esc(T[s.template] ? T[s.template].name : s.template)}</div></td>
    <td>${statePill(st)}</td>
    <td>${serverAddress(s, host, T)}</td>
    <td class="nowrap">${admin && st.state !== 'pulling' ? (st.state === 'running'
    ? postButton(`/servers/${s.id}/stop`, csrf, 'Stop', { cls: 'cl-btn cl-btn-small' })
    : postButton(`/servers/${s.id}/start`, csrf, 'Start', { cls: 'cl-btn cl-btn-small' })) : ''}</td>
  </tr>`).join('');
  const kinds = Object.entries(T).map(([k, t]) => `<li><b>${esc(t.name)}</b> &middot; <span class="cl-small cl-muted">${esc(t.about)}</span></li>`).join('');
  return shell('Game servers', 'servers', `${flash(flashMsg, flashKind)}
${docker.ok ? '' : flash(`Game servers need Docker: ${docker.error} Reinstall Arcade from its latest compose file, which shares Docker with it.`, 'error')}
<div class="cl-box">
  <div class="cl-box-title">Game servers at home</div>
  ${rows ? `<table class="cl-table"><thead><tr><th>Server</th><th>State</th><th>Address to join</th><th></th></tr></thead><tbody>${rows}</tbody></table>`
    : '<div class="cl-box-body"><p class="cl-muted">No game servers yet.</p></div>'}
  <div class="cl-box-body cl-small cl-muted">Anyone on your home network (or Tailscale) can join with the address shown. ${admin ? '' : 'Ask an administrator to set up or start a server.'}</div>
</div>
${admin ? `<div class="cl-box">
  <div class="cl-box-title">Set up a server</div>
  <div class="cl-box-body">
    <ul class="ra-kinds">${kinds}</ul>
    <form method="get" action="/servers/new" class="ra-row"><select class="cl-input" name="kind">${Object.entries(T).map(([k, t]) => `<option value="${esc(k)}">${esc(t.name)}</option>`).join('')}</select>
      <button class="cl-btn cl-btn-primary" type="submit">Next</button></form>
  </div>
</div>` : ''}`, csrf);
}

function optionFields(t, values = {}) {
  return t.options.map((o) => {
    const v = values[o.key] !== undefined ? values[o.key] : o.def;
    if (o.choices) return `<label class="cl-field"><span>${esc(o.label)}:</span><select class="cl-input" name="opt_${esc(o.key)}">${Object.entries(o.choices).map(([k, l]) => `<option value="${esc(k)}"${String(k) === String(v) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;
    if (o.type === 'number') return `<label class="cl-field"><span>${esc(o.label)}:</span><input class="cl-input ra-num" type="number" name="opt_${esc(o.key)}" value="${esc(v)}" min="${o.min}" max="${o.max}" required></label>`;
    return `<label class="cl-field"><span>${esc(o.label)}:</span><input class="cl-input" name="opt_${esc(o.key)}" value="${esc(o.secret ? '' : v)}"${o.max ? ` maxlength="${o.max}"` : ''}${o.min ? ` minlength="${o.min}" required` : ''} autocomplete="off" spellcheck="false"${o.secret && values[o.key] ? ' placeholder="Saved. Leave empty to keep it"' : ''}>${o.hint ? `<span class="cl-small cl-muted"> ${esc(o.hint)}</span>` : ''}</label>`;
  }).join('');
}

function newServerPage({ csrf, kind, t, port, error = '', form = {} }) {
  return shell('New game server', 'servers', `${flash(error, 'error')}
<form method="post" action="/servers/new" class="cl-box" autocomplete="off">
  <input type="hidden" name="csrf" value="${esc(csrf)}"><input type="hidden" name="kind" value="${esc(kind)}">
  <div class="cl-box-title">New ${esc(t.name)} server</div>
  <div class="cl-box-body">
    <p class="cl-small cl-muted">${esc(t.about)}</p>
    <label class="cl-field"><span>Name:</span><input class="cl-input" name="name" value="${esc(form.name || t.name.replace(/:.*$/, '') + ' at home')}" maxlength="40" required></label>
    ${optionFields(t, Object.fromEntries(Object.entries(form).filter(([k]) => k.startsWith('opt_')).map(([k, v]) => [k.slice(4), v])))}
    <label class="cl-field"><span>Memory (MB):</span><input class="cl-input ra-num" type="number" name="memory" value="${esc(form.memory || t.memory)}" min="512" max="16384" step="256" required></label>
    <label class="cl-field"><span>Port:</span><input class="cl-input ra-num" type="number" name="port" value="${esc(form.port || port)}" min="1024" max="65000" required> <span class="cl-small cl-muted">${t.ports.map((p) => `${p.proto.toUpperCase()}`).join(' + ')}; the usual one is ${t.ports[0].port}</span></label>
    ${t.eula ? `<label class="ra-check"><input type="checkbox" name="eula" value="1" required> I have read and accept the <a href="${esc(t.eula.url)}" target="_blank" rel="noopener noreferrer">${esc(t.eula.name)}</a> (the game's makers require this to run a server)</label>` : ''}
    <p class="cl-small cl-muted">The first start downloads the server (a few hundred MB) and makes the world, which takes a few minutes. The world is kept in its own folder on the server, and is backed up with Arcade's app data.</p>
    <p><button class="cl-btn cl-btn-primary" type="submit">Set it up and start it</button> <a class="cl-btn" href="/servers">Cancel</a></p>
  </div>
</form>`, csrf);
}

function serverPage({ csrf, admin, s, t, st, host, logs, size, flashMsg, flashKind }) {
  const b = `/servers/${esc(s.id)}`;
  return shell(s.name, 'servers', `${s.state === 'pulling' ? '<meta http-equiv="refresh" content="8">' : ''}${flash(flashMsg, flashKind)}
${s.state === 'error' ? flash(`Setting it up failed: ${s.error}`, 'error') : ''}
<div class="cl-box">
  <div class="cl-box-title">${esc(s.name)} ${statePill(st)}</div>
  <div class="cl-box-body">
    <table class="ra-facts"><tbody>
      <tr><th>Game</th><td>${esc(t.name)}</td></tr>
      <tr><th>Join at</th><td>${serverAddress(s, host, t ? { [s.template]: t } : {})} <span class="cl-small cl-muted">(${t.ports.map((p, i) => `${p.proto.toUpperCase()} ${s.port + i}`).join(', ')})</span></td></tr>
      <tr><th>Memory</th><td>${esc(s.memory)} MB</td></tr>
      <tr><th>World</th><td>${esc(fmtSize(size))} <span class="cl-small cl-muted">in its folder on the server</span></td></tr>
      ${s.state === 'pulling' ? '<tr><th>Getting ready</th><td>Downloading the server&hellip; this page refreshes by itself.</td></tr>' : ''}
    </tbody></table>
    ${admin && s.state !== 'pulling' ? `<div class="ra-row">${st.state === 'running'
    ? postButton(`${b}/stop`, csrf, 'Stop') + ' ' + postButton(`${b}/restart`, csrf, 'Restart')
    : postButton(`${b}/start`, csrf, 'Start', { cls: 'cl-btn cl-btn-primary' })}${s.state === 'error' ? ' ' + postButton(`${b}/retry`, csrf, 'Try again') : ''}</div>` : ''}
  </div>
</div>
<div class="cl-box">
  <div class="cl-box-title">What it says <span class="cl-small cl-muted">(the newest lines)</span></div>
  <div class="cl-box-body"><pre class="ra-log">${esc(logs || 'Nothing yet.')}</pre></div>
</div>
${admin && s.state !== 'pulling' ? `<form method="post" action="${b}/settings" class="cl-box" autocomplete="off">
  <input type="hidden" name="csrf" value="${esc(csrf)}">
  <div class="cl-box-title">Settings</div>
  <div class="cl-box-body">
    <label class="cl-field"><span>Name:</span><input class="cl-input" name="name" value="${esc(s.name)}" maxlength="40" required></label>
    ${optionFields(t, s.options)}
    <label class="cl-field"><span>Memory (MB):</span><input class="cl-input ra-num" type="number" name="memory" value="${esc(s.memory)}" min="512" max="16384" step="256" required></label>
    <p class="cl-small cl-muted">Saving restarts the server if it's on (players are disconnected for a minute). The world is kept.</p>
    <p><button class="cl-btn cl-btn-primary" type="submit">Save</button></p>
  </div>
</form>
<form method="post" action="${b}/remove" class="cl-box" data-confirm="Remove ${esc(s.name)}?">
  <input type="hidden" name="csrf" value="${esc(csrf)}">
  <div class="cl-box-title">Remove</div>
  <div class="cl-box-body">
    <label class="ra-check"><input type="checkbox" name="world" value="1"> Also delete its world (${esc(fmtSize(size))}) for good. This can't be undone.</label>
    <p class="cl-small cl-muted">Without the tick, the world stays in its folder on the server.</p>
    <p><button class="cl-btn cl-btn-danger" type="submit">Remove the server</button></p>
  </div>
</form>` : ''}`, csrf);
}

module.exports = { homePage, browsePage, gamePage, playPage, startPage, libraryPage, settingsPage, aboutPage, errorPage, signinPage, classicsPage, serversPage, newServerPage, serverPage, PLATFORMS, PLATFORM_CHOICES, SORTS, TYPES, GENRES };
