# MetroWave PWA

A web version of [MetroWave](https://github.com/metrowave-app/metrowave), ported from Kotlin Multiplatform. It runs on iOS without installing anything through AltStore or other unofficial sources.

## Deploying to Cloudflare Pages

1. Cloudflare Dashboard → Workers & Pages → Create → Pages → Upload assets.
2. Upload the whole folder (including `_worker.js`) and publish.

There is no build step, no environment variables and no database. When connecting through GitHub, leave the build command empty and set the output directory to `/`.

`_worker.js` is required: the browser cannot query the music services on its own. Plain static hosting (such as GitHub Pages) will show the interface, but no music.

YouTube Music playback asks the worker for an InnerTube audio stream (`POST /api/yt/stream`) and then plays it through `/api/media`, because the stream addresses are tied to the server that requested them. The worker keeps a YouTube visitor session, retries challenged catalogue and player calls, caches a resolved stream for a short time, and only then tries public Piped or Invidious audio URLs. Video mode still uses the official YouTube embed.

On an iPhone, open the site in Safari, then tap Share → Add to Home Screen.

The repository also works as a Cloudflare Worker deployed from Git: the deploy command is `npx wrangler deploy`, and the settings are in `wrangler.jsonc`.

## Structure

| File | Role |
| :--- | :--- |
| `_worker.js` | forwards requests to SoundCloud, YouTube Music, Spotify and add-ons, and resolves YouTube audio streams |
| `js/api.js` | music sources, track matching, lyrics |
| `js/player.js` | playback, queue, downloads, history |
| `js/nowplaying.js` | mini player, full player, queue, lyrics |
| `js/screens.js`, `js/settings.js` | screens and settings |
| `tools/export-assets.mjs` | exports icons, translations and covers from the original repo |

After changing files, bump `VERSION` in `sw.js`, otherwise installed apps will stay on the old version.

## GitHub Pages

The workflow in `.github/workflows/pages.yml` publishes the app to GitHub Pages on every push to `main`. It copies only the static files, so `_worker.js` is not served. GitHub Pages cannot run the worker, so the music features need it deployed elsewhere:

1. Deploy this repository to Cloudflare (`npx wrangler deploy`). Note the address, for example `https://pwa.your-account.workers.dev`.
2. In the repository settings, under Pages, set the source to **GitHub Actions**.
3. Under Settings → Secrets and variables → Actions → Variables, add `WORKER_URL` with the production worker address, for example `https://pwa-6qy.pages.dev`, without a slash at the end. Do not use a branch preview alias.
4. Run the **GitHub Pages** workflow, or push to `main`.

If `WORKER_URL` is unset, the workflow uses `https://pwa-6qy.pages.dev`. The worker allows requests from `https://metrowave-app.github.io` (see `ORIGINS` in `_worker.js`). After changing `_worker.js`, redeploy the Cloudflare project so GitHub Pages picks up stream resolution. If `/api/yt/stream` is missing, YouTube songs fall back to the official embed. A failed stream response includes the InnerTube and fallback attempts so the 502 can be diagnosed.

## License

[MIT](LICENSE). Parts ported from MetroWave and Metrolist remain under GPL-3.0. See [NOTICE.md](NOTICE.md) for details.
