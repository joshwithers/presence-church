import { canonicalSite } from '@/lib/site';
export function GET() {
  return new Response('User-agent: *\nAllow: /\nSitemap: ' + canonicalSite + '/sitemap.xml\n');
}
