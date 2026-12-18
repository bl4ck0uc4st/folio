/* ---------- Passwords: opening and locking encrypted PDFs ----------
   pdf-lib can neither decrypt nor encrypt, so this adds PDF's standard security handler: RC4 and AES
   (40 to 256 bit, revisions 2 to 6) for reading locked PDFs with their real text and graphics, and
   AES-256 (revision 6, what current Acrobat writes) for locking them. All of it runs here, offline. */
const PdfCrypt = (() => {
  const { PDFDict, PDFArray, PDFName, PDFString, PDFHexString, PDFRawStream, PDFStream, PDFNumber, PDFRef } = PDFLib;
  const Nm = (s) => PDFName.of(s);

  /* ---- Bytes ---- */
  const EMPTY = new Uint8Array(0);
  function concat(...parts) {
    let n = 0;
    for (const p of parts) n += p.length;
    const out = new Uint8Array(n);
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }
  const randomBytes = (n) => crypto.getRandomValues(new Uint8Array(n));
  const toHex = (b) => { let s = ''; for (let i = 0; i < b.length; i++) s += (b[i] < 16 ? '0' : '') + b[i].toString(16); return s; };
  const sameBytes = (a, b, n = b.length) => { if (a.length < n || b.length < n) return false; for (let i = 0; i < n; i++) if (a[i] !== b[i]) return false; return true; };
  const le32 = (v) => Uint8Array.of(v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255);
  const asciiBytes = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
  const latin1 = (s) => { const out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 255; return out; };
  const utf8 = (s) => new TextEncoder().encode(s);

  /* ---- MD5 ---- */
  const MD5_S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  const MD5_K = new Int32Array([
    -680876936, -389564586, 606105819, -1044525330, -176418897, 1200080426, -1473231341, -45705983,
    1770035416, -1958414417, -42063, -1990404162, 1804603682, -40341101, -1502002290, 1236535329,
    -165796510, -1069501632, 643717713, -373897302, -701558691, 38016083, -660478335, -405537848,
    568446438, -1019803690, -187363961, 1163531501, -1444681467, -51403784, 1735328473, -1926607734,
    -378558, -2022574463, 1839030562, -35309556, -1530992060, 1272893353, -155497632, -1094730640,
    681279174, -358537222, -722521979, 76029189, -640364487, -421815835, 530742520, -995338651,
    -198630844, 1126891415, -1416354905, -57434055, 1700485571, -1894986606, -1051523, -2054922799,
    1873313359, -30611744, -1560198380, 1309151649, -145523070, -1120210379, 718787259, -343485551,
  ]);
  function md5(data) {
    const n = data.length, total = (n + 72) & ~63;
    const buf = new Uint8Array(total);
    buf.set(data);
    buf[n] = 0x80;
    const bits = n * 8;
    buf.set(le32(bits >>> 0), total - 8);
    buf.set(le32(Math.floor(bits / 4294967296)), total - 4);
    let h0 = 0x67452301, h1 = -271733879, h2 = -1732584194, h3 = 0x10325476;
    const w = new Int32Array(16);
    for (let off = 0; off < total; off += 64) {
      for (let j = 0; j < 16; j++) {
        const p = off + j * 4;
        w[j] = buf[p] | (buf[p + 1] << 8) | (buf[p + 2] << 16) | (buf[p + 3] << 24);
      }
      let a = h0, b = h1, c = h2, d = h3;
      for (let i = 0; i < 64; i++) {
        let f, g;
        if (i < 16) { f = (b & c) | (~b & d); g = i; }
        else if (i < 32) { f = (d & b) | (~d & c); g = (5 * i + 1) & 15; }
        else if (i < 48) { f = b ^ c ^ d; g = (3 * i + 5) & 15; }
        else { f = c ^ (b | ~d); g = (7 * i) & 15; }
        const s = MD5_S[((i >> 4) << 2) | (i & 3)];
        const x = (a + f + MD5_K[i] + w[g]) | 0;
        a = d; d = c; c = b;
        b = (b + ((x << s) | (x >>> (32 - s)))) | 0;
      }
      h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0;
    }
    return concat(le32(h0), le32(h1), le32(h2), le32(h3));
  }

  /* ---- SHA-256, SHA-384, SHA-512 (for AES-256 passwords) ---- */
  const K512 = new Int32Array([
    0x428a2f98, 0xd728ae22, 0x71374491, 0x23ef65cd, 0xb5c0fbcf, 0xec4d3b2f, 0xe9b5dba5, 0x8189dbbc,
    0x3956c25b, 0xf348b538, 0x59f111f1, 0xb605d019, 0x923f82a4, 0xaf194f9b, 0xab1c5ed5, 0xda6d8118,
    0xd807aa98, 0xa3030242, 0x12835b01, 0x45706fbe, 0x243185be, 0x4ee4b28c, 0x550c7dc3, 0xd5ffb4e2,
    0x72be5d74, 0xf27b896f, 0x80deb1fe, 0x3b1696b1, 0x9bdc06a7, 0x25c71235, 0xc19bf174, 0xcf692694,
    0xe49b69c1, 0x9ef14ad2, 0xefbe4786, 0x384f25e3, 0x0fc19dc6, 0x8b8cd5b5, 0x240ca1cc, 0x77ac9c65,
    0x2de92c6f, 0x592b0275, 0x4a7484aa, 0x6ea6e483, 0x5cb0a9dc, 0xbd41fbd4, 0x76f988da, 0x831153b5,
    0x983e5152, 0xee66dfab, 0xa831c66d, 0x2db43210, 0xb00327c8, 0x98fb213f, 0xbf597fc7, 0xbeef0ee4,
    0xc6e00bf3, 0x3da88fc2, 0xd5a79147, 0x930aa725, 0x06ca6351, 0xe003826f, 0x14292967, 0x0a0e6e70,
    0x27b70a85, 0x46d22ffc, 0x2e1b2138, 0x5c26c926, 0x4d2c6dfc, 0x5ac42aed, 0x53380d13, 0x9d95b3df,
    0x650a7354, 0x8baf63de, 0x766a0abb, 0x3c77b2a8, 0x81c2c92e, 0x47edaee6, 0x92722c85, 0x1482353b,
    0xa2bfe8a1, 0x4cf10364, 0xa81a664b, 0xbc423001, 0xc24b8b70, 0xd0f89791, 0xc76c51a3, 0x0654be30,
    0xd192e819, 0xd6ef5218, 0xd6990624, 0x5565a910, 0xf40e3585, 0x5771202a, 0x106aa070, 0x32bbd1b8,
    0x19a4c116, 0xb8d2d0c8, 0x1e376c08, 0x5141ab53, 0x2748774c, 0xdf8eeb99, 0x34b0bcb5, 0xe19b48a8,
    0x391c0cb3, 0xc5c95a63, 0x4ed8aa4a, 0xe3418acb, 0x5b9cca4f, 0x7763e373, 0x682e6ff3, 0xd6b2b8a3,
    0x748f82ee, 0x5defb2fc, 0x78a5636f, 0x43172f60, 0x84c87814, 0xa1f0ab72, 0x8cc70208, 0x1a6439ec,
    0x90befffa, 0x23631e28, 0xa4506ceb, 0xde82bde9, 0xbef9a3f7, 0xb2c67915, 0xc67178f2, 0xe372532b,
    0xca273ece, 0xea26619c, 0xd186b8c7, 0x21c0c207, 0xeada7dd6, 0xcde0eb1e, 0xf57d4f7f, 0xee6ed178,
    0x06f067aa, 0x72176fba, 0x0a637dc5, 0xa2c898a6, 0x113f9804, 0xbef90dae, 0x1b710b35, 0x131c471b,
    0x28db77f5, 0x23047d84, 0x32caab7b, 0x40c72493, 0x3c9ebe0a, 0x15c9bebc, 0x431d67c4, 0x9c100d4c,
    0x4cc5d4be, 0xcb3e42b6, 0x597f299c, 0xfc657e2a, 0x5fcb6fab, 0x3ad6faec, 0x6c44198c, 0x4a475817,
  ]);
  const H512 = [
    0x6a09e667, 0xf3bcc908, 0xbb67ae85, 0x84caa73b, 0x3c6ef372, 0xfe94f82b, 0xa54ff53a, 0x5f1d36f1,
    0x510e527f, 0xade682d1, 0x9b05688c, 0x2b3e6c1f, 0x1f83d9ab, 0xfb41bd6b, 0x5be0cd19, 0x137e2179,
  ];
  const H384 = [
    0xcbbb9d5d, 0xc1059ed8, 0x629a292a, 0x367cd507, 0x9159015a, 0x3070dd17, 0x152fecd8, 0xf70e5939,
    0x67332667, 0xffc00b31, 0x8eb44a87, 0x68581511, 0xdb0c2e0d, 0x64f98fa7, 0x47b5481d, 0xbefa4fa4,
  ];
  // SHA-256 uses the top halves of SHA-512's constants.
  const K256 = new Int32Array(64).map((_, i) => K512[i * 2]);
  const H256 = H512.filter((_, i) => !(i & 1));
  const be32 = (b, p) => (b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3];
  function putBe32(b, p, v) { b[p] = v >>> 24; b[p + 1] = (v >>> 16) & 255; b[p + 2] = (v >>> 8) & 255; b[p + 3] = v & 255; }
  function padBe(data, block, lenBytes) {
    const n = data.length, total = Math.ceil((n + 1 + lenBytes) / block) * block;
    const buf = new Uint8Array(total);
    buf.set(data);
    buf[n] = 0x80;
    putBe32(buf, total - 8, Math.floor(n / 0x20000000));
    putBe32(buf, total - 4, (n * 8) >>> 0);
    return buf;
  }
  function sha256(data) {
    const buf = padBe(data, 64, 8);
    const hv = Int32Array.from(H256);
    const w = new Int32Array(64);
    for (let off = 0; off < buf.length; off += 64) {
      for (let i = 0; i < 16; i++) w[i] = be32(buf, off + i * 4);
      for (let i = 16; i < 64; i++) {
        const x = w[i - 15], y = w[i - 2];
        const s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
        const s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
      }
      let a = hv[0], b = hv[1], c = hv[2], d = hv[3], e = hv[4], f = hv[5], g = hv[6], hh = hv[7];
      for (let i = 0; i < 64; i++) {
        const s1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        const t1 = (hh + s1 + ((e & f) ^ (~e & g)) + K256[i] + w[i]) | 0;
        const s0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        const t2 = (s0 + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      hv[0] += a; hv[1] += b; hv[2] += c; hv[3] += d; hv[4] += e; hv[5] += f; hv[6] += g; hv[7] += hh;
    }
    const out = new Uint8Array(32);
    for (let i = 0; i < 8; i++) putBe32(out, i * 4, hv[i]);
    return out;
  }
  /* 64-bit words are kept as (high, low) pairs of 32-bit integers. */
  function sha512(data, is384) {
    const buf = padBe(data, 128, 16);
    const hv = Int32Array.from(is384 ? H384 : H512);
    const W = new Int32Array(160);
    const TWO32 = 4294967296;
    for (let off = 0; off < buf.length; off += 128) {
      for (let i = 0; i < 32; i++) W[i] = be32(buf, off + i * 4);
      for (let i = 16; i < 80; i++) {
        let xh = W[(i - 15) * 2], xl = W[(i - 15) * 2 + 1];
        const s0h = ((xh >>> 1) | (xl << 31)) ^ ((xh >>> 8) | (xl << 24)) ^ (xh >>> 7);
        const s0l = ((xl >>> 1) | (xh << 31)) ^ ((xl >>> 8) | (xh << 24)) ^ ((xl >>> 7) | (xh << 25));
        xh = W[(i - 2) * 2]; xl = W[(i - 2) * 2 + 1];
        const s1h = ((xh >>> 19) | (xl << 13)) ^ ((xl >>> 29) | (xh << 3)) ^ (xh >>> 6);
        const s1l = ((xl >>> 19) | (xh << 13)) ^ ((xh >>> 29) | (xl << 3)) ^ ((xl >>> 6) | (xh << 26));
        const lo = (W[(i - 16) * 2 + 1] >>> 0) + (s0l >>> 0) + (W[(i - 7) * 2 + 1] >>> 0) + (s1l >>> 0);
        W[i * 2] = (W[(i - 16) * 2] + s0h + W[(i - 7) * 2] + s1h + Math.floor(lo / TWO32)) | 0;
        W[i * 2 + 1] = lo | 0;
      }
      let a0 = hv[0], a1 = hv[1], b0 = hv[2], b1 = hv[3], c0 = hv[4], c1 = hv[5], d0 = hv[6], d1 = hv[7];
      let e0 = hv[8], e1 = hv[9], f0 = hv[10], f1 = hv[11], g0 = hv[12], g1 = hv[13], h0 = hv[14], h1 = hv[15];
      for (let i = 0; i < 80; i++) {
        const S1h = ((e0 >>> 14) | (e1 << 18)) ^ ((e0 >>> 18) | (e1 << 14)) ^ ((e1 >>> 9) | (e0 << 23));
        const S1l = ((e1 >>> 14) | (e0 << 18)) ^ ((e1 >>> 18) | (e0 << 14)) ^ ((e0 >>> 9) | (e1 << 23));
        const chh = (e0 & f0) ^ (~e0 & g0), chl = (e1 & f1) ^ (~e1 & g1);
        let lo = (h1 >>> 0) + (S1l >>> 0) + (chl >>> 0) + (K512[i * 2 + 1] >>> 0) + (W[i * 2 + 1] >>> 0);
        const t1h = (h0 + S1h + chh + K512[i * 2] + W[i * 2] + Math.floor(lo / TWO32)) | 0, t1l = lo | 0;
        const S0h = ((a0 >>> 28) | (a1 << 4)) ^ ((a1 >>> 2) | (a0 << 30)) ^ ((a1 >>> 7) | (a0 << 25));
        const S0l = ((a1 >>> 28) | (a0 << 4)) ^ ((a0 >>> 2) | (a1 << 30)) ^ ((a0 >>> 7) | (a1 << 25));
        const mjh = (a0 & b0) ^ (a0 & c0) ^ (b0 & c0), mjl = (a1 & b1) ^ (a1 & c1) ^ (b1 & c1);
        lo = (S0l >>> 0) + (mjl >>> 0);
        const t2h = (S0h + mjh + Math.floor(lo / TWO32)) | 0, t2l = lo | 0;
        h0 = g0; h1 = g1; g0 = f0; g1 = f1; f0 = e0; f1 = e1;
        lo = (d1 >>> 0) + (t1l >>> 0);
        e0 = (d0 + t1h + Math.floor(lo / TWO32)) | 0; e1 = lo | 0;
        d0 = c0; d1 = c1; c0 = b0; c1 = b1; b0 = a0; b1 = a1;
        lo = (t1l >>> 0) + (t2l >>> 0);
        a0 = (t1h + t2h + Math.floor(lo / TWO32)) | 0; a1 = lo | 0;
      }
      const regs = [a0, a1, b0, b1, c0, c1, d0, d1, e0, e1, f0, f1, g0, g1, h0, h1];
      for (let i = 0; i < 16; i += 2) {
        const lo = (hv[i + 1] >>> 0) + (regs[i + 1] >>> 0);
        hv[i] = (hv[i] + regs[i] + Math.floor(lo / TWO32)) | 0;
        hv[i + 1] = lo | 0;
      }
    }
    const out = new Uint8Array(is384 ? 48 : 64);
    for (let i = 0; i < out.length / 4; i++) putBe32(out, i * 4, hv[i]);
    return out;
  }

  /* ---- RC4 ---- */
  function rc4(key, data) {
    const s = new Uint8Array(256);
    for (let i = 0; i < 256; i++) s[i] = i;
    for (let i = 0, j = 0; i < 256; i++) {
      j = (j + s[i] + key[i % key.length]) & 255;
      const t = s[i]; s[i] = s[j]; s[j] = t;
    }
    const out = new Uint8Array(data.length);
    for (let k = 0, i = 0, j = 0; k < data.length; k++) {
      i = (i + 1) & 255;
      j = (j + s[i]) & 255;
      const t = s[i]; s[i] = s[j]; s[j] = t;
      out[k] = data[k] ^ s[(s[i] + s[j]) & 255];
    }
    return out;
  }

  /* ---- AES (128 and 256 bit), table-driven ---- */
  const AES_ENC = [0, 1, 2, 3].map(() => new Int32Array(256)), AES_DEC = [0, 1, 2, 3].map(() => new Int32Array(256));
  const SBOX = new Uint8Array(256), SBOX_INV = new Uint8Array(256);
  {
    const dbl = new Uint8Array(256), third = new Uint8Array(256);
    for (let i = 0; i < 256; i++) third[(dbl[i] = (i << 1) ^ ((i >> 7) * 283)) ^ i] = i;
    for (let x = 0, xInv = 0, x2 = 0; !SBOX[x]; x ^= x2 || 1, xInv = third[xInv] || 1) {
      let s = xInv ^ (xInv << 1) ^ (xInv << 2) ^ (xInv << 3) ^ (xInv << 4);
      s = (s >> 8) ^ (s & 255) ^ 99;
      SBOX[x] = s;
      SBOX_INV[s] = x;
      x2 = dbl[x];
      const x4 = dbl[x2], x8 = dbl[x4];
      let tDec = (x8 * 0x1010101) ^ (x4 * 0x10001) ^ (x2 * 0x101) ^ (x * 0x1010100);
      let tEnc = (dbl[s] * 0x101) ^ (s * 0x1010100);
      for (let i = 0; i < 4; i++) {
        AES_ENC[i][x] = tEnc = (tEnc << 24) ^ (tEnc >>> 8);
        AES_DEC[i][s] = tDec = (tDec << 24) ^ (tDec >>> 8);
      }
    }
  }
  function aesKeys(keyBytes) {
    const keyLen = keyBytes.length / 4;
    const enc = [];
    for (let i = 0; i < keyLen; i++) enc.push(be32(keyBytes, i * 4));
    let rcon = 1;
    let i = keyLen;
    for (; i < 4 * keyLen + 28; i++) {
      let tmp = enc[i - 1];
      if (i % keyLen === 0 || (keyLen === 8 && i % keyLen === 4)) {
        tmp = (SBOX[tmp >>> 24] << 24) ^ (SBOX[(tmp >> 16) & 255] << 16) ^ (SBOX[(tmp >> 8) & 255] << 8) ^ SBOX[tmp & 255];
        if (i % keyLen === 0) {
          tmp = (tmp << 8) ^ (tmp >>> 24) ^ (rcon << 24);
          rcon = (rcon << 1) ^ ((rcon >> 7) * 283);
        }
      }
      enc[i] = enc[i - keyLen] ^ tmp;
    }
    const dec = [];
    for (let j = 0; i; j++, i--) {
      const tmp = enc[j & 3 ? i : i - 4];
      if (i <= 4 || j < 4) dec[j] = tmp;
      else dec[j] = AES_DEC[0][SBOX[tmp >>> 24]] ^ AES_DEC[1][SBOX[(tmp >> 16) & 255]] ^ AES_DEC[2][SBOX[(tmp >> 8) & 255]] ^ AES_DEC[3][SBOX[tmp & 255]];
    }
    return [Int32Array.from(enc), Int32Array.from(dec)];
  }
  /* One block, in place: io holds four big-endian words. dir 0 encrypts, 1 decrypts. */
  function aesBlock(keys, dir, io) {
    const key = keys[dir], tbl = dir ? AES_DEC : AES_ENC, box = dir ? SBOX_INV : SBOX;
    const t0 = tbl[0], t1 = tbl[1], t2 = tbl[2], t3 = tbl[3];
    let a = io[0] ^ key[0], b = io[dir ? 3 : 1] ^ key[1], c = io[2] ^ key[2], d = io[dir ? 1 : 3] ^ key[3];
    const inner = key.length / 4 - 2;
    let k = 4;
    for (let i = 0; i < inner; i++) {
      const a2 = t0[a >>> 24] ^ t1[(b >> 16) & 255] ^ t2[(c >> 8) & 255] ^ t3[d & 255] ^ key[k];
      const b2 = t0[b >>> 24] ^ t1[(c >> 16) & 255] ^ t2[(d >> 8) & 255] ^ t3[a & 255] ^ key[k + 1];
      const c2 = t0[c >>> 24] ^ t1[(d >> 16) & 255] ^ t2[(a >> 8) & 255] ^ t3[b & 255] ^ key[k + 2];
      d = t0[d >>> 24] ^ t1[(a >> 16) & 255] ^ t2[(b >> 8) & 255] ^ t3[c & 255] ^ key[k + 3];
      k += 4;
      a = a2; b = b2; c = c2;
    }
    for (let i = 0; i < 4; i++) {
      io[dir ? 3 & -i : i] = (box[a >>> 24] << 24) ^ (box[(b >> 16) & 255] << 16) ^ (box[(c >> 8) & 255] << 8) ^ box[d & 255] ^ key[k++];
      const t = a; a = b; b = c; c = d; d = t;
    }
  }
  /* CBC encryption. With pad, adds PKCS#7 padding (as PDF requires); without, data must fill whole blocks. */
  function aesEncryptCbc(keyBytes, iv, data, pad) {
    const keys = aesKeys(keyBytes);
    const n = pad ? (Math.floor(data.length / 16) + 1) * 16 : data.length;
    const src = new Uint8Array(n);
    src.set(data);
    if (pad) src.fill(n - data.length, data.length);
    const out = new Uint8Array(n);
    const io = new Int32Array(4);
    let p0 = be32(iv, 0), p1 = be32(iv, 4), p2 = be32(iv, 8), p3 = be32(iv, 12);
    for (let off = 0; off < n; off += 16) {
      io[0] = be32(src, off) ^ p0; io[1] = be32(src, off + 4) ^ p1; io[2] = be32(src, off + 8) ^ p2; io[3] = be32(src, off + 12) ^ p3;
      aesBlock(keys, 0, io);
      p0 = io[0]; p1 = io[1]; p2 = io[2]; p3 = io[3];
      putBe32(out, off, p0); putBe32(out, off + 4, p1); putBe32(out, off + 8, p2); putBe32(out, off + 12, p3);
    }
    return out;
  }
  /* CBC decryption of whole blocks; a stray partial block at the end is ignored, like other readers do. */
  function aesDecryptCbc(keyBytes, iv, data, unpad) {
    const keys = aesKeys(keyBytes);
    const n = data.length - (data.length % 16);
    const out = new Uint8Array(n);
    const io = new Int32Array(4);
    let p0 = be32(iv, 0), p1 = be32(iv, 4), p2 = be32(iv, 8), p3 = be32(iv, 12);
    for (let off = 0; off < n; off += 16) {
      const c0 = be32(data, off), c1 = be32(data, off + 4), c2 = be32(data, off + 8), c3 = be32(data, off + 12);
      io[0] = c0; io[1] = c1; io[2] = c2; io[3] = c3;
      aesBlock(keys, 1, io);
      putBe32(out, off, io[0] ^ p0); putBe32(out, off + 4, io[1] ^ p1); putBe32(out, off + 8, io[2] ^ p2); putBe32(out, off + 12, io[3] ^ p3);
      p0 = c0; p1 = c1; p2 = c2; p3 = c3;
    }
    if (unpad && n) {
      // Undo PKCS#7 padding; if it doesn't look like padding, keep everything.
      const k = out[n - 1];
      let ok = k >= 1 && k <= 16;
      for (let i = n - k; ok && i < n; i++) if (out[i] !== k) ok = false;
      if (ok) return out.subarray(0, n - k);
    }
    return out;
  }
  const ZERO_IV = new Uint8Array(16);
  /* A PDF string or stream under AES: a 16-byte random IV, then the padded ciphertext. */
  function aesOpen(key, data) {
    if (data.length < 32) return EMPTY;
    return aesDecryptCbc(key, data.subarray(0, 16), data.subarray(16), true);
  }
  function aesSeal(key, data) {
    const iv = randomBytes(16);
    return concat(iv, aesEncryptCbc(key, iv, data, true));
  }

  /* ---- Key derivation ---- */
  const PAD = Uint8Array.of(0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41, 0x64, 0x00, 0x4e, 0x56, 0xff, 0xfa, 0x01, 0x08,
    0x2e, 0x2e, 0x00, 0xb6, 0xd0, 0x68, 0x3e, 0x80, 0x2f, 0x0c, 0xa9, 0xfe, 0x64, 0x53, 0x69, 0x7a);
  function padPassword(pw) {
    const out = new Uint8Array(32);
    const n = Math.min(32, pw.length);
    out.set(pw.subarray(0, n));
    out.set(PAD.subarray(0, 32 - n), n);
    return out;
  }
  /* ISO 32000-2 algorithm 2.B: the slow, salted hash behind AES-256 (revision 6) passwords. */
  function hash2B(pw, salt, udata) {
    let k = sha256(concat(pw, salt, udata));
    let e = EMPTY;
    for (let round = 0; round < 64 || e[e.length - 1] > round - 32; round++) {
      const one = concat(pw, k, udata);
      const k1 = new Uint8Array(one.length * 64);
      for (let j = 0; j < 64; j++) k1.set(one, j * one.length);
      e = aesEncryptCbc(k.subarray(0, 16), k.subarray(16, 32), k1, false);
      let sum = 0;
      for (let j = 0; j < 16; j++) sum += e[j];
      const m = sum % 3;
      k = m === 0 ? sha256(e) : sha512(e, m === 1);
    }
    return k.subarray(0, 32);
  }
  const hashR5 = (pw, salt, udata) => sha256(concat(pw, salt, udata));
  /* The bytes a typed password stands for, in the order worth trying. */
  function passwordForms(password, unicode) {
    const s = String(password || '');
    const forms = unicode ? [utf8(s.normalize('NFKC')), utf8(s), latin1(s)] : [latin1(s), utf8(s)];
    const seen = new Set();
    return forms.map((b) => (unicode ? b.subarray(0, 127) : b)).filter((b) => { const k = toHex(b); if (seen.has(k)) return false; seen.add(k); return true; });
  }

  class CryptError extends Error {
    constructor(code, message) { super(message); this.code = code; }
  }

  /* ---- Finding the encryption dictionary before parsing ----
     Object streams are encrypted as a whole, so the key has to be known before pdf-lib unpacks them. */
  const T_ENCRYPT = asciiBytes('/Encrypt'), T_TRAILER = asciiBytes('trailer'), T_OBJ = asciiBytes('obj'), T_ID = asciiBytes('/ID');
  const isWs = (c) => c === 0x20 || c === 0x0a || c === 0x0d || c === 0x09 || c === 0x0c || c === 0x00;
  const isDelim = (c) => c === 0x28 || c === 0x29 || c === 0x3c || c === 0x3e || c === 0x5b || c === 0x5d || c === 0x7b || c === 0x7d || c === 0x2f || c === 0x25;
  const endsToken = (c) => c === undefined || isWs(c) || isDelim(c);
  const isDigit = (c) => c >= 0x30 && c <= 0x39;
  function lastIndexOf(hay, needle, from) {
    const first = needle[0], len = needle.length;
    for (let i = Math.min(from, hay.length - len); i >= 0; i--) {
      if (hay[i] !== first) continue;
      let j = 1;
      while (j < len && hay[i + j] === needle[j]) j++;
      if (j === len) return i;
    }
    return -1;
  }
  function parseAt(bytes, pos) {
    const parser = PDFLib.PDFObjectParser.forBytes(bytes, PDFLib.PDFContext.create());
    parser.bytes.moveTo(pos);
    parser.skipWhitespaceAndComments();
    const obj = parser.parseObject();
    return obj instanceof PDFStream ? obj.dict : obj;
  }
  /* The last "num gen obj" in the file, as pdf-lib's own front-to-back parser would end up keeping. */
  function findObject(bytes, num, gen) {
    let p = bytes.length;
    while ((p = lastIndexOf(bytes, T_OBJ, p - 1)) >= 0) {
      if (!endsToken(bytes[p + 3]) || !isWs(bytes[p - 1])) continue;
      let i = p - 1;
      while (i >= 0 && isWs(bytes[i])) i--;
      let end = i;
      while (i >= 0 && isDigit(bytes[i])) i--;
      if (i === end || !isWs(bytes[i])) continue;
      const g = Number(String.fromCharCode(...bytes.subarray(i + 1, end + 1)));
      while (i >= 0 && isWs(bytes[i])) i--;
      end = i;
      while (i >= 0 && isDigit(bytes[i])) i--;
      if (i === end || (i >= 0 && !endsToken(bytes[i]))) continue;
      const n = Number(String.fromCharCode(...bytes.subarray(i + 1, end + 1)));
      if (n === num && g === gen) return parseAt(bytes, p + 3);
    }
    return null;
  }
  function firstId(trailer, bytes) {
    let id = trailer && trailer.lookup(Nm('ID'));
    if (!(id instanceof PDFArray)) {
      // Some files only list /ID in an earlier trailer.
      let p = bytes.length;
      for (let tries = 0; tries < 20 && (p = lastIndexOf(bytes, T_ID, p - 1)) >= 0; tries++) {
        if (!endsToken(bytes[p + 3])) continue;
        try { const v = parseAt(bytes, p + 3); if (v instanceof PDFArray) { id = v; break; } } catch { /* keep looking */ }
      }
    }
    const first = id instanceof PDFArray && id.size() ? id.lookup(0) : null;
    return first instanceof PDFString || first instanceof PDFHexString ? first.asBytes() : EMPTY;
  }
  /* Returns { dict, ref, id0 } for an encrypted PDF, or null when it isn't encrypted. */
  function findEncryption(bytes) {
    let p = bytes.length;
    for (let tries = 0; tries < 30 && (p = lastIndexOf(bytes, T_ENCRYPT, p - 1)) >= 0; tries++) {
      if (!endsToken(bytes[p + T_ENCRYPT.length])) continue; // /EncryptMetadata
      // The dictionary holding it starts after the nearest "trailer" (or "obj", for cross-reference streams).
      const t = lastIndexOf(bytes, T_TRAILER, p), o = lastIndexOf(bytes, T_OBJ, p);
      const start = Math.max(t >= 0 ? t + T_TRAILER.length : -1, o >= 0 ? o + T_OBJ.length : -1);
      let trailer = null;
      if (start > 0 && p - start < 1e6) {
        try { trailer = parseAt(bytes, start); } catch { trailer = null; }
      }
      let value = trailer instanceof PDFDict ? trailer.get(Nm('Encrypt')) : undefined;
      if (!value) {
        try { value = parseAt(bytes, p + T_ENCRYPT.length); } catch { value = undefined; }
        trailer = null;
      }
      let dict = value, ref = null;
      if (value instanceof PDFRef) {
        ref = value;
        try { dict = findObject(bytes, value.objectNumber, value.generationNumber); } catch { dict = null; }
      }
      if (dict instanceof PDFDict && dict.get(Nm('Filter'))) return { dict, ref, id0: firstId(trailer, bytes) };
    }
    return null;
  }

  /* ---- The security handler: checks a password and gives back what's needed to decrypt ---- */
  function numberIn(dict, key, d) {
    const v = dict.lookup(Nm(key));
    return v instanceof PDFNumber ? v.asNumber() : d;
  }
  function bytesIn(dict, key) {
    const v = dict.lookup(Nm(key));
    return v instanceof PDFString || v instanceof PDFHexString ? v.asBytes() : EMPTY;
  }
  function openHandler({ dict, ref, id0 }, password) {
    if (dict.lookup(Nm('Filter')) !== Nm('Standard')) throw new CryptError('unsupported', 'This PDF is locked with a certificate or a plug-in, not a password.');
    const V = numberIn(dict, 'V', 0), R = numberIn(dict, 'R', 0);
    if (![1, 2, 4, 5].includes(V) || R < 2 || R > 6) throw new CryptError('unsupported', `This PDF uses a kind of encryption Folio doesn't know (V${V}, R${R}).`);
    const P = numberIn(dict, 'P', -4) | 0;
    const O = bytesIn(dict, 'O'), U = bytesIn(dict, 'U');
    const em = dict.lookup(Nm('EncryptMetadata'));
    const encryptMetadata = !(em && em.asBoolean && em.asBoolean() === false);
    const CF = dict.lookup(Nm('CF'));
    const methodOf = (name) => {
      if (V < 4) return 'RC4';
      if (!(name instanceof PDFName) || name === Nm('Identity')) return 'None';
      const cf = CF instanceof PDFDict ? CF.lookup(name) : null;
      const cfm = cf instanceof PDFDict ? cf.lookup(Nm('CFM')) : null;
      if (!cfm || cfm === Nm('None')) return 'None';
      if (cfm === Nm('V2')) return 'RC4';
      if (cfm === Nm('AESV2')) return 'AESV2';
      if (cfm === Nm('AESV3')) return 'AESV3';
      throw new CryptError('unsupported', 'This PDF uses a kind of encryption Folio doesn\u2019t know.');
    };
    const stmF = dict.lookup(Nm('StmF')), strF = dict.lookup(Nm('StrF')), effF = dict.lookup(Nm('EFF'));
    const methods = { stm: methodOf(stmF), str: methodOf(strF), eff: methodOf(effF instanceof PDFName ? effF : stmF) };

    let fileKey = null, owner = false;
    const forms = passwordForms(password, R >= 5);
    if (R >= 5) {
      const hash = R === 5 ? hashR5 : hash2B;
      const U48 = U.subarray(0, 48);
      const tryUser = (pw) => (sameBytes(hash(pw, U.subarray(32, 40), EMPTY), U, 32) ? aesDecryptCbc(hash(pw, U.subarray(40, 48), EMPTY), ZERO_IV, bytesIn(dict, 'UE').subarray(0, 32), false) : null);
      const tryOwner = (pw) => (sameBytes(hash(pw, O.subarray(32, 40), U48), O, 32) ? aesDecryptCbc(hash(pw, O.subarray(40, 48), U48), ZERO_IV, bytesIn(dict, 'OE').subarray(0, 32), false) : null);
      if (U.length < 48 || O.length < 48) throw new CryptError('damaged', 'This PDF\u2019s password settings are damaged.');
      for (const pw of forms) { fileKey = tryUser(pw); if (fileKey) break; }
      if (!fileKey) for (const pw of forms) { fileKey = tryOwner(pw); if (fileKey) { owner = true; break; } }
    } else {
      let n = V === 1 ? 5 : Math.floor(numberIn(dict, 'Length', 0) / 8);
      if (V === 4 && !n) {
        const cf = CF instanceof PDFDict && stmF instanceof PDFName ? CF.lookup(stmF) : null;
        const len = cf instanceof PDFDict ? numberIn(cf, 'Length', 16) : 16;
        n = len < 40 ? len : len / 8;
      }
      if (!n) n = 5;
      if (R === 2) n = 5;
      n = clampInt(n, 5, 16);
      const keyFor = (pw) => {
        let hsh = md5(concat(padPassword(pw), O.subarray(0, 32), le32(P), id0, R >= 4 && !encryptMetadata ? Uint8Array.of(255, 255, 255, 255) : EMPTY));
        if (R >= 3) for (let i = 0; i < 50; i++) hsh = md5(hsh.subarray(0, n));
        return hsh.subarray(0, n);
      };
      const tryUser = (pw) => {
        const key = keyFor(pw);
        if (R === 2) return sameBytes(rc4(key, PAD), U, 32) ? key : null;
        let x = rc4(key, md5(concat(PAD, id0)));
        for (let i = 1; i <= 19; i++) x = rc4(key.map((b) => b ^ i), x);
        return sameBytes(x, U, 16) ? key : null;
      };
      const tryOwner = (pw) => {
        let hsh = md5(padPassword(pw));
        if (R >= 3) for (let i = 0; i < 50; i++) hsh = md5(hsh);
        const okey = hsh.subarray(0, n);
        let user = O.subarray(0, 32);
        if (R === 2) user = rc4(okey, user);
        else for (let i = 19; i >= 0; i--) user = rc4(okey.map((b) => b ^ i), user);
        return tryUser(user);
      };
      for (const pw of forms) { fileKey = tryUser(pw); if (fileKey) break; }
      if (!fileKey) for (const pw of forms) { fileKey = tryOwner(pw); if (fileKey) { owner = true; break; } }
    }
    if (!fileKey) throw new CryptError('password', password ? 'That password didn\u2019t work.' : 'This PDF needs its password.');
    return makeHandler({ V, R, P, fileKey, methods, methodOf, encryptMetadata, ref, owner, hasOpenPassword: !!password && !owner ? true : null });
  }
  function clampInt(v, lo, hi) { return Math.max(lo, Math.min(hi, Math.round(v) || lo)); }

  /* ---- Decrypting and encrypting objects ---- */
  const TYPE = Nm('Type'), XREF = Nm('XRef'), METADATA = Nm('Metadata'), EMBEDDED = Nm('EmbeddedFile'), FILTER = Nm('Filter'), PARMS = Nm('DecodeParms');
  const CONTENTS = Nm('Contents'), BYTERANGE = Nm('ByteRange'), CRYPT = Nm('Crypt');
  /* A literal string holding these bytes, escaped so pdf-lib reads them back exactly. */
  function literalOf(bytes) {
    const parts = [];
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i];
      if (b === 0x28 || b === 0x29 || b === 0x5c) parts.push('\\' + String.fromCharCode(b));
      else if (b >= 0x20 && b < 0x7f) parts.push(String.fromCharCode(b));
      else parts.push('\\' + (b >> 6) + ((b >> 3) & 7) + (b & 7));
    }
    return PDFString.of(parts.join(''));
  }
  /* Calls fn on every string in an object tree and puts back what it returns. A signature's
     /Contents is left alone: it is never encrypted. */
  function eachString(obj, fn, seen) {
    if (obj instanceof PDFString || obj instanceof PDFHexString) return fn(obj);
    if (obj instanceof PDFDict) {
      if (seen.has(obj)) return obj;
      seen.add(obj);
      const sig = obj.get(BYTERANGE) instanceof PDFArray;
      for (const [k, v] of obj.entries()) {
        if (sig && k === CONTENTS) continue;
        const nv = eachString(v, fn, seen);
        if (nv !== v) obj.set(k, nv);
      }
    } else if (obj instanceof PDFArray) {
      if (seen.has(obj)) return obj;
      seen.add(obj);
      for (let i = 0, n = obj.size(); i < n; i++) {
        const v = obj.get(i);
        const nv = eachString(v, fn, seen);
        if (nv !== v) obj.set(i, nv);
      }
    }
    return obj;
  }
  /* Takes a /Crypt filter off the front of a stream's filter list and returns the crypt filter it names. */
  function takeCryptFilter(dict) {
    const f = dict.lookup(FILTER);
    const first = f instanceof PDFArray ? (f.size() ? f.lookup(0) : null) : f;
    if (first !== CRYPT) return undefined;
    const p = dict.lookup(PARMS);
    const parms = p instanceof PDFArray ? (p.size() ? p.lookup(0) : null) : p;
    const name = parms instanceof PDFDict ? parms.lookup(Nm('Name')) : null;
    if (f instanceof PDFArray && f.size() > 1) {
      f.remove(0);
      if (p instanceof PDFArray && p.size()) p.remove(0);
    } else {
      dict.delete(FILTER);
      dict.delete(PARMS);
    }
    return name instanceof PDFName ? name : Nm('Identity');
  }
  function makeHandler(h) {
    const { R, fileKey, methods, encryptMetadata } = h;
    const keyCache = new Map();
    const objKey = (num, gen, aes) => {
      const id = `${num} ${gen} ${aes ? 1 : 0}`;
      let k = keyCache.get(id);
      if (!k) {
        const n = fileKey.length;
        const extra = Uint8Array.of(num & 255, (num >> 8) & 255, (num >> 16) & 255, gen & 255, (gen >> 8) & 255);
        k = md5(concat(fileKey, extra, aes ? asciiBytes('sAlT') : EMPTY)).subarray(0, Math.min(n + 5, 16));
        if (keyCache.size > 64) keyCache.clear();
        keyCache.set(id, k);
      }
      return k;
    };
    const run = (method, data, num, gen) => {
      if (method === 'RC4') return rc4(objKey(num, gen, false), data);
      if (method === 'AESV2') return aesOpen(objKey(num, gen, true), data);
      if (method === 'AESV3') return aesOpen(fileKey, data);
      return data;
    };
    const cryptByName = (name) => (name === Nm('Identity') ? 'None' : h.methodOf(name));
    /* Decrypts one object as it is read from the file (num/gen: its object number and generation). */
    function decryptObject(obj, num, gen) {
      const str = (s) => {
        if (methods.str === 'None') return s;
        const plain = run(methods.str, s.asBytes(), num, gen);
        return s instanceof PDFHexString ? PDFHexString.of(toHex(plain)) : literalOf(plain);
      };
      if (obj instanceof PDFRawStream) {
        const dict = obj.dict;
        if (dict.lookup(TYPE) === XREF) return obj;
        eachString(dict, str, new Set());
        const type = dict.lookup(TYPE);
        let method = type === EMBEDDED ? methods.eff : methods.stm;
        if (type === METADATA && !encryptMetadata) method = 'None';
        const named = takeCryptFilter(dict);
        if (named) method = cryptByName(named);
        if (method === 'None') return obj;
        return PDFRawStream.of(dict, run(method, obj.getContents(), num, gen));
      }
      return eachString(obj, str, new Set());
    }
    return { ...h, decryptObject, describe: () => `V${h.V} R${R} ${methods.stm}` };
  }

  /* ---- Reading: pdf-lib with a decrypting parser ---- */
  const ENDOBJ = asciiBytes('endobj');
  async function load(bytes, handler) {
    const parser = PDFLib.PDFParser.forBytesWithOptions(bytes, PDFLib.ParseSpeeds.Slow, false, false);
    const encRef = handler.ref;
    // Same steps as pdf-lib's own parseIndirectObject, with decryption before object streams are unpacked.
    parser.parseIndirectObject = async function parseIndirectObject() {
      const ref = this.parseIndirectObjectHeader();
      this.skipWhitespaceAndComments();
      let object = this.parseObject();
      this.skipWhitespaceAndComments();
      this.matchKeyword(ENDOBJ);
      if (object instanceof PDFRawStream && object.dict.lookup(TYPE) === XREF) {
        PDFLib.PDFXRefStreamParser.forStream(object).parseIntoContext();
        return ref;
      }
      if (!encRef || ref.objectNumber !== encRef.objectNumber || ref.generationNumber !== encRef.generationNumber) {
        object = handler.decryptObject(object, ref.objectNumber, ref.generationNumber);
      }
      if (object instanceof PDFRawStream && object.dict.lookup(TYPE) === Nm('ObjStm')) {
        await PDFLib.PDFObjectStreamParser.forStream(object, this.shouldWaitForTick).parseIntoContext();
      } else {
        this.context.assign(ref, object);
      }
      return ref;
    };
    const context = await parser.parseDocument();
    // The copy in memory is no longer encrypted: forget the encryption settings, keep the file ID.
    const enc = context.trailerInfo.Encrypt;
    if (enc instanceof PDFRef) context.delete(enc);
    context.trailerInfo.Encrypt = undefined;
    return new PDFLib.PDFDocument(context, true, false);
  }

  /* ---- Writing: AES-256 (revision 6) ---- */
  const PERM = { print: (1 << 2) | (1 << 11), modify: 1 << 3, copy: 1 << 4, annotate: 1 << 5, forms: 1 << 8, access: 1 << 9, assemble: 1 << 10 };
  function permissionBits({ print = true, copy = true } = {}) {
    let p = 0xfffff0c0 | PERM.modify | PERM.annotate | PERM.forms | PERM.access | PERM.assemble;
    if (print) p |= PERM.print;
    if (copy) p |= PERM.copy;
    return p | 0;
  }
  const passwordBytes = (s) => utf8(String(s || '').normalize('NFKC')).subarray(0, 127);
  function securityValues(userPassword, ownerPassword, P) {
    const fileKey = randomBytes(32);
    const u = passwordBytes(userPassword), o = passwordBytes(ownerPassword);
    const uSalt = randomBytes(16);
    const U = concat(hash2B(u, uSalt.subarray(0, 8), EMPTY), uSalt);
    const UE = aesEncryptCbc(hash2B(u, uSalt.subarray(8, 16), EMPTY), ZERO_IV, fileKey, false);
    const oSalt = randomBytes(16);
    const O = concat(hash2B(o, oSalt.subarray(0, 8), U), oSalt);
    const OE = aesEncryptCbc(hash2B(o, oSalt.subarray(8, 16), U), ZERO_IV, fileKey, false);
    const perms = concat(le32(P), Uint8Array.of(255, 255, 255, 255, 0x54, 0x61, 0x64, 0x62), randomBytes(4));
    const Perms = aesEncryptCbc(fileKey, ZERO_IV, perms, false);
    return { fileKey, U, UE, O, OE, Perms };
  }
  /* Encrypts a document in place and returns the bytes of the locked PDF. Call it last: anything
     added to the document afterwards would be written unencrypted. */
  async function saveLocked(doc, { password, ownerPassword, print = true, copy = true }) {
    if (!password) throw new Error('A password is needed to lock a PDF.');
    await doc.flush();
    const ctx = doc.context;
    const P = permissionBits({ print, copy });
    const owner = ownerPassword || password;
    const sec = securityValues(password, owner, P);
    // AES-256 is a PDF 1.7 extension (Adobe extension level 8, same as PDF 2.0's).
    const catalog = ctx.lookup(ctx.trailerInfo.Root);
    if (catalog instanceof PDFDict) {
      const ext = catalog.lookup(Nm('Extensions')) instanceof PDFDict ? catalog.lookup(Nm('Extensions')) : ctx.obj({});
      ext.set(Nm('ADBE'), ctx.obj({ BaseVersion: Nm('1.7'), ExtensionLevel: 8 }));
      catalog.set(Nm('Extensions'), ext);
    }
    const seen = new Set(), sealed = new Set();
    const seal = (s) => {
      if (sealed.has(s)) return s;
      const out = PDFHexString.of(toHex(aesSeal(sec.fileKey, s.asBytes())));
      sealed.add(out);
      return out;
    };
    for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
      if (obj instanceof PDFStream) {
        eachString(obj.dict, seal, seen);
        ctx.assign(ref, PDFRawStream.of(obj.dict, aesSeal(sec.fileKey, obj.getContents())));
      } else if (obj instanceof PDFString || obj instanceof PDFHexString) {
        ctx.assign(ref, seal(obj));
      } else {
        eachString(obj, seal, seen);
      }
    }
    const hex = (b) => PDFHexString.of(toHex(b));
    const encDict = ctx.obj({
      Filter: 'Standard', V: 5, R: 6, Length: 256, P,
      CF: { StdCF: { AuthEvent: 'DocOpen', CFM: 'AESV3', Length: 32 } },
      StmF: 'StdCF', StrF: 'StdCF', EncryptMetadata: true,
    });
    for (const [k, v] of [['O', sec.O], ['U', sec.U], ['OE', sec.OE], ['UE', sec.UE], ['Perms', sec.Perms]]) encDict.set(Nm(k), hex(v));
    ctx.trailerInfo.Encrypt = ctx.register(encDict);
    const oldId = ctx.trailerInfo.ID instanceof PDFArray && ctx.trailerInfo.ID.size() ? ctx.trailerInfo.ID.lookup(0) : null;
    const id0 = oldId instanceof PDFString || oldId instanceof PDFHexString ? oldId.asBytes() : randomBytes(16);
    ctx.trailerInfo.ID = ctx.obj([hex(id0.length ? id0 : randomBytes(16)), hex(randomBytes(16))]);
    return PDFLib.PDFWriter.forContext(ctx, 50).serializeToBuffer();
  }

  /* ---- What the rest of Folio uses ---- */
  /* Reads a PDF's encryption settings and checks the password ('' for PDFs that open without one).
     Returns null if the PDF isn't encrypted; throws a CryptError ('password', 'unsupported' or 'damaged'). */
  function open(bytes, password) {
    const found = findEncryption(bytes);
    if (!found) return null;
    const handler = openHandler(found, password);
    if (handler.hasOpenPassword === null) {
      // Opened without typing anything (or with the owner password): is there an open password at all?
      handler.hasOpenPassword = password ? !tryEmpty(found) : false;
    }
    // Revision 2 only has the first four permission bits.
    const mask = handler.R === 2 ? 0x3c : PERM.print | PERM.modify | PERM.copy | PERM.annotate | PERM.forms | PERM.assemble;
    handler.restricted = (~handler.P & mask) !== 0;
    return handler;
  }
  function tryEmpty(found) {
    try { openHandler(found, ''); return true; } catch { return false; }
  }

  return { open, load, saveLocked, permissionBits, CryptError, _test: { md5, sha256, sha512, rc4, aesEncryptCbc, aesDecryptCbc, hash2B, findEncryption } };
})();
window.PDFToolkit = Object.assign(window.PDFToolkit || {}, { PdfCrypt });
