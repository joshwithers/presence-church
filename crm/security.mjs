import { bodyText, isEmail } from '../worker/form-fields.mjs';

export class Problem extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export function requireThat(ok, status, message) {
  if (!ok) throw new Problem(status, message);
}
export const testingMode = env => env.FORM_MODE !== 'send';
export const now = () => Math.floor(Date.now() / 1000);
const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
export const token = () => hex(crypto.getRandomValues(new Uint8Array(32)));
export async function digest(value) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))));
}

export async function readRequest(request, type) {
  requireThat(
    request.headers.get('Content-Type')?.split(';')[0].trim() === type,
    415,
    'Unsupported form format.'
  );
  try {
    const text = await bodyText(request);
    if (type !== 'application/json') return new URLSearchParams(text);
    const data = JSON.parse(text);
    if (!data || Array.isArray(data) || typeof data !== 'object') throw new Error();
    return data;
  } catch (e) {
    throw new Problem(e instanceof RangeError ? 413 : 400, 'Check the size and format of your submission.');
  }
}

export async function limitIp(request, env, bucket) {
  requireThat(env.FORM_LIMIT, 503, 'Please try again later.');
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  const result = await env.FORM_LIMIT.limit({ key: bucket + '/' + ip });
  requireThat(result.success, 429, 'Too many attempts. Please wait a minute and try again.');
}
export async function quota(db, name, key, seconds, maximum) {
  const window = Math.floor(now() / seconds);
  const id = name + '/' + window + '/' + (await digest(key));
  const result = await db
    .prepare(
      `INSERT INTO quotas(id,count,expires) VALUES(?,1,?)
    ON CONFLICT(id) DO UPDATE SET count=count+1 WHERE count<? RETURNING count`
    )
    .bind(id, (window + 1) * seconds, maximum)
    .first();
  return Boolean(result);
}
export function staff(env) {
  const users = JSON.parse(env.STAFF_ACCESS || '{}');
  return new Map(
    Object.entries(users)
      .filter(([email, groups]) => isEmail(email) && Array.isArray(groups))
      .map(([email, groups]) => [email.toLowerCase(), groups])
  );
}
const sessionName = '__Host-presence-session',
  challengeName = '__Host-presence-login';
function cookie(name, value, seconds) {
  return name + '=' + value + '; Path=/; Max-Age=' + seconds + '; Secure; HttpOnly; SameSite=Strict';
}
function getCookie(request, name) {
  const match = (request.headers.get('Cookie') || '').split(/;\s*/).find((c) => c.startsWith(name + '='));
  const value = match?.slice(name.length + 1);
  return /^[a-f0-9]{64}$/.test(value || '') ? value : '';
}
export async function signedIn(request, env) {
  const value = getCookie(request, sessionName);
  if (!value) return null;
  const row = await env.DB.prepare('SELECT email FROM sessions WHERE id=? AND expires>?')
    .bind(await digest(value), now())
    .first();
  const grants = row && staff(env).get(row.email);
  return grants ? { email: row.email, grants } : null;
}

export async function startLogin(request, env, data, ctx) {
  await limitIp(request, env, 'login');
  const email = String(data.email || '')
    .trim()
    .toLowerCase();
  requireThat(isEmail(email), 422, 'Enter a valid email address.');
  requireThat(env.EMAIL && isEmail(env.FORM_FROM), 503, 'Sign-in email is unavailable.');
  // Apply the same quota to every address and keep any code already issued in this browser usable.
  if (!(await quota(env.DB, 'login', email, 600, 4)))
    return Response.json({
      message:
        'Several codes were requested. Enter the latest code requested in this browser, or try again in ten minutes.',
    });
  const challenge = token();
  // Deliver in the background so the HTTP response does not reveal staff membership.
  ctx.waitUntil(
    issueCode(env, email, challenge).catch(() => console.error('CRM sign-in email was not confirmed'))
  );
  return Response.json(
    { message: 'If this email has access, a code will arrive shortly.' },
    { headers: { 'Set-Cookie': cookie(challengeName, challenge, 600) } }
  );
}
async function issueCode(env, email, challenge) {
  if (!staff(env).has(email)) return;
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 100000000).padStart(8, '0');
  await env.DB.prepare('INSERT INTO login_challenges(id,email,proof,expires) VALUES(?,?,?,?)')
    .bind(await digest(challenge), email, await digest(challenge + code), now() + 600)
    .run();
  const receipt = await env.EMAIL.send({
    from: env.FORM_FROM,
    to: email,
    subject: 'Your Presence Church sign-in code',
    text:
      'Your sign-in code is ' + code + '. Enter it in the browser where you requested it within 10 minutes.',
  });
  if (!receipt?.messageId) throw new Error('Mail acceptance unconfirmed');
}

export async function finishLogin(request, env, data) {
  await limitIp(request, env, 'verify');
  const challenge = getCookie(request, challengeName);
  const invalid = 'The code is incorrect or expired. Request a new code if needed.';
  requireThat(challenge && /^\d{8}$/.test(data.code), 401, invalid);
  const row = await env.DB.prepare(
    `UPDATE login_challenges SET attempts=attempts+1,used=(proof=?)
    WHERE id=? AND used=0 AND attempts<5 AND expires>? RETURNING email,used`
  )
    .bind(await digest(challenge + data.code), await digest(challenge), now())
    .first();
  requireThat(row?.used && staff(env).has(row.email), 401, invalid);
  const session = token();
  await env.DB.prepare('INSERT INTO sessions(id,email,expires) VALUES(?,?,?)')
    .bind(await digest(session), row.email, now() + 8 * 3600)
    .run();
  const response = Response.json({ email: row.email });
  response.headers.append('Set-Cookie', cookie(sessionName, session, 8 * 3600));
  response.headers.append('Set-Cookie', cookie(challengeName, '', 0));
  return response;
}
export async function logout(request, env) {
  await env.DB.prepare('DELETE FROM sessions WHERE id=?')
    .bind(await digest(getCookie(request, sessionName)))
    .run();
  return Response.json({ ok: true }, { headers: { 'Set-Cookie': cookie(sessionName, '', 0) } });
}
