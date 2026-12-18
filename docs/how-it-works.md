# How Rosings Arcade works

## Searching

The Flashpoint Archive website offers a public search API at
`https://flashpointarchive.org/api/search`. It takes the same text as the
website's search box, including filters such as `platform:Flash`,
`tag:Puzzle` or `id:<game id>`, plus `limit`, `page`, `sort` and `dir`. Each
result describes a game and its **game data**: the downloadable ZIP, with its
date, size and SHA-256 checksum.

Rosings Arcade keeps search results in memory for 15 minutes, so browsing back
and forth doesn't ask Flashpoint again.

## Saving a game

Flashpoint entries come in two kinds:

- **GameZIP entries** (most of them). One ZIP holds every file the game
  needs, laid out by the game's original web address:
  `content/<host>/<path>`. The ZIP's address on Flashpoint's download server
  is `<game id>-<game data date, in milliseconds>.zip`. Rosings Arcade
  downloads it to `/data/games/<id>.zip`, checks its SHA-256, and opens its
  table of contents to make sure it's sound.
- **Legacy entries** (older ones). The files sit loose on Flashpoint's
  "Legacy" file server, again by original address. Rosings Arcade fetches
  each file the first time the game asks for it and keeps it in
  `/data/legacy/<id>/<host>/<path>`.

If Flashpoint's download server can't be reached (or doesn't have the ZIP),
Rosings Arcade falls back to the Legacy server: it fetches the game's start
file from there and treats the game like a Legacy entry. Many games are on
both, so this often works; the game's page then says it is using the older
server, and removing and saving the game again later fetches the ZIP.

Downloads happen one at a time, in the background, and pick up again after a
restart.

Logos and screenshots are fetched from Flashpoint's picture server through
the app (so your browser only ever talks to your server) and cached in
`/data/images`. Pictures of games you haven't saved are trimmed once there
are more than 3,000.

## Playing

Old web games expect to be on their original website. Flash games in
particular load their other files (levels, music, sometimes a second SWF)
from addresses relative to where they think they are.

**Flash.** The Play page shows a frame from the games port
(`http://<server>:8089/play/<id>`). That page loads Ruffle and a small script,
`player.js`, which:

1. tells Ruffle the game's original address, e.g.
   `http://games.example.com/swf/fun.swf`, and that relative addresses start
   from `http://games.example.com/swf/`;
2. wraps the browser's `fetch()`, which Ruffle uses for every download, so
   any request for another website goes to
   `/c/<id>/<host>/<path>` on the games port instead.

The server answers `/c/<id>/<host>/<path>` from the saved ZIP's
`content/<host>/<path>` (ignoring upper/lower case, as the Windows web
servers of the time did), or from Flashpoint's Legacy server if the ZIP
doesn't have that file. It supports byte ranges, so audio and video seek.

**HTML5.** The frame opens the game's start page directly at
`/c/<id>/<host>/<path>`, and its relative links work the same way. A game
that loads files from a fixed address on another website may not work.

**Everything else** (Shockwave, Unity, Java, Silverlight, ActiveX…) needs
browser plug-ins that no longer exist. You can still save these games; play
them with the Flashpoint launcher on a Windows PC.

## Why two ports?

These games are thousands of scripts from all over the old web, and nobody
has reviewed them for safety. Browsers keep sites apart by scheme, host and
**port**: a script from `http://server:8089` can't read pages from
`http://server:8087`. Forms that change things on the app (save, remove,
settings) also need a secret token that game scripts can't read, so a game
can't remove your games or change settings.

## Ruffle

[Ruffle](https://ruffle.rs/) is an open-source Flash Player emulator written
in Rust and compiled to WebAssembly. Its web build is published on npm as
`@ruffle-rs/ruffle`. On first start Rosings Arcade downloads the newest
version from the npm registry, checks it against the registry's SHA-512, and
unpacks it into `/data/ruffle`. **Settings › Update Ruffle** fetches a newer
one.

## Your data

Everything lives in `/data`:

| Path | What's there |
| --- | --- |
| `library.json` | My games (with each game's details) and the settings. |
| `games/<id>.zip` | Saved GameZIPs. |
| `legacy/<id>/…` | Saved files of Legacy entries. |
| `images/` | Cached logos and screenshots. |
| `ruffle/` | Ruffle. |

Removing a game deletes its files. Deleting `/data` resets the app.
