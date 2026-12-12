import { glob, readFile, writeFile } from 'node:fs/promises';
import { parse } from 'parse5';
import definitions from '../src/data/forms.json' with { type: 'json' };

const paths = [];
const forms = {};
function inspect(node, path, window) {
  const attrs = Object.fromEntries((node.attrs || []).map(a => [a.name,a.value]));
  if (attrs['data-event-until']) window = { until:attrs['data-event-until'], zone:attrs['data-event-zone'] };
  if (node.tagName === 'form' && attrs.action?.startsWith('/forms/')) {
    const id = attrs.action.slice('/forms/'.length);
    if (!Object.hasOwn(definitions,id)) throw new Error('Unknown church form ' + id);
    if (forms[id] && (forms[id].until !== window?.until || forms[id].zone !== window?.zone)) {
      throw new Error('Inconsistent registration window for ' + id);
    }
    if (!forms[id] || path.includes('/events/')) forms[id] = { path, ...window };
  }
  for (const child of node.childNodes || []) inspect(child, path, window);
}
for await (const file of glob('**/*.html', {cwd: 'dist'})) {
  const html = await readFile('dist/' + file, 'utf8');
  const path = file === 'index.html' ? '/' : '/' + file.slice(0,-5);
  if (html.includes('data-event-until=')) paths.push(path);
  if (html.includes('action="/forms/')) inspect(parse(html), path);
}
for (const id of Object.keys(definitions)) if (!forms[id]) throw new Error('Unrendered form: ' + id);
await writeFile('.astro/form-routes.json', JSON.stringify(forms) + '\n');
await writeFile('.astro/calendar-routes.json', JSON.stringify(paths.sort()) + '\n');
