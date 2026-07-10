#!/usr/bin/env node
/**
 * AmourFlix — New Vault Category Scaffolder
 *
 * Creates a new Vault category page + media/audio folders, modeled on
 * vault/cosas-locas.html (there is no vault/TEMPLATE.html, so the
 * template lives inline below). After this, drop media in and commit —
 * everything else (manifests, vault.js registry) regenerates
 * automatically.
 *
 * Usage:
 *   node scripts/new-vault.js "Our Wedding"
 *   npm run new-vault -- "Our Wedding"
 */

'use strict';

var fs   = require('fs');
var path = require('path');

var ROOT = path.join(__dirname, '..');

var title = process.argv[2];
if (!title || !title.trim()) {
  console.error('[new-vault] Usage: node scripts/new-vault.js "Category Name"');
  process.exit(1);
}
title = title.trim();

/* Slugify: strip accents, lowercase, non-alphanumeric runs -> hyphen, trim */
var id = title
  .normalize('NFD').replace(new RegExp('[\\u0300-\\u036f]', 'g'), '')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '');

if (!id) {
  console.error('[new-vault] Could not derive a valid id from "' + title + '" — aborting');
  process.exit(1);
}

var idNoHyphens = id.replace(/-/g, '');
var titleUpper  = title.toUpperCase();

var pageFile      = path.join(ROOT, 'vault', id + '.html');
var galleryDir     = path.join(ROOT, 'assets', 'vault', id);
var audioDir        = path.join(ROOT, 'assets', 'audio', 'vault', id);

if (fs.existsSync(pageFile)) {
  console.error('[new-vault] ' + path.relative(ROOT, pageFile) + ' already exists — aborting');
  process.exit(1);
}
if (fs.existsSync(galleryDir)) {
  console.error('[new-vault] ' + path.relative(ROOT, galleryDir) + ' already exists — aborting');
  process.exit(1);
}

/* Modeled exactly on vault/cosas-locas.html */
var TEMPLATE =
  '<!DOCTYPE html>\n' +
  '<html>\n' +
  '<head>\n' +
  '<meta charset="utf-8">\n' +
  '<script src="../assets/auth/app-lock-guard.js"></script>\n' +
  '<title>__TITLE__ — The Vault — AmourFlix</title>\n' +
  '<link rel="stylesheet" href="../style.css">\n' +
  '<link rel="stylesheet" href="../assets/gallery/gallery.css">\n' +
  '<script src="../assets/audio/audio-manager.js"></script>\n' +
  '</head>\n' +
  '\n' +
  '<body class="season-page">\n' +
  '\n' +
  '<video class="bg-video" autoplay muted loop>\n' +
  '<source src="../assets/video/bg.mp4">\n' +
  '</video>\n' +
  '<div class="overlay"></div>\n' +
  '\n' +
  '<div id="particles"></div>\n' +
  '\n' +
  '<div class="season-header">\n' +
  '<img class="season-logo" src="../assets/profiles/__IDNOHYPHENS__.png" alt="__TITLE_UPPER__"\n' +
  '     onerror="this.style.display=\'none\';this.nextElementSibling.style.display=\'block\';">\n' +
  '<span class="season-page-title" style="display:none;">__TITLE_UPPER__</span>\n' +
  '<div class="season-divider"></div>\n' +
  '</div>\n' +
  '\n' +
  '<div id="af-gallery" class="af-gallery"></div>\n' +
  '\n' +
  '<script>\n' +
  'for(var i = 0; i < 30; i++){\n' +
  '  var p = document.createElement("div");\n' +
  '  p.className = "particle";\n' +
  '  p.style.left = Math.random() * 100 + "vw";\n' +
  '  var dur = 8 + Math.random() * 6;\n' +
  '  p.style.animationDuration = dur + "s";\n' +
  '  p.style.animationDelay = -(Math.random() * dur) + "s";\n' +
  '  document.getElementById("particles").appendChild(p);\n' +
  '}\n' +
  '\n' +
  '/* ---- __TITLE__ auto gallery ---- */\n' +
  'window.AF_AUTO_GALLERY = {\n' +
  '  mediaBase: \'../assets/vault/__ID__/\',\n' +
  '  manifest:  \'../assets/vault/__ID__/manifest.json\',\n' +
  '  fallbackPhotos: [],\n' +
  '  fallbackVideos: [],\n' +
  '  vault: true\n' +
  '};\n' +
  '\n' +
  'AmourFlixAudio.init(\'vault-__ID__\', \'../assets/audio/\');\n' +
  '</script>\n' +
  '\n' +
  '<script src="../assets/gallery/gallery-auto.js"></script>\n' +
  '<script src="../assets/gallery/gallery-decor.js"></script>\n' +
  '<script src="../assets/gallery/gallery.js"></script>\n' +
  '\n' +
  '</body>\n' +
  '</html>\n';

var page = TEMPLATE
  .split('__TITLE_UPPER__').join(titleUpper)
  .split('__TITLE__').join(title)
  .split('__IDNOHYPHENS__').join(idNoHyphens)
  .split('__ID__').join(id);

fs.writeFileSync(pageFile, page, 'utf8');
fs.mkdirSync(galleryDir, { recursive: true });
fs.writeFileSync(path.join(galleryDir, 'manifest.json'), '[]\n', 'utf8');
fs.writeFileSync(path.join(galleryDir, 'manifest.js'), 'window.__AF_MANIFEST__ = [];\n', 'utf8');
fs.mkdirSync(audioDir, { recursive: true });
fs.writeFileSync(path.join(audioDir, 'manifest.json'), '[]\n', 'utf8');

console.log('[new-vault] Created ' + path.relative(ROOT, pageFile));
console.log('[new-vault] Created ' + path.relative(ROOT, galleryDir) + '/manifest.json');
console.log('[new-vault] Created ' + path.relative(ROOT, audioDir) + '/manifest.json');
console.log('');
console.log('Next steps:');
console.log('  1. Drop photos/videos into assets/vault/' + id + '/');
console.log('  2. Drop song1.mp3, song2.mp3... into assets/audio/vault/' + id + '/');
console.log('  3. (optional) assets/vault/covers/' + id + '.jpg — carousel poster');
console.log('  4. (optional) assets/profiles/' + idNoHyphens + '.png — page header logo');
console.log('  5. (optional) assets/vault/' + id + '/meta.json — override title:');
console.log('       { "title": "' + title + '" }');
console.log('  6. git add . && git commit && git push');
console.log('     (vault.js and manifests regenerate automatically)');
