// png-squeeze-01-run-20261127 entry: a lossless PNG re-encoder for screenshots.
//
// For every 1280x720 RGBA screenshot it picks the smallest colour type that
// holds the pixels exactly (palette when at most 256 distinct colours, grey
// when R=G=B, grey+alpha when grey with transparency, RGB when opaque, else
// RGBA), chooses the best PNG row filter per row by a sum-of-absolute-values
// heuristic, and writes one zlib level-9 stream, keeping the smallest of
// three deflate settings. Everything is deterministic: fixed candidate order,
// smallest-wins tie-break, no clock, no randomness, no network, no files
// outside the input and output directories.
//
// Node 22 runs this file directly (erasable syntax only: plain JavaScript).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync, inflateSync } from 'node:zlib';

// ---- CRC-32 (PNG polynomial 0xEDB88320) ----
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();
function crc32(buf, start, end) {
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out[4] = type.charCodeAt(0);
  out[5] = type.charCodeAt(1);
  out[6] = type.charCodeAt(2);
  out[7] = type.charCodeAt(3);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out, 4, 8 + data.length));
  return out;
}
function concat(parts) {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

// ---- PNG decode: stored RGBA screenshots (colour type 6, bit depth 8) ----
// Also handles types 0, 2 and 4 on the way in, so the decoder stays honest.
function decodePng(bytes) {
  if (bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47) {
    throw new Error('not a PNG');
  }
  let pos = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idat = [];
  while (pos + 8 <= bytes.length) {
    const len = (bytes[pos] << 24) | (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3];
    const type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
    const data = bytes.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = (data[0] << 24) | (data[1] << 16) | (data[2] << 8) | data[3];
      height = (data[4] << 24) | (data[5] << 16) | (data[6] << 8) | data[7];
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
    pos += 12 + len;
  }
  if (bitDepth !== 8 || (colorType !== 0 && colorType !== 2 && colorType !== 4 && colorType !== 6)) {
    throw new Error('unsupported PNG: bitDepth ' + bitDepth + ' colorType ' + colorType);
  }
  let total = 0;
  for (const d of idat) total += d.length;
  const zipped = new Uint8Array(total);
  let at = 0;
  for (const d of idat) {
    zipped.set(d, at);
    at += d.length;
  }
  const raw = inflateSync(zipped);
  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 4 ? 2 : 1;
  const stride = width * bpp;
  const plain = new Uint8Array(width * height * bpp);
  let prev = new Uint8Array(stride);
  let cur = new Uint8Array(stride);
  let p = 0;
  for (let y = 0; y < height; y++) {
    const f = raw[p++];
    const row = raw.subarray(p, p + stride);
    p += stride;
    if (f === 0) {
      cur.set(row);
    } else {
      for (let x = 0; x < stride; x++) {
        const a = x >= bpp ? cur[x - bpp] : 0;
        const b = prev[x];
        const c = x >= bpp ? prev[x - bpp] : 0;
        let v = row[x];
        if (f === 1) v += a;
        else if (f === 2) v += b;
        else if (f === 3) v += (a + b) >> 1;
        else {
          const paeth = a + b - c;
          const pa = Math.abs(paeth - a);
          const pb = Math.abs(paeth - b);
          const pc = Math.abs(paeth - c);
          v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        }
        cur[x] = v & 0xff;
      }
    }
    plain.set(cur, y * stride);
    const tmp = prev;
    prev = cur;
    cur = tmp;
  }
  const rgba = new Uint8Array(width * height * 4);
  if (colorType === 6) {
    rgba.set(plain);
  } else if (colorType === 2) {
    for (let i = 0, j = 0; i < plain.length; i += 3, j += 4) {
      rgba[j] = plain[i];
      rgba[j + 1] = plain[i + 1];
      rgba[j + 2] = plain[i + 2];
      rgba[j + 3] = 255;
    }
  } else if (colorType === 4) {
    for (let i = 0, j = 0; i < plain.length; i += 2, j += 4) {
      rgba[j] = plain[i];
      rgba[j + 1] = plain[i];
      rgba[j + 2] = plain[i];
      rgba[j + 3] = plain[i + 1];
    }
  } else {
    for (let i = 0, j = 0; i < plain.length; i += 1, j += 4) {
      rgba[j] = plain[i];
      rgba[j + 1] = plain[i];
      rgba[j + 2] = plain[i];
      rgba[j + 3] = 255;
    }
  }
  return { rgba, width, height };
}

// ---- Analysis: distinct colours (capped), grey, opaque ----
function analyze(rgba) {
  const pixels = rgba.length >> 2;
  const seen = new Map();
  let allGrey = true;
  let allOpaque = true;
  for (let i = 0; i < pixels; i++) {
    const r = rgba[i * 4];
    const g = rgba[i * 4 + 1];
    const b = rgba[i * 4 + 2];
    const a = rgba[i * 4 + 3];
    if (r !== g || g !== b) allGrey = false;
    if (a !== 255) allOpaque = false;
    if (seen.size <= 256) {
      const key = ((r << 24) | (g << 16) | (b << 8) | a) >>> 0;
      if (!seen.has(key)) seen.set(key, seen.size);
    }
  }
  return { palette: seen.size <= 256 ? [...seen.keys()] : null, allGrey, allOpaque };
}

// ---- Build the chosen representation's planes ----
// Returns { colorType, bpp, data, palette, trns }: palette is a Uint8Array of
// RGB triples (colour type 3 only); trns is a Uint8Array of palette alphas
// (colour type 3 with transparency only).
function buildPlanes(rgba, width, height, info) {
  const pixels = width * height;
  // Grey screenshots never take the palette path: palette indices would
  // scramble the smooth brightness ramp into arbitrary numbers, which the
  // row filters cannot difference away. Grey is one byte per pixel either
  // way, so the grey branch below always wins for them.
  if (info.palette && !(info.allGrey && info.allOpaque)) {
    const indexOf = new Map();
    info.palette.forEach((key, i) => indexOf.set(key, i));
    const data = new Uint8Array(pixels);
    for (let i = 0; i < pixels; i++) {
      const key = ((rgba[i * 4] << 24) | (rgba[i * 4 + 1] << 16) | (rgba[i * 4 + 2] << 8) | rgba[i * 4 + 3]) >>> 0;
      data[i] = indexOf.get(key);
    }
    const palette = new Uint8Array(info.palette.length * 3);
    const alphas = new Uint8Array(info.palette.length);
    let hasAlpha = false;
    info.palette.forEach((key, i) => {
      palette[i * 3] = (key >>> 24) & 0xff;
      palette[i * 3 + 1] = (key >>> 16) & 0xff;
      palette[i * 3 + 2] = (key >>> 8) & 0xff;
      alphas[i] = key & 0xff;
      if (alphas[i] !== 255) hasAlpha = true;
    });
    let trns = null;
    if (hasAlpha) {
      let end = alphas.length;
      while (end > 0 && alphas[end - 1] === 255) end--;
      trns = alphas.subarray(0, end);
    }
    return { colorType: 3, bpp: 1, data, palette, trns };
  }
  if (info.allGrey && info.allOpaque) {
    const data = new Uint8Array(pixels);
    for (let i = 0; i < pixels; i++) data[i] = rgba[i * 4];
    return { colorType: 0, bpp: 1, data, palette: null, trns: null };
  }
  if (info.allGrey) {
    const data = new Uint8Array(pixels * 2);
    for (let i = 0; i < pixels; i++) {
      data[i * 2] = rgba[i * 4];
      data[i * 2 + 1] = rgba[i * 4 + 3];
    }
    return { colorType: 4, bpp: 2, data, palette: null, trns: null };
  }
  if (info.allOpaque) {
    const data = new Uint8Array(pixels * 3);
    for (let i = 0; i < pixels; i++) {
      data[i * 3] = rgba[i * 4];
      data[i * 3 + 1] = rgba[i * 4 + 1];
      data[i * 3 + 2] = rgba[i * 4 + 2];
    }
    return { colorType: 2, bpp: 3, data, palette: null, trns: null };
  }
  return { colorType: 6, bpp: 4, data: rgba, palette: null, trns: null };
}

// ---- Per-row filter choice: try all five, keep the smallest |signed| sum ----
function filterRows(data, width, height, bpp) {
  const stride = width * bpp;
  const out = new Uint8Array(height * (stride + 1));
  const prev = new Uint8Array(stride);
  const scratch = [];
  for (let f = 0; f < 5; f++) scratch.push(new Uint8Array(stride));
  for (let y = 0; y < height; y++) {
    const row = data.subarray(y * stride, (y + 1) * stride);
    let bestF = 0;
    let bestScore = Infinity;
    let bestBuf = scratch[0];
    for (let f = 0; f < 5; f++) {
      const buf = scratch[f];
      if (f === 0) {
        buf.set(row);
      } else {
        for (let x = 0; x < stride; x++) {
          const a = x >= bpp ? row[x - bpp] : 0;
          const b = prev[x];
          const c = x >= bpp ? prev[x - bpp] : 0;
          let v = row[x];
          if (f === 1) v -= a;
          else if (f === 2) v -= b;
          else if (f === 3) v -= (a + b) >> 1;
          else {
            const paeth = a + b - c;
            const pa = Math.abs(paeth - a);
            const pb = Math.abs(paeth - b);
            const pc = Math.abs(paeth - c);
            v -= pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
          }
          buf[x] = v & 0xff;
        }
      }
      let score = 0;
      for (let x = 0; x < stride; x++) {
        const v = buf[x];
        score += v < 128 ? v : 256 - v;
      }
      if (score < bestScore) {
        bestScore = score;
        bestF = f;
        bestBuf = buf;
      }
    }
    out[y * (stride + 1)] = bestF;
    out.set(bestBuf, y * (stride + 1) + 1);
    prev.set(row);
  }
  return out;
}

// ---- PNG encode ----
function encodePng(rgba, width, height) {
  const info = analyze(rgba);
  const rep = buildPlanes(rgba, width, height, info);
  const filtered = filterRows(rep.data, width, height, rep.bpp);
  const candidates = [
    deflateSync(filtered, { level: 9, memLevel: 9 }),
    deflateSync(filtered, { level: 9, memLevel: 9, strategy: 1 }),
    deflateSync(filtered, { level: 9, memLevel: 8 }),
  ];
  let zipped = candidates[0];
  for (const c of candidates) if (c.length < zipped.length) zipped = c;
  const ihdr = new Uint8Array(13);
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  ihdr[8] = 8;
  ihdr[9] = rep.colorType;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const parts = [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr)];
  if (rep.palette) parts.push(chunk('PLTE', rep.palette));
  if (rep.trns) parts.push(chunk('tRNS', rep.trns));
  parts.push(chunk('IDAT', zipped));
  parts.push(chunk('IEND', new Uint8Array(0)));
  return concat(parts);
}

// ---- Entry point: one run answers every instance in /input ----
const INPUT = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
for (const id of readdirSync(INPUT).sort()) {
  const image = decodePng(new Uint8Array(readFileSync(join(INPUT, id, 'image.png'))));
  mkdirSync(join(OUTPUT, id), { recursive: true });
  writeFileSync(join(OUTPUT, id, 'image.png'), encodePng(image.rgba, image.width, image.height));
}
