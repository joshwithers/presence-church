import { defineConfig } from 'astro/config';
import { imageHosts } from './src/lib/instagram-feed.mjs';
import mdx from '@astrojs/mdx';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  integrations: [mdx()],
  image: { remotePatterns: imageHosts.map(hostname => ({ protocol: 'https', hostname })) },
  site: 'https://www.presence.org.au',
  trailingSlash: 'never',
  build: { format: 'file' },
  vite: { plugins: [tailwindcss()] },
});
