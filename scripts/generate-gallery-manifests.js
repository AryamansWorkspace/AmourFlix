#!/usr/bin/env node
/**
 * AmourFlix — Gallery Manifest Generator
 *
 * Scans every subdirectory of assets/seasons/ and assets/vault/ and
 * writes a manifest.json listing all photo and video files (natural sort)
 * in each.
 *
 * Also writes a manifest.js sibling with the identical list, set via a
 * plain <script> tag global instead of fetched JSON. Browsers block
 * fetch()/XHR from a file:// page to other local files entirely (same
 * restriction documented in assets/audio/audio-manager.js), but a
 * <script src> tag is NOT blocked — gallery-auto.js uses manifest.js as
 * its file:// fallback so galleries still work when a season page is
 * opened directly (double-clicked) instead of served over http(s).
 *
 * Run automatically by the pre-commit git hook — no manual execution needed.
 *
 * Manual run (if ever needed):
 *   node scripts/generate-gallery-manifests.js
 */

'use strict';

var fs   = require('fs');
var path = require('path');

var SEASONS_DIR = path.join(__dirname, '..', 'assets', 'seasons');
var VAULT_DIR   = path.join(__dirname, '..', 'assets', 'vault');

var PHOTO_RE = /\.(jpg|jpeg|png|webp)$/i;
var VIDEO_RE = /\.(mp4|mov|webm)$/i;

function naturalCompare(a, b) {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

/* Scan every subdirectory of rootDir and write a manifest.json in each,
   listing photo/video filenames (natural sort). */
function generateManifestsFor(rootDir, label, required) {
  var subdirs;
  try {
    subdirs = fs.readdirSync(rootDir).filter(function (name) {
      return fs.statSync(path.join(rootDir, name)).isDirectory();
    });
  } catch (e) {
    if (required) {
      console.error('[generate-gallery-manifests] Cannot read ' + rootDir);
      console.error(e.message);
      process.exit(1);
    }
    console.warn('[generate-gallery-manifests] Cannot read ' + rootDir + ' — skipping');
    return;
  }

  if (subdirs.length === 0) {
    console.warn('[generate-gallery-manifests] No subdirectories found in ' + rootDir);
    return;
  }

  subdirs.forEach(function (dir) {
    var dirPath = path.join(rootDir, dir);
    var all;
    try {
      all = fs.readdirSync(dirPath);
    } catch (e) {
      console.warn('[generate-gallery-manifests] Cannot read ' + dirPath + ' — skipping');
      return;
    }

    var media = all
      .filter(function (f) { return PHOTO_RE.test(f) || VIDEO_RE.test(f); })
      .sort(naturalCompare);

    var outFile = path.join(dirPath, 'manifest.json');
    var json = JSON.stringify(media, null, 2) + '\n';
    fs.writeFileSync(outFile, json, 'utf8');

    var jsFile = path.join(dirPath, 'manifest.js');
    var jsContent = 'window.__AF_MANIFEST__ = ' + JSON.stringify(media) + ';\n';
    fs.writeFileSync(jsFile, jsContent, 'utf8');

    console.log('[generate-gallery-manifests] ' + label + '/' + dir + '/manifest.json (+ manifest.js) updated (' + media.length + ' files)');
    media.forEach(function (f, i) {
      console.log('  ' + (i + 1) + '. ' + f);
    });
  });
}

generateManifestsFor(SEASONS_DIR, 'seasons', true);
generateManifestsFor(VAULT_DIR,   'vault',   false);
