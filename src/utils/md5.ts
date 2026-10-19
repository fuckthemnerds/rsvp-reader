/**
 * Pure TypeScript RFC 1321 MD5 implementation.
 *
 * Web Crypto API (`crypto.subtle.digest`) intentionally excludes MD5.
 * This zero-dependency implementation hashes `Uint8Array` or `string` in
 * any environment (browser, web worker, Tauri webview, Node.js).
 */

/** Compute MD5 hex digest of a byte array or string. */
export function md5(input: Uint8Array | string): string {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  return md5Bytes(bytes);
}

/**
 * Hash the first 10,000,000 bytes of a document per the spec:
 * "On import, hash MD5 of the first 10,000,000 bytes -> foliate:<md5>".
 */
export function hashDocument(bytes: Uint8Array): string {
  const slice = bytes.subarray(0, 10_000_000);
  return md5Bytes(slice);
}

function md5Bytes(bytes: Uint8Array): string {
  const len = bytes.length;
  // Padding: original length in bits + 1 bit + padding zeros + 64-bit length
  const paddedLength = (((len + 8) >>> 6) + 1) << 6;
  const padded = new Uint8Array(paddedLength);
  padded.set(bytes);
  padded[len] = 0x80;

  // Length in bits as 64-bit little endian
  const bitLen = len * 8;
  const view = new DataView(padded.buffer, padded.byteOffset, padded.byteLength);
  view.setUint32(paddedLength - 8, bitLen >>> 0, true);
  view.setUint32(paddedLength - 4, Math.floor(bitLen / 0x100000000) >>> 0, true);

  let a = 0x67452301;
  let b = 0xefcdab89;
  let c = 0x98badcfe;
  let d = 0x10325476;

  for (let i = 0; i < paddedLength; i += 64) {
    const a0 = a;
    const b0 = b;
    const c0 = c;
    const d0 = d;

    // 16 32-bit words
    const m0 = view.getUint32(i, true);
    const m1 = view.getUint32(i + 4, true);
    const m2 = view.getUint32(i + 8, true);
    const m3 = view.getUint32(i + 12, true);
    const m4 = view.getUint32(i + 16, true);
    const m5 = view.getUint32(i + 20, true);
    const m6 = view.getUint32(i + 24, true);
    const m7 = view.getUint32(i + 28, true);
    const m8 = view.getUint32(i + 32, true);
    const m9 = view.getUint32(i + 36, true);
    const m10 = view.getUint32(i + 40, true);
    const m11 = view.getUint32(i + 44, true);
    const m12 = view.getUint32(i + 48, true);
    const m13 = view.getUint32(i + 52, true);
    const m14 = view.getUint32(i + 56, true);
    const m15 = view.getUint32(i + 60, true);

    // Round 1
    a = ff(a, b, c, d, m0, 7, 0xd76aa478);
    d = ff(d, a, b, c, m1, 12, 0xe8c7b756);
    c = ff(c, d, a, b, m2, 17, 0x242070db);
    b = ff(b, c, d, a, m3, 22, 0xc1bdceee);
    a = ff(a, b, c, d, m4, 7, 0xf57c0faf);
    d = ff(d, a, b, c, m5, 12, 0x4787c62a);
    c = ff(c, d, a, b, m6, 17, 0xa8304613);
    b = ff(b, c, d, a, m7, 22, 0xfd469501);
    a = ff(a, b, c, d, m8, 7, 0x698098d8);
    d = ff(d, a, b, c, m9, 12, 0x8b44f7af);
    c = ff(c, d, a, b, m10, 17, 0xffff5bb1);
    b = ff(b, c, d, a, m11, 22, 0x895cd7be);
    a = ff(a, b, c, d, m12, 7, 0x6b901122);
    d = ff(d, a, b, c, m13, 12, 0xfd987193);
    c = ff(c, d, a, b, m14, 17, 0xa679438e);
    b = ff(b, c, d, a, m15, 22, 0x49b40821);

    // Round 2
    a = gg(a, b, c, d, m1, 5, 0xf61e2562);
    d = gg(d, a, b, c, m6, 9, 0xc040b340);
    c = gg(c, d, a, b, m11, 14, 0x265e5a51);
    b = gg(b, c, d, a, m0, 20, 0xe9b6c7aa);
    a = gg(a, b, c, d, m5, 5, 0xd62f105d);
    d = gg(d, a, b, c, m10, 9, 0x02441453);
    c = gg(c, d, a, b, m15, 14, 0xd8a1e681);
    b = gg(b, c, d, a, m4, 20, 0xe7d3fbc8);
    a = gg(a, b, c, d, m9, 5, 0x21e1cde6);
    d = gg(d, a, b, c, m14, 9, 0xc33707d6);
    c = gg(c, d, a, b, m3, 14, 0xf4d50d87);
    b = gg(b, c, d, a, m8, 20, 0x455a14ed);
    a = gg(a, b, c, d, m13, 5, 0xa9e3e905);
    d = gg(d, a, b, c, m2, 9, 0xfcefa3f8);
    c = gg(c, d, a, b, m7, 14, 0x676f02d9);
    b = gg(b, c, d, a, m12, 20, 0x8d2a4c8a);

    // Round 3
    a = hh(a, b, c, d, m5, 4, 0xfffa3942);
    d = hh(d, a, b, c, m8, 11, 0x8771f681);
    c = hh(c, d, a, b, m11, 16, 0x6d9d6122);
    b = hh(b, c, d, a, m14, 23, 0xfde5380c);
    a = hh(a, b, c, d, m1, 4, 0xa4beea44);
    d = hh(d, a, b, c, m4, 11, 0x4bdecfa9);
    c = hh(c, d, a, b, m7, 16, 0xf6bb4b60);
    b = hh(b, c, d, a, m10, 23, 0xbebfbc70);
    a = hh(a, b, c, d, m13, 4, 0x289b7ec6);
    d = hh(d, a, b, c, m0, 11, 0xeaa127fa);
    c = hh(c, d, a, b, m3, 16, 0xd4ef3085);
    b = hh(b, c, d, a, m6, 23, 0x04881d05);
    a = hh(a, b, c, d, m9, 4, 0xd9d4d039);
    d = hh(d, a, b, c, m12, 11, 0xe6db99e5);
    c = hh(c, d, a, b, m15, 16, 0x1fa27cf8);
    b = hh(b, c, d, a, m2, 23, 0xc4ac5665);

    // Round 4
    a = ii(a, b, c, d, m0, 6, 0xf4292244);
    d = ii(d, a, b, c, m7, 10, 0x432aff97);
    c = ii(c, d, a, b, m14, 15, 0xab9423a7);
    b = ii(b, c, d, a, m5, 21, 0xfc93a039);
    a = ii(a, b, c, d, m12, 6, 0x655b59c3);
    d = ii(d, a, b, c, m3, 10, 0x8f0ccc92);
    c = ii(c, d, a, b, m10, 15, 0xffeff47d);
    b = ii(b, c, d, a, m1, 21, 0x85845dd1);
    a = ii(a, b, c, d, m8, 6, 0x6fa87e4f);
    d = ii(d, a, b, c, m15, 10, 0xfe2ce6e0);
    c = ii(c, d, a, b, m6, 15, 0xa3014314);
    b = ii(b, c, d, a, m13, 21, 0x4e0811a1);
    a = ii(a, b, c, d, m4, 6, 0xf7537e82);
    d = ii(d, a, b, c, m11, 10, 0xbd3af235);
    c = ii(c, d, a, b, m2, 15, 0x2ad7d2bb);
    b = ii(b, c, d, a, m9, 21, 0xeb86d391);

    a = (a + a0) >>> 0;
    b = (b + b0) >>> 0;
    c = (c + c0) >>> 0;
    d = (d + d0) >>> 0;
  }

  return [a, b, c, d]
    .map((val) => {
      let hex = '';
      for (let j = 0; j < 4; j += 1) {
        const byte = (val >>> (j * 8)) & 0xff;
        hex += byte.toString(16).padStart(2, '0');
      }
      return hex;
    })
    .join('');
}

function rol(val: number, shift: number): number {
  return ((val << shift) | (val >>> (32 - shift))) >>> 0;
}

function ff(a: number, b: number, c: number, d: number, x: number, s: number, ac: number): number {
  return (b + rol((a + ((b & c) | (~b & d)) + x + ac) >>> 0, s)) >>> 0;
}

function gg(a: number, b: number, c: number, d: number, x: number, s: number, ac: number): number {
  return (b + rol((a + ((b & d) | (c & ~d)) + x + ac) >>> 0, s)) >>> 0;
}

function hh(a: number, b: number, c: number, d: number, x: number, s: number, ac: number): number {
  return (b + rol((a + (b ^ c ^ d) + x + ac) >>> 0, s)) >>> 0;
}

function ii(a: number, b: number, c: number, d: number, x: number, s: number, ac: number): number {
  return (b + rol((a + (c ^ (b | ~d)) + x + ac) >>> 0, s)) >>> 0;
}
