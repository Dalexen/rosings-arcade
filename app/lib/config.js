'use strict';
// ============================================================================
// config.js — every setting Arcade (codename Rosings) reads from its environment.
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
// A comma-separated list of base addresses (first = main server, then mirrors).
const list = (v) => v.split(',').map((x) => x.trim()).filter(Boolean).map(slash);

module.exports = {
  APP_NAME: env('APP_NAME', 'Arcade'),                         // name in the header
  // WebMail's address, for signing in with WebMail accounts (e.g.
  // http://192.168.12.147:8085). Empty = Arcade has its own admin password.
  WEBMAIL_URL: env('WEBMAIL_URL', ''),
  ACCOUNTS_URL: env('ACCOUNTS_URL', ''),                    // the Accounts app's address, for signing in with home accounts (checked before WEBMAIL_URL)
  DATA_DIR: env('DATA_DIR', '/data'),                           // library, downloaded games, caches
  WEB_PORT: Number(env('WEB_PORT', '8087')),                    // the pages you use
  // Games run from a second port, so a game's own scripts can never reach the
  // app's pages (a different port is a different "origin" to the browser).
  CONTENT_PORT: Number(env('CONTENT_PORT', '8089')),
  // Only if games are reached some other way (a reverse proxy, a different
  // outside port): the address browsers should use for them, e.g. http://arcade-games.lan
  CONTENT_URL: env('CONTENT_URL', ''),
  // Outside addresses (e.g. a Cloudflare tunnel), as "app address=games address"
  // pairs, comma-separated: arcade.example.com=https://arcade-games.example.com
  // Pages opened at arcade.example.com then load games from the second address,
  // and "Back to Arcade" there returns to the first. At home nothing changes.
  PUBLIC_CONTENT: env('PUBLIC_CONTENT', ''),
  ALLOW_PUBLIC: env('ALLOW_PUBLIC', 'false') === 'true',        // false: only home network and VPN addresses may connect

  // Flashpoint Archive services. The file servers are lists: if the first
  // can't be reached (or doesn't have a file), the next is tried.
  FP_SEARCH: env('FP_SEARCH', 'https://flashpointarchive.org/api/search'),                        // catalogue search (JSON)
  FP_VIEW: env('FP_VIEW', 'https://flashpointarchive.org/view?id='),                              // an entry's page on the website
  FP_ZIPS: list(env('FP_ZIPS', 'https://download.flashpointarchive.org/gib-roms/Games/,https://download.unstable.life/gib-roms/Games/')), // game data: <id>-<ms>.zip
  FP_LEGACY: list(env('FP_LEGACY', 'https://infinity.flashpointarchive.org/Flashpoint/Legacy/htdocs/,https://infinity.unstable.life/Flashpoint/Legacy/htdocs/')), // older entries' loose files
  FP_IMAGES: list(env('FP_IMAGES', 'https://infinity.flashpointarchive.org/images/,https://infinity.unstable.life/images/')), // logos and screenshots

  // Ruffle, the open-source Flash Player emulator, from the npm registry.
  RUFFLE_META: env('RUFFLE_META', 'https://registry.npmjs.org/@ruffle-rs/ruffle/latest'),

  USER_AGENT: 'RosingsArcade/1.3 (+https://github.com/Dalexen/rosings-arcade)', // identifies us politely to those servers

  // Game servers (Minecraft and others, lib/servers.js), run as Docker
  // containers. They need Docker's socket shared with the app.
  DOCKER_SOCKET: env('DOCKER_SOCKET', '/var/run/docker.sock'),
  SERVERS_DIR: env('SERVERS_DIR', '/servers'),                  // the worlds, as this app sees them
  SERVERS_HOST_DIR: env('SERVERS_HOST_DIR', '/DATA/AppData/rosings/servers'), // the same folder on the server itself (for Docker)
  // The address players use (shown on the page). Empty: the address you opened Arcade with.
  SERVER_ADDRESS: env('SERVER_ADDRESS', ''),
};
