'use strict';
// ============================================================================
// servers.js — game servers at home (Minecraft and friends), each a Docker
// container this app makes, starts and stops through the Docker Engine's
// socket (DOCKER_SOCKET, usually /var/run/docker.sock).
//
// Only the games in TEMPLATES can be set up, from their well-known images,
// with the settings shown on the page: nobody can run anything else through
// Arcade. Only administrators set servers up and change them; everyone who
// may use Arcade sees their addresses and whether they're on.
//
// Each server keeps its world in a folder of its own: SERVERS_HOST_DIR/<id>
// on the server (seen here as SERVERS_DIR/<id>), so worlds survive updates
// and can be backed up. Containers are named "arcade-gs-<id>" and labelled
// "arcade.gameserver=<id>"; this app never touches containers it didn't make.
// ============================================================================
const fs = require('fs');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const config = require('./config');
const store = require('./store');

// ---------------------------------------------------------------------------
// The games. Each: its image, ports, where it keeps its world, how much
// memory it gets by default (MB), and the settings asked for when setting up.
// ---------------------------------------------------------------------------
const TEMPLATES = {
  minecraft: {
    name: 'Minecraft: Java Edition',
    about: 'For Minecraft on Windows, Mac and Linux. Uses the Paper server (fast, plugin-ready) unless you choose Vanilla.',
    image: 'itzg/minecraft-server:latest',
    ports: [{ port: 25565, proto: 'tcp', label: 'Players connect to' }],
    data: '/data',
    memory: 3072,
    eula: { name: 'Minecraft End User License Agreement', url: 'https://www.minecraft.net/en-us/eula' },
    options: [
      { key: 'type', label: 'Server', choices: { PAPER: 'Paper (recommended)', VANILLA: 'Vanilla (Mojang\u2019s own)', FABRIC: 'Fabric (for mods)' }, def: 'PAPER' },
      { key: 'version', label: 'Minecraft version', type: 'text', def: 'LATEST', hint: 'LATEST, or a version such as 1.21.4', pattern: '^(LATEST|SNAPSHOT|[0-9][0-9a-z.-]{0,15})$' },
      { key: 'mode', label: 'Game mode', choices: { survival: 'Survival', creative: 'Creative', adventure: 'Adventure', spectator: 'Spectator' }, def: 'survival' },
      { key: 'difficulty', label: 'Difficulty', choices: { peaceful: 'Peaceful', easy: 'Easy', normal: 'Normal', hard: 'Hard' }, def: 'easy' },
      { key: 'maxPlayers', label: 'Most players at once', type: 'number', def: 10, min: 1, max: 100 },
      { key: 'motd', label: 'Message in the server list', type: 'text', def: 'Our Minecraft server', max: 59 },
    ],
    env: (o, mem) => ({
      EULA: 'TRUE', TYPE: o.type, VERSION: o.version, MODE: o.mode, DIFFICULTY: o.difficulty,
      MAX_PLAYERS: String(o.maxPlayers), MOTD: o.motd, MEMORY: `${Math.max(512, mem - 512)}M`, ONLINE_MODE: 'TRUE', TZ: process.env.TZ || 'UTC',
    }),
    stopSeconds: 60,
  },
  'minecraft-bedrock': {
    name: 'Minecraft: Bedrock Edition',
    about: 'For Minecraft on phones, tablets, consoles and the Windows Store version. (Consoles need a little extra help to join a home server.)',
    image: 'itzg/minecraft-bedrock-server:latest',
    ports: [{ port: 19132, proto: 'udp', label: 'Players connect to' }],
    data: '/data',
    memory: 1536,
    eula: { name: 'Minecraft End User License Agreement', url: 'https://www.minecraft.net/en-us/eula' },
    options: [
      { key: 'mode', label: 'Game mode', choices: { survival: 'Survival', creative: 'Creative', adventure: 'Adventure' }, def: 'survival' },
      { key: 'difficulty', label: 'Difficulty', choices: { peaceful: 'Peaceful', easy: 'Easy', normal: 'Normal', hard: 'Hard' }, def: 'easy' },
      { key: 'maxPlayers', label: 'Most players at once', type: 'number', def: 10, min: 1, max: 30 },
      { key: 'motd', label: 'Server name', type: 'text', def: 'Our Minecraft server', max: 40 },
    ],
    env: (o) => ({ EULA: 'TRUE', VERSION: 'LATEST', GAMEMODE: o.mode, DIFFICULTY: o.difficulty, MAX_PLAYERS: String(o.maxPlayers), SERVER_NAME: o.motd, TZ: process.env.TZ || 'UTC' }),
    tty: true,
    stopSeconds: 30,
  },
  terraria: {
    name: 'Terraria',
    about: 'A TShock Terraria server for the PC version. The world is made the first time it starts.',
    image: 'ryshe/terraria:latest',
    ports: [{ port: 7777, proto: 'tcp', label: 'Players connect to' }],
    data: '/root/.local/share/Terraria/Worlds',
    memory: 1024,
    options: [
      { key: 'size', label: 'World size', choices: { 1: 'Small', 2: 'Medium', 3: 'Large' }, def: '2' },
      { key: 'world', label: 'World name', type: 'text', def: 'Home', max: 30, pattern: '^[A-Za-z0-9 _-]{1,30}$' },
    ],
    cmd: (o) => ['-world', `/root/.local/share/Terraria/Worlds/${o.world}.wld`, '-autocreate', String(o.size)],
    env: () => ({}),
    tty: true,
    stopSeconds: 20,
  },
  factorio: {
    name: 'Factorio',
    about: 'The free Factorio headless server. A new map is made the first time it starts. Players need the game.',
    image: 'factoriotools/factorio:stable',
    ports: [{ port: 34197, proto: 'udp', label: 'Players connect to' }],
    data: '/factorio',
    memory: 2048,
    options: [],
    env: () => ({ GENERATE_NEW_SAVE: 'true', SAVE_NAME: 'home', LOAD_LATEST_SAVE: 'true' }),
    stopSeconds: 30,
  },
  valheim: {
    name: 'Valheim',
    about: 'A Valheim dedicated server. Needs about 4 GB of memory; the first start downloads the game server (a few minutes).',
    image: 'lloesche/valheim-server:latest',
    ports: [{ port: 2456, proto: 'udp', label: 'Players connect to' }, { port: 2457, proto: 'udp', label: 'Also used' }],
    data: '/config',
    memory: 4096,
    options: [
      { key: 'motd', label: 'Server name', type: 'text', def: 'Our Valheim server', max: 40 },
      { key: 'world', label: 'World name', type: 'text', def: 'Home', max: 30, pattern: '^[A-Za-z0-9_-]{1,30}$' },
      { key: 'password', label: 'Server password (5 or more characters; players type it to join)', type: 'text', def: '', min: 5, max: 40, secret: true },
    ],
    env: (o) => ({ SERVER_NAME: o.motd, WORLD_NAME: o.world, SERVER_PASS: o.password, SERVER_PUBLIC: 'false', TZ: process.env.TZ || 'UTC' }),
    stopSeconds: 60,
  },
};

