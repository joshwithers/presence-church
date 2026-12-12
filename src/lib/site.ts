import type { CollectionEntry } from 'astro:content';

export const canonicalSite = 'https://www.presence.org.au';
export const demoSite = 'https://presence-church-demo.withersco.workers.dev';
export const publicSite = import.meta.env.PUBLIC_DEPLOYMENT === 'production' ? canonicalSite : demoSite;
export const social = [
  ['Instagram', 'https://www.instagram.com/presencechurchau'],
  ['YouTube', 'https://www.youtube.com/c/PresenceChurch'],
  ['Facebook', 'https://www.facebook.com/presencechurchau'],
];
export const sections = [
  { title: 'Visit', links: [['Our locations','/#locations'], ['Gold Coast services','/goldcoast/services'], ['Travel and parking','/goldcoast/visit'], ['Contact us','/send-us-an-email'], ['Email news','/enewsletter']] },
  { title: 'Our church', links: [['About Presence','/about-us'], ['Upcoming events','/events'], ['Who is Jesus?','/jesus'], ['What we believe','/what-we-believe'], ['Your next step','/next'], ['Gold Coast announcements','/goldcoast/announcements']] },
  { title: 'Church life', links: [['Playgroup','/goldcoast/ministries/playgroup'],['Kids','/goldcoast/ministries/kids'],['Youth','/goldcoast/ministries/youth'],['Young adults','/youngadults'],['Business ministry','/goldcoast/ministries/business'],['Street Presence','/goldcoast/ministries/street-presence'],['Philippines missions','/philippines/missions']] },
  { title: 'Get involved', links: [['All courses','/courses'],['The Alpha Course','/courses/alpha'],['Get baptised','/baptism'],['Growth Track','/courses/growth-track'],['Connect groups','/joinconnect'],['Discipleship Academy','/pda'],['Volunteer','/vol']] },
  { title: 'Prayer', links: [['Prayer request or praise report','/prayer-requestpraise-report'],['24/7 prayer ministry','/goldcoast/ministries/prayer'],['Freedom Prayer Ministry','/freedom']] },
  { title: 'Messages & giving', links: [['Weekly video','https://www.youtube.com/PresenceChurch/videos'],['Weekly podcast','https://presencechurch.buzzsprout.com/'],['Gold Coast giving','/goldcoast/giving'],['Toowoomba giving','/toowoomba/giving']] },
];
export type Campus = CollectionEntry<'locations'>;
export const byOrder = (a: Campus, b: Campus) => a.data.order - b.data.order;
export function directions(c: Campus) {
  return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(c.data.latitude + ',' + c.data.longitude);
}
export function churchSchema(c: Campus) {
  const d = c.data, url = canonicalSite + '/' + c.id;
  return {
    '@type': 'Church', '@id': url + '#church', name: 'Presence Church ' + d.name,
    description: d.description, url, email: d.email, telephone: d.telephone,
    sameAs: d.profiles.length ? d.profiles.map(p => p.url) : undefined,
    hasMap: directions(c),
    address: { '@type':'PostalAddress', email:d.email, streetAddress:d.street, addressLocality:d.locality, addressRegion:d.state, postalCode:d.postcode, addressCountry:d.country },
    geo: { '@type':'GeoCoordinates', latitude:d.latitude, longitude:d.longitude },
  };
}
