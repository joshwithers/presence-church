import { siteOrigin } from './site.config.mjs';
import { defineConfig, fontProviders } from 'astro/config';
import { imageHosts } from './src/lib/instagram-feed.mjs';
import { fileURLToPath } from 'node:url';
import { instagramBuild } from './scripts/instagram-build.mjs';
import mdx from '@astrojs/mdx';
import tailwindcss from '@tailwindcss/vite';

export const brandFonts = [{
  name: 'Westmount',
  cssVariable: '--font-wordmark',
  provider: fontProviders.local(),
  weights: [900],
  fallbacks: ['Westmount fallback', 'sans-serif'],
  optimizedFallbacks: false,
  options: {
    variants: [{ src: ['./src/assets/fonts/westmount-black.woff2'], weight: 900, style: 'normal' }],
  },
}];

export default defineConfig({
  integrations: [mdx(), instagramBuild(fileURLToPath(new URL('./src/assets/instagram/', import.meta.url)))],
  fonts: brandFonts,
  image: { remotePatterns: imageHosts.map(hostname => ({ protocol: 'https', hostname })) },
  site: siteOrigin,
  trailingSlash: 'never',
  build: { format: 'file' },
  vite: { plugins: [tailwindcss()] },
});
