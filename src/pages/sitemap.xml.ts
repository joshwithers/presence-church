import { allEntries, pathOf } from '@/lib/entries';
import { canonicalSite } from '@/lib/site';
export async function GET() {
  const paths = ['/', ...(await allEntries()).map(pathOf).sort()];
  return new Response('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + paths.map(path => '<url><loc>' + canonicalSite + path + '</loc></url>').join('') + '</urlset>', {headers:{'Content-Type':'application/xml'}});
}
