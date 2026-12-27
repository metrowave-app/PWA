# MetroWave PWA

A web version of [MetroWave](https://github.com/metrowave-app/metrowave), ported from Kotlin Multiplatform. It runs on iOS without installing anything through AltStore or other unofficial sources.

## Deploying to Cloudflare Pages

1. Cloudflare Dashboard → Workers & Pages → Create → Pages → Upload assets.
2. Upload the whole folder (including `_worker.js`) and publish.

There is no build step, no environment variables and no database. When connecting through GitHub, leave the build command empty and set the output directory to `/`.

`_worker.js` is required: the browser cannot query the music services on its own. Plain static hosting (such as GitHub Pages) will show the interface, but no music.

On an iPhone, open the site in Safari, then tap Share → Add to Home Screen.

The repository also works as a Cloudflare Worker deployed from Git: the deploy command is `npx wrangler deploy`, and the settings are in `wrangler.jsonc`.

## Structure

| File | Role |
| :--- | :--- |
| `_worker.js` | forwards requests to SoundCloud, YouTube Music, Spotify and add-ons |
| `js/api.js` | music sources, track matching, lyrics |
| `js/player.js` | playback, queue, downloads, history |
| `js/nowplaying.js` | mini player, full player, queue, lyrics |
| `js/screens.js`, `js/settings.js` | screens and settings |
| `tools/export-assets.mjs` | exports icons, translations and covers from the original repo |

After changing files, bump `VERSION` in `sw.js`, otherwise installed apps will stay on the old version.

## Hosting outside Cloudflare

`_worker.js` does not run on GitHub Pages. Deploy this repository to Cloudflare Pages, then, in the copy hosted elsewhere, enter the address of that deployment in `js/config.js`. Add that site's domain to the `ORIGINS` list in `_worker.js`.

## License

[MIT](LICENSE). Parts ported from MetroWave and Metrolist remain under GPL-3.0. See [NOTICE.md](NOTICE.md) for details.
