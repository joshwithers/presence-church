import { randomUUID } from 'node:crypto';
import { access, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'astro/assets/services/sharp';
import { accounts, instagramImageUrl } from '../src/lib/instagram-feed.mjs';

export function publicPosts(html, username) {
  // Instagram publishes the profile preview as a JSON string inside its page.
  const field = html.match(/"contextJSON"\s*:\s*("(?:[^"\\]|\\.)*")/);
  const profile = field && JSON.parse(JSON.parse(field[1])).context;
  if (profile?.username !== username || !Array.isArray(profile.graphql_media) ||
      (!profile.graphql_media.length && profile.posts_count !== 0)) {
    throw new Error('public profile preview unavailable');
  }
  const seen = new Set();
  return profile.graphql_media.slice(0, 6).map(({ shortcode_media: media }) => {
    const code = media?.shortcode;
    const src = instagramImageUrl(media?.display_url);
    if (typeof code !== 'string' || !/^[\w-]+$/.test(code) || seen.has(code) || !src) {
      throw new Error('incomplete public profile preview');
    }
    seen.add(code);
    const caption = media.accessibility_caption || media.edge_media_to_caption?.edges?.[0]?.node?.text;
    const alt = caption?.trim().split(/\r?\n/)[0] || 'Instagram post from @' + username;
    return { code, src, href: 'https://www.instagram.com/p/' + code + '/', alt };
  });
}

async function download(url, fetcher) {
  const response = await fetcher(url, { redirect: 'manual', signal: AbortSignal.timeout(10000) });
  if (response.status >= 300 && response.status < 400) {
    const target = URL.parse(response.headers.get('location') || '', url);
    const login = target?.hostname === 'www.instagram.com' && target.pathname.startsWith('/accounts/login');
    throw new Error(login ? 'Instagram requires a login from this builder' : 'Instagram redirected this request (HTTP ' + response.status + ')');
  }
  if (!response.ok) throw new Error('Instagram returned HTTP ' + response.status);
  return response;
}

async function writeAtomic(file, data) {
  const temp = file + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(temp, data);
    await rename(temp, file);
  } finally {
    await rm(temp, { force: true });
  }
}

export async function refreshCampus(root, campus, username, fetcher = fetch) {
  const response = await download('https://www.instagram.com/' + username + '/embed/', fetcher);
  const posts = publicPosts(await response.text(), username);
  const folder = path.join(root, 'cache', username);
  await mkdir(folder, { recursive: true });
  let downloads = 0;
  for (const { code, src } of posts) {
    const name = code + '.webp';
    const file = path.join(folder, name);
    if (await access(file).then(() => true, () => false)) continue;
    let photo;
    try {
      photo = await readFile(path.join(root, campus, name));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      const response = await download(src, fetcher);
      if (!/^image\/(?:jpeg|png|webp|avif)\b/i.test(response.headers.get('content-type') || '')) {
        throw new Error('Instagram returned an invalid thumbnail');
      }
      const image = await sharp.transform(new Uint8Array(await response.arrayBuffer()),
        { src, width: 480, height: 480, fit: 'cover', format: 'webp' }, { service: { config: {} } }, console);
      if (image.format !== 'webp') throw new Error('Invalid thumbnail format');
      photo = image.data;
      downloads++;
    }
    await writeAtomic(file, photo);
  }

  // Keep serving the previous complete gallery until every new image is ready.
  await writeAtomic(path.join(folder, 'posts.json'), JSON.stringify(posts.map(({ href, alt }) => ({ href, alt }))));
  const current = new Set(posts.map(({ code }) => code + '.webp'));
  for (const name of await readdir(folder)) {
    if (name.endsWith('.webp') && !current.has(name)) await rm(path.join(folder, name), { force: true });
  }
  return { count: posts.length, downloads };
}

export function instagramBuild(root) {
  return {
    name: 'campus-instagram',
    hooks: {
      'astro:build:start': async ({ logger }) => {
        for (const [campus, { username, secret }] of Object.entries(accounts)) {
          if (process.env[secret]) continue;
          try {
            const { count, downloads } = await refreshCampus(root, campus, username);
            logger.info('@' + username + ' refreshed ' + count + ' post links (' + downloads + ' new thumbnails)');
          } catch (error) {
            logger.warn('@' + username + ' using saved photos: ' + error.message);
          }
        }
      },
    },
  };
}
