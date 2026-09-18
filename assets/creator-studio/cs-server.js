/* ================================================================
   CREATOR STUDIO — LOCAL SERVER CLIENT (CSServer)

   Replaces the old File System Access layer entirely. Creator Studio
   now behaves like a local editor (VS Code / Obsidian), not a browser
   asking for filesystem permissions: it talks to the tiny local Node
   server (scripts/creator-studio-server.js, started by start-studio.bat
   or `npm run studio`), which has real disk access.

   Every write — Save meta.json, upload/delete a decoration, create a
   season/vault — is a plain fetch() to that server. No permission
   prompts, no folder picker, no reconnect, no IndexedDB handles.

   When the server ISN'T running (e.g. the page was double-clicked, or
   opened over file://), isAvailable() is false and the whole Studio
   drops to a clean read-only view — panels read the committed manifests
   and disable Save/Upload with an honest "start the studio server"
   note. Nothing here ever pretends a write happened.
   ================================================================ */
window.CSServer = (function () {
  'use strict';

  var API = '/__cs';
  var _available = false; /* set once init() resolves; read synchronously by panels */

  /* The API lives at the same origin the page was served from, so a
     relative path only works when we're actually being served by the
     studio server (http://localhost:...). Under file:// there is no
     origin to hit — detected as simply unavailable. */
  function isHttp() {
    return location.protocol === 'http:' || location.protocol === 'https:';
  }

  function api(pathAndQuery, opts) {
    return fetch(API + pathAndQuery, opts);
  }

  var _version = null;

  /* One-time probe on load. Resolves to a boolean and caches it so every
     panel can ask isAvailable() synchronously afterwards. Also captures
     the running server's version string — surfaced in the status pill
     so a stale (not-restarted) server process is visible at a glance
     rather than silently ignoring recent code changes. */
  function init() {
    if (!isHttp()) { _available = false; return Promise.resolve(false); }
    return api('/ping', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) { _available = !!(data && data.ok); _version = (data && data.version) || null; return _available; })
      .catch(function () { _available = false; return false; });
  }

  function isAvailable() { return _available; }
  function getVersion() { return _version; }

  function jsonOrThrow(r) {
    if (!r.ok) return r.json().catch(function () { return {}; }).then(function (d) {
      throw new Error((d && d.error) || ('HTTP ' + r.status));
    });
    return r.json();
  }

  /* ---- META.JSON ---- */
  function readMeta(type, id) {
    return api('/meta?type=' + encodeURIComponent(type) + '&id=' + encodeURIComponent(id), { cache: 'no-store' })
      .then(jsonOrThrow)
      .then(function (d) { return d.meta; }); /* null when absent */
  }

  function writeMeta(type, id, obj) {
    return api('/meta?type=' + encodeURIComponent(type) + '&id=' + encodeURIComponent(id), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(obj)
    }).then(jsonOrThrow).then(function (d) { return d.meta; });
  }

  /* ---- DECORATIONS (pool = 'season' | 'vault') ---- */
  function listDecor(pool) {
    return api('/decor?pool=' + encodeURIComponent(pool), { cache: 'no-store' })
      .then(jsonOrThrow)
      .then(function (d) { return d.files || []; });
  }

  function uploadDecor(pool, file) {
    return api('/decor/upload?pool=' + encodeURIComponent(pool) + '&name=' + encodeURIComponent(file.name), {
      method: 'POST',
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
      body: file
    }).then(jsonOrThrow);
  }

  function deleteDecor(pool, name) {
    return api('/decor/delete?pool=' + encodeURIComponent(pool) + '&name=' + encodeURIComponent(name), {
      method: 'POST'
    }).then(jsonOrThrow);
  }

  /* ---- DIRECTORY LISTING (type = 'season' | 'vault') ---- */
  function listDirs(type) {
    return api('/dirs?type=' + encodeURIComponent(type), { cache: 'no-store' })
      .then(jsonOrThrow)
      .then(function (d) { return d.dirs || []; });
  }

  /* ---- CREATE ---- */
  function createSeason() {
    return api('/season/create', { method: 'POST' }).then(jsonOrThrow);
  }

  function createVault(title) {
    return api('/vault/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: title })
    }).then(jsonOrThrow);
  }

  /* ---- MEDIA (type = 'season' | 'vault', kind = 'photo' | 'video') ----
     listMedia does a LIVE filesystem scan on every call — never a cached
     value — so a file added/removed in Explorer shows up on the next
     call, no generator run required to SEE it. Upload/delete let the
     server assign the real pN/vN filename — the File's own .name is sent
     only so the server can read its extension; it is never trusted as
     the on-disk name. Same raw-binary-body pattern as uploadDecor. */
  function listMedia(type, id) {
    return api('/media?type=' + encodeURIComponent(type) + '&id=' + encodeURIComponent(id), { cache: 'no-store' }).then(jsonOrThrow);
  }

  function uploadMedia(type, id, kind, file) {
    return api('/media/upload?type=' + encodeURIComponent(type) + '&id=' + encodeURIComponent(id) + '&kind=' + encodeURIComponent(kind) + '&name=' + encodeURIComponent(file.name), {
      method: 'POST',
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
      body: file
    }).then(jsonOrThrow);
  }

  function deleteMedia(type, id, name) {
    return api('/media/delete?type=' + encodeURIComponent(type) + '&id=' + encodeURIComponent(id) + '&name=' + encodeURIComponent(name), { method: 'POST' }).then(jsonOrThrow);
  }

  /* ---- LOGO / COVER (type = 'season' | 'vault', target = 'logo' | 'cover') ---- */
  function uploadImage(type, id, target, file) {
    return api('/image/upload?type=' + encodeURIComponent(type) + '&id=' + encodeURIComponent(id) + '&target=' + encodeURIComponent(target) + '&name=' + encodeURIComponent(file.name), {
      method: 'POST',
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
      body: file
    }).then(jsonOrThrow);
  }

  function deleteImage(type, id, target) {
    return api('/image/delete?type=' + encodeURIComponent(type) + '&id=' + encodeURIComponent(id) + '&target=' + encodeURIComponent(target), { method: 'POST' }).then(jsonOrThrow);
  }

  /* ---- AUDIO (type = 'season' | 'vault'; id ignored for 'season' — one
     shared global pool) ---- */
  function listAudio(type, id) {
    return api('/audio?type=' + encodeURIComponent(type) + '&id=' + encodeURIComponent(id || ''), { cache: 'no-store' }).then(jsonOrThrow);
  }

  function uploadAudio(type, id, file) {
    return api('/audio/upload?type=' + encodeURIComponent(type) + '&id=' + encodeURIComponent(id || '') + '&name=' + encodeURIComponent(file.name), {
      method: 'POST',
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
      body: file
    }).then(jsonOrThrow);
  }

  function deleteAudio(type, id, name) {
    return api('/audio/delete?type=' + encodeURIComponent(type) + '&id=' + encodeURIComponent(id || '') + '&name=' + encodeURIComponent(name), { method: 'POST' }).then(jsonOrThrow);
  }

  /* ---- DELETE SEASON / VAULT CATEGORY — permanent, no undo. ---- */
  function deleteContent(type, id) {
    return api('/content/delete?type=' + encodeURIComponent(type) + '&id=' + encodeURIComponent(id), { method: 'POST' }).then(jsonOrThrow);
  }

  /* ---- PUBLISH — one global action, no id: regenerates every derived
     file (manifests, counts, audio, both registries, decor) then
     validates the whole project. Never touches git. ---- */
  function publish() {
    return api('/publish', { method: 'POST' }).then(jsonOrThrow);
  }

  return {
    init: init,
    isAvailable: isAvailable,
    getVersion: getVersion,
    readMeta: readMeta,
    writeMeta: writeMeta,
    listDecor: listDecor,
    uploadDecor: uploadDecor,
    deleteDecor: deleteDecor,
    listDirs: listDirs,
    createSeason: createSeason,
    createVault: createVault,
    listMedia: listMedia,
    uploadMedia: uploadMedia,
    deleteMedia: deleteMedia,
    uploadImage: uploadImage,
    deleteImage: deleteImage,
    listAudio: listAudio,
    uploadAudio: uploadAudio,
    deleteAudio: deleteAudio,
    deleteContent: deleteContent,
    publish: publish
  };
})();
