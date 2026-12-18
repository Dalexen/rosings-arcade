'use strict';
// ============================================================================
// flashpoint.js — talks to the Flashpoint Archive's public catalogue.
//
// The website's search API (https://flashpointarchive.org/api/search) takes:
//   query   the same search text as the website's search box; supports
//           filters such as  platform:Flash  tag:Puzzle  id:<uuid>
//   limit   results per page (the server allows up to 100)
//   page    page number, from 1
//   sort    title | series | developer | publisher | platform | releaseDate | dateAdded | dateModified
//   dir     asc | desc
//   nsfw    "true" to include entries tagged as adult/extreme
//   random  "true" for random picks
// and answers { total, pages, page, games: [...] }. Each game has a
// "gameData" list: the downloadable ZIP(s) with their date, size and SHA-256.
//
// Results are cached for a while so browsing doesn't hammer their server.
// ============================================================================
const config = require('./config');
const store = require('./store');

const cache = new Map();          // url → { at, data }
const TTL = 15 * 60 * 1000;       // keep search results for 15 minutes
const MAX = 300;                  // and at most this many

// GET a JSON document, with caching.
async function getJson(url, { fresh = false } = {}) {
  const hit = cache.get(url);
  if (!fresh && hit && Date.now() - hit.at < TTL) return hit.data;
  const res = await fetch(url, { headers: { 'User-Agent': config.USER_AGENT, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`The Flashpoint catalogue answered ${res.status}.`);
  const data = await res.json();
  if (!fresh) {
    cache.set(url, { at: Date.now(), data });
    if (cache.size > MAX) cache.delete(cache.keys().next().value); // forget the oldest
  }
  return data;
}

// Turn one catalogue record into the smaller shape this app uses.
function slim(g) {
  // A game can have several data packs over time; use the newest.
  const data = (g.gameData || []).slice().sort((a, b) => Date.parse(b.dateAdded) - Date.parse(a.dateAdded))[0] || null;
  return {
    id: g.id,
    title: g.title || '(untitled)',
    alternateTitles: g.alternateTitles || '',
    series: g.series || '',
    developer: g.developer || '',
    publisher: g.publisher || '',
    platform: g.primaryPlatform || (g.platforms || [])[0] || '',
    library: g.library || '',                       // "arcade" (games) or "theatre" (animations)
    tags: g.tags || [],
    playMode: g.playMode || '',
    status: g.status || '',
    notes: g.notes || '',
    source: g.source || '',
    releaseDate: g.releaseDate || '',
    language: g.language || '',
    description: g.originalDescription || '',
    dateAdded: g.dateAdded || '',
    logoPath: g.logoPath || '',
    screenshotPath: g.screenshotPath || '',
    // What to open: the URL the game originally lived at (e.g. http://example.com/game.swf).
    launchCommand: (data && data.launchCommand) || g.legacyLaunchCommand || '',
    // Just the address from it: some launch commands add options after a space ("...game.dcr --option 0").
    launchUrl: (((data && data.launchCommand) || g.legacyLaunchCommand || '').trim().split(/\s+/)[0] || ''),
    applicationPath: (data && data.applicationPath) || g.legacyApplicationPath || '',
    // The downloadable ZIP, if this entry has one (newer "GameZIP" entries do; older "Legacy" ones don't).
    zip: data ? { dateAdded: data.dateAdded, size: data.size || 0, sha256: data.sha256 || '' } : null,
  };
}

// Build a search URL from our options.
function searchUrl({ query = '', platform = '', page = 1, sort = '', dir = 'asc', random = false, limit } = {}) {
  const s = store.load().settings;
  const q = [String(query).slice(0, 200), platform ? `platform:${/\s/.test(platform) ? `"${platform.replace(/"/g, '')}"` : platform}` : ''].filter(Boolean).join(' ');
  const p = new URLSearchParams({ query: q, limit: String(limit || s.pageSize) });
  if (random) p.set('random', 'true');
  else {
    p.set('page', String(Math.max(1, Number(page) || 1)));
    if (sort) { p.set('sort', sort); p.set('dir', dir === 'desc' ? 'desc' : 'asc'); }
  }
  if (s.showNsfw) p.set('nsfw', 'true');
  return `${config.FP_SEARCH}?${p}`;
}

// Search the catalogue. Returns { total, pages, page, games: [slim…] }.
async function search(opts) {
  const data = await getJson(searchUrl(opts), { fresh: Boolean(opts.random) });
  return { total: data.total || 0, pages: data.pages || 1, page: data.page || 1, games: (data.games || []).map(slim) };
}

// One game by its id, or null.
async function game(id) {
  const data = await getJson(searchUrl({ query: `id:${id}`, limit: 1 }));
  const g = (data.games || []).find((x) => x.id === id);
  return g ? slim(g) : null;
}

// The ZIP's address on Flashpoint's download server: <id>-<date added, in milliseconds>.zip
function zipUrl(meta) {
  return `${config.FP_ZIPS}${meta.id}-${Date.parse(meta.zip.dateAdded)}.zip`;
}

// Can this game be played in a web browser here?
//   'flash' — with Ruffle, 'html' — directly, null — needs software browsers no longer have.
function playable(meta) {
  if (!/^https?:\/\/[^/\s]+/i.test(meta.launchUrl || '')) return null;
  if (meta.platform === 'Flash') return 'flash';
  if (meta.platform === 'HTML5') return 'html';
  return null;
}

module.exports = { search, game, zipUrl, playable, slim };
