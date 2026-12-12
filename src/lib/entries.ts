import { getCollection, type CollectionEntry } from 'astro:content';

export type SiteEntry = CollectionEntry<'pages' | 'locations' | 'events' | 'ministries' | 'courses' | 'links'>;
export const nameOf = (entry: SiteEntry) => entry.collection === 'locations' ? entry.data.name : entry.data.title;

export function pathOf(entry: SiteEntry): string {
  if (entry.collection === 'links') return '/' + entry.data.campus.id + '/links';
  if (entry.collection === 'courses') return '/courses/' + entry.id;
  if (entry.collection === 'events' || entry.collection === 'ministries') {
    const [campus, ...parts] = entry.id.split('/');
    if (campus !== entry.data.campus.id || !parts.length) {
      throw new Error('File under the referenced campus directory: ' + entry.id);
    }
    return '/' + [campus, entry.collection, ...parts].join('/');
  }
  return '/' + entry.id;
}

export async function allEntries(): Promise<SiteEntry[]> {
  const collections = await Promise.all([
    getCollection('locations'), getCollection('pages'), getCollection('ministries'),
    getCollection('events'), getCollection('courses'), getCollection('links'),
  ]);
  return collections.flat();
}