// ---------------------------------------------------------------------------
// Talking to Docker: HTTP over its socket.
// ---------------------------------------------------------------------------
function docker(method, p, body, { timeout = 30000, raw = false } = {}) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const req = http.request({
      socketPath: config.DOCKER_SOCKET, path: p, method,
      headers: { Host: 'docker', ...(data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {}) },
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        if (res.statusCode >= 400) {
          let msg = buf.toString('utf8');
          try { msg = JSON.parse(msg).message || msg; } catch { /* plain text */ }
          reject(Object.assign(new Error(String(msg).trim() || `Docker answered ${res.statusCode}.`), { status: res.statusCode }));
          return;
        }
        if (raw) { resolve(buf); return; }
        const text = buf.toString('utf8');
        try { resolve(text ? JSON.parse(text) : null); } catch { resolve(text); }
      });
    });
    req.setTimeout(timeout, () => req.destroy(new Error('Docker didn\u2019t answer.')));
    req.on('error', (e) => reject(e.code === 'ENOENT' || e.code === 'EACCES'
      ? new Error('Arcade can\u2019t reach Docker (its socket isn\u2019t shared with the app).') : e));
    if (data) req.write(data);
    req.end();
  });
}
// Is Docker reachable? (For the page: game servers need it.)
let dockerOk = { at: 0, ok: false, error: '' };
async function available() {
  if (Date.now() - dockerOk.at < 30000) return dockerOk;
  try { await docker('GET', '/_ping', undefined, { timeout: 5000 }); dockerOk = { at: Date.now(), ok: true, error: '' }; } catch (e) { dockerOk = { at: Date.now(), ok: false, error: e.message }; }
  return dockerOk;
}

// ---------------------------------------------------------------------------
// The list of servers, kept in the library file: store.load().servers.
//   { id, template, name, port (the first port), memory, options, createdAt,
//     state: 'pulling' | 'ready' | 'error', error, pulled (percent) }
// ---------------------------------------------------------------------------
const list = () => Object.values(store.load().servers || {}).sort((a, b) => a.name.localeCompare(b.name));
const get = (id) => (store.load().servers || {})[id] || null;
const containerName = (id) => `arcade-gs-${id}`;
const hostDir = (id) => path.posix.join(config.SERVERS_HOST_DIR, id);
const localDir = (id) => path.join(config.SERVERS_DIR, id);

