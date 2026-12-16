# Kytice z ruky

Webový nástroj, který vezme ruční kresbu kytky (nebo fotku skutečné květiny), vytáhne z ní tvar a vykreslí ho ve třech shaderových vrstvách: **LINKA**, **PLOCHA**, **PODKLAD** a k tomu globální **efekty**. Výsledek jde rozpohybovat (kreslení tah po tahu → rozkvět → přání), uložit jako PNG/WebM nebo poslat jako odkaz, který se obdarovanému přehraje jako dárek.

Běží celý v prohlížeči (WebGL2 + Web Worker), bez serveru a offline.

![Presety](docs/screens/preset-01-tisk.png)

## Spuštění

Jen vyzkoušet: otevři `dist/index.html` dvojklikem (viz Build).

Vývoj (potřeba Node.js 20+, a projekt na lokálním disku – na Google Disku `npm install` neprojde):

```powershell
npm install
npm run dev
```

Otevře se na <http://localhost:5173/>.

| Adresa | Co dělá |
|---|---|
| `/` | editor (autosave do localStorage) |
| `/#k=…` | dárkový režim – sdílený odkaz, přehraje animaci |
| `/?kiosk` | výstavní smyčka presetů, po 60 s nečinnosti reset |

## Build

```powershell
npm run build
npm run preview
```

`npm run build` nejdřív zkontroluje typy (`tsc --noEmit`) a pak vytvoří **jediný soubor `dist/index.html`** (~1 MB). JS, CSS, fonty (latin + latin-ext, `scripts/gen-fonts.mjs`), masky kytek i extrakční worker jsou vložené přímo v něm.

**Spuštění bez serveru:** `dist/index.html` stačí otevřít dvojklikem v Chromu/Edgi, funguje i z USB a bez internetu. Chrome z `file://` nenačte samostatné modulové skripty, workery ani soubory vedle, proto je všechno v jednom souboru. Test: `node scripts/filetest.mjs` (otevře `dist/index.html` přes `file://` v systémovém Chromu).

## Nasazení na Hugging Face (static Space)

1. Na huggingface.co → **New Space** → SDK **Static** → název např. `kytice-z-ruky`.
2. Sestav projekt: `npm run build`.
3. Do `dist/` zkopíruj hlavičku Space ze `hf-space/README.md` (jen YAML hlavička, kterou Space potřebuje):

```powershell
Copy-Item hf-space\README.md dist\README.md
```

4. Nahraj obsah `dist/` do kořene Space (CLI `huggingface_hub`, přihlášení přes `hf auth login`):

```powershell
hf upload <uživatel>/kytice-z-ruky dist . --repo-type=space
```

Alternativně přes web: Space → **Files** → **Add file → Upload files** a nahrát `dist/index.html` a `dist/README.md`.

Sdílené odkazy pak mají tvar `https://<uživatel>-kytice-z-ruky.static.hf.space/#k=…`.

## Ovládání

| Klávesa | Akce |
|---|---|
| Space | nová variace (mírná odchylka parametrů) |
| P | přehrát animaci |
| Ctrl+O / přetažení / Ctrl+V | nahrát kresbu nebo fotku |
| Ctrl+S | export PNG |
| Ctrl+Z / Ctrl+Y (Ctrl+Shift+Z) | zpět / znovu |
| H | skrýt panel |
| F | fullscreen |
| Del | smazat vybranou kytku |

Na plátně: tažení = posun, rohy = měřítko, kulatý úchyt = otočení, text přání jde přetáhnout.

## Jak to funguje

- **Extrakce** (`src/extract/`, ve Web Workeru) – port `extract.py`: odhad pozadí, normalizace, práh, filtr komponent → skeleton (Zhang–Suen) → trasování tahů → RDP → pořadí kreslení. U fotky květiny: vzdálenost v Lab od barvy okraje + Otsu, linky z hran (Sobel + NMS + hystereze). Pole vzdáleností přesnou EDT (R = plocha, G = linka, B = vzdálenost od tahů pro rozkvět).
- **Vrstvy** (`src/layers/`) – každý styl je jeden modul `{ id, label, params, frag, draw? }`. Uniformy shaderu i ovládací prvky panelu se generují ze stejného schématu parametrů (`src/schema.ts`), takže nový styl = nový soubor bez úprav UI.
- **Render** (`src/render/`) – tenký wrapper nad WebGL2, ping-pong FBO, skládání vrstev s krytím a režimem prolnutí, pak řetěz efektů.
- **Sdílení** (`src/share/codec.ts`) – jen aktivní styly + vlastní kresby jako kvantované delta-varint cesty → deflate → base64url; cíl < 8 KB, jinak se cesty zjednoduší.

## Screenshoty

`docs/screens/` – všech 10 presetů a každý styl vrstvy zvlášť. Přegenerování (běžící `npm run dev`, používá systémový Edge/Chrome):

```powershell
npm run shots -- http://localhost:5173/ docs/screens all
```

`docs/test/kresba-foto.jpg` – syntetická „vyfocená kresba“ (papír na stole) pro test extrakce.
