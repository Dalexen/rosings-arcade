'use strict';
// ============================================================================
// flashpoint.js — talks to the Flashpoint Archive's public catalogue, and
// ranks search results so the game you meant comes first.
//
// The website's search API (https://flashpointarchive.org/api/search) takes:
//   query   the same search text as the website's search box; supports
//           filters such as  platform:Flash  tag:Puzzle  id:<uuid>  and
//           title:"some words" (those words, together, in a title or an
//           alternate title)
//   limit   results per page (the server allows up to 100)
//   page    page number, from 1
//   sort    title | series | developer | publisher | platform | releaseDate | dateAdded | dateModified
//   dir     asc | desc
//   random  "true" for random picks
// and answers { total, pages, page, games: [...] }. Each game has a
// "gameData" list: the downloadable ZIP(s) with their date, size and SHA-256.
//
// The API has no "best match" order: it lists matches A to Z. So for a typed
// search we ask a few questions at once (the words as a phrase in titles, and
// the words anywhere), merge the answers, and score each game ourselves:
// exact title first, then titles that start with the words, and so on, with
// games that play in a browser ahead of ones that can't.
//
// Adult content: the API leaves out everything Flashpoint marks as adult
// unless asked with nsfw=true, which this app never does. As a second guard,
// anything carrying an adult tag is dropped here too (ADULT_TAGS).
//
// Results are cached for a while so browsing doesn't hammer their server.
// ============================================================================
const config = require('./config');
const store = require('./store');

const cache = new Map();          // url → { at, data }
const TTL = 15 * 60 * 1000;       // keep search results for 15 minutes
const MAX = 400;                  // and at most this many
const POOL_PAGES = 2;             // pages of 100 fetched per question when ranking (≤ 200 each)

// Tags Flashpoint uses for adults-only entries. A game with any of them is never shown or saved.
const ADULT_TAGS = /^(adult|extreme|sexual content|nudity|cartoon porn|porn(ography)?|hentai|sex simulator|sex toys?|bdsm|fetish|erotic(a)?|anal( insertion)?|vaginal( insertion)?|sexual themes)$/i;
const isAdult = (meta) => (meta.tags || []).some((t) => ADULT_TAGS.test(String(t).trim()));

// The genres offered in the search box (all real Flashpoint tags).
const GENRES = ['Action', 'Adventure', 'Arcade', 'Board Game', 'Card', 'Dress-Up', 'Driving', 'Educational', 'Escape the Room',
  'Fighting', 'Hidden Object', 'Horror', 'Idle', 'Maze', 'Music', 'Physics', 'Platformer', 'Point and Click', 'Puzzle', 'Racing',
  'Rhythm', 'RPG', 'Shooter', 'Simulation', 'Sports', 'Stealth', 'Strategy', 'Tower Defense', 'Tycoon'];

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
    ruffleSupport: g.ruffleSupport || '',           // "standalone" = Flashpoint has checked it works in Ruffle
    // What to open: the URL the game originally lived at (e.g. http://example.com/game.swf).
    launchCommand: (data && data.launchCommand) || g.legacyLaunchCommand || '',
    // Just the address from it: some launch commands add options after a space ("...game.dcr --option 0").
    launchUrl: (((data && data.launchCommand) || g.legacyLaunchCommand || '').trim().split(/\s+/)[0] || ''),
    applicationPath: (data && data.applicationPath) || g.legacyApplicationPath || '',
    // The downloadable ZIP, if this entry has one (newer "GameZIP" entries do; older "Legacy" ones don't).
    zip: data ? { dateAdded: data.dateAdded, size: data.size || 0, sha256: data.sha256 || '' } : null,
  };
}

// A platform or tag filter as search text (quoted if it has spaces).
const platformFilter = (p) => (p ? `platform:${/\s/.test(p) ? `"${p.replace(/"/g, '')}"` : p}` : '');
const tagFilter = (t) => (t ? `tag:"${String(t).replace(/"/g, '')}"` : '');

// Build a search URL. Never asks for adult entries.
function searchUrl({ query = '', platform = '', tag = '', page = 1, sort = '', dir = 'asc', random = false, limit = 40 } = {}) {
  const q = [String(query).slice(0, 200), platformFilter(platform), tagFilter(tag)].filter(Boolean).join(' ');
  const p = new URLSearchParams({ query: q, limit: String(Math.min(100, limit)) });
  if (random) p.set('random', 'true');
  else {
    p.set('page', String(Math.max(1, Number(page) || 1)));
    if (sort) { p.set('sort', sort); p.set('dir', dir === 'desc' ? 'desc' : 'asc'); }
  }
  return `${config.FP_SEARCH}?${p}`;
}