// Ports already taken by another server here (each port once per protocol).
function portsInUse(exceptId) {
  const used = new Set();
  for (const s of list()) {
    if (s.id === exceptId) continue;
    const t = TEMPLATES[s.template];
    if (!t) continue;
    t.ports.forEach((p, i) => used.add(`${s.port + i}/${p.proto}`));
  }
  return used;
}
// A free port for a new server of this kind, starting from the game's usual one.
function freePort(template) {
  const t = TEMPLATES[template];
  const used = portsInUse();
  for (let base = t.ports[0].port; base < t.ports[0].port + 100; base++) {
    if (t.ports.every((p, i) => !used.has(`${base + i}/${p.proto}`))) return base;
  }
  return t.ports[0].port;
}

// Check the settings from the form against the template. Returns { options } or { error }.
function cleanOptions(template, form) {
  const t = TEMPLATES[template];
  const out = {};
  for (const o of t.options) {
    let v = form[`opt_${o.key}`];
    if (o.choices) { v = Object.prototype.hasOwnProperty.call(o.choices, v) ? v : String(o.def); }
    else if (o.type === 'number') {
      const n = Math.round(Number(v));
      if (!Number.isFinite(n) || n < o.min || n > o.max) return { error: `${o.label}: use a number from ${o.min} to ${o.max}.` };
      v = n;
    } else {
      v = String(v === undefined ? o.def : v).trim();
      if (!v && o.def) v = o.def;
      if (o.max && v.length > o.max) return { error: `${o.label}: at most ${o.max} characters.` };
      if (o.min && v.length < o.min) return { error: `${o.label}: at least ${o.min} characters.` };
      if (o.pattern && !new RegExp(o.pattern).test(v)) return { error: `${o.label}: that isn't allowed here.` };
      v = v.replace(/[\r\n\0]/g, ' ');
    }
    out[o.key] = v;
  }
  return { options: out };
}

// ---------------------------------------------------------------------------
// Making, starting, stopping and removing.
// ---------------------------------------------------------------------------
// Pull the game's image (in the background), noting progress.
async function pull(s) {
  const t = TEMPLATES[s.template];
  const [image, tag] = t.image.split(':');
  const update = (fields) => store.update((st) => { if (st.servers && st.servers[s.id]) Object.assign(st.servers[s.id], fields); });
  update({ state: 'pulling', pulled: 0, error: '' });
  try {
    const buf = await docker('POST', `/images/create?fromImage=${encodeURIComponent(image)}&tag=${encodeURIComponent(tag || 'latest')}`, undefined, { timeout: 30 * 60e3, raw: true });
    // The answer is one JSON message per line; an "error" in any of them means it failed.
    for (const line of buf.toString('utf8').split('\n')) {
      if (!line.trim()) continue;
      let m;
      try { m = JSON.parse(line); } catch { continue; }
      if (m.error) throw new Error(m.error);
    }
    await create(get(s.id));
    update({ state: 'ready', pulled: 100 });
    console.log(`Game server ${s.name} is ready`);
  } catch (e) {
    update({ state: 'error', error: e.message });
  }
}

// The container's settings.
function spec(s) {
  const t = TEMPLATES[s.template];
  const env = t.env(s.options || {}, s.memory);
  const exposed = {};
  const bindings = {};
  t.ports.forEach((p, i) => {
    exposed[`${p.port}/${p.proto}`] = {};
    bindings[`${p.port}/${p.proto}`] = [{ HostPort: String(s.port + i) }];
  });
  return {
    Image: t.image,
    Env: Object.entries(env).map(([k, v]) => `${k}=${v}`),
    ...(t.cmd ? { Cmd: t.cmd(s.options || {}) } : {}),
    ...(t.tty ? { Tty: true, OpenStdin: true } : {}),
    ExposedPorts: exposed,
    Labels: { 'arcade.gameserver': s.id, 'arcade.template': s.template },
    StopTimeout: t.stopSeconds || 30,
    HostConfig: {
      Binds: [`${hostDir(s.id)}:${t.data}`],
      PortBindings: bindings,
      RestartPolicy: { Name: 'unless-stopped' },
      Memory: Math.round(s.memory * 1024 * 1024),
      LogConfig: { Type: 'json-file', Config: { 'max-size': '10m', 'max-file': '2' } },
    },
  };
}
// Make (or remake, keeping the world) its container.
async function create(s) {
  try { fs.mkdirSync(localDir(s.id), { recursive: true }); } catch { /* Docker makes it */ }
  await docker('DELETE', `/containers/${containerName(s.id)}?force=true`).catch(() => {});
  await docker('POST', `/containers/create?name=${containerName(s.id)}`, spec(s));
}

