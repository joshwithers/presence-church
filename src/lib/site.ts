import { getCollection, type CollectionEntry } from 'astro:content';
import { pathOf } from './entries';

import { siteOrigin } from '../../site.config.mjs';
export { siteOrigin };
export const social = [
  ['Instagram', 'https://www.instagram.com/presencechurchau'],
  ['YouTube', 'https://www.youtube.com/c/PresenceChurch'],
  ['Facebook', 'https://www.facebook.com/presencechurchau'],
];
export const prayerLinks = [['Prayer requests','/prayer-requests'], ['Praise reports','/praise-reports']];
export type Campus = CollectionEntry<'locations'>;
export async function getCampuses() {
  return (await getCollection('locations')).sort((a, b) => a.data.order - b.data.order || a.id.localeCompare(b.id));
}
export async function campusGivingLinks(campuses: Campus[]) {
  const pages = await getCollection('pages', page => page.id.endsWith('/giving'));
  return campuses.map(campus => {
    const page = pages.find(entry => entry.id === campus.id + '/giving');
    return page ? [campus.data.name + ' giving', pathOf(page)] : ['Contact the ' + campus.data.name + ' campus', campus.data.contactPath];
  });
}
export async function getSections(campuses: Campus[]) {
  const givingLinks = await campusGivingLinks(campuses);
  return [
    { title: 'Visit', links: [['Our locations','/#locations'], ...campuses.map(c => [c.data.name, pathOf(c)]), ['Gold Coast services','/goldcoast/services'], ['Travel and parking','/goldcoast/visit'], ['Contact us','/send-us-an-email'], ['Email news','/enewsletter']] },
    { title: 'Our church', links: [['About Presence','/about-us'], ['Upcoming events','/events'], ['Who is Jesus?','/jesus'], ['What we believe','/what-we-believe'], ['Your next step','/next'], ['Gold Coast announcements','/goldcoast/announcements']] },
    { title: 'Church life', links: [['Playgroup','/goldcoast/ministries/playgroup'],['Kids','/goldcoast/ministries/kids'],['Youth','/goldcoast/ministries/youth'],['Young adults','/youngadults'],['Business ministry','/goldcoast/ministries/business'],['Street Presence','/goldcoast/ministries/street-presence'],['Philippines missions','/philippines/missions']] },
    { title: 'Get involved', links: [['All courses','/courses'],['The Alpha Course','/courses/alpha'],['Get baptised','/baptism'],['Growth Track','/courses/growth-track'],['Connect groups','/joinconnect'],['Discipleship Academy','/pda'],['Volunteer','/vol']] },
    { title: 'Prayer', links: [...prayerLinks,['24/7 prayer ministry','/goldcoast/ministries/prayer'],['Freedom Prayer Ministry','/freedom']] },
    { title: 'Messages & giving', links: [['Weekly video','https://www.youtube.com/PresenceChurch/videos'],['Weekly podcast','https://presencechurch.buzzsprout.com/'], ...givingLinks] },
  ];
}
export function directions(c: Campus) {
  return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(c.data.latitude + ',' + c.data.longitude);
}
export function churchSchema(c: Campus) {
  const d = c.data, url = siteOrigin + '/' + c.id;
  return {
    '@type': 'Church', '@id': url + '#church', name: 'Presence Church ' + d.name,
    description: d.description, url, email: d.email, telephone: d.telephone,
    sameAs: d.profiles.length ? d.profiles.map(p => p.url) : undefined,
    hasMap: directions(c),
    address: { '@type':'PostalAddress', email:d.email, streetAddress:d.street, addressLocality:d.locality, addressRegion:d.state, postalCode:d.postcode, addressCountry:d.country },
    geo: { '@type':'GeoCoordinates', latitude:d.latitude, longitude:d.longitude },
  };
}
