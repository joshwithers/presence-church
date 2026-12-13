import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import { brandFonts } from '../astro.config.mjs';

export default defineConfig({
  srcDir: './crm/ui',
  outDir: './crm/dist',
  publicDir: './crm/public',
  cacheDir: './node_modules/.astro-crm',
  fonts: brandFonts,
  build: { inlineStylesheets: 'never' },
  vite: { plugins: [tailwindcss()], build: { assetsInlineLimit: 0 } },
});
