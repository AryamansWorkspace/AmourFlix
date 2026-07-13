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
var VERSION = 'Creator Studio Server v1.0';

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
    'Cache-Control': 'no-store',
    /* Only ever reachable from localhost, but explicit is kinder. */
    'Access-Control-Allow-Origin': '*'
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
      res.writeHead(200, {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Cache-Control': 'no-store'
      });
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
  if (err.code === 'EADDRINUSE') {
    console.error('\n[creator-studio] Port ' + PORT + ' is already in use.');
    console.error('[creator-studio] The studio may already be running — just open:');
    console.error('                 http://localhost:' + PORT + '/creator-studio.html\n');
  } else {
    console.error('[creator-studio] ' + err.message);
  }
  process.exit(1);
});

server.listen(PORT, function () {
  var link = 'http://localhost:' + PORT + '/creator-studio.html';
  console.log('');
  console.log('  🎬  AmourFlix Creator Studio is running');
  console.log('  ───────────────────────────────────────');
  console.log('  Open:  ' + link);
  console.log('  Stop:  Ctrl+C');
  console.log('');
});
