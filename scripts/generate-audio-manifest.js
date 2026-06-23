#!/usr/bin/env node
/**
 * AmourFlix — Audio Manifest Generator
 *
 * Scans assets/audio/seasons/ for .mp3 files and writes manifest.json.
 * Run automatically by the pre-commit git hook — no manual execution needed.
 *
 * Manual run (if ever needed):
 *   node scripts/generate-audio-manifest.js
 */

'use strict';

var fs   = require('fs');
var path = require('path');

var AUDIO_DIR = path.join(__dirname, '..', 'assets', 'audio', 'seasons');
var OUT_FILE  = path.join(AUDIO_DIR, 'manifest.json');

/* Natural sort: song1 < song2 < song9 < song10 < song11  (not lexicographic) */
function naturalCompare(a, b) {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

/* Scan for .mp3 files */
var all;
try {
  all = fs.readdirSync(AUDIO_DIR);
} catch (e) {
  console.error('[generate-audio-manifest] Cannot read ' + AUDIO_DIR);
  console.error(e.message);
  process.exit(1);
}

var songs = all
  .filter(function (f) { return /\.mp3$/i.test(f); })
  .sort(naturalCompare);

if (songs.length === 0) {
  console.warn('[generate-audio-manifest] Warning: no .mp3 files found in assets/audio/seasons/');
}

/* Write manifest.json */
var json = JSON.stringify(songs, null, 2) + '\n';
fs.writeFileSync(OUT_FILE, json, 'utf8');

console.log('[generate-audio-manifest] manifest.json updated (' + songs.length + ' songs):');
songs.forEach(function (f, i) {
  console.log('  ' + (i + 1) + '. ' + f);
});
