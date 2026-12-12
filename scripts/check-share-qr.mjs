import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { qrMatrix } from '../src/lib/qr/matrix.mjs';

test('share QR matrices match independent Model 2 reference symbols', () => {
  // Project Nayuki reference encoder, byte mode, correction level M, mask 2.
  // These exercise one block, multiple blocks and the wider version 10+ length field.
  const vectors = [
    ['https://presence.org.au/', '53300343a7afca83fe29ceb86cfe6c21e56065edab26a62004d5b8fc243815d4'],
    ['https://presence-church-demo.withersco.workers.dev/events?campus=philippines', 'd9558c2046da22e3ef21f046e9a44d9a4d2ade40a353118eadedd487bd95b8d6'],
    ['https://example.org/' + 'long-page-name/'.repeat(20), '69d054da6acb601807bbebb2cda082cfa1072f253f0505b470b986c691d69124'],
  ];
  for (const [url, digest] of vectors) {
    const rows = qrMatrix(url).map(row => row.map(Number).join('')).join('\n');
    assert.equal(createHash('sha256').update(rows).digest('hex'), digest, url);
  }
});
