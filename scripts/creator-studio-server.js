#!/usr/bin/env node
/**
 * AmourFlix — Creator Studio Local Server
 *
 * The one piece that turns Creator Studio into a real local editor
 * (VS Code / Obsidian style) instead of a browser asking for filesystem
 * permissions. A browser tab physically cannot write to disk without
 * either the File System Access API (permission prompts — removed) or a
 * local process with real disk access. This is that process.
 *
 * It does two jobs:
 *   1. Serves every static file in the project (so Creator Studio and the
 *      whole site open at http://localhost:<port>/ with working fetch()).
 *   2. Exposes a tiny JSON API under /__cs/ that reads and writes real
 *      files directly — meta.json, decoration PNGs — and shells out to the
 *      EXISTING generator/scaffold scripts so there is never a second copy
 *      of that logic to keep in sync.
 *
 * Zero npm dependencies (Node core only). Uploads are sent as a raw binary
 * body with the filename in the query string, so there is no multipart
 * parser to maintain.
 *
 * Start it:
 *   npm run studio            (or double-click start-studio.bat)
 * then open the URL it prints. Stop it with Ctrl+C.
 */

'use strict';

var http = require('http');
var fs = require('fs');
var path = require('path');
var url = require('url');
var childProcess = require('child_process');

var ROOT = path.join(__dirname, '..');
var PORT = parseInt(process.env.CS_PORT, 10) || parseInt(process.argv[2], 10) || 4321;
/* Bump this on every server-code change. Node does not hot-reload — if
   you edit this file while an old `npm run studio` process is still
   running, that OLD process keeps serving requests until it's actually
   closed and restarted. The EADDRINUSE handler below pings whatever is
   already on the port and compares versions specifically to catch this
   (it's the most likely real-world cause of "Creator Studio isn't
   detecting my changes" — the client JS is always read fresh from disk,
   but the server's route logic is not). */
var VERSION = 'Creator Studio Server v2.0 (live filesystem content management)';

/* The two decoration pools, keyed by the short name the client sends. */
var DECOR_POOLS = {
  season: path.join(ROOT, 'assets', 'gallery', 'decor'),
  vault: path.join(ROOT, 'assets', 'gallery', 'decor-vault')
};

/* meta.json lives under a different tree per content type. */
var META_BASES = {
  season: path.join(ROOT, 'assets', 'seasons'),
  vault: path.join(ROOT, 'assets', 'vault')
};

var IMAGE_RE = /\.(png|webp)$/i;
var SAFE_NAME_RE = /^[A-Za-z0-9._-]+$/; /* no slashes, no traversal, ever */

/* Season media (photos/videos) and the logo/cover images — same extension
   allow-lists generate-gallery-manifests.js already uses, kept in sync by
   hand since that script has no exports. Logo/cover are always saved as
   .jpg because generate-seasons-registry.js and TEMPLATE.html both hard-
   code that extension — accepting only .jpg/.jpeg in means never having
   to re-encode an uploaded image (which would need an image library this
   project deliberately doesn't depend on, and would risk quality loss). */
var PHOTO_EXT_RE = /\.(jpe?g|png|webp)$/i;
var VIDEO_EXT_RE = /\.(mp4|mov|webm)$/i;
var LOGO_COVER_EXT_RE = /\.jpe?g$/i;

var SEASONS_JS_FILE   = path.join(ROOT, 'assets', 'data', 'seasons.js');
var VAULT_JS_FILE     = path.join(ROOT, 'assets', 'data', 'vault.js');
var MEDIA_COUNTS_FILE = path.join(ROOT, 'assets', 'data', 'media-counts.js');
var CAROUSEL_DIR      = path.join(ROOT, 'assets', 'carousel');
var PROFILES_DIR      = path.join(ROOT, 'assets', 'profiles');
var VAULT_COVERS_DIR  = path.join(ROOT, 'assets', 'vault', 'covers');
var AUDIO_SEASONS_DIR = path.join(ROOT, 'assets', 'audio', 'seasons');
var AUDIO_VAULT_DIR   = path.join(ROOT, 'assets', 'audio', 'vault');

/* Audio: mp3/wav/m4a all play natively via <audio> in every browser this
   site needs to support (Chrome, Firefox, Safari, Edge). Deliberately
   NOT .ogg/.webm — Safari (iOS/macOS) doesn't play either, so accepting
   them would let a song silently fail to play for one of two people
   using this site. Kept in sync by hand with generate-audio-manifest.js
   (that script has no exports). */
var AUDIO_EXT_RE = /\.(mp3|wav|m4a)$/i;

var MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8'
};

/* ================================================================
   SMALL HELPERS
   ================================================================ */
function sendJSON(res, status, obj) {
  var body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
    /* No Access-Control-Allow-Origin: every real caller is Creator Studio
       itself, fetching a relative /__cs/... path from the SAME origin this
       server served the page from — same-origin requests need no CORS
       header at all. A wildcard here would let any other open tab/site
       call this API cross-origin while the studio server is running. */
  });
  res.end(body);
}

