# MetroWave PWA

Wersja webowa [MetroWave](https://github.com/metrowave-app/metrowave) przeniesiona z Kotlin Multiplatform. Działa na iOS bez instalacji z AltStore i innych nieautoryzowanych źródeł.

## Wdrożenie na Cloudflare Pages

1. Cloudflare Dashboard → Workers & Pages → Create → Pages → Upload assets.
2. Wrzuć cały folder (razem z `_worker.js`) i opublikuj.

Nie ma kroku budowania, zmiennych środowiskowych ani bazy danych. Przy połączeniu z GitHubem zostaw puste polecenie budowania, a katalog wyjściowy ustaw na `/`.

`_worker.js` jest wymagany: przeglądarka nie może sama pytać serwisów muzycznych. Zwykły hosting plików (np. GitHub Pages) pokaże interfejs, ale bez muzyki.

Na iPhonie otwórz stronę w Safari, a potem Udostępnij → Do ekranu początkowego.

Repozytorium działa też jako Cloudflare Worker z Gita: polecenie wdrożenia `npx wrangler deploy`, ustawienia są w `wrangler.jsonc`.

## Struktura

| Plik | Rola |
| :--- | :--- |
| `_worker.js` | przekazywanie zapytań do SoundCloud, YouTube Music, Spotify i dodatków |
| `js/api.js` | źródła muzyki, dopasowywanie nagrań, teksty |
| `js/player.js` | odtwarzanie, kolejka, pobieranie, historia |
| `js/nowplaying.js` | mini odtwarzacz, pełny odtwarzacz, kolejka, teksty |
| `js/screens.js`, `js/settings.js` | ekrany i ustawienia |
| `tools/export-assets.mjs` | eksport ikon, tłumaczeń i okładek z oryginalnego repo |

Po zmianie plików podnieś `VERSION` w `sw.js`, inaczej zainstalowane aplikacje zostaną przy starej wersji.

## Hosting poza Cloudflare

Na GitHub Pages `_worker.js` nie działa. Wdróż to repozytorium na Cloudflare Pages, a w kopii na innej stronie wpisz adres tego wdrożenia w `js/config.js`. Domenę tej strony dopisz do listy `ORIGINS` w `_worker.js`.

## Licencja

[MIT](LICENSE). Części przeniesione z MetroWave i Metrolist pozostają na GPL-3.0, szczegóły są w [NOTICE.md](NOTICE.md).
