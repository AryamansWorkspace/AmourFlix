#!/usr/bin/env node
/**
 * AmourFlix — Audio Manifest Generator
 *
 * Scans assets/audio/seasons/ (one shared folder) and every
 * subfolder of assets/audio/vault/ (one folder per category) for
 * .mp3 files and writes a manifest.json in each.
 * Run automatically by the pre-commit git hook — no manual execution needed.
 *
 * Manual run (if ever needed):
 *   node scripts/generate-audio-manifest.js
 */

'use strict';

var fs   = require('fs');
var path = require('path');

var AUDIO_ROOT = path.join(__dirname, '..', 'assets', 'audio');
var SEASONS_DIR = path.join(AUDIO_ROOT, 'seasons');
var VAULT_DIR   = path.join(AUDIO_ROOT, 'vault');

/* Natural sort: song1 < song2 < song9 < song10 < song11  (not lexicographic) */
function naturalCompare(a, b) {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

/* Scan one folder for .mp3 files and write its manifest.json */
function generateManifestFor(dirPath, label) {
  var all;
  try {
    all = fs.readdirSync(dirPath);
  } catch (e) {
    console.warn('[generate-audio-manifest] Cannot read ' + dirPath + ' — skipping');
    return;
  }

  var songs = all
    .filter(function (f) { return /\.mp3$/i.test(f); })
    .sort(naturalCompare);

  if (songs.length === 0) {
    console.warn('[generate-audio-manifest] Warning: no .mp3 files found in ' + dirPath);
  }

  var outFile = path.join(dirPath, 'manifest.json');
  var json = JSON.stringify(songs, null, 2) + '\n';
  fs.writeFileSync(outFile, json, 'utf8');

  console.log('[generate-audio-manifest] ' + label + '/manifest.json updated (' + songs.length + ' songs):');
  songs.forEach(function (f, i) {
    console.log('  ' + (i + 1) + '. ' + f);
  });
}

/* Seasons — one shared folder, as before. Missing folder is a hard failure
   (unlike vault categories below, this folder is required to exist). */
if (!fs.existsSync(SEASONS_DIR)) {
  console.error('[generate-audio-manifest] Cannot read ' + SEASONS_DIR);
  process.exit(1);
}
generateManifestFor(SEASONS_DIR, 'seasons');

/* Vault — one folder per category (assets/audio/vault/<id>/) */
var vaultDirs;
try {
  vaultDirs = fs.readdirSync(VAULT_DIR).filter(function (name) {
    return fs.statSync(path.join(VAULT_DIR, name)).isDirectory();
  });
} catch (e) {
  vaultDirs = [];
}

if (vaultDirs.length === 0) {
  console.warn('[generate-audio-manifest] No category subdirectories found in assets/audio/vault/');
} else {
  vaultDirs.forEach(function (dir) {
    generateManifestFor(path.join(VAULT_DIR, dir), 'vault/' + dir);
  });
}
