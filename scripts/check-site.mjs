import forms from '../src/data/forms.mjs';
import assert from 'node:assert/strict';
import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { parse } from 'parse5';
import { shareQrPath } from '../src/lib/share.mjs';
import { accounts } from '../src/lib/instagram-feed.mjs';

const root = path.resolve('dist');
import { crmOrigin, turnstileSiteKey, siteOrigin as origin } from '../site.config.mjs';
const redirects = new Map((await readFile(path.join(root, '_redirects'), 'utf8')).trim().split('\n').map(line => line.trim().split(/\s+/).slice(0, 2)));
const pages = new Map();
const targets = [];
const titles = new Set();
const files = new Set();
const campusPaths = [];
const footerLocations = new Map();

async function inventory(directory) {
  for (const item of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, item.name);
    if (item.isDirectory()) await inventory(file);
    else files.add('/' + path.relative(root, file).split(path.sep).join('/'));
  }
}
function elements(node, output = []) {
  if (node.tagName) output.push({ name: node.tagName, attr: Object.fromEntries(node.attrs.map(a => [a.name, a.value])), children: node.childNodes });
  for (const child of node.childNodes || []) elements(child, output);
  return output;
}
function firstPhoto(node) {
  const attrs = Object.fromEntries((node.attrs || []).map(a => [a.name, a.value]));
  if ('hidden' in attrs || attrs['aria-hidden'] === 'true' || ['nav','svg','template','dialog'].includes(node.tagName)) return;
  if (node.tagName === 'img' && attrs.src && !/\.svg(?:$|[?#])/i.test(attrs.src) && !['none','presentation'].includes(attrs.role) &&
      attrs.width !== '1' && attrs.height !== '1' && /^https?:/.test(new URL(attrs.src, origin).href)) return attrs;
  for (const child of node.childNodes || []) {
    const image = firstPhoto(child);
    if (image) return image;
  }
}
const utf8 = new TextDecoder('utf-8', {fatal:true});
const agentIndex = utf8.decode(await readFile(path.join(root, 'llms.txt')));
const robots = utf8.decode(await readFile(path.join(root, 'robots.txt')));
assert(robots.includes(origin + '/sitemap.xml') && robots.includes(origin + '/llms.txt'));
await inventory(root);
for (const file of [...files].filter(f => f.endsWith('.html'))) {
  const route = file === '/index.html' ? '/' : file.slice(0, -5);
  const nodes = elements(parse(await readFile(path.join(root, file), 'utf8')));
  const account = accounts[route.slice(1)];
  if (account) {
    const heading = nodes.find(n => n.name === 'h2' && n.attr.id === 'on-instagram');
    const profileLink = heading && elements({ childNodes: heading.children }).find(n => n.name === 'a');
    assert.equal(profileLink?.attr.href, 'https://www.instagram.com/' + account.username + '/', route + ' Instagram heading');
    assert(elements({ childNodes: profileLink.children }).some(n => n.name === 'svg' && n.attr['aria-hidden'] === 'true'));
    const feed = nodes.find(n => n.attr.class?.split(/\s+/).includes('instagram-feed'));
    if (!feed && !process.env[account.secret]) {
      const cached = await readFile(path.join('src/assets/instagram/cache', account.username, 'posts.json'), 'utf8');
      assert.deepEqual(JSON.parse(cached), [], route + ' needs its saved Instagram gallery');
    }
    if (feed) {
      const gallery = elements({ childNodes: feed.children });
      assert(!gallery.some(n => ['iframe', 'script', 'dialog', 'button', 'video'].includes(n.name)), route + ' must use static Instagram links');
      const links = gallery.filter(n => n.name === 'a');
      assert(links.length && links.length === gallery.filter(n => n.name === 'img').length);
      for (const link of links) {
        assert.match(link.attr.href, /^https:\/\/www\.instagram\.com\/(?:p|reel|tv)\/[\w-]+\/$/);
        const images = elements({ childNodes: link.children }).filter(n => n.name === 'img');
        assert.equal(images.length, 1, link.attr.href);
        assert(images[0].attr.alt?.trim(), link.attr.href);
        assert.equal(new URL(images[0].attr.src, origin).origin, origin, link.attr.href);
        for (const candidate of images[0].attr.srcset.split(',')) {
          assert.equal(new URL(candidate.trim().split(/\s+/)[0], origin).origin, origin, link.attr.href);
        }
      }
    }
  }
  const navLinks = label => {
    const nav = nodes.find(n => n.name === 'nav' && n.attr['aria-label'] === label);
    assert(nav, route + ' is missing its ' + label + ' navigation');
    return elements({childNodes:nav.children}).filter(n => n.name === 'a').map(n => n.attr.href);
  };
  footerLocations.set(route, navLinks('Campus locations'));
  for (const label of ['Primary','Site directory','Footer']) {
    const links = navLinks(label);
    for (const href of ['/prayer-requests','/praise-reports']) assert(links.includes(href), route + ' ' + label + ' needs ' + href);
  }
  assert.equal(nodes.filter(n => n.name === 'h1').length, 1, route + ' needs one main heading');
  const title = nodes.find(n => n.name === 'title')?.children[0]?.value;
  assert(title && !titles.has(title), 'Missing or repeated title on ' + route);
  titles.add(title);
  assert(nodes.some(n => n.attr.name === 'description' && n.attr.content), 'Missing description on ' + route);
  assert(nodes.some(n => n.attr.rel === 'canonical' && n.attr.href === origin + route), 'Incorrect canonical on ' + route);
  const shareInputs = nodes.filter(n => n.name === 'input' && 'data-share-value' in n.attr);
  assert.deepEqual(shareInputs.map(n => n.attr.value), [origin + route, title + ' ' + origin + route], 'Incorrect share fields on ' + route);
  assert(shareInputs.every(n => 'readonly' in n.attr));
  const qrDownloads = nodes.filter(n => n.name === 'a' && 'data-share-qr' in n.attr && 'download' in n.attr);
  assert.deepEqual(qrDownloads.map(n => n.attr.href), ['png','svg'].map(format => shareQrPath(route,format)));
  const mdPath = route === '/' ? '/index.md' : route + '.md';
  const md = utf8.decode(await readFile(path.join(root, mdPath)));
  assert(md.startsWith('# ') && md.endsWith('\n'), 'Markdown title or newline missing: ' + route);
  assert.doesNotMatch(md, /[\u0000\uFFFD]|Ã[\u0080-\u00bf]|Â[\u0080-\u00bf]|â€[™œ“”¦]/u, 'Encoding damage on ' + route);
  assert(nodes.some(n => n.attr.rel === 'alternate' && n.attr.type === 'text/markdown' && n.attr.href === mdPath));
  assert(nodes.some(n => n.attr.rel === 'describedby' && n.attr.href === '/llms.txt'));
  assert(!nodes.some(n => n.attr.name === 'robots' && n.attr.content?.includes('noindex')));
  assert(nodes.some(n => n.attr.charset?.toLowerCase() === 'utf-8'));
  assert(nodes.some(n => n.attr.property === 'og:url' && n.attr.content === origin + route));
  const metadata = key => nodes.find(n => n.attr.property === key || n.attr.name === key)?.attr.content;
  const preview = new URL(metadata('og:image'));
  assert.equal(metadata('twitter:image'), preview.href, route);
  assert.equal(metadata('twitter:image:alt'), metadata('og:image:alt'), route);
  const main = nodes.find(n => n.name === 'main');
  const photo = firstPhoto({childNodes: main.children});
  const expected = new URL(photo?.src || '/social.jpg', origin + route);
  if (expected.origin === origin && /\.(webp|avif)$/i.test(expected.pathname)) expected.pathname += '.jpg';
  assert.equal(preview.href, expected.href, route);
  assert.equal(metadata('og:image:width'), photo?.width || '1200', route);
  assert.equal(metadata('og:image:height'), photo?.height || '630', route);
  if (photo?.alt) assert.equal(metadata('og:image:alt'), photo.alt, route);
  targets.push([route, preview.href]);
  if (route !== '/404') assert(agentIndex.includes('](' + origin + mdPath + ')'), 'Unlisted Markdown: ' + mdPath);
  const schema = JSON.parse(nodes.find(n => n.attr.type === 'application/ld+json').children[0].value)['@graph'];
  const churches = schema.filter(n => n['@type'] === 'Church');
  if (route === '/') campusPaths.push(...churches.map(c => new URL(c.url).pathname));
  else if (churches.length) assert.deepEqual(churches.map(c => new URL(c.url).pathname), [route]);
  if (route === '/toowoomba' || route === '/') {
    const campus = churches.find(c => c.url === origin + '/toowoomba');
    const profiles = ['https://www.facebook.com/presencetoowoomba/', 'https://www.instagram.com/presencetoowoomba/', 'https://www.youtube.com/c/FaithlifeChurch'];
    assert.equal(campus?.email, 'infotw@presence.org.au');
    assert.deepEqual(campus.sameAs, profiles);
    if (route === '/toowoomba') for (const href of [...profiles, 'mailto:' + campus.email]) {
      assert(nodes.some(n => n.name === 'a' && n.attr.href === href), 'Missing Toowoomba contact: ' + href);
    }
  }
  if (route.split('/').length > 2) {
    const crumbs = schema.find(n => n['@type'] === 'BreadcrumbList')?.itemListElement;
    assert.equal(crumbs?.length, route.split('/').length, 'Missing breadcrumb ancestor on ' + route);
    assert.equal(crumbs.at(-1).item, origin + route, 'Breadcrumb uses an old path on ' + route);
  }
  for (const c of churches) {
    assert(c.address.streetAddress && c.address.addressCountry && c.url, 'Incomplete church address');
    assert(Number.isFinite(c.geo.latitude) && Number.isFinite(c.geo.longitude), 'Missing church coordinates');
  }
  const ids = new Set();
  for (const n of nodes) {
    if (n.attr.id) {
      assert(!ids.has(n.attr.id), 'Repeated id on ' + route + ': ' + n.attr.id);
      ids.add(n.attr.id);
    }
    if (n.name === 'img') assert('alt' in n.attr && n.attr.width && n.attr.height, 'Image needs alt text and dimensions on ' + route);
    for (const attr of ['href','src','poster','action']) {
      if (attr === 'action' && n.name === 'form') {
        assert(n.name === 'form' && n.attr.method === 'post' && Object.hasOwn(forms,n.attr['data-church-form']) && n.attr.action === (crmOrigin ? crmOrigin + '/f/' : '/forms/') + n.attr['data-church-form'], 'Invalid native form on ' + route);
        const definition = forms[n.attr['data-church-form']];
        const controls = elements({childNodes:n.children});
        assert(!controls.some(child => 'formaction' in child.attr || 'formmethod' in child.attr), 'Unregistered submit override on ' + route);
        const names = controls.filter(child => ['input','textarea','select'].includes(child.name)).map(child => child.attr.name);
        const expectedFields = (definition.inputFields || definition.fields).filter(field => field.type !== 'section');
        const expectedNames = new Set([...expectedFields.map(field => field.id),'_website']);
        if (crmOrigin && definition.handoff) expectedNames.add('_submission');
        if (definition.handoff?.trap) expectedNames.add(definition.handoff.trap);
        assert.deepEqual(new Set(names),expectedNames,'Published fields differ from the endpoint on ' + route);
        const widget = controls.find(child => 'data-form-id' in child.attr);
        if (crmOrigin) {
          assert.equal(widget?.attr['data-sitekey'],turnstileSiteKey);
          assert.equal(widget?.attr['data-form-id'],n.attr['data-church-form']);
        } else assert.equal(widget,undefined);
      } else if (n.attr[attr]) targets.push([route, n.attr[attr]]);
    }
    if (n.attr.srcset) for (const candidate of n.attr.srcset.split(',')) targets.push([route, candidate.trim().split(/\s+/)[0]]);
  }
  pages.set(route, ids);
}
assert(campusPaths.length, 'The home page needs its campus directory');
for (const [route, links] of footerLocations) assert.deepEqual(links, campusPaths, route + ' campus links');
for (const [id, form] of Object.entries(forms)) {
  for (const step of form.welcome?.steps || []) targets.push(['/' + id.slice('connect-'.length) + '/links', step.path]);
}
for (const [from, target] of targets) {
  const u = new URL(target, origin + from);
  if (u.origin !== origin) continue;
  assert(!redirects.has(u.pathname), 'Internal link uses an old URL on ' + from + ': ' + target);
  assert(pages.has(u.pathname) || files.has(u.pathname), 'Missing target from ' + from + ': ' + target);
  if (u.hash && pages.has(u.pathname)) assert(pages.get(u.pathname).has(decodeURIComponent(u.hash.slice(1))), 'Missing anchor from ' + from + ': ' + target);
}
for (const [, target] of redirects) if (target.startsWith('/')) assert(pages.has(target), 'Missing redirect destination ' + target);
const sitemap = await readFile(path.join(root, 'sitemap.xml'), 'utf8');
for (const route of pages.keys()) if (route !== '/404') assert(sitemap.includes('<loc>' + origin + route + '</loc>'), 'Missing sitemap entry ' + route);
for (const file of files) assert((await stat(path.join(root,file))).size <= 25 * 1024 * 1024, 'Asset exceeds Worker limit: ' + file);
console.log('Verified ' + pages.size + ' HTML pages and their UTF-8 Markdown counterparts, ' + targets.length + ' link and asset references, ' + redirects.size + ' redirects and ' + campusPaths.length + ' church locations.');
