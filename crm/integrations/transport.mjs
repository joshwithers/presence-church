// Only explicit rejection is safe to retry automatically for providers without idempotency.
export class DeliveryError extends Error {
  constructor(state, message, delay = 0) {
    super(message);
    this.state = state;
    this.delay = delay;
  }
}

export async function providerRequest(url, options, receipt, rejection) {
  const response = await fetch(url, { ...options, redirect: 'manual', signal: AbortSignal.timeout(10000) });
  if (response.status === 429) {
    const value = response.headers.get('Retry-After') || '';
    const delay = /^\d+$/.test(value) ? Number(value) : (Date.parse(value) - Date.now()) / 1000;
    if (delay > 30 * 86400)
      throw new DeliveryError('failed', 'Provider retry window exceeds 30 days. Check provider activity.');
    throw new DeliveryError('pending', 'Provider rate limit', Number.isFinite(delay) ? Math.ceil(delay) : 0);
  }
  if (response.status >= 400 && response.status < 500 && response.status !== 408) {
    const known = await rejection?.(response);
    if (known) throw known;
    throw new DeliveryError('failed', 'Provider rejected the request (HTTP ' + response.status + ')');
  }
  if (!response.ok) throw new DeliveryError('unconfirmed', 'Check provider activity before retrying');
  const id = receipt(await response.json());
  if (typeof id !== 'string' || !id.length || id.length > 255) throw new Error('No provider receipt');
  return id;
}
