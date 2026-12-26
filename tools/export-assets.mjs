/*
 * Regenerates icons, translations and covers from a checkout of the original app:
 *   node tools/export-assets.mjs ../metrowave
 * Only strings and icons used by the web version are exported. The original repository is only read.
 */
import fs from 'node:fs';
import path from 'node:path';

const source = path.resolve(process.argv[2] || '../metrowave');
const root = path.resolve(import.meta.dirname, '..');
const shared = path.join(source, 'shared/src/commonMain');
const iconDir = path.join(shared, 'kotlin/com/metrolist/shared/ui/icons');
const js = fs.readdirSync(path.join(root, 'js')).filter((f) => f.endsWith('.js') && f !== 'icons.js').map((f) => fs.readFileSync(path.join(root, 'js', f), 'utf8')).join('\n');

/* icons */
const read = (f) => fs.readFileSync(path.join(iconDir, f), 'utf8');
const sets = { Outlined: read('MetrolistIconsOutlined.kt'), Filled: read('MetrolistIconsFilled.kt'), Rounded: read('MetrolistIconsRounded.kt') };
const all = {};
for (const [set, code] of Object.entries(sets)) {
  for (const m of code.matchAll(/val (\w+): ImageVector by lazy \{\s*materialSymbol\(([\s\S]*?)\n {8}\)/g)) all[`${set}.${m[1]}`] = ['0 -960 960 960', m[2].match(/pathData = "([^"]+)"/)[1]];
}
const mirrored = read('MetrolistIcons.kt');
for (const part of mirrored.split(/object (?=Filled|Outlined|Rounded)/).slice(1)) {
  const set = part.match(/^\w+/)[0];
  for (const m of part.matchAll(/val (\w+): ImageVector by lazy \{\s*materialSymbol\(([\s\S]*?)\n {12,16}\)/g)) all[`${set}.${m[1]}`] ||= ['0 -960 960 960', m[2].match(/pathData = "([^"]+)"/)[1]];
}
all['Filled.DownloadDone'] = ['0 -960 960 960', read('SongStatusIcons.kt').match(/SongStatus\.Downloaded",\s*pathData = "([^"]+)"/)[1]];
const brand = read('MetrolistIconsBrand.kt');
for (const name of ['SoundCloud', 'YouTubeMusic', 'Spotify']) {
  const block = brand.slice(brand.search(new RegExp(`val ${name}\\b`)));
  const strings = [...block.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  const at = strings.findIndex((s) => /^M[\d. -]/.test(s));
  let d = strings[at];
  for (let i = at + 1; strings[i] && !/^[A-Z][a-z]/.test(strings[i]) && /^[MmLlHhVvCcSsQqTtAaZz]/.test(strings[i]) && block.includes(`${strings[i - 1]}" +`); i++) d += strings[i];
  all[`Brand.${name}`] = ['0 0 24 24', d, 'evenodd'];
}
const wanted = new Set([...js.matchAll(/['"`]((?:Outlined|Filled|Rounded|Default|Brand)\.\w+)['"`]/g)].map((m) => m[1]));
for (const tab of ['Home', 'Search', 'LibraryMusic']) wanted.add(`Outlined.${tab}`).add(`Filled.${tab}`);
const icons = {};
for (const name of [...wanted].sort()) {
  const [set, id] = name.split('.');
  const hit = [name, `Filled.${id}`, `Outlined.${id}`, `Rounded.${id}`].map((n) => all[n]).find(Boolean);
  if (hit) icons[name] = hit;
  else console.warn('missing icon', name);
}
fs.writeFileSync(path.join(root, 'js/icons.js'), `/* Google Material Symbols (Apache-2.0) and brand marks, exported from MetroWave by tools/export-assets.mjs */\nexport const ICONS = ${JSON.stringify(icons)};\n`);

/* translations */
const res = path.join(shared, 'composeResources');
const unescape = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').replace(/\\u([0-9a-f]{4})/gi, (_, c) => String.fromCharCode(parseInt(c, 16))).replace(/\\n/g, '\n').replace(/\\(['"@?])/g, '$1').trim();
const parse = (file) => {
  const xml = fs.readFileSync(file, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  const out = {};
  for (const m of xml.matchAll(/<string name="([^"]+)"[^>]*>([\s\S]*?)<\/string>/g)) out[m[1]] = unescape(m[2]);
  for (const m of xml.matchAll(/<plurals name="([^"]+)"[^>]*>([\s\S]*?)<\/plurals>/g)) out[m[1]] = Object.fromEntries([...m[2].matchAll(/<item quantity="(\w+)">([\s\S]*?)<\/item>/g)].map((i) => [i[1], unescape(i[2])]));
  return out;
};
const base = parse(path.join(res, 'values/strings.xml'));
const words = new Set([...js.matchAll(/['"`]([a-z][a-z0-9_]+)['"`]/g)].map((m) => m[1]));
const keys = Object.keys(base).filter((k) => words.has(k));
for (const m of js.matchAll(/\bt\('([a-z][a-z0-9_]+)'/g)) if (!base[m[1]] && !js.includes(`${m[1]}:`)) console.warn('missing string', m[1]);
fs.mkdirSync(path.join(root, 'i18n'), { recursive: true });
const index = {};
for (const dir of fs.readdirSync(res).filter((d) => d.startsWith('values')).sort()) {
  const code = dir === 'values' ? 'en' : dir.slice(7).replace(/^b\+/, '').replace('+', '-').replace(/-r([A-Z]{2})$/, '-$1');
  if (dir === 'values-en') continue;
  const file = path.join(res, dir, 'strings.xml');
  if (!fs.existsSync(file)) continue;
  const data = dir === 'values' ? base : parse(file);
  const out = Object.fromEntries(keys.filter((k) => data[k]).map((k) => [k, data[k]]));
  if (Object.keys(out).length < keys.length * 0.25) continue;
  const tag = { iw: 'he', in: 'id' }[code] || code;
  const name = new Intl.DisplayNames([tag], { type: 'language' }).of(tag);
  index[code] = name[0].toLocaleUpperCase(tag) + name.slice(1);
  fs.writeFileSync(path.join(root, 'i18n', `${code}.json`), JSON.stringify(out));
}
fs.writeFileSync(path.join(root, 'i18n/index.json'), JSON.stringify(index));

/* covers */
for (const name of ['liked', 'downloaded', 'top100']) fs.copyFileSync(path.join(res, `drawable/library_cover_${name}.webp`), path.join(root, `covers/library_cover_${name}.webp`));
console.log(`${Object.keys(icons).length} icons, ${keys.length} strings, ${Object.keys(index).length} languages`);
