/* ================================================================
   AMOURFLIX PRELOADER — preloader.js
   ================================================================

   PURPOSE
   Make the app FEEL instant by quietly warming the browser cache
   during idle time, BEFORE the user reaches each screen. This module
   changes nothing visual — it only downloads assets ahead of time so
   that when a page/season is actually opened, its media is already
   sitting in cache.

   HARD RULES (by design)
     • Never blocks rendering — every request is scheduled via
       requestIdleCallback (setTimeout fallback).
     • Never fires a burst — a queue caps concurrent downloads at
       MAX_CONCURRENT (2–3), so bandwidth stays smooth.
     • Never requests the same URL twice — a `seen` set + the browser's
       own HTTP/image cache guarantee single fetches.
     • Best-effort only — any failure (file://, missing manifest, etc.)
       is swallowed; the app works exactly as before with or without it.

   PATHS
   All three caller pages (index.html, intro.html, home.html) live at
   the site root, so every path here is root-relative ("assets/…",
   "home.html", "seasons/pre.html"). A season page opened later uses
   "../assets/…", which resolves to the SAME absolute URL — so warming
   from home produces a cache hit on the season page.

   PUBLIC API (window.AFPreload)
     warmHome()               — first-experience Home assets (index/intro)
     warmSeasons(curIndex)    — priority-ordered season media (home)
     prioritizeSeason(curIdx) — keep prev/current/next warm on nav (home)
   ================================================================ */
