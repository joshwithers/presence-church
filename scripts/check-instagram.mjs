import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { publicPosts, refreshCampus } from './instagram-build.mjs';
import { accounts, fetchInstagram } from '../src/lib/instagram-feed.mjs';

test('refreshes only the authorised campus and keeps separate photo, video and album previews', async () => {
  const calls = [], account = accounts.toowoomba;
  const myImage = 'https://scontent.cdninstagram.com/photo.jpg';
  const items = [
    {media_type:'IMAGE',media_url:myImage,permalink:'https://www.instagram.com/p/first/',caption:'Sunday'},
    {media_type:'VIDEO',thumbnail_url:myImage,permalink:'https://www.instagram.com/presencetoowoomba/reel/second/'},
    {media_type:'CAROUSEL_ALBUM',children:{data:[{media_type:'VIDEO',thumbnail_url:myImage}]},permalink:'https://www.instagram.com/p/third/'},
  ];
  const posts = await fetchInstagram(account,'example',async(url,opts) => {
    assert.equal(url.hostname,'graph.instagram.com');assert.equal(opts.headers.Authorization,'Bearer example');assert(!url.searchParams.has('access_token'));
    calls.push(url.pathname);
    return Response.json(calls.length === 1 ? {data:[{username:account.username,user_id:'12345'}]} : {data:items});
  });
  assert.deepEqual(calls,['/v27.0/me','/v27.0/12345/media']);
  assert.deepEqual(posts.map(p=>p.href), ['https://www.instagram.com/p/first/', 'https://www.instagram.com/reel/second/', 'https://www.instagram.com/p/third/']);
  assert(posts.every(p=>p.src===myImage));
});
test('invalid tokens and swapped campus accounts fail the build without publishing a replacement feed', async()=>{
  await assert.rejects(fetchInstagram(accounts.goldcoast,'example',async()=>new Response(null,{status:401})),/HTTP 401/);
  await assert.rejects(fetchInstagram(accounts.toowoomba,'example',async()=>Response.json({user_id:'42',username:'presencechurchau'})),/must belong/);
});

function preview(username, codes, postCount = codes.length) {
  const graphql_media = codes.map(shortcode => ({
    shortcode_media: {
      shortcode,
      display_url: 'https://scontent.cdninstagram.com/' + shortcode + '.jpg',
      edge_media_to_caption: { edges: [{ node: { text: 'Sunday "together"\nMore details' } }] },
    },
  }));
  const context = { username, graphql_media, posts_count: postCount };
  return '<script>showPreview(' + JSON.stringify({ contextJSON: JSON.stringify({ context }) }) + ')</script>';
}

test('reads only the requested public preview and recognises its post links', () => {
  const html = preview('example', ['abc123', 'def-45']);
  const posts = publicPosts(html, 'example');
  assert.deepEqual(posts.map(p => p.href), ['https://www.instagram.com/p/abc123/', 'https://www.instagram.com/p/def-45/']);
  assert.equal(posts[0].alt, 'Sunday "together"');
  assert.throws(() => publicPosts(html, 'wrongaccount'), /unavailable/);
  assert.throws(() => publicPosts('<html>Log in</html>', 'example'), /unavailable/);
  assert.throws(() => publicPosts(html.replaceAll('cdninstagram.com', 'example.com'), 'example'), /incomplete/);
  assert.throws(() => publicPosts(preview('example', ['duplicate', 'duplicate']), 'example'), /incomplete/);
  assert.throws(() => publicPosts(preview('example', [], 7), 'example'), /unavailable/);
  assert.deepEqual(publicPosts(preview('example', []), 'example'), []);
});

test('publishes a complete public gallery, reuses photos and retains it after a failed refresh', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'campus-gallery-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const image = await readFile(new URL('../src/assets/instagram/goldcoast/DgTOPAnE_2w.webp', import.meta.url));
  const calls = [];
  let codes = ['first', 'second'];
  const fetcher = async (url, options) => {
    calls.push(url);
    assert.equal(options.redirect, 'manual');
    if (url === 'https://www.instagram.com/example/embed/') return new Response(preview('example', codes));
    if (url.endsWith('/failed.jpg')) return new Response(null, { status: 429 });
    return new Response(image, { headers: { 'Content-Type': 'image/webp' } });
  };
  const refresh = () => refreshCampus(root, 'example', 'example', fetcher);
  const cached = file => readFile(path.join(root, 'cache', 'example', file));
  assert.deepEqual(await refresh(), { count: 2, downloads: 2 });
  calls.length = 0;
  codes = ['second', 'first'];
  assert.deepEqual(await refresh(), { count: 2, downloads: 0 });
  assert.deepEqual(calls, ['https://www.instagram.com/example/embed/']);
  const saved = await cached('posts.json');
  assert.deepEqual(JSON.parse(saved).map(p => p.href), codes.map(c => 'https://www.instagram.com/p/' + c + '/'));
  codes = ['newphoto', 'failed'];
  await assert.rejects(refresh(), /HTTP 429/);
  assert.deepEqual(await cached('posts.json'), saved);
  assert.equal((await cached('first.webp')).toString('ascii', 8, 12), 'WEBP');
  await assert.rejects(refreshCampus(root, 'example', 'example', async () =>
    Response.redirect('https://www.instagram.com/accounts/login/')), /requires a login/);
  assert.deepEqual(await cached('posts.json'), saved);
});
