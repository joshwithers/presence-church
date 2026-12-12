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

function attributes(html, tag) {
  const matches = [];
  function visit(node) {
    if (node.tagName === tag) matches.push(Object.fromEntries(node.attrs.map(a => [a.name,a.value])));
    for (const child of node.childNodes ?? []) visit(child);
  }
  visit(parse(html));
  return matches;
}
function cardLinks(html) {
  return attributes(html,'a').filter(a => a.class?.split(' ').includes('event-card')).map(a => a.href);
}
async function checkEventFilters() {
  const now = '2026-12-12T03:00:00Z';
  const all = cardLinks(await getAt('/events',now));
  const fromCampuses = [];
  for (const campus of ['goldcoast','toowoomba','philippines']) {
    const local = await worker.fetch('/' + campus + '/events',{headers:{'X-Test-Now':now}});
    assert.equal(local.status,200);
    const links = cardLinks(await local.text());
    assert.deepEqual(cardLinks(await getAt('/events?campus='+campus,now)),links);
    fromCampuses.push(...links);
  }
  assert.deepEqual(all.sort(),fromCampuses.sort());
  const path = '/events?q=CHRISTMAS+lunch&type=Community+gathering&campus=goldcoast';
  const filtered = await getAt(path,now);
  assert.deepEqual(cardLinks(filtered),['/goldcoast/events/christmas-day-lunch']);
  assert.deepEqual(attributes(filtered,'option').filter(a => 'selected' in a).map(a=>a.value),['Community gathering','goldcoast']);
  assert.equal(attributes(filtered,'input').find(a=>a.name==='q').value,'CHRISTMAS lunch');
  assert.deepEqual(cardLinks(await getAt(path.replace('goldcoast','philippines'),now)),[]);
  assert.deepEqual(cardLinks(await getAt(path,'2026-12-25T14:00:00Z')),[]);
  const name = 'Choir "A & B"';
  const empty = await getAt('/events?q='+encodeURIComponent(name),now);
  assert.equal(attributes(empty,'input').find(a=>a.name==='q').value,name);
  assert(attributes(empty,'span').some(a => 'data-filter-empty' in a && !('hidden' in a)));
  console.log('Verified the combined directory, campus parity, name and type filters, shared URLs, empty results and expiry.');
}

try {
  await checkEventFilters();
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
