'use strict';
// ============================================================================
// config.js — every setting Rosings Arcade reads from its environment.
// All are optional. The Flashpoint addresses are the public servers the
// official Flashpoint Infinity launcher and website use.
// ============================================================================

// An environment variable, trimmed, or a default.
function env(name, fallback = '') {
  const v = process.env[name];
  return v === undefined || v.trim() === '' ? fallback : v.trim();
}
// Make sure a base address ends with exactly one "/".
const slash = (u) => u.replace(/\/+$/, '') + '/';

module.exports = {
  APP_NAME: env('APP_NAME', 'Rosings Arcade'),                 // name in the header
  DATA_DIR: env('DATA_DIR', '/data'),                           // library, downloaded games, caches
  WEB_PORT: Number(env('WEB_PORT', '8087')),                    // the pages you use
  // Games run from a second port, so a game's own scripts can never reach the
  // app's pages (a different port is a different "origin" to the browser).
  CONTENT_PORT: Number(env('CONTENT_PORT', '8089')),
  // Only if games are reached some other way (a reverse proxy, a different
  // outside port): the address browsers should use for them, e.g. http://arcade-games.lan
  CONTENT_URL: env('CONTENT_URL', ''),
  ALLOW_PUBLIC: env('ALLOW_PUBLIC', 'false') === 'true',        // false: only home network and VPN addresses may connect

  // Flashpoint Archive services.
  FP_SEARCH: env('FP_SEARCH', 'https://flashpointarchive.org/api/search'),                        // catalogue search (JSON)
  FP_VIEW: env('FP_VIEW', 'https://flashpointarchive.org/view?id='),                              // an entry's page on the website
  FP_ZIPS: slash(env('FP_ZIPS', 'https://download.unstable.life/gib-roms/Games/')),             // game data: <id>-<ms>.zip
  FP_LEGACY: slash(env('FP_LEGACY', 'https://infinity.unstable.life/Flashpoint/Legacy/htdocs/')), // older entries' loose files
  FP_IMAGES: slash(env('FP_IMAGES', 'https://infinity.unstable.life/images/')),                  // logos and screenshots

  // Ruffle, the open-source Flash Player emulator, from the npm registry.
  RUFFLE_META: env('RUFFLE_META', 'https://registry.npmjs.org/@ruffle-rs/ruffle/latest'),

  USER_AGENT: 'RosingsArcade/1.0 (+https://github.com/Dalexen/rosings-arcade)', // identifies us politely to those servers
};
