import { glob, readFile, writeFile } from 'node:fs/promises';

const paths = [];
for await (const file of glob('**/*.html', {cwd: 'dist'})) {
  const html = await readFile('dist/' + file, 'utf8');
  if (html.includes('data-event-until=')) {
    paths.push(file === 'index.html' ? '/' : '/' + file.slice(0, -5));
  }
}
await writeFile('.astro/calendar-routes.json', JSON.stringify(paths.sort()) + '\n');
