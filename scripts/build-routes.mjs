import { glob, readFile, writeFile } from 'node:fs/promises';
import { compilePage } from './page-markdown.mjs';
import { pageMarkdown } from '../worker/markdown.mjs';
import { parse } from 'parse5';
import definitions from '../src/data/forms.json' with { type: 'json' };

const paths = [];
const markdownPages = {};
const buildDate = new Date();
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
  const html = new TextDecoder('utf-8', {fatal:true}).decode(await readFile('dist/' + file));
  const path = file === 'index.html' ? '/' : '/' + file.slice(0,-5);
  const document = parse(html);
  const plan = compilePage(document, path);
  const markdown = pageMarkdown(plan, new URLSearchParams(), buildDate);
  await writeFile('dist/' + file.slice(0,-5) + '.md', markdown, 'utf8');
  markdownPages[path] = plan.parts.length ? plan : null;
  if (html.includes('data-event-until=')) paths.push(path);
  if (html.includes('action="/forms/')) inspect(document, path);
}
for (const id of Object.keys(definitions)) if (!forms[id]) throw new Error('Unrendered form: ' + id);
await writeFile('.astro/form-routes.json', JSON.stringify(forms) + '\n');
await writeFile('.astro/calendar-routes.json', JSON.stringify(paths.sort()) + '\n');
await writeFile('.astro/markdown-routes.json', JSON.stringify(markdownPages) + '\n');
