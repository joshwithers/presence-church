import assert from 'node:assert/strict';
import { parse } from 'parse5';
import routes from '../.astro/form-routes.json' with {type:'json'};
import { unstable_dev } from 'wrangler';

const formAction = id => routes[id].crmOrigin ? routes[id].crmOrigin + '/f/' + id : '/forms/' + id;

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
  const footer = elements(directory, 'nav').find(n => attribute(n,'aria-label') === 'Campus locations');
  assert.deepEqual(links.map(textOf), ['All locations', ...elements(footer,'a').map(textOf)]);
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
    const fields = elements(filtered, 'input').filter(n => attribute(n,'data-share-value') !== undefined);
    const canonical = attribute(elements(filtered,'link').find(n => attribute(n,'rel') === 'canonical'), 'href');
    const shareUrl = new URL(url, canonical).href;
    assert.deepEqual(fields.map(n => attribute(n,'value')), [shareUrl, textOf(elements(filtered,'title')[0]) + ' ' + shareUrl]);
    const downloads = elements(filtered,'a').filter(n => attribute(n,'data-share-qr') !== undefined);
    assert.equal(downloads.length, 2);
    for (const item of downloads) {
      const href = attribute(item,'href');
      assert(href.includes(campus), href);
      assert.equal((await worker.fetch(href, {method:'HEAD'})).status, 200, href);
    }
    const local = await worker.fetch('/' + campus + '/events', { headers: { 'X-Test-Now': now } });
    const filteredCards = eventCards(filtered);
    if (local.status === 404) {
      assert.equal(filteredCards.length, 0, 'Campus events need a local events page');
      continue;
    }
    assert.equal(local.status, 200);
    const localCards = eventCards(parse(await local.text()));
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

