import { defineConfig } from 'vite';

export default defineConfig({
  root: import.meta.dirname,
  // Relative, because GitHub Pages serves the site from a subfolder.
  base: './',
  build: { outDir: '../_site', emptyOutDir: true, target: 'es2022' },
  server: { fs: { allow: ['..'] } }
});
