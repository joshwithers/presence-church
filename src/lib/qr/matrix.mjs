/*
 * QR metadata and alignment calculations adapted from the QR Code generator library.
 *
 * Copyright (c) Project Nayuki. (MIT License)
 * https://www.nayuki.io/page/qr-code-generator-library
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy of
 * this software and associated documentation files (the "Software"), to deal in
 * the Software without restriction, including without limitation the rights to
 * use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
 * the Software, and to permit persons to whom the Software is furnished to do so,
 * subject to the following conditions:
 * - The above copyright notice and this permission notice shall be included in
 *   all copies or substantial portions of the Software.
 * - The Software is provided "as is", without warranty of any kind, express or
 *   implied, including but not limited to the warranties of merchantability,
 *   fitness for a particular purpose and noninfringement. In no event shall the
 *   authors or copyright holders be liable for any claim, damages or other
 *   liability, whether in an action of contract, tort or otherwise, arising from,
 *   out of or in connection with the Software or the use or other dealings in the
 *   Software.
 */

// QR Model 2, byte mode, medium error correction. This encoder runs only during the build.
// The block tables and polynomial constants are defined by ISO/IEC 18004.
const eccLength = [0,10,16,26,18,24,16,18,22,22,26,30,22,22,24,24,28,28,26,26,26,26,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28];
const blockCount = [0,1,1,1,2,2,4,4,4,5,5,5,8,9,9,10,10,11,13,14,16,17,17,18,20,21,23,25,26,28,29,31,33,35,37,38,40,43,45,47,49];

function alignmentCenters(version, size) {
  if (version === 1) return [];
  const count = Math.floor(version / 7) + 2;
  const step = 2 * Math.floor((version * 8 + count * 3 + 5) / (count * 4 - 4));
  return [6, ...Array.from({ length: count - 1 }, (_, i) => size - 7 - step * (count - 2 - i))];
}

// Start with null data cells. Mark the finder, timing, alignment and metadata cells.
function template(version) {
  const size = 17 + version * 4;
  const grid = Array.from({length: size}, () => Array(size).fill(null));
  function target(x, y, radius) {
    for (let row = Math.max(0, y-radius); row <= Math.min(size-1, y+radius); row++) {
      for (let col = Math.max(0, x-radius); col <= Math.min(size-1, x+radius); col++) {
        const ring = Math.max(Math.abs(x-col), Math.abs(y-row));
        grid[row][col] = radius === 4 ? ring !== 2 && ring !== 4 : ring !== 1;
      }
    }
  }
  for (let i = 0; i < size; i++) grid[6][i] = grid[i][6] = i % 2 === 0;
  target(3, 3, 4);
  target(size-4, 3, 4);
  target(3, size-4, 4);
  const centers = alignmentCenters(version, size);
  for (const y of centers) for (const x of centers) {
    if ((x === 6 && (y === 6 || y === size-7)) || (x === size-7 && y === 6)) continue;
    target(x, y, 2);
  }
  if (version >= 7) {
    const bits = metadata(version, 12, 0x1f25);
    for (let i = 0; i < 18; i++) {
      const a = size-11 + i%3, b = Math.floor(i/3);
      grid[a][b] = grid[b][a] = Boolean(bits & (1 << i));
    }
  }
  format(grid, 0);
  return grid;
}

function metadata(value, width, polynomial) {
  let remainder = value << width;
  for (let i = 31 - Math.clz32(remainder) - width; i >= 0; i--) {
    if (remainder & (1 << (width+i))) remainder ^= polynomial << i;
  }
  return (value << width) | remainder;
}

function format(grid, mask) {
  const n = grid.length;
  const bits = metadata(mask, 10, 0x537) ^ 0x5412; // Level M has format prefix 00.
  const bit = i => Boolean(bits & (1 << i));
  for (let i = 0; i < 6; i++) grid[i][8] = bit(i);
  grid[7][8] = bit(6);
  grid[8][8] = bit(7);
  grid[8][7] = bit(8);
  for (let i = 9; i < 15; i++) grid[8][14-i] = bit(i);
  for (let i = 0; i < 8; i++) grid[8][n-1-i] = bit(i);
  for (let i = 8; i < 15; i++) grid[n-15+i][8] = bit(i);
  grid[n-8][8] = true;
}

function multiply(a, b) {
  let result = 0;
  while (b) {
    if (b & 1) result ^= a;
    b >>>= 1;
    a = (a << 1) ^ (a & 128 ? 0x11d : 0);
  }
  return result;
}

