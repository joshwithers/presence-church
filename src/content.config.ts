import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const pages = defineCollection({
  loader: glob({ base: './src/content/pages', pattern: '**/*.{md,mdx}' }),
  schema: z.object({ title: z.string(), description: z.string(), group: z.string() }),
});
const locations = defineCollection({
  loader: glob({ base: './src/content/locations', pattern: '*.mdx' }),
  schema: z.object({
    name: z.string(), order: z.number(), description: z.string(), region: z.string(),
    street: z.string(), locality: z.string(), state: z.string(), postcode: z.string().optional(),
    country: z.enum(['AU', 'PH']), latitude: z.number(), longitude: z.number(),
    email: z.email(), telephone: z.string().optional(), sunday: z.string(),
    photo: z.string(), photoAlt: z.string(),
  }),
});
export const collections = { pages, locations };
