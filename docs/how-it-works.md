# How Arcade works (codename Rosings)

## Searching

The Flashpoint Archive website offers a public search API at
`https://flashpointarchive.org/api/search`. It takes the same text as the
website's search box, including filters such as `platform:Flash`,
`tag:Puzzle` or `id:<game id>`, plus `limit`, `page`, `sort` and `dir`. Each
result describes a game and its **game data**: the downloadable ZIP, with its
date, size and SHA-256 checksum.

Arcade keeps search results in memory for 15 minutes, so browsing back
and forth doesn't ask Flashpoint again.

### Finding the right game

Flashpoint's own search lists matches alphabetically, so a search for
`run 3` finds dozens of titles containing those words before "Run 3"
itself. Arcade asks twice, once for the exact phrase as a title
(`title:"run 3"`) and once for the words anywhere (up to 200 results),
merges the answers and ranks them itself (`lib/flashpoint.js`, `score()`):

| Match | Points |
| --- | --- |
| The title is exactly what you typed | 1200 |
| An alternate title is exactly what you typed | 1000 |
| The title starts with it (followed by a space) / starts with it | 700 / 600 |
| It appears as whole words / anywhere in the title | 450 / 300 |
| Every word you typed is in the title | +220 |
| It matches the series, developer or a tag | small bonuses |
| The game plays here (Flash or HTML5) / doesn't | +150 / −300 |

Shorter titles win ties, so "Run 3" comes before "Run 3 Level Editor".
The best matches are then shown 30 a page. With no words typed, the
newest additions are listed straight from Flashpoint.

Suggestions while typing use the same ranking (the top 8).

The filters are fixed lists: **platform** (playable here, the default; any;
or one platform), **genre** (a Flashpoint tag such as Puzzle or Platformer),
**type** (game or animation) and **sort**.

### Adult-only games

Flashpoint's API leaves adult-only entries out unless asked for them
(`nsfw=true`), and Arcade never asks. As a second guard, any entry carrying
one of Flashpoint's adult tags is dropped from every list, its page answers
"not found", and it can't be saved. Games saved by an earlier version that
carry those tags are deleted when Arcade starts.

## Saving a game

Flashpoint entries come in two kinds:

- **GameZIP entries** (most of them). One ZIP holds every file the game
  needs, laid out by the game's original web address:
  `content/<host>/<path>`. The ZIP's address on Flashpoint's download server
  is `<game id>-<game data date, in milliseconds>.zip`. Arcade
  downloads it to `/data/games/<id>.zip`, checks its SHA-256, and opens its
  table of contents to make sure it's sound.
- **Legacy entries** (older ones). The files sit loose on Flashpoint's
  "Legacy" file server, again by original address. Arcade fetches
  each file the first time the game asks for it and keeps it in
  `/data/legacy/<id>/<host>/<path>`.

Each of Flashpoint's servers has a mirror, and Arcade tries them in order
(`FP_ZIPS`, `FP_LEGACY`, `FP_IMAGES`), so one server being down doesn't stop
downloads.

If no download server can be reached (or none has the ZIP),
Arcade falls back to the Legacy server: it fetches the game's start
file from there and treats the game like a Legacy entry. Many games are on
both, so this often works; the game's page then says it is using the older
server and offers **Download again**. When Arcade starts, it also retries
by itself any game that failed because a server was unreachable, or that
fell back to the older server.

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

**Opening a game.** Once a game is saved, Play goes to a short "Starting…"
page on the app, whose script moves straight on to the game's own page on the
games port, `http://<server>:8089/play/<id>?from=<app address>`. That page
fills the window, with a slim Arcade bar on top: **Back to Arcade** (to the
address in `from`, only if it's on the same host), the title, **Restart** and
**Full screen**. Games aren't framed inside the app's pages: browsers may
block a frame from another port, and a whole window is nicer to play in.
The "Starting…" page is there because Play is a form, and browsers don't let
a form's redirects lead to another port (`form-action 'self'`).

**Flash.** The games page loads Ruffle and a small script, `player.js`,
which:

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

**HTML5.** The games page shows the game's start page,
`/c/<id>/<host>/<path>`, in a frame from the same games port, and its
relative links work the same way. A game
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
`@ruffle-rs/ruffle`. On first start Arcade downloads the newest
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
| `signin.json`, `sessions.json` | Remembered sign-ins (hashes), and who is signed in, so restarting or updating doesn't sign anyone out (only a SHA-256 of each session id is kept). |

Removing a game deletes its files. Deleting `/data` resets the app.

## Signing in with Accounts

When `ACCOUNTS_URL` is set, `lib/signin.js` checks sign-ins with the Accounts app first:

1. **Joining.** Arcade makes an id and a random key, keeps them in `signin.json`
   (readable by this app only) and asks to join (`POST /api/apps/join`), sending only a
   SHA-256 of the key. The administrator presses **Allow** on Accounts' Apps page. Until
   then, the sign-in page says so and Arcade uses WebMail (or its own password) as before.
2. **Checking a sign-in.** `POST /api/auth/check` with the user name and password, and the
   key as `Authorization: Bearer <id>.<key>`. Accounts answers whether the password is
   right and what the person may do in Arcade: use it, administer it, or nothing.
3. **The copy.** Every five minutes (every minute while waiting to be allowed), Arcade
   copies the people who may use it (`GET /api/directory`): user names, other names
   (email address, aliases), names, roles and scrypt verifiers, never passwords. People
   who were removed, turned off or lost access are signed out.
4. **Accounts off.** If Accounts can't be reached, sign-ins are checked against the copy,
   so the same user names and passwords keep working. People who aren't on the copy aren't
   let in through WebMail either.

