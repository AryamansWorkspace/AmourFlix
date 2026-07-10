/* ================================================================
   AMOURFLIX GALLERY AUTO-BUILDER — gallery-auto.js
   ================================================================

   Reads a manifest.json, applies session-based shuffle, and sets
   window.AF_GALLERY for gallery.js to render.

   Session rules:
   - New seed on browser/tab open  (sessionStorage is cleared)
   - New seed on profile switch    (stored user vs localStorage user)
   - Same seed across F5, navigation, page changes, season open/close

   Usage — define window.AF_AUTO_GALLERY before loading this script:

   window.AF_AUTO_GALLERY = {
     mediaBase: '../assets/seasons/pre/',
     manifest:  '../assets/seasons/pre/manifest.json'
   };
   ================================================================ */

(function () {
  'use strict';

  /* ================================================================
     SEEDED PRNG — mulberry32
     ================================================================ */
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, a | 1);
      t ^= t + Math.imul(t ^ t >>> 7, t | 61);
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function seededShuffle(arr, rand) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rand() * (i + 1));
      var tmp = a[i]; a[i] = a[j]; a[j] = tmp;
    }
    return a;
  }

  /* ================================================================
     SESSION SEED MANAGEMENT
     ================================================================ */
  function getSessionSeed() {
    var currentUser = localStorage.getItem('user') || '';
    var storedUser  = sessionStorage.getItem('af_session_user') || '';
    var storedSeed  = sessionStorage.getItem('af_session_seed');

    if (storedSeed && storedUser === currentUser) {
      return parseInt(storedSeed, 10);
    }

    var seed = (Math.random() * 2147483647) | 0;
    sessionStorage.setItem('af_session_seed', String(seed));
    sessionStorage.setItem('af_session_user', currentUser);
    return seed;
  }

  /* ================================================================
     GALLERY CONFIG BUILDER
     Layout cycle A(3) → B(3) → C(4) → repeat.
     ================================================================ */
  var LAYOUT_CYCLE = ['A', 'B', 'C'];
  var LAYOUT_SLOTS = { A: 3, B: 3, C: 4 };

  function buildConfig(base, photos, videos, seed) {
    var rand = mulberry32(seed);

    var photoItems = photos.map(function (s) { return { type: 'photo', src: s }; });
    var videoItems = videos.map(function (s) { return { type: 'video', src: s }; });
    var pool = seededShuffle(photoItems.concat(videoItems), rand);

    var blocks = [];
    var pos = 0, layIdx = 0;

    while (pos < pool.length) {
      var layout = LAYOUT_CYCLE[layIdx % LAYOUT_CYCLE.length];
      var needed = LAYOUT_SLOTS[layout];
      var avail  = pool.length - pos;

      if (avail < needed) {
        layout = 'A';
        needed = Math.min(avail, 3);
        if (needed < 1) break;
      }

      var chunk = pool.slice(pos, pos + needed);
      pos += needed; layIdx++;

      blocks.push({
        layout:   layout,
        hero:     chunk[0],
        supports: chunk.slice(1)
      });
    }

    return { mediaBase: base, blocks: blocks };
  }

  /* ================================================================
     MANIFEST NORMALIZATION
     generate-gallery-manifests.js writes a flat, naturally-sorted
     filename array. Split it into photos/videos by extension. The
     legacy { photos, videos } object shape is still accepted.
     ================================================================ */
  var PHOTO_RE = /\.(jpg|jpeg|png|webp)$/i;
  var VIDEO_RE = /\.(mp4|mov|webm)$/i;

  function splitManifest(manifest) {
    if (Array.isArray(manifest)) {
      var photos = [], videos = [];
      for (var i = 0; i < manifest.length; i++) {
        var f = manifest[i];
        if (VIDEO_RE.test(f)) videos.push(f);
        else if (PHOTO_RE.test(f)) photos.push(f);
      }
      return { photos: photos, videos: videos };
    }
    return { photos: manifest.photos || [], videos: manifest.videos || [] };
  }

  /* ================================================================
     SCRIPT-TAG FALLBACK — used only when fetch() fails, which happens
     when a season page is opened directly via file:// instead of served
     over http(s) (browsers block fetch()/XHR between local files
     entirely; see assets/audio/audio-manager.js's identical file://
     writeup). A <script src> tag is NOT subject to that restriction, so
     generate-gallery-manifests.js also writes a manifest.js sibling
     (window.__AF_MANIFEST__ = [...]) next to every manifest.json —
     this loads that sibling the same way seasons.js/vault.js/
     media-counts.js are already loaded via <script src> for the same
     reason.
     ================================================================ */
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

  /* ================================================================
     MAIN — load manifest, build config, trigger gallery init
     ================================================================ */
  var cfg = window.AF_AUTO_GALLERY;
  if (!cfg || !cfg.manifest) return;

  var seed = getSessionSeed();

  function renderWith(manifest, source) {
    var split = splitManifest(manifest);
    console.log('[AmourFlix] manifest loaded (' + source + ') — photos:', split.photos.length, 'videos:', split.videos.length);
    window.AF_GALLERY = buildConfig(
      (cfg.mediaBase || '').replace(/\/?$/, '/'),
      split.photos,
      split.videos,
      seed
    );
    window.AF_GALLERY.vault = !!cfg.vault;
    console.log('[AmourFlix] gallery config built —', window.AF_GALLERY.blocks.length, 'blocks');
    if (typeof window.AF_GALLERY_INIT === 'function') {
      window.AF_GALLERY_INIT();
    } else {
      console.warn('[AmourFlix] AF_GALLERY_INIT not ready — gallery.js may not have loaded');
    }
  }

  function renderFallback() {
    renderWith({ photos: cfg.fallbackPhotos || [], videos: cfg.fallbackVideos || [] }, 'empty fallback');
  }

  /* cache: 'no-store' — manifest.json changes every time media is added or
     removed; without this, browsers can serve a stale cached copy on a
     plain refresh (no Cache-Control header is sent by static file hosts
     like Vercel/python -m http.server by default), silently hiding newly
     added media until a hard refresh. */
  fetch(cfg.manifest, { cache: 'no-store' })
    .then(function (r) {
      if (!r.ok) throw new Error('manifest HTTP ' + r.status);
      return r.json();
    })
    .then(function (manifest) { renderWith(manifest, 'fetch'); })
    .catch(function (err) {
      console.warn('[AmourFlix] manifest fetch failed (' + err.message + ') — trying script-tag fallback (likely file://)');
      loadManifestViaScriptTag(cfg.manifest.replace(/\.json$/i, '.js'))
        .then(function (manifest) { renderWith(manifest, 'script-tag'); })
        .catch(function (err2) {
          console.warn('[AmourFlix] script-tag fallback also failed (' + err2.message + ') — using fallback media');
          renderFallback();
        });
    });

})();