(function () {
  'use strict';

  if (window.AFPreload) return; /* already installed on this page */

  /* ---- tuning ---- */
  var MAX_CONCURRENT = 3;   /* never exceed 2–3 simultaneous downloads   */
  var VIDEO_TIMEOUT  = 12000; /* free a slot if a video won't buffer      */

  /* ---- state ---- */
  var queue     = [];              /* [{ url, kind, season }]             */
  var active    = 0;               /* in-flight downloads                 */
  var seen      = Object.create(null); /* url -> 1 (enqueued or loaded)   */
  var manifests = Object.create(null); /* seasonId -> file list (cached)  */
  var warmed    = Object.create(null); /* seasonId -> { photos, videos }  */

  /* ---- idle scheduling (requestIdleCallback w/ setTimeout fallback) -- */
  var idle = window.requestIdleCallback
    ? function (cb) { window.requestIdleCallback(cb, { timeout: 2000 }); }
    : function (cb) { setTimeout(cb, 200); };

  function schedule() { idle(pump); }

  function pump() {
    while (active < MAX_CONCURRENT && queue.length) {
      var item = queue.shift();
      active++;
      load(item, done);
    }
  }

  function done() {
    active--;
    if (queue.length) schedule();
  }

  /* ---- enqueue (deduped) ---- */
  function enqueue(url, kind, opts) {
    if (!url || seen[url]) return;
    seen[url] = 1;
    var item = { url: url, kind: kind, season: (opts && opts.season) || null };
    if (opts && opts.front) queue.unshift(item);
    else queue.push(item);
    schedule();
  }

  /* ================================================================
     LOADERS — one per asset kind. Each MUST call cb() exactly once so
     the queue slot is released, regardless of success/failure.
     ================================================================ */
  function load(item, cb) {
    try {
      if (item.kind === 'image')      loadImage(item.url, cb);
      else if (item.kind === 'video') loadVideo(item.url, cb);
      else                            loadFetch(item.url, cb); /* doc/script/style */
    } catch (e) { cb(); }
  }

  /* Image — new Image() mirrors the exact request an <img> makes and
     works even over file://, so the gallery's <img src> hits cache. */
  function loadImage(url, cb) {
    var img = new Image();
    var fired = false;
    function fin() { if (fired) return; fired = true; cb(); }
    img.onload = fin;
    img.onerror = fin;
    img.src = url;
    if (img.complete) fin(); /* already cached */
  }

  /* Video — detached <video preload="auto">. Frees the queue slot as
     soon as the first frame buffers (loadeddata), then stops the
     element so it can't run away with bandwidth. Warms the media
     connection + initial buffer without a burst. */
  function loadVideo(url, cb) {
    var v = document.createElement('video');
    v.preload = 'auto';
    v.muted = true;
    v.playsInline = true;
    var fired = false;
    var timer = setTimeout(fin, VIDEO_TIMEOUT);
    function fin() {
      if (fired) return;
      fired = true;
      clearTimeout(timer);
      v.removeEventListener('loadeddata', fin);
      v.removeEventListener('canplaythrough', fin);
      v.removeEventListener('error', fin);
      try { v.removeAttribute('src'); v.load(); } catch (e) {}
      cb();
    }
    v.addEventListener('loadeddata', fin);
    v.addEventListener('canplaythrough', fin);
    v.addEventListener('error', fin);
    v.src = url;
    try { v.load(); } catch (e) { fin(); }
  }

  /* Documents / scripts / styles — fetch into the HTTP cache so the
     next real navigation / <script> / <link> serves from cache. Fails
     silently under file:// (fetch is blocked there) — images still warm. */
  function loadFetch(url, cb) {
    if (!window.fetch) { cb(); return; }
    fetch(url, { cache: 'default' })
      .then(function (r) { return r.blob(); })
      .then(function () { cb(); }, function () { cb(); });
  }

  /* ================================================================
     SEASON HELPERS
     ================================================================ */
  var PHOTO_RE = /\.(jpe?g|png|webp)$/i;
  var VIDEO_RE = /\.(mp4|mov|webm)$/i;

  function getManifest(id, cb) {
    if (manifests[id]) { cb(manifests[id]); return; }
    if (!window.fetch) { cb(null); return; }
    var base = 'assets/seasons/' + id + '/';
    /* no-store mirrors the gallery's own manifest fetch (media list can
       change); the media files themselves are what we cache, not this. */
    fetch(base + 'manifest.json', { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
      .then(function (list) {
        if (Array.isArray(list)) { manifests[id] = list; cb(list); }
        else cb(null);
      })
      .catch(function () { cb(null); }); /* file:// / missing — skip quietly */
  }

  /* Warm one season's media. Photos always; videos only when asked
     (the current + adjacent seasons — the ones about to be opened). */
  function warmSeasonMedia(season, includeVideos, opts, cb) {
    opts = opts || {};
    var id = season.id;
    var state = warmed[id] || (warmed[id] = { photos: false, videos: false });

    /* Prefetch the season page document itself (tiny, snappy nav). */
    enqueue(season.url, 'doc', { season: id, front: opts.front });

    var needPhotos = !state.photos;
    var needVideos = includeVideos && !state.videos;
    if (!needPhotos && !needVideos) { if (cb) cb(); return; }

    getManifest(id, function (list) {
      if (list) {
        var base = 'assets/seasons/' + id + '/';
        for (var i = 0; i < list.length; i++) {
          var f = list[i];
          if (VIDEO_RE.test(f)) {
            if (needVideos) enqueue(base + f, 'video', { season: id, front: opts.front });
          } else if (PHOTO_RE.test(f)) {
            if (needPhotos) enqueue(base + f, 'image', { season: id, front: opts.front });
          }
        }
        if (needPhotos) state.photos = true;
        if (needVideos) state.videos = true;
      }
      if (cb) cb();
    });
  }

  /* Shared gallery engine — needed by every season page; warm once. */
  function warmGalleryEngine() {
    enqueue('assets/gallery/gallery.css', 'style');
    enqueue('assets/gallery/gallery.js', 'script');
    enqueue('assets/gallery/gallery-auto.js', 'script');
    enqueue('assets/gallery/gallery-decor.js', 'script');
  }

  /* Visit order: current → previous → next → remaining (one by one). */
  function seasonOrder(cur) {
    var n = window.AF_SEASONS ? AF_SEASONS.length : 0;
    var order = [], used = Object.create(null);
    function add(i) { if (i >= 0 && i < n && !used[i]) { used[i] = 1; order.push(i); } }
    add(cur); add(cur - 1); add(cur + 1);
    for (var i = 0; i < n; i++) add(i);
    return order;
  }

  /* ================================================================
     PUBLIC API
     ================================================================ */
  window.AFPreload = {

    /* Preload ONLY the first-experience Home assets. Safe to call from
       index.html (password screen) and intro.html — reruns are cheap
       (everything is deduped / already cached). Does NOT touch seasons. */
    warmHome: function () {
      /* Home document + code */
      enqueue('home.html', 'doc');
      enqueue('style.css', 'style');
      enqueue('assets/audio/audio-manager.js', 'script');
      enqueue('assets/data/seasons.js', 'script');
      enqueue('assets/data/media-counts.js', 'script');
      enqueue('assets/sidebar/sidebar.js', 'script');

      /* Home visuals: logo + both profile images (which profile is
         "current" isn't known until it's picked, and there are only
         two — tiny). */
      enqueue('assets/profiles/logo.jpg', 'image');
      enqueue('assets/profiles/Aryaman_pfp.jpg', 'image');
      enqueue('assets/profiles/Arshiya_pfp.jpg', 'image');

      /* First visible carousel assets — all season posters (small) +
         the poster fallback. */
      if (window.AF_SEASONS) {
        for (var i = 0; i < AF_SEASONS.length; i++) {
          enqueue('assets/carousel/' + AF_SEASONS[i].poster, 'image');
        }
      }
      enqueue('assets/carousel/extra.jpg', 'image');

      /* Home background video — same file as index.html's bg (usually a
         cache hit already); enqueued last so lighter assets go first. */
      enqueue('assets/video/bg.mp4', 'video');
    },

    /* Home: stream season media into cache, current season first, then
       previous, next, and the rest one by one. Photos for every season;
       videos only for current + adjacent (most likely to be opened). */
    warmSeasons: function (curIndex) {
      if (!window.AF_SEASONS) return;
      var cur = (typeof curIndex === 'number' && curIndex >= 0) ? curIndex : 0;
      warmGalleryEngine();
      var order = seasonOrder(cur);
      (function step(k) {
        if (k >= order.length) return;
        var i = order[k];
        var includeVideos = (k < 3); /* current, previous, next */
        warmSeasonMedia(AF_SEASONS[i], includeVideos, null, function () {
          idle(function () { step(k + 1); }); /* stay gentle between seasons */
        });
      })(0);
    },

    /* Home: on season switch, keep prev/current/next warm — bump their
       still-pending downloads to the front of the queue and make sure
       the newly-focused seasons have their videos warmed too. */
    prioritizeSeason: function (curIndex) {
      if (!window.AF_SEASONS) return;
      var cur = (typeof curIndex === 'number' && curIndex >= 0) ? curIndex : 0;

      var ids = Object.create(null);
      [cur - 1, cur, cur + 1].forEach(function (i) {
        if (AF_SEASONS[i]) ids[AF_SEASONS[i].id] = 1;
      });

      /* Move pending items for focused seasons to the front, preserving
         their relative order. Assets already downloading/downloaded are
         untouched. */
      if (queue.length) {
        var front = [], rest = [];
        for (var i = 0; i < queue.length; i++) {
          (ids[queue[i].season] ? front : rest).push(queue[i]);
        }
        queue = front.concat(rest);
      }

      /* Ensure focused seasons get their videos (they may have been
         photo-only if not adjacent at first load). Guarded by `warmed`
         + cached manifest, so this does not re-fetch anything. */
      [cur - 1, cur, cur + 1].forEach(function (i) {
        if (AF_SEASONS[i]) warmSeasonMedia(AF_SEASONS[i], true, { front: true });
      });
    }
  };

})();
