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
  { title: 'Visit', links: [['Our locations','/#locations'], ['Church services','/church-services'], ['Travel and parking','/visitus'], ['Contact us','/send-us-an-email'], ['Email news','/enewsletter']] },
  { title: 'Our church', links: [['About Presence','/about-us'], ['Our services','/service'], ['Who is Jesus?','/jesus'], ['What we believe','/what-we-believe'], ['Your next step','/next'], ['In service','/inservice']] },
  { title: 'Church life', links: [['Playgroup','/playgroup'],['Kids','/kids'],['Youth','/youth'],['Young adults','/youngadults'],['Business ministry','/pbm'],['Street Presence','/streets'],['Philippines mission trip','/missions']] },
  { title: 'Get involved', links: [['The Alpha Course','/alphacourse'],['Get baptised','/baptism'],['Growth Track','/gtc'],['Connect groups','/joinconnect'],['Discipleship Academy','/pda'],['Volunteer','/vol']] },
  { title: 'Prayer', links: [['Prayer request or praise report','/prayer-requestpraise-report'],['24/7 prayer ministry','/prayer'],['Freedom Prayer Ministry','/freedom']] },
  { title: 'Messages & giving', links: [['Weekly video','https://www.youtube.com/PresenceChurch/videos'],['Weekly podcast','https://presencechurch.buzzsprout.com/'],['Give','/give'],['Toowoomba giving','/twgive']] },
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
    parentOrganization: { '@id': canonicalSite + '/#organisation' }, hasMap: directions(c),
    address: { '@type':'PostalAddress', streetAddress:d.street, addressLocality:d.locality, addressRegion:d.state, postalCode:d.postcode, addressCountry:d.country },
    geo: { '@type':'GeoCoordinates', latitude:d.latitude, longitude:d.longitude },
  };
}
