'use strict';
// ============================================================================
// store.js — "My games" and the settings, kept in /data/library.json.
// Written safely (temp file, then rename) and at most every couple of seconds.
// ============================================================================
const fs = require('fs');
const path = require('path');
const config = require('./config');

const FILE = path.join(config.DATA_DIR, 'library.json');
let state = null;

// A brand-new library.
function defaults() {
  return {
    games: {},                 // id → { meta, savedAt, status, progress, error, plays, lastPlayed, favorite }
    settings: {
      showNsfw: false,         // include entries Flashpoint tags as adult/extreme in search results
      pageSize: 40,            // games per page when browsing
    },
  };
}

// Load once, merging in settings added by newer versions.
function load() {
  if (state) return state;
  const d = defaults();
  try {
    const saved = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    state = { ...d, ...saved, settings: { ...d.settings, ...(saved.settings || {}) } };
  } catch {
    state = d;
  }
  return state;
}
// Write now.
function save() {
  load();
  fs.mkdirSync(config.DATA_DIR, { recursive: true });
  fs.writeFileSync(FILE + '.tmp', JSON.stringify(state));
  fs.renameSync(FILE + '.tmp', FILE);
}
// Write soon (many small changes, such as download progress, become one write).
let timer = null;
function saveSoon() {
  if (timer) return;
  timer = setTimeout(() => { timer = null; save(); }, 2000);
}
// Change and save: store.update(s => { ... }).
function update(fn) {
  load();
  fn(state);
  saveSoon();
  return state;
}

module.exports = { load, save, saveSoon, update };
