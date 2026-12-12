import type { APIRoute } from 'astro';
import sharp from 'sharp';
import { allEntries, pathOf } from '@/lib/entries';
import { siteOrigin } from '@/lib/site';
import { shareQrPath } from '@/lib/share.mjs';
import { qrMatrix } from '@/lib/qr/matrix.mjs';

export async function getStaticPaths() {
  const entries = await allEntries();
  const pages = ['/', '/404', ...entries.map(pathOf)].map(path => ({path, campus: ''}));
  for (const entry of entries) {
    if (entry.collection === 'locations') pages.push({path: '/events', campus: entry.id});
  }
  return pages.flatMap(({path, campus}) => {
    const url = new URL(path, siteOrigin);
    if (campus) url.searchParams.set('campus', campus);
    return ['png', 'svg'].map(format => ({
      params: {asset: shareQrPath(path, format, campus).slice('/share-qr/'.length)},
      props: {url: url.href, format},
    }));
  });
}

export const GET: APIRoute = async ({props}) => {
  const matrix = qrMatrix(props.url);
  const size = matrix.length + 8; // Four clear modules on every side.
  const pixels = size * 24;
  const path = matrix.flatMap((row, y) => {
    const runs = row.map(Number).join('').matchAll(/1+/g);
    return Array.from(runs, run => 'M' + (run.index + 4) + ' ' + (y + 4) + 'h' + run[0].length + 'v1h-' + run[0].length + 'z');
  }).join('');
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + pixels + '" height="' + pixels +
    '" viewBox="0 0 ' + size + ' ' + size + '" shape-rendering="crispEdges">' +
    '<rect width="100%" height="100%" fill="white"/><path d="' + path + '"/></svg>';
  if (props.format === 'svg') return new Response(svg, {headers: {'Content-Type': 'image/svg+xml'}});
  const png = await sharp(Buffer.from(svg)).png({palette: true, colours: 2}).toBuffer();
  return new Response(new Uint8Array(png), {headers: {'Content-Type': 'image/png'}});
};