// One question to the API, adult entries removed. Returns { total, pages, page, games }.
async function ask(opts, fresh) {
  const data = await getJson(searchUrl(opts), { fresh });
  return { total: data.total || 0, pages: data.pages || 1, page: data.page || 1, games: (data.games || []).map(slim).filter((g) => !isAdult(g)) };
}

// ---------- Ranking ----------

// Text made comparable: lower case, accents removed, "&" → "and", apostrophes
// dropped ("Papa's" → "papas"), other punctuation → spaces.
function norm(s) {
  return String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/['\u2019`]/g, '').replace(/[^a-z0-9\u00c0-\uffff]+/g, ' ').trim();
}
// True if `word` is a whole word in `text` (both already normalised).
const hasWord = (text, word) => (' ' + text + ' ').includes(' ' + word + ' ');

// A score for how well a game matches what was typed (higher = better).
function score(g, q, words) {
  const main = norm(g.title);
  const titles = [main, ...String(g.alternateTitles).split(';').map(norm)].filter(Boolean);
  let s = 0;
  // How the whole typed text matches the best title.
  if (main === q) s += 1200;                                             // exactly the title
  else if (titles.includes(q)) s += 1000;                                // exactly another name for it
  else if (titles.some((t) => t.startsWith(q + ' '))) s += 700;          // "Run 3" → "Run 3: Space Edition"
  else if (titles.some((t) => t.startsWith(q))) s += 600;                // starts with it
  else if (titles.some((t) => hasWord(t, q))) s += 450;                  // contains it as whole words
  else if (titles.some((t) => t.includes(q))) s += 300;                  // contains it somewhere
  // Every typed word in one title (any order).
  if (words.length > 1 && titles.some((t) => words.every((w) => hasWord(t, w)))) s += 220;
  // Words found in the series, developer or tags.
  const series = norm(g.series);
  const dev = norm(g.developer);
  const tags = g.tags.map(norm);
  for (const w of words) {
    if (hasWord(series, w)) s += 40;
    if (hasWord(dev, w)) s += 30;
    if (tags.includes(w)) s += 25;
  }
  // Prefer the main game over long-named spin-offs and level packs.
  s -= Math.min(80, Math.max(0, main.length - q.length));
  // Prefer what plays here, and games over animations.
  s += playable(g) ? 150 : -300;
  if (g.ruffleSupport === 'standalone') s += 40;
  if (g.library === 'theatre') s -= 60;
  if (/partial/i.test(g.status)) s -= 15;
  return s;
}

// Sort a merged pool for one of the orders offered in the search box.
function order(pool, sort, q, words) {
  const byTitle = (a, b) => a.title.localeCompare(b.title, 'en', { sensitivity: 'base' });
  if (sort === 'title') return pool.sort(byTitle);
  if (sort === 'dateAdded') return pool.sort((a, b) => String(b.dateAdded).localeCompare(String(a.dateAdded)));
  if (sort === 'releaseDate') return pool.sort((a, b) => String(b.releaseDate).localeCompare(String(a.releaseDate)));
  if (sort === 'developer') return pool.sort((a, b) => a.developer.localeCompare(b.developer) || byTitle(a, b));
  for (const g of pool) g.score = score(g, q, words);
  return pool.sort((a, b) => b.score - a.score || byTitle(a, b));
}

// ---------- Searching ----------

// The platforms one search covers: "playable" = Flash and HTML5 (what plays in
// a browser here), "" = every platform, or one named platform.
function platformsFor(platform) {
  if (platform === 'playable' || platform === undefined) return ['Flash', 'HTML5'];
  return [platform || ''];
}

// Search the catalogue.
//   query, platform ("playable" | "" | a platform), tag (genre), type ("" | "games" | "animations"),
//   sort ("" = best match | title | dateAdded | releaseDate | developer), page, random
// Returns { total, pages, page, games: [slim…], capped }.
async function search({ query = '', platform = 'playable', tag = '', type = '', sort = '', page = 1, random = false, limit } = {}) {
  const perPage = limit || store.load().settings.pageSize || 40;
  const plats = platformsFor(platform);
  const keepType = (g) => (type === 'games' ? g.library !== 'theatre' : type === 'animations' ? g.library === 'theatre' : true);
  const q = norm(query);
  const words = q ? q.split(' ') : [];

  // Random picks: one question per platform, mixed.
  if (random) {
    const parts = await Promise.all(plats.map((p) => ask({ platform: p, tag, random: true, limit: perPage }, true)));
    const games = parts.flatMap((x) => x.games).filter(keepType).sort(() => Math.random() - 0.5).slice(0, perPage);
    return { total: games.length, pages: 1, page: 1, games, capped: false };
  }

  // No words typed: let the API page through the list in the chosen order.
  if (!q) {
    const apiSort = sort || 'dateAdded';
    const dir = ['dateAdded', 'releaseDate'].includes(apiSort) ? 'desc' : 'asc';
    if (plats.length === 1) {
      const r = await ask({ platform: plats[0], tag, sort: apiSort, dir, page, limit: perPage });
      return { ...r, games: r.games.filter(keepType), capped: false };
    }
    // Several platforms: take part of a page from each and put them in order.
    const parts = await Promise.all(plats.map((p) => ask({ platform: p, tag, sort: apiSort, dir, page, limit: Math.ceil(perPage / plats.length) })));
    const games = order(parts.flatMap((x) => x.games).filter(keepType), apiSort, '', []);
    return { total: parts.reduce((n, x) => n + x.total, 0), pages: Math.max(...parts.map((x) => x.pages)), page: Number(page) || 1, games, capped: false };
  }

  // Words typed: ask for the phrase in titles and for the words anywhere, on
  // each platform, then merge, rank and page through the result ourselves.
  const typed = query.replace(/"/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150);
  const questions = [];
  for (const p of plats) {
    questions.push({ query: `title:"${typed}"`, platform: p, tag, pages: 1 });
    questions.push({ query: typed, platform: p, tag, pages: POOL_PAGES });
  }
  const pool = new Map();   // id → game
  let capped = false;
  await Promise.all(questions.map(async (qq) => {
    const first = await ask({ query: qq.query, platform: qq.platform, tag: qq.tag, page: 1, limit: 100, sort: 'title' });
    const rest = [];
    for (let n = 2; n <= Math.min(qq.pages, first.pages); n++) rest.push(ask({ query: qq.query, platform: qq.platform, tag: qq.tag, page: n, limit: 100, sort: 'title' }));
    if (first.pages > qq.pages) capped = true;   // more matches exist than we looked at
    for (const r of [first, ...(await Promise.all(rest))]) for (const g of r.games) pool.set(g.id, g);
  }));
  const ranked = order([...pool.values()].filter(keepType), sort, q, words);
  const pages = Math.max(1, Math.ceil(ranked.length / perPage));
  const pg = Math.min(Math.max(1, Number(page) || 1), pages);
  return { total: ranked.length, pages, page: pg, games: ranked.slice((pg - 1) * perPage, pg * perPage), capped };
}

// A few title suggestions for the search box as someone types.
async function suggest(query) {
  if (norm(query).length < 2) return [];
  const r = await search({ query, platform: 'playable', limit: 8 });
  return r.games.map((g) => ({ id: g.id, title: g.title, platform: g.platform }));
}

// One game by its id, or null (adult entries are never found).
async function game(id) {
  const data = await getJson(searchUrl({ query: `id:${id}`, limit: 1 }));
  const g = (data.games || []).find((x) => x.id === id);
  if (!g) return null;
  const meta = slim(g);
  return isAdult(meta) ? null : meta;
}

// The ZIP's addresses on Flashpoint's download servers (main one first, then
// mirrors): <server><id>-<date added, in milliseconds>.zip
function zipUrls(meta) {
  return config.FP_ZIPS.map((base) => `${base}${meta.id}-${Date.parse(meta.zip.dateAdded)}.zip`);
}

// Can this game be played in a web browser here?
//   'flash' — with Ruffle, 'html' — directly, null — needs software browsers no longer have.
function playable(meta) {
  if (!/^https?:\/\/[^/\s]+/i.test(meta.launchUrl || '')) return null;
  if (meta.platform === 'Flash') return 'flash';
  if (meta.platform === 'HTML5') return 'html';
  return null;
}

module.exports = { search, suggest, game, zipUrls, playable, slim, isAdult, norm, score, GENRES };
