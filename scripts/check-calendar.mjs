import assert from 'node:assert/strict';
import { parse } from 'parse5';
import { unstable_dev } from 'wrangler';

const worker = await unstable_dev('scripts/fixtures/calendar-worker.mjs', {
  config: 'wrangler.jsonc', local: true, port: 0, inspectorPort: 0, logLevel: 'error',
  experimental: { disableExperimentalWarning: true, watch: false },
});
async function getAt(path, now, options = {}) {
  const headers = { 'X-Test-Now': now, ...options.headers };
  const response = await worker.fetch(path, { ...options, headers, redirect: 'manual' });
  assert.equal(response.status, 200, path);
  assert.equal(response.headers.get('Cache-Control'), 'no-store', path);
  assert.equal(response.headers.has('ETag'), false, path);
  return response.text();
}

function elements(node, tag) {
  return [
    ...(node.tagName === tag ? [node] : []),
    ...(node.childNodes ?? []).flatMap(child => elements(child, tag)),
  ];
}
function attribute(node, name) {
  return node.attrs.find(attr => attr.name === name)?.value;
}
function textOf(node) {
  return node.value ?? (node.childNodes ?? []).map(textOf).join('');
}
function eventCards(page) {
  return elements(page, 'a').filter(node => attribute(node, 'class')?.split(' ').includes('event-card'));
}

async function checkLocationLinks() {
  const now = '2026-12-12T03:00:00Z';
  const directory = parse(await getAt('/events', now));
  const nav = page => elements(page, 'nav').find(node => attribute(node, 'aria-label') === 'Events by location');
  const links = elements(nav(directory), 'a');
  const current = page => elements(nav(page), 'a').filter(node => attribute(node, 'aria-current') === 'page').map(textOf);
  assert.deepEqual(links.map(textOf), ['All locations', 'Gold Coast', 'Toowoomba', 'Philippines']);
  assert.deepEqual(current(directory), ['All locations']);
  assert.equal(attribute(links[0], 'href'), '/events');
  assert.equal(elements(directory, 'form').filter(node => attribute(node, 'action') === '/events').length, 0);

  const allLinks = eventCards(directory).map(card => attribute(card, 'href'));
  const campusLinks = [];
  for (const link of links.slice(1)) {
    const url = attribute(link, 'href');
    const campus = new URL(url, 'https://example.com').searchParams.get('campus');
    assert(campus);
    const filtered = parse(await getAt(url, now));
    assert.deepEqual(current(filtered), [textOf(link)]);
    const local = await worker.fetch('/' + campus + '/events', { headers: { 'X-Test-Now': now } });
    assert.equal(local.status, 200);
    const localCards = eventCards(parse(await local.text()));
    const filteredCards = eventCards(filtered);
    const paths = localCards.map(card => attribute(card, 'href'));
    assert.deepEqual(filteredCards.map(card => attribute(card, 'href')), paths);
    for (const card of [...filteredCards, ...localCards, ...eventCards(directory).filter(card => paths.includes(attribute(card, 'href')))]) {
      const children = card.childNodes.filter(child => child.tagName);
      const titleIndex = children.findIndex(child => child.tagName === 'h3');
      assert(titleIndex >= 0);
      assert.equal(textOf(children[titleIndex + 1]), textOf(link));
    }
    if (campus === 'toowoomba') {
      assert.equal(filteredCards.length, 0);
      assert.match(textOf(filtered), /There are no upcoming events listed/);
    }
    campusLinks.push(...paths);
  }
  assert.deepEqual(allLinks.sort(), campusLinks.sort());
  const unknown = parse(await getAt('/events?campus=elsewhere', now));
  assert.deepEqual(current(unknown), ['All locations']);
  assert.deepEqual(eventCards(unknown).map(card => attribute(card, 'href')).sort(), allLinks);
  assert.equal(eventCards(parse(await getAt('/events?campus=philippines', '2027-02-26T16:00:00Z'))).length, 0);
  console.log('Verified location links, selected campus, card labels, empty states and expiry across the shared calendar.');
}

try {
  await checkLocationLinks();
  const before = '2027-01-17T13:59:59.999Z';
  const after = '2027-01-17T14:00:00.000Z';
  const detail = '/goldcoast/events/dan-bates';
  for (const path of ['/goldcoast', detail]) {
    assert.match(await getAt(path, before), /<img[^>]+alt="Dan Bates/);
    const html = await getAt(path, after, { headers: { 'If-None-Match': '*', Range: 'bytes=0-20' } });
    assert.doesNotMatch(html, /<img[^>]+alt="Dan Bates/);
    if (path === detail) assert.match(html, /This event has ended/);
  }
  for (const path of ['/events','/goldcoast/events','/goldcoast/announcements']) {
    assert((await getAt(path, before)).includes('href="' + detail + '"'), path);
    assert(!(await getAt(path, after)).includes('href="' + detail + '"'), path);
  }
  const mission = '/philippines/events/mission-trip-2027';
  assert.match(await getAt(mission, '2027-02-26T15:59:59Z'), /action="\/forms\/missions"/);
  assert.doesNotMatch(await getAt(mission, '2027-02-26T16:00:00Z'), /action="\/forms\/missions"/);
  const directory = await getAt('/events', '2027-02-27T00:00:00Z');
  assert.doesNotMatch(directory, /class="group event-card/);
  assert.match(directory, /There are no upcoming events listed/);
  assert.equal(await getAt('/goldcoast', after, {method:'HEAD'}), '');
  for (const old of ['/updates', '/updates/']) {
    const response = await worker.fetch(old + '?from=archive', { redirect: 'manual' });
    assert.equal(response.status, 301);
    assert.equal(new URL(response.headers.get('location'), 'http://local').pathname, '/goldcoast');
    assert.equal(new URL(response.headers.get('location'), 'http://local').search, '?from=archive');
  }
  console.log('Verified event expiry at Brisbane and Manila midnight, registration and poster removal, stale cache requests, empty listings and Gold Coast redirects.');
} finally {
  await worker.stop();
}