function readBody(req) {
  return new Promise(function (resolve, reject) {
    var chunks = [];
    var size = 0;
    req.on('data', function (c) {
      size += c.length;
      if (size > 64 * 1024 * 1024) { reject(new Error('body-too-large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', function () { resolve(Buffer.concat(chunks)); });
    req.on('error', reject);
  });
}

/* Run one of the project's own Node scripts and resolve with its stdout,
   or reject with its stderr. Keeps ALL scaffold/generate logic in the
   real scripts — this server never reimplements it. */
function runScript(scriptRelPath, args) {
  return new Promise(function (resolve, reject) {
    childProcess.execFile(
      process.execPath,
      [path.join(ROOT, scriptRelPath)].concat(args || []),
      { cwd: ROOT, maxBuffer: 8 * 1024 * 1024 },
      function (err, stdout, stderr) {
        if (err) { reject(new Error((stderr || err.message || '').toString().trim())); return; }
        resolve((stdout || '').toString());
      }
    );
  });
}

function regenerateDecorManifest() {
  return runScript('scripts/generate-decor-manifest.js', []);
}

function regenerateGalleryManifests() {
  return runScript('scripts/generate-gallery-manifests.js', []);
}

/* Same execFile plumbing as runScript(), but NEVER rejects on a non-zero
   exit — the Publish pipeline needs to inspect stdout/stderr and the exit
   code itself (validate.js exits 1 on real errors, 0 with warnings on
   stderr), which a reject-on-failure promise can't express. */
function runScriptCapture(scriptRelPath, args) {
  return new Promise(function (resolve) {
    childProcess.execFile(
      process.execPath,
      [path.join(ROOT, scriptRelPath)].concat(args || []),
      { cwd: ROOT, maxBuffer: 16 * 1024 * 1024 },
      function (err, stdout, stderr) {
        resolve({
          code: err ? (typeof err.code === 'number' ? err.code : 1) : 0,
          stdout: (stdout || '').toString(),
          stderr: (stderr || '').toString()
        });
      }
    );
  });
}

/* validate.js / the generators print each warning or error as "  - ...".
   Pull just those lines out for a clean, human-readable list; fall back to
   the raw non-empty lines if nothing matched (e.g. a generator's early
   "Cannot read <dir>" failure isn't bullet-formatted). */
function extractBulletLines(text) {
  return (text || '').split('\n')
    .map(function (l) { return l.replace(/\r$/, ''); })
    .filter(function (l) { return /^\s*-\s+/.test(l); })
    .map(function (l) { return l.replace(/^\s*-\s+/, '').trim(); });
}

function errorLines(text) {
  var bullets = extractBulletLines(text);
  if (bullets.length) return bullets;
  return (text || '').split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
}

/* ---- content id / numbering helpers — generic across season AND vault,
   mirroring generate-seasons-registry.js / generate-vault-registry.js
   exactly (neither has exports, so these tiny pure derivations are kept in
   sync by hand rather than duplicating any real generator logic) ---- */
function naturalCompare(a, b) {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

function shortId(id) {
  var m = /^season(\d+)$/i.exec(id);
  return m ? 's' + m[1] : id;
}

/* Resolves + validates a season/vault id in one step: rejects path
   traversal via SAFE_NAME_RE (same protection every other endpoint
   already uses) AND confirms the folder is real, so every media/image/
   audio endpoint below can trust the returned path completely. */
function contentDir(type, id) {
  var base = META_BASES[type];
  if (!base || !id || !SAFE_NAME_RE.test(id)) return null;
  var dir = path.join(base, id);
  try {
    if (!fs.statSync(dir).isDirectory()) return null;
  } catch (e) {
    return null;
  }
  return dir;
}

/* Season logo/cover use assets/profiles/logo_sN.jpg + assets/carousel/sN.jpg
   (TEMPLATE.html and generate-seasons-registry.js both hard-code these
   paths/extension). Vault logo/cover use a DIFFERENT established
   convention — assets/profiles/<idNoHyphens>.png + assets/vault/covers/
   <id>.jpg — per new-vault.js and generate-vault-registry.js. Both are
   preserved exactly rather than invented fresh. */
function imageTarget(type, id, target) {
  if (type === 'season') {
    var sid = shortId(id);
    if (target === 'logo')  return { path: path.join(PROFILES_DIR, 'logo_' + sid + '.jpg'), extRe: LOGO_COVER_EXT_RE };
    if (target === 'cover') return { path: path.join(CAROUSEL_DIR, sid + '.jpg'), extRe: LOGO_COVER_EXT_RE };
  }
  if (type === 'vault') {
    if (target === 'logo')  return { path: path.join(PROFILES_DIR, id.replace(/-/g, '') + '.png'), extRe: /\.png$/i };
    if (target === 'cover') return { path: path.join(VAULT_COVERS_DIR, id + '.jpg'), extRe: LOGO_COVER_EXT_RE };
  }
  return null;
}

/* Season audio is ONE shared folder for every season page; vault audio is
   one folder PER category — exactly the split audio-manager.js's
   folderFor() and generate-audio-manifest.js already implement. */
function audioDir(type, id) {
  if (type === 'season') return AUDIO_SEASONS_DIR;
  if (type === 'vault') {
    if (!id || !SAFE_NAME_RE.test(id)) return null;
    var dir = path.join(AUDIO_VAULT_DIR, id);
    try { if (!fs.statSync(dir).isDirectory()) return null; } catch (e) { return null; }
    return dir;
  }
  return null;
}

/* Scans the real folder for the highest existing pN/vN/songN index — the
   server, never the client, decides the next filename, so two uploads
   can never collide or overwrite each other. Same pattern for photos,
   videos, and songs — just a different prefix. */
function nextNumberedFile(dir, prefix) {
  var max = 0;
  var re = new RegExp('^' + prefix + '(\\d+)\\.[A-Za-z0-9]+$', 'i');
  var files;
  try { files = fs.readdirSync(dir); } catch (e) { return 1; }
  files.forEach(function (name) {
    var m = re.exec(name);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  });
  return max + 1;
}

/* Per-folder promise chain acting as a mutex: two near-simultaneous
   uploads to the SAME folder (e.g. two browser tabs) are serialized so
   nextNumberedFile() can never be read by both before either has written,
   which is what would otherwise let one silently overwrite the other. */
var contentQueues = Object.create(null);
function withQueue(dir, fn) {
  var prev = contentQueues[dir] || Promise.resolve();
  var settledPrev = prev.then(function () {}, function () {});
  var result = settledPrev.then(fn);
  contentQueues[dir] = result.then(function () {}, function () {});
  return result;
}

/* Streams the request body straight to a temp file, then renames it into
   place — the "temporary file -> successful write -> rename" pattern:
   an interrupted upload, a crashed write, or an oversized file all leave
   the temp file behind (cleaned up) and NEVER touch/create the real
   filename. fs.rename is atomic on the same volume, including replacing
   an existing destination (used by logo/cover "Replace"). */
function streamUploadToFile(req, finalPath, opts) {
  opts = opts || {};
  var maxBytes = opts.maxBytes || (100 * 1024 * 1024);
  return new Promise(function (resolve, reject) {
    var dir = path.dirname(finalPath);
    var tmpPath = path.join(dir, '.upload-' + process.pid + '-' + Date.now() + '-' + Math.random().toString(36).slice(2) + '.tmp');
    var size = 0;
    var settled = false;
    var out;

    try {
      out = fs.createWriteStream(tmpPath);
    } catch (e) {
      reject(e);
      return;
    }

    function cleanupTmp() { fs.unlink(tmpPath, function () {}); }

    function fail(err) {
      if (settled) return;
      settled = true;
      try { req.unpipe(out); } catch (e) {}
      out.destroy();
      cleanupTmp();
      /* Drain (don't destroy) the socket: req and res share the same
         connection, so destroying req here would tear down the response
         too and the client would see a bare network error instead of the
         clean {"error":"file-too-large"} JSON this rejection is meant to
         produce. Resuming lets the rest of the oversized body flow to
         nowhere so the connection can still carry the error response. */
      try { req.resume(); } catch (e) {}
      reject(err);
    }

    req.on('data', function (chunk) {
      size += chunk.length;
      if (size > maxBytes) { fail(new Error('file-too-large')); }
    });
    req.on('error', fail);
    req.on('aborted', function () { fail(new Error('upload-aborted')); }); /* browser closed / connection dropped mid-upload */

    out.on('error', fail);
    out.on('finish', function () {
      if (settled) return;
      if (size === 0) { settled = true; cleanupTmp(); reject(new Error('empty-file')); return; }
      fs.rename(tmpPath, finalPath, function (err) {
        if (err) { settled = true; cleanupTmp(); reject(err); return; }
        settled = true;
        resolve(size);
      });
    });

    req.pipe(out);
  });
}

function readIfExists(file) {
  try { return fs.readFileSync(file, 'utf8'); } catch (e) { return null; }
}

function restoreFile(file, original) {
  if (original === null) return;
  try { fs.writeFileSync(file, original, 'utf8'); } catch (e) {}
}

/* ================================================================
   API — DECORATIONS  (the folder IS the source of truth)
   ================================================================ */
function listDecor(res, pool) {
  var dir = DECOR_POOLS[pool];
  if (!dir) { sendJSON(res, 400, { error: 'unknown-pool' }); return; }
  fs.readdir(dir, function (err, names) {
    if (err) { sendJSON(res, 200, { files: [] }); return; } /* missing folder = empty pool */
    var files = names.filter(function (n) { return IMAGE_RE.test(n); }).map(function (name) {
      var stat = null;
      try { stat = fs.statSync(path.join(dir, name)); } catch (e) {}
      return { name: name, size: stat ? stat.size : 0, mtime: stat ? stat.mtimeMs : 0 };
    });
    sendJSON(res, 200, { files: files });
  });
}

function uploadDecor(req, res, pool, name) {
  var dir = DECOR_POOLS[pool];
  if (!dir) { sendJSON(res, 400, { error: 'unknown-pool' }); return; }
  if (!name || !SAFE_NAME_RE.test(name) || !IMAGE_RE.test(name)) {
    sendJSON(res, 400, { error: 'bad-filename' });
    return;
  }
  readBody(req).then(function (buf) {
    if (!buf.length) { sendJSON(res, 400, { error: 'empty-file' }); return; }
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, name), buf);
    /* Keep the committed manifest in step so the public site and the
       offline read-only view both stay current without a manual step. */
    regenerateDecorManifest()
      .then(function () { sendJSON(res, 200, { ok: true, name: name }); })
      .catch(function () { sendJSON(res, 200, { ok: true, name: name, manifestWarning: true }); });
  }).catch(function () { sendJSON(res, 500, { error: 'write-failed' }); });
}

function deleteDecor(res, pool, name) {
  var dir = DECOR_POOLS[pool];
  if (!dir) { sendJSON(res, 400, { error: 'unknown-pool' }); return; }
  if (!name || !SAFE_NAME_RE.test(name)) { sendJSON(res, 400, { error: 'bad-filename' }); return; }
  fs.unlink(path.join(dir, name), function (err) {
    if (err) { sendJSON(res, 404, { error: 'not-found' }); return; }
    regenerateDecorManifest()
      .then(function () { sendJSON(res, 200, { ok: true }); })
      .catch(function () { sendJSON(res, 200, { ok: true, manifestWarning: true }); });
  });
}

/* ================================================================
   API — META.JSON  (Featured Moments / title, per season or vault)
   ================================================================ */
function metaPath(type, id) {
  var base = META_BASES[type];
  if (!base || !id || !SAFE_NAME_RE.test(id)) return null;
  return path.join(base, id, 'meta.json');
}

function readMeta(res, type, id) {
  var file = metaPath(type, id);
  if (!file) { sendJSON(res, 400, { error: 'bad-request' }); return; }
  fs.readFile(file, 'utf8', function (err, text) {
    if (err) { sendJSON(res, 200, { meta: null }); return; } /* absent = null, not an error */
    var meta;
    try { meta = JSON.parse(text); } catch (e) { meta = null; }
    sendJSON(res, 200, { meta: meta });
  });
}

function writeMeta(req, res, type, id) {
  var file = metaPath(type, id);
  if (!file) { sendJSON(res, 400, { error: 'bad-request' }); return; }
  readBody(req).then(function (buf) {
    var incoming;
    try { incoming = JSON.parse(buf.toString('utf8')); } catch (e) { sendJSON(res, 400, { error: 'bad-json' }); return; }

    /* Only persist the fields the generators actually read, and only when
       meaningful — mirrors the minimal meta.json files already on disk. */
    var out = {};
    if (typeof incoming.title === 'string' && incoming.title.trim()) out.title = incoming.title.trim();
    if (Array.isArray(incoming.featuredMoments)) out.featuredMoments = incoming.featuredMoments;

    var dir = path.dirname(file);
    if (!fs.existsSync(dir)) { sendJSON(res, 404, { error: 'no-such-target' }); return; }
    var content = JSON.stringify(out, null, 2) + '\n';
    try {
      fs.writeFileSync(file, content, 'utf8');
    } catch (e) { sendJSON(res, 500, { error: 'write-failed' }); return; }

    /* Verified write — read it straight back so we never report a save
       that did not actually land. */
    fs.readFile(file, 'utf8', function (err, readBack) {
      if (err || readBack !== content) { sendJSON(res, 500, { error: 'verify-failed' }); return; }
      sendJSON(res, 200, { ok: true, meta: out });
    });
  }).catch(function () { sendJSON(res, 500, { error: 'write-failed' }); });
}

/* ================================================================
   API — DIRECTORY LISTING  (which seasons/vaults exist on disk, so a
   just-created-but-not-yet-committed one still shows in the Studio)
   ================================================================ */
function listDirs(res, type) {
  var base = META_BASES[type];
  if (!base) { sendJSON(res, 400, { error: 'bad-request' }); return; }
  fs.readdir(base, { withFileTypes: true }, function (err, entries) {
    if (err) { sendJSON(res, 200, { dirs: [] }); return; }
    var dirs = entries.filter(function (e) { return e.isDirectory() && e.name !== 'covers'; })
      .map(function (e) { return e.name; });
    sendJSON(res, 200, { dirs: dirs });
  });
}

/* ================================================================
   API — CONTENT MEDIA  (photos/videos, season OR vault — the folder IS
   the source of truth, exactly like decorations. Two ways in:
     - listMedia does a LIVE fs.readdirSync every call, so Explorer
       additions/deletions/renames show up on the next Refresh with no
       generator run required to SEE them.
     - upload/delete also opportunistically resync manifest.json so
       Preview (which fetches manifest.json) reflects the change too
       without waiting for a full Publish.
   ================================================================ */
function scanMedia(dir) {
  var files;
  try { files = fs.readdirSync(dir); } catch (e) { files = []; }
  var photos = [], videos = [];
  files.forEach(function (f) {
    if (VIDEO_EXT_RE.test(f)) videos.push(f);
    else if (PHOTO_EXT_RE.test(f)) photos.push(f);
  });
  photos.sort(naturalCompare);
  videos.sort(naturalCompare);
  return { photos: photos, videos: videos };
}

function listMedia(res, type, id) {
  var dir = contentDir(type, id);
  if (!dir) { sendJSON(res, 400, { error: 'unknown-content' }); return; }
  /* Resync manifest.json to the real folder on every live view — a
     manually-added/removed file becomes visible here immediately, AND
     Preview (which reads manifest.json) is never stale after a Refresh. */
  regenerateGalleryManifests()
    .then(function () { var r = scanMedia(dir); sendJSON(res, 200, { photos: r.photos, videos: r.videos }); })
    .catch(function () { var r = scanMedia(dir); sendJSON(res, 200, { photos: r.photos, videos: r.videos, manifestWarning: true }); });
}

function uploadMedia(req, res, type, id, kind, name) {
  var dir = contentDir(type, id);
  if (!dir) { sendJSON(res, 400, { error: 'unknown-content' }); return; }
  if (kind !== 'photo' && kind !== 'video') { sendJSON(res, 400, { error: 'bad-kind' }); return; }

  var ext = path.extname(String(name || '')).toLowerCase();
  var extRe = kind === 'photo' ? PHOTO_EXT_RE : VIDEO_EXT_RE;
  if (!ext || !extRe.test(ext)) { sendJSON(res, 400, { error: 'unsupported-extension' }); return; }

  withQueue(dir, function () {
    var prefix = kind === 'photo' ? 'p' : 'v';
    var n = nextNumberedFile(dir, prefix);
    var finalName = prefix + n + ext;
    var finalPath = path.join(dir, finalName);
    var maxBytes = kind === 'video' ? (2 * 1024 * 1024 * 1024) : (100 * 1024 * 1024);
    return streamUploadToFile(req, finalPath, { maxBytes: maxBytes }).then(function () {
      return regenerateGalleryManifests().then(function () { return finalName; });
    });
  }).then(function (finalName) {
    sendJSON(res, 200, { ok: true, name: finalName });
  }).catch(function (err) {
    var msg = (err && err.message) || 'upload-failed';
    var status = (msg === 'empty-file' || msg === 'file-too-large') ? 400 : 500;
    sendJSON(res, status, { error: msg });
  });
}

function deleteMedia(res, type, id, name) {
  var dir = contentDir(type, id);
  if (!dir) { sendJSON(res, 400, { error: 'unknown-content' }); return; }
  if (!name || !SAFE_NAME_RE.test(name) || !(PHOTO_EXT_RE.test(name) || VIDEO_EXT_RE.test(name))) {
    sendJSON(res, 400, { error: 'bad-filename' });
    return;
  }
  fs.unlink(path.join(dir, name), function (err) {
    if (err) { sendJSON(res, 404, { error: 'not-found' }); return; }
    regenerateGalleryManifests()
      .then(function () { sendJSON(res, 200, { ok: true }); })
      .catch(function () { sendJSON(res, 200, { ok: true, manifestWarning: true }); });
  });
}

/* ================================================================
   API — LOGO / COVER  (single canonical file per season/vault —
   unlike photos/videos, replacing is the whole point, so overwrite is
   intentional here via fs.rename's atomic replace).
   ================================================================ */
function uploadImage(req, res, type, id, target, name) {
  var dir = contentDir(type, id);
  if (!dir) { sendJSON(res, 400, { error: 'unknown-content' }); return; }
  var t = imageTarget(type, id, target);
  if (!t) { sendJSON(res, 400, { error: 'bad-target' }); return; }

  var ext = path.extname(String(name || '')).toLowerCase();
  if (!ext || !t.extRe.test(ext)) { sendJSON(res, 400, { error: t.extRe === LOGO_COVER_EXT_RE ? 'jpeg-required' : 'png-required' }); return; }

  try { fs.mkdirSync(path.dirname(t.path), { recursive: true }); } catch (e) {}

  streamUploadToFile(req, t.path, { maxBytes: 25 * 1024 * 1024 })
    .then(function () { sendJSON(res, 200, { ok: true }); })
    .catch(function (err) {
      var msg = (err && err.message) || 'upload-failed';
      var status = (msg === 'empty-file' || msg === 'file-too-large') ? 400 : 500;
      sendJSON(res, status, { error: msg });
    });
}

function deleteImage(res, type, id, target) {
  var dir = contentDir(type, id);
  if (!dir) { sendJSON(res, 400, { error: 'unknown-content' }); return; }
  var t = imageTarget(type, id, target);
  if (!t) { sendJSON(res, 400, { error: 'bad-target' }); return; }
  fs.unlink(t.path, function (err) {
    if (err && err.code !== 'ENOENT') { sendJSON(res, 500, { error: 'delete-failed' }); return; }
    sendJSON(res, 200, { ok: true });
  });
}

/* ================================================================
   API — AUDIO  (global season pool + per-vault-category pools — the
   folder IS the source of truth, same live-scan + opportunistic
   manifest-resync pattern as media above).
   ================================================================ */
function listAudio(res, type, id) {
  var dir = audioDir(type, id);
  if (!dir) { sendJSON(res, 400, { error: 'unknown-content' }); return; }
  function respond(warn) {
    var files;
    try { files = fs.readdirSync(dir); } catch (e) { files = []; }
    var songs = files.filter(function (f) { return AUDIO_EXT_RE.test(f); }).sort(naturalCompare);
    var out = { songs: songs };
    if (warn) out.manifestWarning = true;
    sendJSON(res, 200, out);
  }
  runScript('scripts/generate-audio-manifest.js', []).then(function () { respond(false); }).catch(function () { respond(true); });
}

function uploadAudio(req, res, type, id, name) {
  var dir = audioDir(type, id);
  if (!dir) { sendJSON(res, 400, { error: 'unknown-content' }); return; }
  var ext = path.extname(String(name || '')).toLowerCase();
  if (!AUDIO_EXT_RE.test(ext)) { sendJSON(res, 400, { error: 'unsupported-extension' }); return; }

  withQueue(dir, function () {
    var n = nextNumberedFile(dir, 'song');
    var finalName = 'song' + n + ext;
    var finalPath = path.join(dir, finalName);
    return streamUploadToFile(req, finalPath, { maxBytes: 50 * 1024 * 1024 }).then(function () {
      return runScript('scripts/generate-audio-manifest.js', []).then(function () { return finalName; });
    });
  }).then(function (finalName) {
    sendJSON(res, 200, { ok: true, name: finalName });
  }).catch(function (err) {
    var msg = (err && err.message) || 'upload-failed';
    var status = (msg === 'empty-file' || msg === 'file-too-large') ? 400 : 500;
    sendJSON(res, status, { error: msg });
  });
}

function deleteAudio(res, type, id, name) {
  var dir = audioDir(type, id);
  if (!dir) { sendJSON(res, 400, { error: 'unknown-content' }); return; }
  if (!name || !SAFE_NAME_RE.test(name) || !AUDIO_EXT_RE.test(name)) { sendJSON(res, 400, { error: 'bad-filename' }); return; }
  fs.unlink(path.join(dir, name), function (err) {
    if (err) { sendJSON(res, 404, { error: 'not-found' }); return; }
    runScript('scripts/generate-audio-manifest.js', [])
      .then(function () { sendJSON(res, 200, { ok: true }); })
      .catch(function () { sendJSON(res, 200, { ok: true, manifestWarning: true }); });
  });
}

/* ================================================================
   API — DELETE SEASON / VAULT CATEGORY  (removes the folder, page, and
   any logo/cover/audio-folder from disk — permanent, no undo. This only
   removes it from the FILESYSTEM; it stays in the committed seasons.js/
   vault.js (stale registry) until the next Publish regenerates them,
   consistent with "filesystem is truth, registry is derived, Publish
   syncs them" everywhere else in this file. Never touches git.
   ================================================================ */
function deleteContent(res, type, id) {
  var dir = contentDir(type, id);
  if (!dir) { sendJSON(res, 400, { error: 'unknown-content' }); return; }

  try {
    fs.rmSync(dir, { recursive: true, force: true });

    if (type === 'season') {
      var sid = shortId(id);
      fs.rmSync(path.join(ROOT, 'seasons', id + '.html'), { force: true });
      fs.rmSync(path.join(PROFILES_DIR, 'logo_' + sid + '.jpg'), { force: true });
      fs.rmSync(path.join(CAROUSEL_DIR, sid + '.jpg'), { force: true });
    } else {
      fs.rmSync(path.join(ROOT, 'vault', id + '.html'), { force: true });
      fs.rmSync(path.join(PROFILES_DIR, id.replace(/-/g, '') + '.png'), { force: true });
      fs.rmSync(path.join(VAULT_COVERS_DIR, id + '.jpg'), { force: true });
      fs.rmSync(path.join(AUDIO_VAULT_DIR, id), { recursive: true, force: true });
    }

    sendJSON(res, 200, { ok: true });
  } catch (e) {
    sendJSON(res, 500, { error: 'delete-failed' });
  }
}

/* ================================================================
   API — PUBLISH  (the official "make the current filesystem state
   deployable" action — runs the FULL generator chain, the exact same
   scripts the pre-commit hook and `npm run generate` already run, on
   demand, WITHOUT touching git. seasons.js / vault.js / media-counts.js
   — the three files a broken run could make the whole homepage wrong —
   are backed up in memory first, so a validate.js failure restores them;
   the current state simply stays un-published until Publish is retried
   and passes. Per-folder manifests and the decor manifest are always
   safe to leave regenerated regardless of the outcome — they're inert
   until a registry references them.)
   ================================================================ */
var publishLock = false;

var PUBLISH_CHAIN = [
  { name: 'manifests', script: 'scripts/generate-gallery-manifests.js' },
  { name: 'counts', script: 'scripts/generate-media-counts.js' },
  { name: 'audio', script: 'scripts/generate-audio-manifest.js' },
  { name: 'registry', script: 'scripts/generate-seasons-registry.js' },
  { name: 'vaultRegistry', script: 'scripts/generate-vault-registry.js' },
  { name: 'decor', script: 'scripts/generate-decor-manifest.js' }
];

function publish(req, res) {
  if (publishLock) { sendJSON(res, 409, { error: 'publish-in-progress' }); return; }
  publishLock = true;

  var backups = {
    seasons: readIfExists(SEASONS_JS_FILE),
    vault: readIfExists(VAULT_JS_FILE),
    counts: readIfExists(MEDIA_COUNTS_FILE)
  };
  var steps = [];

  function restoreAll() {
    restoreFile(SEASONS_JS_FILE, backups.seasons);
    restoreFile(VAULT_JS_FILE, backups.vault);
    restoreFile(MEDIA_COUNTS_FILE, backups.counts);
  }

  function finish(status, body) {
    publishLock = false;
    sendJSON(res, status, body);
  }

  function runStep(i) {
    if (i >= PUBLISH_CHAIN.length) {
      return runScriptCapture('scripts/validate.js', []).then(function (rv) {
        if (rv.code !== 0) {
          restoreAll();
          steps.push({ name: 'validate', ok: false });
          finish(500, { ok: false, step: 'validate', errors: errorLines(rv.stdout + '\n' + rv.stderr), steps: steps });
          return;
        }
        steps.push({ name: 'validate', ok: true });
        finish(200, { ok: true, warnings: extractBulletLines(rv.stderr), steps: steps });
      });
    }
    var step = PUBLISH_CHAIN[i];
    return runScriptCapture(step.script, []).then(function (r) {
      steps.push({ name: step.name, ok: r.code === 0 });
      if (r.code !== 0) {
        restoreAll();
        finish(500, { ok: false, step: step.name, errors: errorLines(r.stderr || r.stdout), steps: steps });
        return;
      }
      return runStep(i + 1);
    });
  }

  runStep(0).catch(function (err) {
    finish(500, { ok: false, step: null, errors: [(err && err.message) || 'publish-failed'], steps: steps });
  });
}

/* ================================================================
   API — CREATE SEASON / VAULT  (delegates to the real scaffold scripts)
   ================================================================ */
function nextSeasonNumber() {
  var base = META_BASES.season;
  var max = 0;
  try {
    fs.readdirSync(base).forEach(function (name) {
      var m = /^season(\d+)$/i.exec(name);
      if (m) max = Math.max(max, parseInt(m[1], 10));
    });
  } catch (e) {}
  return max + 1;
}

function createSeason(req, res) {
  var n = nextSeasonNumber();
  runScript('scripts/new-season.js', [String(n)])
    .then(function () { sendJSON(res, 200, { ok: true, n: n, id: 'season' + n }); })
    .catch(function (err) { sendJSON(res, 500, { error: err.message || 'create-failed' }); });
}

function createVault(req, res) {
  readBody(req).then(function (buf) {
    var body;
    try { body = JSON.parse(buf.toString('utf8') || '{}'); } catch (e) { body = {}; }
    var title = (body.title || '').toString().trim();
    if (!title) { sendJSON(res, 400, { error: 'missing-title' }); return; }
    runScript('scripts/new-vault.js', [title])
      .then(function () { sendJSON(res, 200, { ok: true, title: title }); })
      .catch(function (err) { sendJSON(res, 500, { error: err.message || 'create-failed' }); });
  }).catch(function () { sendJSON(res, 500, { error: 'create-failed' }); });
}

/* ================================================================
   API ROUTER
   ================================================================ */
function handleApi(req, res, pathname, query) {
  if (pathname === '/__cs/ping') { sendJSON(res, 200, { ok: true, version: VERSION }); return true; }

  if (pathname === '/__cs/decor' && req.method === 'GET') { listDecor(res, query.pool); return true; }
  if (pathname === '/__cs/decor/upload' && req.method === 'POST') { uploadDecor(req, res, query.pool, query.name); return true; }
  if (pathname === '/__cs/decor/delete' && req.method === 'POST') { deleteDecor(res, query.pool, query.name); return true; }

  if (pathname === '/__cs/meta' && req.method === 'GET') { readMeta(res, query.type, query.id); return true; }
  if (pathname === '/__cs/meta' && req.method === 'POST') { writeMeta(req, res, query.type, query.id); return true; }

  if (pathname === '/__cs/dirs' && req.method === 'GET') { listDirs(res, query.type); return true; }

  if (pathname === '/__cs/season/create' && req.method === 'POST') { createSeason(req, res); return true; }
  if (pathname === '/__cs/vault/create' && req.method === 'POST') { createVault(req, res); return true; }

  if (pathname === '/__cs/media' && req.method === 'GET') { listMedia(res, query.type, query.id); return true; }
  if (pathname === '/__cs/media/upload' && req.method === 'POST') { uploadMedia(req, res, query.type, query.id, query.kind, query.name); return true; }
  if (pathname === '/__cs/media/delete' && req.method === 'POST') { deleteMedia(res, query.type, query.id, query.name); return true; }

  if (pathname === '/__cs/image/upload' && req.method === 'POST') { uploadImage(req, res, query.type, query.id, query.target, query.name); return true; }
  if (pathname === '/__cs/image/delete' && req.method === 'POST') { deleteImage(res, query.type, query.id, query.target); return true; }

  if (pathname === '/__cs/audio' && req.method === 'GET') { listAudio(res, query.type, query.id); return true; }
  if (pathname === '/__cs/audio/upload' && req.method === 'POST') { uploadAudio(req, res, query.type, query.id, query.name); return true; }
  if (pathname === '/__cs/audio/delete' && req.method === 'POST') { deleteAudio(res, query.type, query.id, query.name); return true; }

  if (pathname === '/__cs/content/delete' && req.method === 'POST') { deleteContent(res, query.type, query.id); return true; }

  if (pathname === '/__cs/publish' && req.method === 'POST') { publish(req, res); return true; }

  sendJSON(res, 404, { error: 'unknown-endpoint' });
  return true;
}

/* ================================================================
   STATIC FILE SERVING  (everything else)
   ================================================================ */
function serveStatic(req, res, pathname) {
  var rel = decodeURIComponent(pathname);
  /* The served root is the app's front door (Home), so launching lands on
     the SAME http origin the whole flow runs on — that's what lets Creator
     Studio auto-detect the server. index.html / home.html handle their own
     gating from here. */
  if (rel === '/' || rel === '') rel = '/home.html';

  /* Resolve inside ROOT and refuse anything that escapes it. */
  var filePath = path.join(ROOT, rel);
  if (filePath.indexOf(ROOT) !== 0) { res.writeHead(403); res.end('Forbidden'); return; }

  fs.stat(filePath, function (err, stat) {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    if (stat.isDirectory()) { filePath = path.join(filePath, 'index.html'); }
    fs.readFile(filePath, function (err2, data) {
      if (err2) { res.writeHead(404); res.end('Not found'); return; }
      var ext = path.extname(filePath).toLowerCase();
      /* 'no-cache', not 'no-store': this server sends no validators, so the
         browser still re-fetches every file (always fresh), but pages stay
         eligible for the back/forward cache. 'no-store' disqualifies a page
         from bfcache, which made browser Back reload Home as a brand-new
         document with no user activation -> Chrome rejected play() and the
         Home music needed a click. */
      var headers = {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
        'Accept-Ranges': 'bytes'
      };
      /* Byte-range support (like Vercel / any real static host). Without it
         the browser can't seek in media, so restoring a song's saved
         playback position silently fell back to 0 on this local server. */
      var m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
      if (m && (m[1] !== '' || m[2] !== '')) {
        var start = m[1] === '' ? Math.max(0, data.length - parseInt(m[2], 10)) : parseInt(m[1], 10);
        var end   = (m[1] === '' || m[2] === '') ? data.length - 1 : Math.min(parseInt(m[2], 10), data.length - 1);
        if (start > end || start >= data.length) {
          headers['Content-Range'] = 'bytes */' + data.length;
          res.writeHead(416, headers); res.end(); return;
        }
        headers['Content-Range']  = 'bytes ' + start + '-' + end + '/' + data.length;
        headers['Content-Length'] = end - start + 1;
        res.writeHead(206, headers);
        res.end(data.slice(start, end + 1));
        return;
      }
      headers['Content-Length'] = data.length;
      res.writeHead(200, headers);
      res.end(data);
    });
  });
}

/* ================================================================
   SERVER
   ================================================================ */
var server = http.createServer(function (req, res) {
  var parsed = url.parse(req.url, true);
  var pathname = parsed.pathname;

  if (pathname.indexOf('/__cs/') === 0) {
    try { handleApi(req, res, pathname, parsed.query); }
    catch (e) { sendJSON(res, 500, { error: 'server-error' }); }
    return;
  }
  serveStatic(req, res, pathname);
});

server.on('error', function (err) {
  if (err.code !== 'EADDRINUSE') {
    console.error('[creator-studio] ' + err.message);
    process.exit(1);
    return;
  }

  /* Something is already on this port — find out if it's an older
     Creator Studio server left running from before a recent code
     change, which is the single most common cause of "Refresh isn't
     detecting my changes" (the running process's route logic is stuck
     at whatever it was when it started; only the static files it
     serves are read fresh). */
  var req = http.get({ hostname: '127.0.0.1', port: PORT, path: '/__cs/ping', timeout: 1500 }, function (res) {
    var body = '';
    res.on('data', function (c) { body += c; });
    res.on('end', function () {
      var runningVersion = null;
      try { runningVersion = JSON.parse(body).version; } catch (e) {}
      console.error('\n[creator-studio] Port ' + PORT + ' is already in use by another Creator Studio server.');
      if (runningVersion && runningVersion !== VERSION) {
        console.error('[creator-studio] ⚠ That server is running an OLDER version:');
        console.error('                 running: ' + runningVersion);
        console.error('                 this one: ' + VERSION);
        console.error('[creator-studio] Close that window (Ctrl+C there, or end its node.exe process) and run this again — otherwise your latest changes will not take effect.\n');
      } else {
        console.error('[creator-studio] It looks up to date — just open:');
        console.error('                 http://localhost:' + PORT + '/creator-studio.html\n');
      }
      process.exit(1);
    });
  });
  req.on('timeout', function () { req.destroy(); });
  req.on('error', function () {
    console.error('\n[creator-studio] Port ' + PORT + ' is already in use, but it does not look like a Creator Studio server.');
    console.error('[creator-studio] Close whatever else is using port ' + PORT + ' and try again.\n');
    process.exit(1);
  });
});

server.listen(PORT, '127.0.0.1', function () {
  var link = 'http://localhost:' + PORT + '/creator-studio.html';
  console.log('');
  console.log('  🎬  AmourFlix Creator Studio is running');
  console.log('  ───────────────────────────────────────');
  console.log('  Open:  ' + link);
  console.log('  Stop:  Ctrl+C');
  console.log('');
});
