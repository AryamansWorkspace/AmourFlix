/* ================================================================
   AMOURFLIX GALLERY AUTO-BUILDER — gallery-auto.js
   ================================================================

   Reads a manifest.json, applies session-based shuffle, and sets
   window.AF_GALLERY for gallery.js to render.

   Session rules:
   - New seed on browser/tab open  (sessionStorage is cleared)
   - New seed on profile switch    (stored user vs localStorage user)
   - Same seed across F5, navigation, page changes, season open/close

   Tag rules:
   - Each Featured Moment appears exactly once per session
   - Styles are assigned per-session (shuffled, no adjacent duplicates)
   - Style field in AF_AUTO_GALLERY.tags is ignored — styles are generated

   Usage — define window.AF_AUTO_GALLERY before loading this script:

   window.AF_AUTO_GALLERY = {
     mediaBase: '../assets/seasons/pre/',
     manifest:  '../assets/seasons/pre/manifest.json',
     tags: [
       { text: "FABA'S"       },
       { text: 'TUXEDO NIGHT' },
       { text: 'SYMBIOSIS'    },
       { text: 'THREE BEANS'  },
       { text: 'FAREWELL'     },
       { text: 'FILTR16'      }
     ]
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
     TAG DISTRIBUTION
     Each Featured Moment appears exactly once.
     Styles are generated per-session (no adjacent duplicates).
     ================================================================ */

  var LEFT_STYLES  = ['A', 'C'];
  var RIGHT_STYLES = ['B', 'D'];

  /* Distribute N moments across M blocks, max 2 per block.
     Returns a shuffled count array so double-tag blocks aren't front-loaded. */
  function distributeCounts(numMoments, numBlocks, rand) {
    var counts = [];
    var rem = numMoments;
    for (var b = 0; b < numBlocks; b++) {
      var c = rem > 0 ? Math.min(2, Math.ceil(rem / (numBlocks - b))) : 0;
      counts.push(c);
      rem -= c;
    }
    return seededShuffle(counts, rand);
  }

  /* Assign a style to each slot (no adjacent duplicates).
     Long texts (> 16 chars) skip Style A to avoid overflow. */
  function assignStyles(slots, rand) {
    var styles = [];
    var last = null;
    for (var i = 0; i < slots.length; i++) {
      var slot     = slots[i];
      var isLong   = slot.text && slot.text.length > 16;
      var leftPool = isLong ? ['C'] : LEFT_STYLES;
      var pool     = seededShuffle(slot.anchor === 'right' ? RIGHT_STYLES : leftPool, rand);
      var picked   = (pool.length > 1 && pool[0] === last) ? pool[1] : pool[0];
      styles.push(picked);
      last = picked;
    }
    return styles;
  }

  /* Attach distributed tags to an already-built blocks array in place. */
  function distributeTags(tagTexts, blocks, rand) {
    var numM = tagTexts.length;
    var numB = blocks.length;
    if (!numM || !numB) return;

    var counts  = distributeCounts(numM, numB, rand);

    /* Build ordered slot list with block index, anchor, and text */
    var slots  = [];
    var momIdx = 0;
    for (var b = 0; b < numB; b++) {
      if (counts[b] >= 1) slots.push({ blockIdx: b, anchor: 'left',  text: tagTexts[momIdx++] });
      if (counts[b] >= 2) slots.push({ blockIdx: b, anchor: 'right', text: tagTexts[momIdx++] });
    }

    var styles   = assignStyles(slots, rand);
    var slotPtr  = 0;

    for (var b = 0; b < numB; b++) {
      blocks[b].tags = [];
      while (slotPtr < slots.length && slots[slotPtr].blockIdx === b) {
        blocks[b].tags.push({
          text:  slots[slotPtr].text,
          style: styles[slotPtr],
          level: slotPtr % 2 === 0 ? 'a' : 'b'  /* alternate for gallery-wide stagger */
        });
        slotPtr++;
      }
    }
  }

  /* ================================================================
     GALLERY CONFIG BUILDER
     Two-pass: build media blocks first, then distribute tags.
     Layout cycle A(3) → B(3) → C(4) → repeat.
     ================================================================ */
  var LAYOUT_CYCLE = ['A', 'B', 'C'];
  var LAYOUT_SLOTS = { A: 3, B: 3, C: 4 };

  function buildConfig(base, photos, videos, tagObjs, seed) {
    var rand = mulberry32(seed);

    var photoItems = photos.map(function (s) { return { type: 'photo', src: s }; });
    var videoItems = videos.map(function (s) { return { type: 'video', src: s }; });
    var pool = seededShuffle(photoItems.concat(videoItems), rand);

    /* Pass 1 — build blocks without tags */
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
        supports: chunk.slice(1),
        tags:     []
      });
    }

    /* Pass 2 — distribute Featured Moments, each exactly once */
    var tagTexts = seededShuffle(
      tagObjs.map(function (t) { return t.text || t; }),
      rand
    );
    distributeTags(tagTexts, blocks, rand);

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
        cfg.tags || [],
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
        cfg.tags || [],
        seed
      );
      console.log('[AmourFlix] fallback config built —', window.AF_GALLERY.blocks.length, 'blocks');
      if (typeof window.AF_GALLERY_INIT === 'function') {
        window.AF_GALLERY_INIT();
      }
    });

})();
