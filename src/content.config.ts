import { defineCollection, reference } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const load = (name: string) => glob({ base: './src/content/' + name, pattern: '**/*.{md,mdx}' });
const article = z.object({ title: z.string(), description: z.string(), group: z.string() });
const pages = defineCollection({ loader: load('pages'), schema: article });
const courses = defineCollection({ loader: load('courses'), schema: article });
const ministries = defineCollection({
  loader: load('ministries'), schema: article.extend({ campus: reference('locations') }),
});
const events = defineCollection({
  loader: load('events'),
  schema: ({ image }) => z.object({
    title: z.string(), description: z.string(), campus: reference('locations'),
    category: z.string().trim().min(1).optional(), startsOn: z.iso.date(), expiresOn: z.iso.date(), time: z.string(), venue: z.string(),
    expandOnCampus: z.boolean().default(false),
    poster: image().optional(), posterAlt: z.string().min(1).optional(),
  }).refine(e => e.expiresOn >= e.startsOn, 'An event must remain visible through its start date.')
    .refine(e => !!e.poster === !!e.posterAlt, 'Provide both a poster and its accessible description.'),
});
const links = defineCollection({
  loader: load('links'),
  schema: z.object({
    title: z.string(), description: z.string(), campus: reference('locations'),
    givingPage: reference('pages').optional(),
  }).refine(entry => !entry.givingPage || entry.givingPage.id === entry.campus.id + '/giving',
    'Use the giving page for this campus.'),
});
const news = defineCollection({
  loader: load('news'),
  schema: z.object({ title: z.string().min(1), campus: reference('locations'), expiresOn: z.iso.date() }),
});
const locations = defineCollection({
  loader: load('locations'),
  schema: z.object({
    name: z.string(), order: z.number(), description: z.string(), region: z.string(),
    timeZone: z.string().refine(zone => {
      try { new Intl.DateTimeFormat('en', { timeZone: zone }); return true; }
      catch { return false; }
    }, 'Use an IANA time zone.'),
    street: z.string(), locality: z.string(), state: z.string(), postcode: z.string().optional(),
    country: z.enum(['AU', 'PH']), latitude: z.number(), longitude: z.number(),
    contactPath: z.string().startsWith('/'),
    profiles: z.array(z.object({ name: z.string(), url: z.url({protocol: /^https$/}) })).default([]),
    email: z.email(), telephone: z.string().optional(), sunday: z.string(),
    photo: z.string(), photoAlt: z.string(),
  }),
});
export const collections = { pages, locations, events, ministries, courses, links, news };
