// Z @fontsource vybere jen subsety latin + latin-ext a jen woff2 → src/fonts.css
// (menší, a dá se vložit přímo do jednoho HTML souboru, který jde otevřít z disku).
import { readFileSync, writeFileSync } from 'node:fs';
const faces = [['manrope','500'],['manrope','600'],['manrope','700'],['manrope','800'],['ibm-plex-mono','400'],['ibm-plex-mono','500'],['caveat','500'],['cormorant-garamond','500-italic'],['silkscreen','400'],['vt323','400']];
let out = '/* Vygenerováno scripts/gen-fonts.mjs – neupravovat ručně. */\n';
for (const [pkg, w] of faces) {
  const css = readFileSync(`node_modules/@fontsource/${pkg}/${w}.css`, 'utf8');
  for (const m of css.matchAll(/\/\* ([^*]+) \*\/\s*@font-face\s*\{[^}]*\}/g)) {
    if (!/-latin-(ext-)?\d/.test(m[1])) continue;
    out += m[0].replace(/,\s*url\([^)]*\.woff\) format\('woff'\)/g, '').replace(/url\(\.\/files\//g, `url(../node_modules/@fontsource/${pkg}/files/`) + '\n';
  }
}
writeFileSync('src/fonts.css', out);
console.log((out.match(/@font-face/g) || []).length, 'faces,', (out.match(/unicode-range/g) || []).length, 'ranges');