// Its container's state: 'running', 'stopped', 'restarting', 'missing', or the pull state.
async function status(s) {
  if (s.state === 'pulling') return { state: 'pulling' };
  if (s.state === 'error') return { state: 'error', error: s.error };
  try {
    const j = await docker('GET', `/containers/${containerName(s.id)}/json`, undefined, { timeout: 8000 });
    const st = j.State || {};
    if (st.Restarting) return { state: 'restarting', error: st.Error || '' };
    if (st.Running) return { state: 'running', since: st.StartedAt, health: st.Health ? st.Health.Status : '' };
    return { state: 'stopped', exitCode: st.ExitCode, finished: st.FinishedAt, error: st.Error || '' };
  } catch (e) { return e.status === 404 ? { state: 'missing' } : { state: 'unknown', error: e.message }; }
}

async function start(s) {
  if ((await status(s)).state === 'missing') await create(s);
  await docker('POST', `/containers/${containerName(s.id)}/start`).catch((e) => { if (e.status !== 304) throw e; });
}
async function stop(s) {
  const t = TEMPLATES[s.template];
  await docker('POST', `/containers/${containerName(s.id)}/stop?t=${t.stopSeconds || 30}`, undefined, { timeout: ((t.stopSeconds || 30) + 20) * 1000 })
    .catch((e) => { if (e.status !== 304 && e.status !== 404) throw e; });
}
async function restart(s) { await stop(s); await start(s); }

// The last lines it printed.
async function logs(s, lines = 150) {
  let buf;
  try { buf = await docker('GET', `/containers/${containerName(s.id)}/logs?stdout=1&stderr=1&tail=${lines}`, undefined, { raw: true, timeout: 10000 }); } catch (e) { return e.status === 404 ? '' : `(${e.message})`; }
  // Without a terminal (Tty), Docker frames each piece: 8 bytes (stream, 0, 0, 0, length) then the text.
  if (!TEMPLATES[s.template].tty && buf.length >= 8 && buf[0] <= 2 && buf[1] === 0 && buf[2] === 0 && buf[3] === 0) {
    const parts = [];
    let i = 0;
    while (i + 8 <= buf.length) {
      const n = buf.readUInt32BE(i + 4);
      parts.push(buf.subarray(i + 8, i + 8 + n));
      i += 8 + n;
    }
    buf = Buffer.concat(parts);
  }
  // Colour codes and other terminal controls out.
  return buf.toString('utf8').replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\r(?!\n)/g, '\n');
}

// Add a server and start getting it ready. Returns it.
function add({ template, name, memory, port, options }) {
  const id = crypto.randomBytes(4).toString('hex');
  const s = { id, template, name, memory, port, options, createdAt: new Date().toISOString(), state: 'pulling', pulled: 0, error: '' };
  store.update((st) => { st.servers = st.servers || {}; st.servers[id] = s; });
  pull(s).then(() => { const now = get(id); if (now && now.state === 'ready') start(now).catch(() => {}); });
  return s;
}
// Change its settings: the container is made again (the world is kept).
async function change(s, { name, memory, options }) {
  const wasOn = (await status(s)).state === 'running';
  store.update((st) => Object.assign(st.servers[s.id], { name, memory, options }));
  const now = get(s.id);
  await stop(now);
  await create(now);
  if (wasOn) await start(now);
}
// Remove it: the container, and (only if asked) its world folder.
async function remove(s, { deleteWorld = false } = {}) {
  await docker('DELETE', `/containers/${containerName(s.id)}?force=true`).catch((e) => { if (e.status !== 404) throw e; });
  if (deleteWorld) {
    const dir = localDir(s.id);
    if (path.dirname(dir) === path.resolve(config.SERVERS_DIR)) fs.rmSync(dir, { recursive: true, force: true });
  }
  store.update((st) => { delete st.servers[s.id]; });
}
// How much space a world takes (bytes), roughly.
function worldSize(s) {
  let total = 0;
  const walk = (d, depth) => {
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const f = path.join(d, e.name);
      if (e.isDirectory() && depth < 8) walk(f, depth + 1);
      else if (e.isFile()) { try { total += fs.statSync(f).size; } catch { /* gone */ } }
    }
  };
  walk(localDir(s.id), 0);
  return total;
}

// After a restart of the app: anything still "pulling" was cut short; try again.
function resume() {
  for (const s of list()) if (s.state === 'pulling') pull(s).then(() => { const now = get(s.id); if (now && now.state === 'ready') start(now).catch(() => {}); });
}

module.exports = { TEMPLATES, available, list, get, add, change, remove, start, stop, restart, status, logs, freePort, portsInUse, cleanOptions, worldSize, resume, hostDir };
