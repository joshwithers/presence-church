import { siteOrigin } from '@/lib/site';
export function GET() {
  return new Response('# Agent guide: ' + siteOrigin + '/llms.txt\nUser-agent: *\nAllow: /\nSitemap: ' + siteOrigin + '/sitemap.xml\n');
}
