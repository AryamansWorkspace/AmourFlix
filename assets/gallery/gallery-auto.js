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
     MAIN — load manifest, build config, trigger gallery init
     ================================================================ */
  var cfg = window.AF_AUTO_GALLERY;
  if (!cfg || !cfg.manifest) return;

  var seed = getSessionSeed();

  fetch(cfg.manifest)
    .then(function (r) {
      if (!r.ok) throw new Error('manifest HTTP ' + r.status);
      return r.json();
    })
    .then(function (manifest) {
      var split = splitManifest(manifest);
      console.log('[AmourFlix] manifest loaded — photos:', split.photos.length, 'videos:', split.videos.length);
      window.AF_GALLERY = buildConfig(
        (cfg.mediaBase || '').replace(/\/?$/, '/'),
        split.photos,
        split.videos,
        seed
      );
      console.log('[AmourFlix] gallery config built —', window.AF_GALLERY.blocks.length, 'blocks');
      if (typeof window.AF_GALLERY_INIT === 'function') {
        window.AF_GALLERY_INIT();
      } else {
        console.warn('[AmourFlix] AF_GALLERY_INIT not ready — gallery.js may not have loaded');
      }
    })
    .catch(function (err) {
      console.warn('[AmourFlix] manifest load failed (' + err.message + ') — using fallback media');
      window.AF_GALLERY = buildConfig(
        (cfg.mediaBase || '').replace(/\/?$/, '/'),
        cfg.fallbackPhotos || [],
        cfg.fallbackVideos || [],
        seed
      );
      console.log('[AmourFlix] fallback config built —', window.AF_GALLERY.blocks.length, 'blocks');
      if (typeof window.AF_GALLERY_INIT === 'function') {
        window.AF_GALLERY_INIT();
      }
    });

})();
