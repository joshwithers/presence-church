import { allEntries, nameOf, pathOf } from '@/lib/entries';
import { siteOrigin } from '@/lib/site';

export async function GET() {
  const entries = (await allEntries()).sort((a, b) => pathOf(a).localeCompare(pathOf(b)));
  const sections = [
    ['Campuses', 'locations'], ['Church and campus pages', 'pages'], ['Events', 'events'],
    ['Ministries', 'ministries'], ['Courses', 'courses'], ['Campus links', 'links'],
  ];
  const lines = [
    '# Presence Church',
    '',
    '> Sunday services, visiting information and church life on the Gold Coast, in Toowoomba and in the Philippines.',
    '',
    'Append .md to a page path, or request the page with Accept: text/markdown. The events calendar accepts the same campus filter in either format.',
    '',
    '## Start here', '', '- [Home](' + siteOrigin + '/index.md)',
  ];
  for (const [heading, collection] of sections) {
    lines.push('', '## ' + heading, '');
    for (const entry of entries.filter(e => e.collection === collection)) {
      lines.push('- [' + nameOf(entry) + '](' + siteOrigin + pathOf(entry) + '.md): ' + entry.data.description);
    }
  }
  return new Response(lines.join('\n') + '\n', { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
