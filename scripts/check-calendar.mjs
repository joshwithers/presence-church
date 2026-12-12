import assert from 'node:assert/strict';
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

try {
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
