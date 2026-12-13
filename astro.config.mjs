import { siteOrigin } from './site.config.mjs';
import { defineConfig, fontProviders } from 'astro/config';
import { imageHosts } from './src/lib/instagram-feed.mjs';
import mdx from '@astrojs/mdx';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  integrations: [mdx()],
  fonts: [{
    name: 'Westmount',
    cssVariable: '--font-wordmark',
    provider: fontProviders.local(),
    weights: [700],
    options: {
      variants: [{ src: ['./src/assets/fonts/westmount-bold.woff2'], weight: 700, style: 'normal' }],
    },
  }],
  image: { remotePatterns: imageHosts.map(hostname => ({ protocol: 'https', hostname })) },
  site: siteOrigin,
  trailingSlash: 'never',
  build: { format: 'file' },
  vite: { plugins: [tailwindcss()] },
});
