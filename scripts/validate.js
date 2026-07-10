#!/usr/bin/env node
/**
 * AmourFlix — Project Validator
 *
 * Sanity-checks the season/vault folder structure and generated
 * registries before allowing a commit. Run automatically by the
 * pre-commit git hook, after all generators have run.
 *
 * Hard failures (block the commit): missing manifest.json in a scanned
 * media folder, a season/vault referenced by an HTML page with no
 * matching asset folder (or vice versa), duplicate ids in a registry.
 *
 * Warnings only (do not block): unsupported file extensions sitting in
 * a media folder, numbering gaps in seasons — you may deliberately
 * skip/reorder seasons.
 *
 * Manual run (if ever needed):
 *   node scripts/validate.js
 */

'use strict';

var fs   = require('fs');
var path = require('path');

var ROOT              = path.join(__dirname, '..');
var SEASONS_DIR        = path.join(ROOT, 'assets', 'seasons');
var VAULT_DIR           = path.join(ROOT, 'assets', 'vault');
var SEASONS_PAGES_DIR   = path.join(ROOT, 'seasons');
var VAULT_PAGES_DIR     = path.join(ROOT, 'vault');
var SEASONS_JS          = path.join(ROOT, 'assets', 'data', 'seasons.js');
var VAULT_JS            = path.join(ROOT, 'assets', 'data', 'vault.js');

var PHOTO_RE = /\.(jpg|jpeg|png|webp)$/i;
var VIDEO_RE = /\.(mp4|mov|webm)$/i;
var IGNORED_MEDIA_FILES = { 'manifest.json': true, 'manifest.js': true, 'meta.json': true };

var errors   = [];
var warnings = [];

function listSubdirs(dir, exclude) {
  exclude = exclude || {};
  try {
    return fs.readdirSync(dir).filter(function (name) {
      return !exclude[name] && fs.statSync(path.join(dir, name)).isDirectory();
    });
  } catch (e) {
    return [];
  }
}

function listHtmlPages(dir, exclude) {
  exclude = exclude || {};
  try {
    return fs.readdirSync(dir).filter(function (name) {
      return /\.html$/i.test(name) && !exclude[name];
    });
  } catch (e) {
    return [];
  }
}

/* ================================================================
   1. FOLDER <-> HTML PAGE CONSISTENCY  (filename-based, not content)
   ================================================================ */
function checkPairing(assetsRoot, pagesDir, pageExclude, label) {
  var folders = listSubdirs(assetsRoot, { covers: true });
  var pages   = listHtmlPages(pagesDir, pageExclude);

  folders.forEach(function (id) {
    if (!fs.existsSync(path.join(pagesDir, id + '.html'))) {
      errors.push(label + '/' + id + '/ exists but ' + path.relative(ROOT, pagesDir) + '/' + id + '.html is missing');
    }
  });

  pages.forEach(function (file) {
    var id = file.replace(/\.html$/i, '');
    if (!fs.existsSync(path.join(assetsRoot, id))) {
      errors.push(path.relative(ROOT, pagesDir) + '/' + file + ' exists but ' + label + '/' + id + '/ is missing');
    }
  });

  return folders;
}

var seasonFolders = checkPairing(SEASONS_DIR, SEASONS_PAGES_DIR, { 'TEMPLATE.html': true }, 'assets/seasons');
var vaultFolders  = checkPairing(VAULT_DIR, VAULT_PAGES_DIR, {}, 'assets/vault');

/* ================================================================
   2. MISSING MANIFEST + UNSUPPORTED FILES IN MEDIA FOLDERS
   ================================================================ */
function checkMediaFolder(dir, id, label) {
  if (!fs.existsSync(path.join(dir, 'manifest.json'))) {
    errors.push(label + '/' + id + '/manifest.json is missing');
  }

  var files;
  try { files = fs.readdirSync(dir); } catch (e) { return; }

  files.forEach(function (f) {
    if (IGNORED_MEDIA_FILES[f]) return;
    if (!PHOTO_RE.test(f) && !VIDEO_RE.test(f)) {
      warnings.push(label + '/' + id + '/' + f + ' has an unsupported extension — excluded from the gallery manifest');
    }
  });
}

seasonFolders.forEach(function (id) {
  checkMediaFolder(path.join(SEASONS_DIR, id), id, 'assets/seasons');
});
vaultFolders.forEach(function (id) {
  checkMediaFolder(path.join(VAULT_DIR, id), id, 'assets/vault');
});

/* ================================================================
   3. DUPLICATE IDS IN GENERATED REGISTRIES  (defensive — a folder scan
      on a case-insensitive filesystem can't actually produce two
      folders differing only by case, so this guards against a future
      generator bug rather than a real-world scenario today)
   ================================================================ */
function requireRegistry(file) {
  try {
    delete require.cache[require.resolve(file)];
    return require(file) || [];
  } catch (e) {
    errors.push('Cannot load ' + path.relative(ROOT, file) + ': ' + e.message);
    return [];
  }
}

function checkDuplicateIds(list, label) {
  var seen = {};
  list.forEach(function (entry) {
    var key = String(entry.id).toLowerCase();
    if (seen[key]) errors.push('Duplicate ' + label + ' id: "' + entry.id + '"');
    seen[key] = true;
  });
}

if (fs.existsSync(SEASONS_JS)) checkDuplicateIds(requireRegistry(SEASONS_JS), 'season');
if (fs.existsSync(VAULT_JS))   checkDuplicateIds(requireRegistry(VAULT_JS), 'vault');

/* ================================================================
   4. SEASON NUMBERING GAPS  (warn only — skipping/reordering is allowed)
   ================================================================ */
var seasonNums = seasonFolders
  .map(function (id) { return /^season(\d+)$/i.exec(id); })
  .filter(Boolean)
  .map(function (m) { return parseInt(m[1], 10); })
  .sort(function (a, b) { return a - b; });

var GAP_LIST_MAX = 20; /* cap listed gaps so a stray large number (e.g. a typo'd season2024) can't flood the report */
for (var i = 1; i < seasonNums.length; i++) {
  var gapStart = seasonNums[i - 1] + 1;
  var gapEnd   = seasonNums[i] - 1;
  var gapSize  = gapEnd - gapStart + 1;
  if (gapSize <= 0) continue;

  if (gapSize > GAP_LIST_MAX) {
    warnings.push(gapSize + ' seasons missing between season' + seasonNums[i - 1] + ' and season' + seasonNums[i] + ' (season' + gapStart + '..season' + gapEnd + ')');
    continue;
  }
  for (var gap = gapStart; gap <= gapEnd; gap++) {
    warnings.push('season' + gap + ' is missing (gap between season' + seasonNums[i - 1] + ' and season' + seasonNums[i] + ')');
  }
}

/* ================================================================
   REPORT
   ================================================================ */
if (warnings.length) {
  console.warn('[validate] ' + warnings.length + ' warning(s):');
  warnings.forEach(function (w) { console.warn('  - ' + w); });
}

if (errors.length) {
  console.error('[validate] ' + errors.length + ' error(s) — commit blocked:');
  errors.forEach(function (e) { console.error('  - ' + e); });
  process.exit(1);
}

console.log('[validate] OK' + (warnings.length ? ' (see warnings above)' : ' — no issues found'));
