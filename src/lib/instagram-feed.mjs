// The Meta credentials are read only by Astro's build process.
export const accounts = {
  goldcoast: { username: 'presencechurchau', secret: 'INSTAGRAM_GOLDCOAST_TOKEN' },
  toowoomba: { username: 'presencetoowoomba', secret: 'INSTAGRAM_TOOWOOMBA_TOKEN' },
  philippines: { username: 'presence_church_philippines', secret: 'INSTAGRAM_PHILIPPINES_TOKEN' },
};

export const imageHosts = ['**.cdninstagram.com', '**.fbcdn.net', 'lookaside.instagram.com', 'lookaside.fbsbx.com'];
const graph = 'https://graph.instagram.com/v27.0/';
const mediaFields = 'id,caption,media_type,media_url,thumbnail_url,permalink,children{media_type,media_url,thumbnail_url}';

export function instagramImageUrl(value) {
  const url = URL.parse(value);
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.port) return;
  if (imageHosts.some(host => host.startsWith('**.') ? url.hostname.endsWith(host.slice(2)) : url.hostname === host)) return url.href;
}

function imageUrl(item) {
  return instagramImageUrl(item?.media_type === 'VIDEO' ? item.thumbnail_url : item?.media_url);
}

function galleryPost(item, username) {
  const link = URL.parse(item.permalink);
  if (!link || !['www.instagram.com','instagram.com'].includes(link.hostname)) return;
  const parts = link.pathname.match(/^\/(?:[\w.]+\/)?(reel|p|tv)\/([\w-]+)\/?$/);
  if (!parts) return;
  const href = 'https://www.instagram.com/' + parts[1] + '/' + parts[2] + '/';
  const firstChild = item.media_type === 'CAROUSEL_ALBUM' && item.children?.data?.[0];
  const src = imageUrl(firstChild) ?? imageUrl(item);
  if (!src) return;
  const caption = item.caption?.trim() || 'Instagram post from @' + username;
  return { src, alt: caption, href };
}

export async function fetchInstagram(account, token, fetcher = fetch) {
  async function read(path, fields, limit) {
    const url = new URL(path, graph);
    url.searchParams.set('fields', fields);
    if (limit) url.searchParams.set('limit', String(limit));
    const response = await fetcher(url, {
      headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(15000), redirect: 'error',
    });
    if (!response.ok) throw new Error('Instagram @' + account.username + ' returned HTTP ' + response.status + '. Check Meta access and renew the build secret if needed.');
    return response.json();
  }

  const identity = await read('me', 'user_id,username');
  const profile = Array.isArray(identity.data) ? identity.data[0] : identity;
  if (profile?.username?.toLowerCase() !== account.username || typeof profile.user_id !== 'string' || !/^\d+$/.test(profile.user_id)) {
    throw new Error('The Instagram token in ' + account.secret + ' must belong to @' + account.username + '.');
  }
  const response = await read(profile.user_id + '/media', mediaFields, 12);
  if (!Array.isArray(response.data)) throw new Error('Instagram returned an invalid media list for @' + account.username);
  const posts = response.data.map(item => galleryPost(item, account.username)).filter(Boolean);
  if (posts.length < response.data.length) {
    console.warn('Instagram @' + account.username + ': ' + (response.data.length - posts.length) + ' posts have no displayable preview.');
  }
  if (response.data.length && !posts.length) throw new Error('No usable Instagram previews for @' + account.username);
  return posts;
}