async function checkMarkdown() {
  const now = '2026-12-12T03:00:00Z';
  const get = (path, accept, extra = {}) => worker.fetch(path, {
    ...extra, headers: { 'X-Test-Now': now, ...(accept ? {Accept:accept} : {}), ...extra.headers }, redirect:'manual',
  });
  for (const [route, file] of [['/', '/index.md'], ['/what-we-believe','/what-we-believe.md'], ['/goldcoast/events','/goldcoast/events.md'], ['/404','/404.md']]) {
    const html = await get(route, '*/*');
    assert.match(html.headers.get('Content-Type'), /^text\/html; charset=utf-8$/i);
    const direct = await get(file);
    const negotiated = await get(route, 'text/markdown');
    for (const response of [direct, negotiated]) {
      assert.equal(response.status, 200);
      assert.match(response.headers.get('Content-Type'), /^text\/markdown; charset=utf-8$/i);
      assert.equal(response.headers.get('Content-Location'), file);
    }
    for (const response of [html, direct, negotiated]) {
      assert.match(response.headers.get('Link'), /rel="describedby"/);
      assert(response.headers.get('Link').includes('<' + file + '>'));
      assert.match(response.headers.get('Vary'), /Accept/i);
      assert.doesNotMatch(response.headers.get('X-Robots-Tag') || '', /noindex/i);
    }
    const bytes = new Uint8Array(await direct.arrayBuffer());
    const text = new TextDecoder('utf-8', {fatal:true}).decode(bytes);
    assert(text.startsWith('# '));
    assert.deepEqual(new Uint8Array(await negotiated.arrayBuffer()), bytes);
    if (route === '/what-we-believe') assert(text.includes('God’s Word'));
    const head = await get(file, undefined, {method:'HEAD'});
    assert.match(head.headers.get('Content-Type'), /text\/markdown/);
    assert.equal(await head.text(), '');
  }
  for (const accept of ['text/html', 'text/markdown;q=0, */*', 'text/markdown;q=0.2, text/html;q=0.9']) {
    assert.match((await get('/about-us', accept)).headers.get('Content-Type'), /text\/html/);
  }
  for (const file of ['/llms.txt', '/robots.txt', '/sitemap.xml']) {
    const response = await get(file);
    assert.match(response.headers.get('Content-Type'), /charset=utf-8/i, file);
    new TextDecoder('utf-8', {fatal:true}).decode(await response.arrayBuffer());
  }
  const path = '/events?campus=philippines';
  const page = await get(path, 'text/markdown');
  assert.equal(page.headers.get('Content-Location'), '/events.md?campus=philippines');
  assert.equal(page.headers.get('Cache-Control'), 'no-store');
  const md = await page.text();
  assert.match(md, /mission-trip-2027/);
  assert.doesNotMatch(md, /dan-bates|There are no upcoming events/);
  assert.equal(md, await (await get('/events.md?campus=philippines')).text());
  assert.match(await (await get('/events.md?campus=toowoomba')).text(), /There are no upcoming events/);
  const detail = '/goldcoast/events/dan-bates.md';
  assert.match(await getAt(detail,'2027-01-17T13:59:59Z'), /!\[Dan Bates/);
  assert.match(await getAt(detail,'2027-01-17T14:00:00Z'), /This event has ended/);
  assert.doesNotMatch(await getAt('/events.md','2027-01-17T14:00:00Z'), /dan-bates/);
  for (const [source, target] of [['/about-us/?a=1','/about-us?a=1'],['/about-us.md/','/about-us.md'],['/.md','/index.md']]) {
    const response = await get(source, 'text/markdown');
    assert.equal(response.status, 308);
    const location = new URL(response.headers.get('Location'), 'https://example.org');
    assert.equal(location.pathname + location.search, target);
  }
  assert.equal((await get('/absent-page.md')).status, 404);
  console.log('Verified Markdown discovery, negotiation, UTF-8 bytes, canonical redirects, calendar filters and live expiry.');
}

async function checkCampusLinks() {
  // Choose dates from the entries so publishing or retiring a notice keeps the check valid.
  const offsets = {goldcoast:'+10:00', toowoomba:'+10:00', philippines:'+08:00'};
  for (const [campus, offset] of Object.entries(offsets)) {
    const path = '/' + campus + '/links';
    const response = await worker.fetch(path, { headers: { 'X-Test-Now': '2000-01-01T00:00:00Z' } });
    assert.equal(response.status, 200, path);
    const page = parse(await response.text());
    const prayerNav = elements(page, 'nav').find(n => attribute(n,'aria-label') === 'Prayer and praise');
    assert.deepEqual(elements(prayerNav,'a').map(link => attribute(link,'href')), ['/prayer-requests','/praise-reports']);
    const panels = elements(elements(page, 'main')[0], 'details');
    assert.deepEqual(panels.slice(0, 2).map(panel => attribute(panel, 'id')), ['connect', 'giving']);
    assert.equal(attribute(elements(panels[0], 'form')[0], 'action'), formAction('connect-' + campus));
    assert.equal(attribute(panels[1], 'open'), undefined);
    for (const panel of panels.filter(node => attribute(node, 'data-event-until'))) {
      const label = textOf(elements(panel, 'summary')[0]).trim();
      const lastSecond = Date.parse(attribute(panel, 'data-event-until') + 'T23:59:59' + offset);
      const before = new Date(lastSecond).toISOString();
      const after = new Date(lastSecond + 1000).toISOString();
      for (const url of [path, path + '.md']) {
        const hasPanel = content => url.endsWith('.md') ? content.includes(label)
          : elements(parse(content), 'summary').some(item => textOf(item).trim() === label);
        assert(hasPanel(await getAt(url, before)), url);
        assert(!hasPanel(await getAt(url, after, {headers:{'If-None-Match':'*'}})), url);
      }
      for (const story of elements(panel, 'article')) {
        const title = textOf(elements(story, 'h2')[0]).trim();
        const lastDay = attribute(story, 'data-event-until') + 'T23:59:59' + offset;
        const nextDay = new Date(Date.parse(lastDay) + 1000).toISOString();
        assert((await getAt(path + '.md', lastDay)).includes('## ' + title + '\n'));
        assert(!(await getAt(path + '.md', nextDay)).includes('## ' + title + '\n'));
      }
    }
    if (campus === 'philippines') {
      assert.equal(attribute(elements(panels[1], 'a')[0], 'href'), '/philippines#contact-the-campus');
    } else {
      const giving = parse(await (await worker.fetch('/' + campus + '/giving')).text());
      assert.equal(textOf(panels[1]).replace('Giving','').replace(/\s+/g,' ').trim(),
        textOf(elements(giving, 'article')[0]).replace(/\s+/g,' ').trim());
    }
  }
  console.log('Verified campus Connect and Giving panels, campus-specific news and events, and automatic expiry in HTML and Markdown.');
}

try {
  await checkLocationLinks();
  await checkMarkdown();
  await checkCampusLinks();
  const before = '2027-01-17T13:59:59.999Z';
  const after = '2027-01-17T14:00:00.000Z';
  const detail = '/goldcoast/events/dan-bates';
  for (const path of ['/goldcoast', detail]) {
    const active = await getAt(path, before);
    assert.match(active, /<img[^>]+alt="Dan Bates/);
    const html = await getAt(path, after, { headers: { 'If-None-Match': '*', Range: 'bytes=0-20' } });
    assert.doesNotMatch(html, /<img[^>]+alt="Dan Bates/);
    if (path === detail) {
      assert.match(html, /This event has ended/);
      for (const [markup, expected] of [[active,/dan-bates[^"]*\.jpg$/],[html,/\/social\.jpg$/]]) {
        const meta = elements(parse(markup), 'meta');
        for (const key of ['og:image','twitter:image']) {
          assert.match(attribute(meta.find(n => attribute(n,'property') === key || attribute(n,'name') === key),'content'), expected);
        }
        assert(!markup.includes('data-image-candidates'));
      }
    }
  }
  for (const path of ['/events','/goldcoast/events','/goldcoast/announcements']) {
    assert((await getAt(path, before)).includes('href="' + detail + '"'), path);
    assert(!(await getAt(path, after)).includes('href="' + detail + '"'), path);
  }
  const mission = '/philippines/events/mission-trip-2027';
  assert((await getAt(mission, '2027-02-26T15:59:59Z')).includes('action="' + formAction('missions') + '"'));
  assert(!(await getAt(mission, '2027-02-26T16:00:00Z')).includes('action="' + formAction('missions') + '"'));
  const directory = await getAt('/events', '2027-02-27T00:00:00Z');
  assert.doesNotMatch(directory, /class="group event-card/);
  assert.match(directory, /There are no upcoming events listed/);
  assert.equal(await getAt('/goldcoast', after, {method:'HEAD'}), '');
  for (const old of ['/inservice','/inservice/']) {
    const redirect = await worker.fetch(old + '?from=qr', {redirect:'manual'});
    assert.equal(redirect.status,301);
    const target = new URL(redirect.headers.get('location'), 'https://church.example');
    assert.equal(target.pathname + target.search, '/goldcoast/links?from=qr');
  }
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
