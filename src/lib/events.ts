import { getCollection } from 'astro:content';

export async function calendarEvents(campus?: string) {
  const events = await getCollection('events', entry => !campus || entry.data.campus.id === campus);
  return events.sort((a,b) => a.data.startsOn.localeCompare(b.data.startsOn) || a.data.title.localeCompare(b.data.title));
}
