# A guide to every file

Every source file starts with a header explaining its job, and the code is
commented line by line.

| File | What it does |
| --- | --- |
| `compose.yaml` | Docker Compose for any server: builds the image, publishes ports 8087 and 8089, keeps `/data` in `./data`. |
| `zimaos/compose.yaml` | The same for ZimaOS/CasaOS import; downloads the app code from the GitHub release on first start. |
| `Dockerfile` | `node:22-alpine` and the app code. Nothing else is needed. |
| `app/server.js` | Both web servers: the pages (8087) and the games (8089). Routes, the player page, file serving with byte ranges. |
| `app/lib/config.js` | Settings from environment variables, and Flashpoint's and npm's addresses. |
| `app/lib/util.js` | HTML escaping, reading forms and cookies, responses, CSRF tokens, the home-network check, sizes. |
| `app/lib/store.js` | `library.json`: My games and the settings, written safely and in batches. |
| `app/lib/flashpoint.js` | Talks to Flashpoint's search API, caches results, ranks matches, leaves out adult-only entries, and works out each game's ZIP address and whether it plays here. |
| `app/lib/games.js` | Saving (downloads with checksum and progress, trying each mirror), removing, retrying failed downloads at start-up, finding a playing game's files in its ZIP or on the Legacy server, and the picture cache. |
| `app/lib/signin.js` | Sign-in for people, shared with the other home apps: through the Accounts app when `ACCOUNTS_URL` is set (with a scrambled copy of the list, so sign-ins work while Accounts is off), else with WebMail accounts (with a 30-day offline fallback), else Arcade's own admin password. Sign-ins are kept across restarts in `sessions.json` (hashed ids only). |
| `app/lib/zip.js` | Reads files straight out of a ZIP (including ZIP64) without unpacking it. |
| `app/lib/ruffle.js` | Downloads Ruffle from npm, checks it, and unpacks it with a small tar reader. |
| `app/lib/views.js` | The HTML of every page. |
| `app/lib/icons.js` | The shared "Classic Live" icon set and app logos. |
| `app/public/classic.css` | The shared "Classic Live" theme. |
| `app/public/style.css` | The arcade's own styles. |
| `app/public/app.js` | Confirm questions, search suggestions, live download progress bars, and moving on from the "Starting…" page to the game. |
| `app/public/player.js` | Runs on the games page (games port): the bar's Restart and Full screen buttons, and for Flash games, sets up Ruffle and points the game's requests at the saved files. |
| `app/public/icons.js` | The icon set for the browser. |
| `app/public/dialog.js` | The shared "Are you sure?" and notice boxes, drawn inside the page in the classic look (the browser's own `confirm()` pop-ups don't show in some embedded browsers). Forms with `data-confirm` ask through it. |
| `app/public/icon.svg` | The app's icon (dashboard tile and browser tab). |