function codewords(bytes, version, total) {
  const blocks = blockCount[version], degree = eccLength[version];
  const capacity = total - degree * blocks;
  const bits = [];
  function append(value, count) {
    for (let i = count-1; i >= 0; i--) bits.push((value >>> i) & 1);
  }
  append(4, 4);
  append(bytes.length, version < 10 ? 8 : 16);
  for (const value of bytes) append(value, 8);
  append(0, Math.min(4, capacity * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const data = new Uint8Array(capacity);
  bits.forEach((bit, i) => { data[i >>> 3] |= bit << (7 - i%8); });
  for (let i = bits.length / 8, pad = 0xec; i < capacity; i++, pad ^= 0xfd) data[i] = pad;

  let divisor = [1], root = 1;
  for (let i = 0; i < degree; i++) {
    const next = [...divisor, 0];
    divisor.forEach((value, j) => { next[j+1] ^= multiply(value, root); });
    divisor = next;
    root = multiply(root, 2);
  }
  const shortLength = Math.floor(capacity / blocks);
  const groups = [], checks = [];
  let offset = 0;
  for (let i = 0; i < blocks; i++) {
    const length = shortLength + Number(i >= blocks - capacity % blocks);
    const group = data.slice(offset, offset + length);
    offset += length;
    const work = new Uint8Array(length + degree);
    work.set(group);
    for (let j = 0; j < length; j++) {
      const factor = work[j];
      divisor.forEach((coefficient, k) => { work[j+k] ^= multiply(factor, coefficient); });
    }
    groups.push(group);
    checks.push(work.subarray(length));
  }
  const result = [];
  for (const collection of [groups, checks]) {
    for (let j = 0; j < collection.at(-1).length; j++) {
      for (const block of collection) if (j < block.length) result.push(block[j]);
    }
  }
  return result;
}

const masks = [
  (x,y) => (x+y)%2, (_x,y) => y%2, x => x%3, (x,y) => (x+y)%3,
  (x,y) => (Math.floor(y/2)+Math.floor(x/3))%2, (x,y) => x*y%2+x*y%3,
  (x,y) => (x*y%2+x*y%3)%2, (x,y) => ((x+y)%2+x*y%3)%2,
];

function penalty(grid) {
  const n = grid.length;
  let score = 0, dark = 0;
  function line(bits) {
    for (const run of bits.matchAll(/1{5,}|0{5,}/g)) score += run[0].length - 2;
    for (const _ of ('0000'+bits+'0000').matchAll(/(?=00001011101|10111010000)/g)) score += 40;
  }
  for (let y = 0; y < n; y++) {
    line(grid[y].map(Number).join(''));
    line(grid.map(row => Number(row[y])).join(''));
    for (let x = 0; x < n; x++) {
      const cell = grid[y][x];
      if (cell) dark++;
      if (x && y && grid[y][x-1] === cell && grid[y-1][x] === cell && grid[y-1][x-1] === cell) score += 3;
    }
  }
  return score + 10 * Math.floor(Math.abs(dark / (n*n) - 0.5) * 20);
}

export function qrMatrix(text) {
  const bytes = new TextEncoder().encode(text);
  for (let version = 1; version <= 40; version++) {
    const grid = template(version);
    const n = grid.length;
    const total = Math.floor(grid.flat().filter(cell => cell === null).length / 8);
    const capacity = total - eccLength[version] * blockCount[version];
    if (bytes.length + (version < 10 ? 2 : 3) > capacity) continue;
    const words = codewords(bytes, version, total);
    let best = grid, lowest = Infinity;
    for (let mask = 0; mask < masks.length; mask++) {
      const trial = grid.map(row => [...row]);
      format(trial, mask);
      let index = 0, upward = true;
      for (let right = n-1; right > 0; right -= 2) {
        if (right === 6) right--;
        for (let i = 0; i < n; i++) {
          const y = upward ? n-1-i : i;
          for (const x of [right, right-1]) {
            if (trial[y][x] !== null) continue;
            const bit = (words[index >>> 3] >>> (7 - index%8)) & 1;
            trial[y][x] = Boolean(bit) !== (masks[mask](x,y) === 0);
            index++;
          }
        }
        upward = !upward;
      }
      const score = penalty(trial);
      if (score < lowest) { best = trial; lowest = score; }
    }
    return best;
  }
  throw new RangeError('Page URL exceeds QR Code capacity');
}
