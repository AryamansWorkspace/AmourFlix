#!/usr/bin/env node
/**
 * AmourFlix — Decoration Manifest Generator
 *
 * Scans assets/gallery/decor/ for .png/.webp files and writes
 * assets/gallery/decor-manifest.json — the catalog gallery-decor.js
 * fetches at runtime. Every image dropped in the folder becomes
 * eligible for the random scrapbook-sticker pool automatically.
 *
 * No npm dependencies: image dimensions (needed to compute each
 * decoration's real aspect ratio) are read by hand-parsing the PNG
 * IHDR chunk / WEBP RIFF header — see readDimensions() below.
 *
 * Run automatically by the pre-commit git hook — no manual execution needed.
 *
 * Manual run (if ever needed):
 *   node scripts/generate-decor-manifest.js
 */

'use strict';

var fs   = require('fs');
var path = require('path');

var DECOR_DIR = path.join(__dirname, '..', 'assets', 'gallery', 'decor');
var OUT_FILE  = path.join(__dirname, '..', 'assets', 'gallery', 'decor-manifest.json');

var IMAGE_RE = /\.(png|webp)$/i;

/* Default sticker sizing — replaces the old per-image hand-tuned catalog.
   W_MIN/W_MAX is the rendered-width range (px, desktop); MAX_H caps how
   tall a sticker can render so a very narrow/tall image doesn't blow up. */
var W_MIN = 90, W_MAX = 130, MAX_H = 190;
var ROT = [10, 30];

function naturalCompare(a, b) {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

/* ================================================================
   DIMENSION PARSING — pure buffer reads, no dependencies.
   ================================================================ */

var PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function readPngDimensions(buf) {
  if (buf.length < 24) return null;
  if (!buf.subarray(0, 8).equals(PNG_SIGNATURE)) return null;
  if (buf.toString('ascii', 12, 16) !== 'IHDR') return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function readWebpDimensions(buf) {
  if (buf.length < 30) return null;
  if (buf.toString('ascii', 0, 4) !== 'RIFF') return null;
  if (buf.toString('ascii', 8, 12) !== 'WEBP') return null;

  var fourCC = buf.toString('ascii', 12, 16);

  if (fourCC === 'VP8 ') {
    /* Lossy: 14-bit width/height (with 2-bit scale prefix) at offset 26/28, little-endian */
    return {
      width:  buf.readUInt16LE(26) & 0x3fff,
      height: buf.readUInt16LE(28) & 0x3fff
    };
  }

  if (fourCC === 'VP8L') {
    /* Lossless: signature byte 0x2F at offset 20, then a packed 32-bit LE field */
    if (buf.length < 25 || buf.readUInt8(20) !== 0x2f) return null;
    var bits = buf.readUInt32LE(21);
    return {
      width:  (bits & 0x3fff) + 1,
      height: ((bits >>> 14) & 0x3fff) + 1
    };
  }

  if (fourCC === 'VP8X') {
    /* Extended: 24-bit canvas width/height (minus one), little-endian, at offset 24/27 */
    if (buf.length < 30) return null;
    return {
      width:  buf.readUIntLE(24, 3) + 1,
      height: buf.readUIntLE(27, 3) + 1
    };
  }

  return null;
}

function readDimensions(filePath) {
  var buf = fs.readFileSync(filePath);
  if (/\.png$/i.test(filePath))  return readPngDimensions(buf);
  if (/\.webp$/i.test(filePath)) return readWebpDimensions(buf);
  return null;
}

/* Width range scaled down for unusually tall/narrow art so nothing
   renders as an oversized sticker relative to the photos it sits on. */
function computeWRange(aspect) {
  if (W_MAX * aspect <= MAX_H) return [W_MIN, W_MAX];
  var scale = MAX_H / (W_MAX * aspect);
  return [Math.round(W_MIN * scale), Math.round(MAX_H / aspect)];
}

/* ---- scan ---- */
var files;
try {
  files = fs.readdirSync(DECOR_DIR).filter(function (f) { return IMAGE_RE.test(f); });
} catch (e) {
  console.warn('[generate-decor-manifest] Cannot read ' + DECOR_DIR + ' — skipping');
  fs.writeFileSync(OUT_FILE, '[]\n', 'utf8');
  process.exit(0);
}

files.sort(naturalCompare);

var catalog = [];
files.forEach(function (file) {
  var filePath = path.join(DECOR_DIR, file);
  var dims;
  try {
    dims = readDimensions(filePath);
  } catch (e) {
    dims = null;
  }

  if (!dims || !dims.width || !dims.height) {
    console.warn('[generate-decor-manifest] Could not read dimensions of ' + file + ' — excluding from pool');
    return;
  }

  var aspect = dims.height / dims.width;
  var stem   = file.replace(/\.(png|webp)$/i, '');
  var id     = /^\d+$/.test(stem) ? parseInt(stem, 10) : stem;

  catalog.push({
    id:     id,
    file:   file,
    w:      computeWRange(aspect),
    rot:    ROT,
    aspect: Math.round(aspect * 1000) / 1000
  });
});

if (catalog.length === 0) {
  console.warn('[generate-decor-manifest] No usable decoration images found in ' + DECOR_DIR);
}

fs.writeFileSync(OUT_FILE, JSON.stringify(catalog, null, 2) + '\n', 'utf8');

console.log('[generate-decor-manifest] decor-manifest.json updated (' + catalog.length + ' decorations):');
catalog.forEach(function (d, i) {
  console.log('  ' + (i + 1) + '. ' + d.file + ' — aspect ' + d.aspect + ', w ' + d.w[0] + '-' + d.w[1] + 'px');
});
