import {
  Hct, argbFromHex, hexFromArgb, argbFromRgb, Score, QuantizerMap, MaterialDynamicColors,
  SchemeTonalSpot, SchemeVibrant, SchemeExpressive, SchemeRainbow, SchemeFruitSalad, SchemeMonochrome, SchemeNeutral, SchemeContent,
} from '@material/material-color-utilities';

const STYLES = {
  TONAL_SPOT: SchemeTonalSpot, VIBRANT: SchemeVibrant, EXPRESSIVE: SchemeExpressive, RAINBOW: SchemeRainbow,
  FRUIT_SALAD: SchemeFruitSalad, MONOCHROME: SchemeMonochrome, NEUTRAL: SchemeNeutral, CONTENT: SchemeContent,
};
const ROLES = [
  'primary', 'onPrimary', 'primaryContainer', 'onPrimaryContainer', 'inversePrimary', 'secondary', 'onSecondary', 'secondaryContainer',
  'onSecondaryContainer', 'tertiary', 'onTertiary', 'tertiaryContainer', 'onTertiaryContainer', 'background', 'onBackground', 'surface',
  'onSurface', 'surfaceVariant', 'onSurfaceVariant', 'inverseSurface', 'inverseOnSurface', 'error', 'onError', 'errorContainer',
  'onErrorContainer', 'outline', 'outlineVariant', 'surfaceContainerLowest', 'surfaceContainerLow', 'surfaceContainer',
  'surfaceContainerHigh', 'surfaceContainerHighest',
];
const colors = new MaterialDynamicColors();
const role = (name) => {
  const source = typeof colors[name] === 'function' ? colors[name]() : MaterialDynamicColors[name];
  return source;
};
export function makeScheme(seed, dark, style) {
  const Scheme = STYLES[style] || SchemeTonalSpot;
  // The app asks for the 2025 colour specification.
  const scheme = new Scheme(Hct.fromInt(argbFromHex(seed)), dark, 0, '2025');
  const out = {};
  for (const name of ROLES) out[name.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())] = hexFromArgb(role(name).getArgb(scheme));
  return out;
}
export function scoreSeed(rgba) {
  const pixels = [];
  for (let i = 0; i < rgba.length; i += 4) if (rgba[i + 3] >= 128) pixels.push(argbFromRgb(rgba[i], rgba[i + 1], rgba[i + 2]));
  return hexFromArgb(Score.score(QuantizerMap.quantize(pixels), { fallbackColorARGB: 0xff4285f4 })[0]);
}
