import { defineConfig, type Plugin } from 'vite';

/**
 * Build = jeden soubor dist/index.html (JS, CSS, fonty, masky i worker vložené).
 * Chrome z file:// nenačte modulové skripty, workery ani fetch ze souborů vedle,
 * takže jen takhle jde aplikace spustit dvojklikem bez serveru (USB, výstava, offline).
 * Na serveru (HF static Space) funguje stejně.
 */
function singleFile(): Plugin {
  return {
    name: 'kytice-single-file',
    apply: 'build',
    enforce: 'post',
    generateBundle(_, bundle) {
      const html = bundle['index.html'];
      if (!html || html.type !== 'asset') return;
      let src = String(html.source);
      for (const [name, item] of Object.entries(bundle)) {
        if (item.type === 'chunk' && item.isEntry) {
          const re = new RegExp(`<script[^>]*src="[^"]*${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*></script>`);
          const code = item.code.replace(/<\/script/gi, '<\\/script');
          // skript na konec body, ať je DOM hotový stejně jako u odloženého modulu
          src = src.replace(re, '').replace('</body>', () => `<script type="module">${code}</script>\n</body>`);
          delete bundle[name];
        } else if (item.type === 'asset' && name.endsWith('.css')) {
          const re = new RegExp(`<link[^>]*href="[^"]*${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*>`);
          src = src.replace(re, () => `<style>${String(item.source)}</style>`);
          delete bundle[name];
        }
      }
      const left = Object.keys(bundle).filter(n => n !== 'index.html');
      if (left.length) this.warn('Nevložené soubory: ' + left.join(', '));
      html.source = src;
    },
  };
}

export default defineConfig({
  base: './',
  server: { port: 5173, strictPort: true },
  worker: { format: 'iife' },
  plugins: [singleFile()],
  build: {
    target: 'es2022',
    assetsInlineLimit: () => true,
    cssCodeSplit: false,
    modulePreload: false,
    chunkSizeWarningLimit: 4000,
  },
});
