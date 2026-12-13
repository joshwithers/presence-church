import assert from 'node:assert/strict';
import test from 'node:test';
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
