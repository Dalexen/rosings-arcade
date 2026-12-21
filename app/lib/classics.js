'use strict';
// ============================================================================
// classics.js — the "Popular classics" shelf on the Home page: well-known web
// games, found in the Flashpoint catalogue by title (so no catalogue ids are
// written here), checked to play in the browser, and remembered for a week.
// ============================================================================
const fp = require('./flashpoint');
const store = require('./store');

// Titles as Flashpoint lists them, grouped for the page.
const SHELVES = {
  'Action and platformers': ['The Fancy Pants Adventure: World 1', 'Super Mario 63', 'Electric Man 2', 'Thing-Thing Arena 3', 'Stick RPG', 'Super Smash Flash'],
  'Puzzles and brain teasers': ['The Impossible Quiz', 'This Is the Only Level', 'Sugar, Sugar', 'Snail Bob', 'Cursor*10', 'Fireboy and Watergirl in The Forest Temple'],
  'Strategy and defence': ['Desktop Tower Defense', 'Age of War', 'Bloons Tower Defense 4', 'Territory War', 'Kingdom Rush', 'Motherload'],
  'Just for fun': ['Line Rider', 'Interactive Buddy', 'Learn to Fly', 'QWOP', 'Raft Wars', 'Duck Life'],
};
const WEEK = 7 * 864e5;
let busy = null;

// Find every title (a few at a time, politely). Returns { shelf: [meta...] }.
async function find() {
  const out = {};
  for (const [shelf, titles] of Object.entries(SHELVES)) {
    out[shelf] = [];
    for (const title of titles) {
      try {
        const r = await fp.search({ query: title, platform: 'playable', limit: 10 });
        const want = fp.norm(title);
        const hit = r.games.find((g) => fp.norm(g.title) === want) || r.games.find((g) => fp.norm(g.title).startsWith(want));
        if (hit && fp.playable(hit)) out[shelf].push(hit);
      } catch { /* the catalogue didn't answer: try this one next time */ }
    }
  }
  return out;
}

// The shelves from the last week's copy ({} the first time). Finding them
// again, when due, happens in the background, so pages never wait for it.
function shelves() {
  const saved = store.load().classics;
  if ((!saved || Date.now() - saved.at > WEEK) && !busy) {
    busy = find().then((found) => { store.update((s) => { s.classics = { at: Date.now(), shelves: found }; }); })
      .catch(() => {}).finally(() => { busy = null; });
  }
  return saved ? saved.shelves : {};
}
const finding = () => Boolean(busy);

module.exports = { shelves, finding, SHELVES };
