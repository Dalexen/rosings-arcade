# Rosings Arcade

**Arcade** (codename Rosings): browse, save and play preserved web games on
your own server. Arcade searches the [Flashpoint Archive](https://flashpointarchive.org/)
(more than 200,000 web games and animations), downloads the ones you pick to
your server, and plays Flash and HTML5 games right in the browser.

- **Search** the whole Flashpoint catalogue, with suggestions as you type and the best matches first (exact titles, then titles that start with your words, then the rest; games that play here before ones that don't). Filter by platform, genre, game or animation, and sort; or let it pick at random.
- **Family-friendly**: games Flashpoint marks as adult-only are never shown, searched or saved.
- **Save** a game once; after that it plays from your server, even if Flashpoint is offline. Downloads are checked against Flashpoint's SHA-256.
- **Play** Flash games with [Ruffle](https://ruffle.rs/), the open-source Flash Player, and HTML5 games directly.
- Other platforms (Shockwave, Unity, Java…) can be saved for safekeeping and played on a PC with the Flashpoint launcher.
- **Sign in with WebMail**: everyone uses their [WebMail](https://github.com/Dalexen/pemberley-webmail) account; settings are for `admin` (the WebMail admin password). Without WebMail, Arcade has its own admin password.
- A classic late-2000s look (the "Classic Live" theme shared with [WebMail](https://github.com/Dalexen/pemberley-webmail), [NetBoot](https://github.com/Dalexen/netherfield-netboot), [Podcasts](https://github.com/Dalexen/longbourn-podcasts), [Wiki](https://github.com/Dalexen/lambton-wiki) and [Network](https://github.com/Dalexen/meryton-network)).
- Plain Node.js with no npm packages; every line is commented.

Arcade is an independent project. It isn't made by, or affiliated
with, Flashpoint Archive or Ruffle. Please consider
[supporting Flashpoint](https://flashpointarchive.org/), whose volunteers
preserve these games.


## What's new in 1.3.2

- Works through an outside address such as a Cloudflare tunnel: set `PUBLIC_CONTENT` (e.g. `arcade.example.com=https://arcade-games.example.com`) and games load from the outside games address, with "Back to Arcade" returning to the outside app address.

## What's new in 1.3.0

- **Updates itself**: an Updates page for administrators checks GitHub for new releases, installs one with a click, and can install them by itself at night (3–5 a.m.).
- **Remember this computer**: a box on the sign-in page keeps you signed in on that device for 30 days.
- **Game servers**: set up Minecraft (Java and Bedrock), Terraria, Factorio and Valheim servers at home, start and stop them, follow what they say, and change their settings. The Minecraft license is accepted by ticking its box.
- **Popular classics**: shelves of well-known web games (Line Rider, Fancy Pants, QWOP, Age of War, Learn to Fly and more) on the Home page and their own page.
- **Firefox**: games run the same in Firefox. A game that stops itself because it's locked to its original website now says so, instead of showing a black window.

## How it works

```
 you search ──► Flashpoint's public catalogue (flashpointarchive.org/api/search)
 you press Play
   ├─ the server downloads the game's ZIP from Flashpoint, once, and checks it
   └─ the game opens full-window on the "games" port (8089), under a small
      Arcade bar (Back to Arcade, Restart, Full screen)
        Flash: Ruffle starts the game at its ORIGINAL address (http://site/game.swf);
               every file it asks for is answered from the saved ZIP
        HTML5: the game's page is served from the saved ZIP
```

The games run from a separate port so that their (old, unreviewed) scripts
are a different "site" to your browser and can't touch the app's pages.
More in [docs/how-it-works.md](docs/how-it-works.md).

## Install with Docker Compose

```bash
git clone https://github.com/Dalexen/rosings-arcade.git
cd rosings-arcade
docker compose up -d
```

Open `http://<server>:8087`. Ruffle downloads itself on first start.

## Install on ZimaOS or CasaOS

App Store › Custom install › **Import**, paste [zimaos/compose.yaml](zimaos/compose.yaml), set
`WEBMAIL_URL` to your WebMail's address (or leave it empty), Install.
Saved games are kept in `/DATA/AppData/rosings/data`.

## Who can use it

Everyone signs in. With `WEBMAIL_URL` set, that's their WebMail user name and
password (Arcade asks WebMail, and remembers a hash for 30 days so it keeps
working while WebMail is down); the administrator signs in as **admin** with
the WebMail admin password and is the only one who can change settings.
Without `WEBMAIL_URL`, Arcade asks for its own admin password on first visit.

It also **only answers home-network and VPN addresses** (192.168.x.x, 10.x.x.x,
172.16–31.x.x, and Tailscale's 100.64–127.x.x). To play away from home, use a
VPN such as [Tailscale](https://tailscale.com/). Don't forward ports 8087 or
8089 from your router.

## Home accounts

With the [Accounts](https://github.com/Dalexen/gracechurch-accounts) app, set `ACCOUNTS_URL` to its
address (for example `http://192.168.1.20:8094`) and press **Allow** next to Arcade on
Accounts' Apps page. People then sign in with their home account, and Accounts decides who
may use Arcade and who is an administrator here. Arcade keeps a scrambled copy of the list, so
sign-ins keep working while Accounts is off. Without `ACCOUNTS_URL`, Arcade works as
described above.

## Settings

All optional, as environment variables:

| Variable | Default | What it does |
| --- | --- | --- |
| `WEB_PORT` | `8087` | Port for the pages. |
| `CONTENT_PORT` | `8089` | Port for the games. Browsers must reach it at the same number. |
| `CONTENT_URL` | *(automatic)* | Only if games are reached another way, e.g. through a reverse proxy: the address browsers should use. |
| `PUBLIC_CONTENT` | *(empty)* | Outside addresses, e.g. through a Cloudflare tunnel: `arcade.example.com=https://arcade-games.example.com` (comma-separate several). Pages opened at the first address load games from the second; at home nothing changes. |
| `DATA_DIR` | `/data` | Where saved games, pictures, Ruffle and settings go. |
| `ACCOUNTS_URL` | (none) | The Accounts app's address, to sign in with home accounts (checked before `WEBMAIL_URL`). |
| `WEBMAIL_URL` | *(empty)* | WebMail's address, to sign in with WebMail accounts. Empty: Arcade has its own admin password. |
| `ALLOW_PUBLIC` | `false` | `true` answers any address (not recommended). |
| `FP_SEARCH` | Flashpoint's API | Where the catalogue comes from. |
| `FP_ZIPS`, `FP_LEGACY`, `FP_IMAGES` | Flashpoint's servers, with mirrors | Where game files and pictures come from: comma-separated lists, tried in order. |
| `RUFFLE_META` | npm's `@ruffle-rs/ruffle` | Where Ruffle is downloaded from. |

## Documentation

- [docs/how-it-works.md](docs/how-it-works.md): searching, saving, playing, and the two ports.
- [docs/files.md](docs/files.md): a guide to every file.

## The other home apps

**On its own.** Without `ACCOUNTS_URL` or `WEBMAIL_URL`, Arcade needs
nothing else: the first visit shows a welcome screen that says what it
does, and offers two ways to start: choose a password for its
administrator (then a short list of where to start), or type the address of
your Accounts app to sign in with home accounts.

**With Accounts.** People added in Accounts with a one-time password choose
their own password right on Arcade's sign-in page, at their first sign-in.

Arcade shares the "Classic Live" look and the home accounts with [Pemberley WebMail](https://github.com/Dalexen/pemberley-webmail), [Gracechurch Accounts](https://github.com/Dalexen/gracechurch-accounts), [Netherfield NetBoot](https://github.com/Dalexen/netherfield-netboot), [Longbourn Podcasts](https://github.com/Dalexen/longbourn-podcasts), [Lambton Wiki](https://github.com/Dalexen/lambton-wiki), [Meryton Network](https://github.com/Dalexen/meryton-network), [Hunsford Backups](https://github.com/Dalexen/hunsford-backups) and [Kympton Virtual Machines](https://github.com/Dalexen/kympton-vms).
Your own apps can sign people in with the same accounts through the
[Accounts API](https://github.com/Dalexen/gracechurch-accounts-api).

## License

MIT, see [LICENSE](LICENSE). The games themselves belong to their creators;
Flashpoint Archive preserves them. Ruffle is MIT / Apache-2.0 and is
downloaded at run time, not included here.
