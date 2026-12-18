# Rosings Arcade

Browse, save and play preserved web games on your own server.
Rosings Arcade searches the [Flashpoint Archive](https://flashpointarchive.org/)
(more than 200,000 web games and animations), downloads the ones you pick to
your server, and plays Flash and HTML5 games right in the browser.

- **Search** the whole Flashpoint catalogue by name, developer, tag or platform, or let it pick at random.
- **Save** a game once; after that it plays from your server, even if Flashpoint is offline. Downloads are checked against Flashpoint's SHA-256.
- **Play** Flash games with [Ruffle](https://ruffle.rs/), the open-source Flash Player, and HTML5 games directly.
- Other platforms (Shockwave, Unity, Java…) can be saved for safekeeping and played on a PC with the Flashpoint launcher.
- A classic late-2000s look (the "Classic Live" theme shared with [Pemberley WebMail](https://github.com/Dalexen/pemberley-webmail) and [Netherfield NetBoot](https://github.com/Dalexen/netherfield-netboot)).
- Plain Node.js with no npm packages; every line is commented.

Rosings Arcade is an independent project. It isn't made by, or affiliated
with, Flashpoint Archive or Ruffle. Please consider
[supporting Flashpoint](https://flashpointarchive.org/), whose volunteers
preserve these games.

## How it works

```
 you search ──► Flashpoint's public catalogue (flashpointarchive.org/api/search)
 you press Play
   ├─ the server downloads the game's ZIP from Flashpoint, once, and checks it
   └─ the Play page opens the game in a frame from the "games" port (8089)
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

App Store › Custom install › **Import**, paste [zimaos/compose.yaml](zimaos/compose.yaml), Install.
Saved games are kept in `/DATA/AppData/rosings/data`.

## Who can use it

There is no password: anyone who can reach the server can use it. So it
**only answers home-network and VPN addresses** (192.168.x.x, 10.x.x.x,
172.16–31.x.x, and Tailscale's 100.64–127.x.x). To play away from home, use a
VPN such as [Tailscale](https://tailscale.com/). Don't forward ports 8087 or
8089 from your router.

## Settings

All optional, as environment variables:

| Variable | Default | What it does |
| --- | --- | --- |
| `WEB_PORT` | `8087` | Port for the pages. |
| `CONTENT_PORT` | `8089` | Port for the games. Browsers must reach it at the same number. |
| `CONTENT_URL` | *(automatic)* | Only if games are reached another way, e.g. through a reverse proxy: the address browsers should use. |
| `DATA_DIR` | `/data` | Where saved games, pictures, Ruffle and settings go. |
| `ALLOW_PUBLIC` | `false` | `true` answers any address. Only behind your own sign-in. |
| `FP_SEARCH`, `FP_ZIPS`, `FP_LEGACY`, `FP_IMAGES` | Flashpoint's servers | Where the catalogue, game files and pictures come from. |
| `RUFFLE_META` | npm's `@ruffle-rs/ruffle` | Where Ruffle is downloaded from. |

## Documentation

- [docs/how-it-works.md](docs/how-it-works.md): searching, saving, playing, and the two ports.
- [docs/files.md](docs/files.md): a guide to every file.

## License

MIT, see [LICENSE](LICENSE). The games themselves belong to their creators;
Flashpoint Archive preserves them. Ruffle is MIT / Apache-2.0 and is
downloaded at run time, not included here.
