/* ================================================================
   AMOURFLIX SEASON BUILDER — season-builder.js

   Session-seeded tag distribution for manual gallery seasons.
   Uses the same sessionStorage seed as gallery-auto.js.

   Usage — call before gallery.js loads:

   window.AF_GALLERY = _afBuildSeason(
     moments,    // string[] — Featured Moment names (uppercase)
     media,      // [{layout, hero, supports}, ...]
     mediaBase   // e.g. '../assets/seasons/s1/'
   );
   ================================================================ */

(function () {
  'use strict';

  /* ---- PRNG: mulberry32 ---- */
  function rand32(seed) {
    return function () {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      var t = Math.imul(seed ^ seed >>> 15, seed | 1);
      t ^= t + Math.imul(t ^ t >>> 7, t | 61);
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  /* ---- Fisher-Yates shuffle ---- */
  function sh(arr, rand) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rand() * (i + 1));
      var tmp = a[i]; a[i] = a[j]; a[j] = tmp;
    }
    return a;
  }

  /* ---- Session seed — reads/writes same keys as gallery-auto.js ---- */
  function getSeed() {
    var cur = localStorage.getItem('user') || '';
    var sus = sessionStorage.getItem('af_session_user') || '';
    var s   = sessionStorage.getItem('af_session_seed');
    if (s && sus === cur) return parseInt(s, 10);
    s = (Math.random() * 2147483647) | 0;
    try {
      sessionStorage.setItem('af_session_seed', String(s));
      sessionStorage.setItem('af_session_user', cur);
    } catch (e) {}
    return s;
  }

  /* ---- Style pools by anchor ---- */
  var LEFT_STYLES  = ['A', 'C'];  /* bottom-left of block gutter */
  var RIGHT_STYLES = ['B', 'D'];  /* bottom-right of block gutter */

  /* Assign styles to ordered slots.
     - No two adjacent slots share the same style.
     - Text longer than 16 chars avoids Style A (prevents overflow). */
  function assignStyles(slots, rand) {
    var styles = [];
    var last = null;
    for (var i = 0; i < slots.length; i++) {
      var slot     = slots[i];
      var isLong   = slot.text && slot.text.length > 16;
      var leftPool = isLong ? ['C'] : LEFT_STYLES;
      var pool     = sh(slot.anchor === 'right' ? RIGHT_STYLES : leftPool, rand);
      var picked   = (pool.length > 1 && pool[0] === last) ? pool[1] : pool[0];
      styles.push(picked);
      last = picked;
    }
    return styles;
  }

  /* Distribute N moments across M blocks (max 2 per block).
     Returns a shuffled count array so double-tag blocks aren't always first. */
  function distributeCounts(numMoments, numBlocks, rand) {
    var counts = [];
    var rem = numMoments;
    for (var b = 0; b < numBlocks; b++) {
      var c = rem > 0 ? Math.min(2, Math.ceil(rem / (numBlocks - b))) : 0;
      counts.push(c);
      rem -= c;
    }
    return sh(counts, rand);
  }

  /* ================================================================
     PUBLIC API
     ================================================================ */
  window._afBuildSeason = function (moments, media, mediaBase) {
    var rand = rand32(getSeed());

    /* Shuffle Featured Moments each session */
    var moms = sh(moments, rand);
    var numM = moms.length;
    var numB = media.length;

    /* Compute shuffled tag count per block */
    var counts = distributeCounts(numM, numB, rand);

    /* Build ordered slot list: each slot knows its block, anchor, and text */
    var slots  = [];
    var momIdx = 0;
    for (var b = 0; b < numB; b++) {
      if (counts[b] >= 1) slots.push({ blockIdx: b, anchor: 'left',  text: moms[momIdx++] });
      if (counts[b] >= 2) slots.push({ blockIdx: b, anchor: 'right', text: moms[momIdx++] });
    }

    /* Assign styles (no adjacent duplicates, long-text safe) */
    var styles = assignStyles(slots, rand);

    /* Build final block configs */
    var blocks   = [];
    var slotPtr  = 0;
    for (var b = 0; b < numB; b++) {
      var src  = media[b];
      var tags = [];
      while (slotPtr < slots.length && slots[slotPtr].blockIdx === b) {
        /* Alternate level-a / level-b across sequential tags for gallery-wide stagger */
        tags.push({ text: slots[slotPtr].text, style: styles[slotPtr], level: slotPtr % 2 === 0 ? 'a' : 'b' });
        slotPtr++;
      }
      blocks.push({
        layout:   src.layout,
        hero:     src.hero,
        supports: src.supports || [],
        tags:     tags
      });
    }

    return { mediaBase: (mediaBase || '').replace(/\/?$/, '/'), blocks: blocks };
  };

})();
