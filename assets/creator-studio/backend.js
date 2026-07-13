/* ================================================================
   CREATOR STUDIO — BACKEND DATA LAYER (CSBackend)

   Every panel talks to the automation ONLY through this module —
   never directly via fetch()/localStorage elsewhere. That's the
   whole point: a browser tab cannot create folders, write files, or
   run node/git, so this module is split into two honest halves:

     READS  — real. Fetches the exact same generated JSON files
              (manifest.json, seasons.js, vault.js, decor-manifest.json,
              media-counts.js) the public site already serves.
     WRITES — prepared, not executed. "Create season" etc. cannot
              touch disk from a browser, so these return the exact
              CLI command (scripts/new-season.js etc.) and/or file
              content to download — never a fake success.

   If AmourFlix is ever wrapped in Electron/Tauri, only the write
   functions in this file need to change (swap the returned
   command/content descriptors for real child_process/IPC calls) —
   every panel that calls CSBackend.* stays untouched.
   ================================================================ */
window.CSBackend = (function () {
  'use strict';

  var PHOTO_RE = /\.(jpg|jpeg|png|webp)$/i;
  var VIDEO_RE = /\.(mp4|mov|webm)$/i;

  /* ================================================================
     LOW-LEVEL FETCH — cache:'no-store' throughout (see gallery-auto.js
     for why: static hosts don't send Cache-Control, so a plain fetch
     can silently serve a stale manifest).
     ================================================================ */
  function fetchJSON(url) {
    return fetch(url, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }

  /* True when this page was opened via file:// (double-click / drag into
     a browser) instead of served over http(s). fetch()/XHR to local JSON
     files is blocked entirely in that mode — same restriction documented
     in assets/audio/audio-manager.js and assets/gallery/gallery-auto.js. */
  function isFileProtocol() {
    return location.protocol === 'file:';
  }

  /* Script-tag fallback — identical technique to gallery-auto.js's
     loadManifestViaScriptTag. Every gallery manifest.json has a
     manifest.js sibling (window.__AF_MANIFEST__ = [...]) written by
     scripts/generate-gallery-manifests.js specifically so pages still
     work under file://. Reusing it here means Creator Studio shows REAL
     season/vault media data even in Local Preview Mode — no server
     needed for the common case. */
  function loadManifestViaScriptTag(jsUrl) {
    return new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = jsUrl;
      script.onload = function () {
        script.parentNode.removeChild(script);
        if (window.__AF_MANIFEST__ === undefined) {
          reject(new Error('manifest.js loaded but did not set __AF_MANIFEST__'));
          return;
        }
        var manifest = window.__AF_MANIFEST__;
        delete window.__AF_MANIFEST__;
        resolve(manifest);
      };
      script.onerror = function () {
        script.parentNode.removeChild(script);
        reject(new Error('manifest.js failed to load'));
      };
      document.head.appendChild(script);
    });
  }

  /* fetch() first (works over http/https, always fresh); if that fails
     (typically file://) fall back to the manifest.js sibling so real
     data still loads. Only used for gallery manifests — those are the
     only ones with a generated .js sibling. */
  function fetchGalleryManifest(jsonUrl) {
    return fetchJSON(jsonUrl).catch(function () {
      return loadManifestViaScriptTag(jsonUrl.replace(/\.json$/i, '.js'));
    });
  }

  function splitMedia(manifest) {
    var photos = [], videos = [];
    (manifest || []).forEach(function (f) {
      if (VIDEO_RE.test(f)) videos.push(f);
      else if (PHOTO_RE.test(f)) photos.push(f);
    });
    return { photos: photos, videos: videos };
  }

  /* ================================================================
     REAL READS — registries already loaded globally by creator-studio.html
     via the same <script src="assets/data/*.js"> tags home.html/vault.html
     use; manifests/decor fetched fresh per call.
     ================================================================ */
  function getSeasons()      { return (window.AF_SEASONS || []).slice(); }
  function getVaults()       { return (window.AF_VAULT || []).slice(); }
  function getMediaCounts()  { return window.AF_MEDIA || { scenes: 0, cinematics: 0 }; }

  /* Decor manifests have a manifest.js sibling (window.__AF_DECOR__ = [...])
     written by generate-decor-manifest.js — same file://-safe pattern as the
     gallery manifests, so the Decorations read-only view still shows the
     committed catalog even when the page is double-clicked (file://). */
  function loadDecorViaScriptTag(jsUrl) {
    return new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = jsUrl;
      script.onload = function () {
        script.parentNode.removeChild(script);
        if (window.__AF_DECOR__ === undefined) { reject(new Error('decor.js loaded but did not set __AF_DECOR__')); return; }
        var catalog = window.__AF_DECOR__;
        delete window.__AF_DECOR__;
        resolve(catalog);
      };
      script.onerror = function () { script.parentNode.removeChild(script); reject(new Error('decor.js failed to load')); };
      document.head.appendChild(script);
    });
  }

  function fetchDecorManifest(jsonUrl) {
    return fetchJSON(jsonUrl).catch(function () {
      return loadDecorViaScriptTag(jsonUrl.replace(/\.json$/i, '.js'));
    });
  }

  function getSeasonManifest(id)      { return fetchGalleryManifest('assets/seasons/' + id + '/manifest.json'); }
  function getVaultManifest(id)       { return fetchGalleryManifest('assets/vault/' + id + '/manifest.json'); }
  function getVaultAudioManifest(id)  { return fetchJSON('assets/audio/vault/' + id + '/manifest.json'); }
  function getSeasonAudioManifest()   { return fetchJSON('assets/audio/seasons/manifest.json'); }
  function getDecorManifest()         { return fetchDecorManifest('assets/gallery/decor-manifest.json'); }
  function getDecorVaultManifest()    { return fetchDecorManifest('assets/gallery/decor-vault-manifest.json'); }

  /* ================================================================
     NUMBERING / SLUGS — mirror scripts/new-season.js and
     scripts/new-vault.js exactly, so the preview shown here always
     matches what the real script would produce.
     ================================================================ */
  function nextSeasonInfo() {
    var max = 0;
    getSeasons().forEach(function (s) {
      var m = /^season(\d+)$/i.exec(s.id);
      if (m) max = Math.max(max, parseInt(m[1], 10));
    });
    var n = max + 1;
    return { n: n, id: 'season' + n, shortId: 's' + n, defaultTitle: 'SEASON ' + n };
  }

  function slugify(title) {
    return String(title || '')
      .normalize('NFD').replace(new RegExp('[\\u0300-\\u036f]', 'g'), '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  function defaultVaultTitle(id) {
    return String(id || '').split('-').filter(Boolean).map(function (w) {
      return w.charAt(0).toUpperCase() + w.slice(1);
    }).join(' ');
  }

  /* ================================================================
     WRITE PREPARERS — never touch disk. Return exactly what a real
     backend (CLI today, Electron/Tauri IPC tomorrow) would need to
     execute the operation for real.
     ================================================================ */
  function prepareCreateSeason() {
    var info = nextSeasonInfo();
    return {
      n: info.n,
      id: info.id,
      shortId: info.shortId,
      defaultTitle: info.defaultTitle,
      command: 'node scripts/new-season.js ' + info.n,
      metaTargetPath: 'assets/seasons/' + info.id + '/meta.json',
      posterTargetPath: 'assets/carousel/' + info.shortId + '.jpg'
    };
  }

  function prepareCreateVault(title) {
    var id = slugify(title);
    var trimmed = String(title || '').trim();
    return {
      id: id,
      valid: !!id,
      title: trimmed,
      idNoHyphens: id.replace(/-/g, ''),
      command: id ? 'node scripts/new-vault.js "' + trimmed + '"' : null,
      metaTargetPath: id ? 'assets/vault/' + id + '/meta.json' : null,
      coverTargetPath: id ? 'assets/vault/covers/' + id + '.jpg' : null
    };
  }

  /* Serializes a meta.json object exactly as generate-seasons-registry.js /
     generate-vault-registry.js expect to read it back. */
  function prepareMetaFile(obj) {
    return JSON.stringify(obj, null, 2) + '\n';
  }

  /* ================================================================
     AUTOMATION HEALTH — the client-verifiable subset of
     scripts/validate.js. Folder/HTML pairing and unsupported-file
     checks need real directory listing, impossible from a browser —
     those still require `node scripts/validate.js` in a terminal.
     What IS verifiable here: every registry entry's manifest is
     actually reachable, and recomputed media counts match the
     generated media-counts.js (a drift detector).
     ================================================================ */
  function runHealthCheck() {
    var seasons = getSeasons();
    var vaults  = getVaults();

    function checkManifest(kind, id, fetcher) {
      return fetcher(id)
        .then(function (manifest) {
          var split = splitMedia(manifest);
          return { kind: kind, id: id, ok: true, photos: split.photos.length, videos: split.videos.length };
        })
        .catch(function (e) {
          return { kind: kind, id: id, ok: false, error: e.message };
        });
    }

    var seasonChecks = seasons.map(function (s) { return checkManifest('season', s.id, getSeasonManifest); });
    var vaultChecks  = vaults.map(function (v) { return checkManifest('vault', v.id, getVaultManifest); });
    var decorCheck   = getDecorManifest()
      .then(function (d) { return { kind: 'decor', id: 'decor-manifest', ok: true, count: d.length }; })
      .catch(function (e) { return { kind: 'decor', id: 'decor-manifest', ok: false, error: e.message }; });

    return Promise.all(seasonChecks.concat(vaultChecks).concat([decorCheck])).then(function (results) {
      var seasonResults = results.filter(function (r) { return r.kind === 'season'; });
      var vaultResults  = results.filter(function (r) { return r.kind === 'vault'; });
      var decorResult   = results.filter(function (r) { return r.kind === 'decor'; })[0];

      var recomputedScenes = seasonResults.reduce(function (sum, r) { return sum + (r.ok ? r.photos : 0); }, 0);
      var recomputedCinematics = seasonResults.reduce(function (sum, r) { return sum + (r.ok ? r.videos : 0); }, 0);
      var liveCounts = getMediaCounts();
      var countsMatch = liveCounts.scenes === recomputedScenes && liveCounts.cinematics === recomputedCinematics;

      return {
        seasonManifests: seasonResults,
        vaultManifests: vaultResults,
        decorManifest: decorResult,
        registrySeasonCount: seasons.length,
        registryVaultCount: vaults.length,
        mediaCounts: { live: liveCounts, recomputed: { scenes: recomputedScenes, cinematics: recomputedCinematics }, match: countsMatch },
        allReachable: results.every(function (r) { return r.ok; })
      };
    });
  }

  function getAutomationVersion() { return 'Automation v1.0'; }

  return {
    fetchJSON: fetchJSON,
    isFileProtocol: isFileProtocol,
    splitMedia: splitMedia,
    getSeasons: getSeasons,
    getVaults: getVaults,
    getMediaCounts: getMediaCounts,
    getSeasonManifest: getSeasonManifest,
    getVaultManifest: getVaultManifest,
    getVaultAudioManifest: getVaultAudioManifest,
    getSeasonAudioManifest: getSeasonAudioManifest,
    getDecorManifest: getDecorManifest,
    getDecorVaultManifest: getDecorVaultManifest,
    getAutomationVersion: getAutomationVersion,
    nextSeasonInfo: nextSeasonInfo,
    slugify: slugify,
    defaultVaultTitle: defaultVaultTitle,
    prepareCreateSeason: prepareCreateSeason,
    prepareCreateVault: prepareCreateVault,
    prepareMetaFile: prepareMetaFile,
    runHealthCheck: runHealthCheck
  };
})();
