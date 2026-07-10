#!/usr/bin/env node
/**
 * AmourFlix — New Season Scaffolder
 *
 * Creates a new season page + media folder from seasons/TEMPLATE.html.
 * After this, drop media in and commit — everything else (manifest,
 * seasons.js registry, media counts) regenerates automatically.
 *
 * Usage:
 *   node scripts/new-season.js 8
 *   npm run new-season -- 8
 */

'use strict';

var fs   = require('fs');
var path = require('path');

var ROOT          = path.join(__dirname, '..');
var TEMPLATE_FILE = path.join(ROOT, 'seasons', 'TEMPLATE.html');

var arg = process.argv[2];
if (!arg || !/^[1-9]\d*$/.test(arg)) {
  console.error('[new-season] Usage: node scripts/new-season.js <N>   (N = positive integer, e.g. 8)');
  process.exit(1);
}

var n       = arg;
var id      = 'season' + n;
var shortId = 's' + n;

var pageFile  = path.join(ROOT, 'seasons', id + '.html');
var assetsDir = path.join(ROOT, 'assets', 'seasons', id);

if (fs.existsSync(pageFile)) {
  console.error('[new-season] ' + path.relative(ROOT, pageFile) + ' already exists — aborting');
  process.exit(1);
}
if (fs.existsSync(assetsDir)) {
  console.error('[new-season] ' + path.relative(ROOT, assetsDir) + ' already exists — aborting');
  process.exit(1);
}

/* Non-fatal heads-up if this creates a gap (e.g. season9 while season8 is
   missing) — you may be deliberately skipping/reordering, so this warns
   rather than blocks. */
if (parseInt(n, 10) > 1) {
  var prevId = 'season' + (parseInt(n, 10) - 1);
  if (!fs.existsSync(path.join(ROOT, 'seasons', prevId + '.html'))) {
    console.warn('[new-season] Warning: ' + prevId + '.html does not exist yet — creating ' + id + ' out of sequence');
  }
}

var template = fs.readFileSync(TEMPLATE_FILE, 'utf8');

/* Strip the template-only instructional comment block right after <!DOCTYPE html> */
var page = template.replace(/<!--\s*\n\s*={10,}[\s\S]*?={10,}\s*\n-->\n/, '');

/* Targeted, context-anchored replacements — NOT a blind global N->8 or
   sN->s8, which would corrupt unrelated numbers elsewhere in the page
   (e.g. the particle loop's "30", or "8 + Math.random() * 6"). */
page = page.replace(
  '<title>Season N — AmourFlix</title>                          <!-- EDIT: change N -->',
  '<title>Season ' + n + ' — AmourFlix</title>'
);
page = page.replace(
  'src="../assets/profiles/logo_sN.jpg" alt="SEASON N"  <!-- EDIT: change sN (e.g. logo_s8.jpg) -->',
  'src="../assets/profiles/logo_' + shortId + '.jpg" alt="SEASON ' + n + '"'
);
page = page.replace(
  '<span class="season-page-title" style="display:none;">SEASON N</span>          <!-- EDIT: fallback text -->',
  '<span class="season-page-title" style="display:none;">SEASON ' + n + '</span>'
);
page = page.replace(
  "  mediaBase: '../assets/seasons/sN/',            /* EDIT: change sN (e.g. s8, s9) */\n" +
  "  manifest:  '../assets/seasons/sN/manifest.json', /* EDIT: same folder as above  */",
  "  mediaBase: '../assets/seasons/" + id + "/',\n" +
  "  manifest:  '../assets/seasons/" + id + "/manifest.json',"
);
page = page.replace(
  "AmourFlixAudio.init('seasonN', '../assets/audio/');  /* EDIT: change N */",
  "AmourFlixAudio.init('" + id + "', '../assets/audio/');"
);

if (/\/sN\//.test(page) || /logo_sN\.jpg/.test(page) || /\bSEASON N\b/.test(page) || /\bseasonN\b/.test(page)) {
  console.error('[new-season] Template substitution incomplete — TEMPLATE.html may have changed shape.');
  console.error('[new-season] Refusing to write a broken page. Check scripts/new-season.js against the current template.');
  process.exit(1);
}

fs.writeFileSync(pageFile, page, 'utf8');
fs.mkdirSync(assetsDir, { recursive: true });
fs.writeFileSync(path.join(assetsDir, 'manifest.json'), '[]\n', 'utf8');
fs.writeFileSync(path.join(assetsDir, 'manifest.js'), 'window.__AF_MANIFEST__ = [];\n', 'utf8');

console.log('[new-season] Created ' + path.relative(ROOT, pageFile));
console.log('[new-season] Created ' + path.relative(ROOT, assetsDir) + '/manifest.json');
console.log('');
console.log('Next steps:');
console.log('  1. Drop photos/videos into assets/seasons/' + id + '/');
console.log('  2. (optional) assets/carousel/' + shortId + '.jpg — carousel poster');
console.log('  3. (optional) assets/profiles/logo_' + shortId + '.jpg — page header logo');
console.log('  4. (optional) assets/seasons/' + id + '/meta.json — override title / add "featuredMoments":');
console.log('       { "title": "SEASON ' + n + '", "featuredMoments": ["Moment A", "Moment B"] }');
console.log('  5. git add . && git commit && git push');
console.log('     (seasons.js, manifests, and media counts regenerate automatically)');
