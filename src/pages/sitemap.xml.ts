import { getCollection } from 'astro:content';
import { canonicalSite } from '@/lib/site';
export async function GET() {
  const entries = [...await getCollection('pages'), ...await getCollection('locations')];
  const paths = ['/', ...entries.map(entry => '/' + entry.id).sort()];
  return new Response('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + paths.map(path => '<url><loc>' + canonicalSite + path + '</loc></url>').join('') + '</urlset>', {headers:{'Content-Type':'application/xml'}});
}
