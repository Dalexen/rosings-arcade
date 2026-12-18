'use strict';
// ============================================================================
// ruffle.js — installs Ruffle (the open-source Flash Player emulator,
// MIT/Apache-2.0, https://ruffle.rs) into /data/ruffle on first start.
//
// Ruffle's web build is published on npm as "@ruffle-rs/ruffle". The npm
// registry answers with the newest version's details, including the address
// of a .tgz file: a gzip-compressed "tar" archive. We unpack it here with a
// tiny tar reader (tar is simple: 512-byte headers, each followed by the
// file's bytes, padded to a multiple of 512).
// ============================================================================
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const config = require('./config');

const DIR = path.join(config.DATA_DIR, 'ruffle');
const VERSION_FILE = path.join(DIR, 'VERSION');
let busy = null; // the install in progress, so two requests don't both start one

// Installed version, or '' if Ruffle isn't installed yet.
function version() {
  try { return fs.existsSync(path.join(DIR, 'ruffle.js')) ? fs.readFileSync(VERSION_FILE, 'utf8').trim() : ''; } catch { return ''; }
}

// Read a tar archive (Buffer) and call onFile(name, data) for every regular file.
function untar(buf, onFile) {
  let p = 0;
  while (p + 512 <= buf.length) {
    const header = buf.subarray(p, p + 512);
    if (header.every((b) => b === 0)) break;                                  // two empty blocks end the archive
    const field = (start, len) => header.toString('utf8', start, start + len).replace(/\0.*$/s, '');
    let name = field(0, 100);
    const prefix = field(345, 155);                                            // "ustar" long-name prefix
    if (prefix) name = prefix + '/' + name;
    const size = parseInt(field(124, 12).trim() || '0', 8);                    // size is written in octal
    const type = field(156, 1) || '0';                                         // '0' = regular file
    p += 512;
    if (type === '0') onFile(name, buf.subarray(p, p + size));
    p += Math.ceil(size / 512) * 512;                                          // skip to the next header
  }
}

// Download and unpack the newest Ruffle. Returns the version installed.
async function install() {
  if (busy) return busy;
  busy = (async () => {
    const headers = { 'User-Agent': config.USER_AGENT };
    const meta = await (await fetch(config.RUFFLE_META, { headers, signal: AbortSignal.timeout(20000) })).json();
    if (!meta.dist || !/^https:\/\//.test(meta.dist.tarball)) throw new Error('Unexpected answer from the npm registry.');
    const res = await fetch(meta.dist.tarball, { headers, signal: AbortSignal.timeout(300000) });
    if (!res.ok) throw new Error(`Ruffle download failed (${res.status}).`);
    const tgz = Buffer.from(await res.arrayBuffer());
    // npm publishes an SHA-512 "integrity" value; check the download against it.
    if (meta.dist.integrity && meta.dist.integrity.startsWith('sha512-')) {
      const got = 'sha512-' + require('crypto').createHash('sha512').update(tgz).digest('base64');
      if (got !== meta.dist.integrity) throw new Error('Ruffle download is damaged (checksum mismatch).');
    }
    // Unpack into a fresh temporary folder, then swap it in.
    const tmp = DIR + '.new';
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.mkdirSync(tmp, { recursive: true });
    untar(zlib.gunzipSync(tgz), (name, data) => {
      // npm packages keep their files under "package/". Only plain file names, no folders or "..".
      const m = /^package\/([A-Za-z0-9._-]+)$/.exec(name);
      if (m) fs.writeFileSync(path.join(tmp, m[1]), data);
    });
    if (!fs.existsSync(path.join(tmp, 'ruffle.js'))) throw new Error('The Ruffle package has no ruffle.js.');
    fs.writeFileSync(path.join(tmp, 'VERSION'), meta.version);
    fs.rmSync(DIR, { recursive: true, force: true });
    fs.renameSync(tmp, DIR);
    return meta.version;
  })();
  try { return await busy; } finally { busy = null; }
}

// Full path of a Ruffle file (plain names only), or null.
function file(name) {
  if (!/^[A-Za-z0-9._-]+$/.test(name)) return null;
  const p = path.join(DIR, name);
  return fs.existsSync(p) ? p : null;
}

module.exports = { install, version, file, untar };
