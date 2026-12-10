/* ================================================================
   AMOURFLIX AUDIO MANAGER  v3  (persistent)
   ================================================================

   TO ADD SONGS — the folder is the source of truth:
     1. Drop songN.mp3 into assets/audio/seasons/ — via Creator Studio's
        Songs manager, or directly in Explorer.
     2. scripts/generate-audio-manifest.js rescans that folder and
        rewrites manifest.json automatically (Creator Studio's Songs
        panel does this on every Refresh; the git pre-commit hook also
        runs it, so a manual commit picks up an Explorer-added file too).
     3. git add . && git commit -m "Add songN" && git push to deploy.

   No JavaScript edits.  No manifest.json hand-editing.  No restarts.

   ================================================================
   HOW IT WORKS
   ================================================================

   manifest.json  — single source of truth for available songs.
   Fetched once per browser session, cached in sessionStorage.

   Home song      — Home gets one random song from the season pool,
                    kept for the whole session and never given to a
                    season page.
   Queue per pool — (one per folder: seasons, each vault category)
                    all eligible songs shuffled once.  Pages draw from it
                    in sequence.  No song repeats until every song
                    has played exactly once, then the queue reshuffles.

   Per-page slot  — each page remembers its assigned song so that
                    refreshing the page restores the same song.

   One element    — a single <audio> element lives in the persistent shell
                    (app.html) for the whole visit; pages are shown in its
                    iframe and talk to it through a proxy, so navigation
                    never recreates the element or needs a new gesture.

   Profile reset  — switching profiles calls sessionStorage.clear()
                    (already wired in index.html), which wipes the
                    queue and all slot assignments.  Fresh start.

   ================================================================ */

(function () {

  /* ================================================================
     MODE SELECTION
     AmourFlix runs inside ONE persistent document (app.html, the shell).
     That document owns the single <audio> element for the whole visit;
     every page (Home, seasons, vault, Creator Studio) is shown in the
     shell's iframe, so navigating between them never destroys the
     element — and never needs a new autoplay gesture.

       - Framed page  -> this file installs a thin proxy that forwards
                         init / navigateTo / onVideo* to the shell's
                         manager (same origin, so direct calls work).
       - Shell (or any top-level page, e.g. file:// where framing is
         unavailable) -> the real manager below.
     ================================================================ */
  var _host = null;
  try {
    if (window.top !== window && window.top.AmourFlixAudio && window.top.AmourFlixAudio.__host) {
      _host = window.top.AmourFlixAudio;
    }
  } catch (e) { _host = null; }

  if (_host) {
    var absUrl = function (u) { return new URL(u, location.href).href; };
    window.AmourFlixAudio = {
      __proxy: true,
      /* Base is resolved against THIS page, so the shell gets an absolute
         URL regardless of the page's folder depth. */
      init:        function (pageId, base) { _host.init(pageId, absUrl(base || 'assets/audio/'), window); },
      navigateTo:  function (url)          { _host.navigateTo(absUrl(url)); },
      onVideoPlay: function ()             { _host.onVideoPlay(); },
      onVideoStop: function ()             { _host.onVideoStop(); }
    };
    return;
  }

  /* A top-level page that is about to be redirected into the shell (see
     app-lock-guard.js) must not start its own audio for those few ms. */
  if (window.__AF_REDIRECTING__) {
    window.AmourFlixAudio = {
      init: function () {}, onVideoPlay: function () {}, onVideoStop: function () {},
      navigateTo: function (url) { window.location.href = url; }
    };
    return;
  }

  /* ---- Playback constants ---- */
  var TARGET_VOL  = 0.30;   /* ambient level                           */
  var FADE_IN_MS  = 2000;   /* fade in on page arrive                  */
  var FADE_OUT_MS = 700;    /* fade out on video play                  */
  var NAV_FADE_MS = 500;    /* fade out when navigating to another page */
  var VID_IN_MS   = 1000;   /* fade in after video pause/end           */

  /* ---- Live state ---- */
  var _el      = null;    /* THE single persistent <audio> element           */
  var _audio   = null;    /* _el while a song is assigned to the page, else null */
  var _gen     = 0;       /* bumped on every (re)launch/stop: stale async handlers bail */
  var _onCan   = null;    /* currently attached canplay / error handlers      */
  var _onErr   = null;
  var _page    = null;
  var _base    = '';
  var _timer   = null;
  var _blocked = false;   /* true when browser autoplay policy blocked play() */
  var _folder  = '';      /* audio folder (song pool) this page draws from   */
  var _retried = false;   /* one stale-song recovery attempt per page        */
  var _bound   = false;   /* document-level listeners are attached only once */
  var _leaving = false;   /* a navigation started: no new fade-ins           */
  var _cur     = '';      /* URL of the song currently loaded in _el          */
  var _blobs   = {};      /* song URL -> seekable blob: URL (see seekViaBlob) */
  var _primed  = false;   /* Home song started silently by the profile click (see prime()) */
  var _songsMem = null;   /* season manifest preloaded in memory (survives sessionStorage.clear) */
  var _left    = false;   /* current page already saved + faded out (don't re-save a paused element) */

  /* ================================================================
     SESSION STORAGE HELPERS
     ================================================================ */
  function ss(key)      { try { return sessionStorage.getItem(key); } catch (e) { return null; } }
  function sw(key, val) { try { sessionStorage.setItem(key, val);   } catch (e) {} }
  function sr(key)      { try { sessionStorage.removeItem(key);     } catch (e) {} }

  /* ================================================================
     PROFILE CHANGE GUARD
     Safety net for direct URL access without going through profiles.
     Primary reset still happens via sessionStorage.clear() in index.html.
     ================================================================ */
  function checkProfileChange() {
    var stored  = ss('af_profile');
    var current = (window.localStorage && localStorage.getItem('user')) || '';
    if (stored !== null && stored !== current) {
      console.log('[AUDIO] Profile changed, resetting queue');
      /* Preserve the session-only app-lock across this queue reset — a
         profile change must not silently log the user out of the app. */
      var appUnlocked = false;
      try { appUnlocked = sessionStorage.getItem('af_app_unlocked') === '1'; } catch (e) {}
      try { sessionStorage.clear(); } catch (e) {}
      if (appUnlocked) { try { sessionStorage.setItem('af_app_unlocked', '1'); } catch (e) {} }
    }
    sw('af_profile', current);
  }

  /* ================================================================
     QUEUE MANAGEMENT
     Fisher-Yates shuffle + round-robin dequeue across pages.
     ================================================================ */
  function shuffle(arr) {
    var a = arr.slice(), i = a.length, j, t;
    while (i--) {
      j = Math.floor(Math.random() * (i + 1));
      t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  /* One queue PER song pool (folder): seasons and each vault category keep
     fully independent queues, so a vault page can never draw a season song
     (or vice versa). */
  function qKey(folder) { return 'af_queue:'     + folder; }
  function iKey(folder) { return 'af_queue_idx:' + folder; }

  function getQueue(folder) {
    var r = ss(qKey(folder));
    try { return r ? JSON.parse(r) : null; } catch (e) { return null; }
  }

  function getIdx(folder) {
    var v = ss(iKey(folder));
    return (v !== null) ? (parseInt(v, 10) || 0) : 0;
  }

  function buildNewQueue(pool, folder) {
    var q = shuffle(pool);
    sw(qKey(folder), JSON.stringify(q));
    sw(iKey(folder), '0');
    console.log('[AUDIO] Queue initialized (' + folder + '): ' + q.join(', '));
    return q;
  }

  /* Draw the next unique song from `pool` (the songs this page is allowed
     to receive).  Entries no longer in the pool (deleted songs, or the
     song reserved for Home) are skipped.  Reshuffles when exhausted. */
  function dequeue(pool, folder) {
    var q   = getQueue(folder);
    var idx = getIdx(folder);

    while (q && idx < q.length && pool.indexOf(q[idx]) < 0) idx++;

    if (!q || !q.length || idx >= q.length) {
      if (q && idx >= q.length) console.log('[AUDIO] Session exhausted, reshuffling');
      q   = buildNewQueue(pool, folder);
      idx = 0;
    }

    var song = q[idx];
    sw(iKey(folder), String(idx + 1));
    console.log('[AUDIO] Advancing to next track: ' + song + ' (slot ' + (idx + 1) + '/' + q.length + ')');
    return song;
  }

  /* Home's reserved song: one random pick from the season pool, stored in
     Home's normal per-page slot (af_song_home) for the whole session.  It
     is picked directly (not drawn from the season queue) and is excluded
     from every season draw.  Re-picked only if it vanished from the pool. */
  function reserveHome(songs) {
    var home = ss('af_song_home');
    if (home && songs.indexOf(home) >= 0) return home;
    home = songs[Math.floor(Math.random() * songs.length)];
    sw('af_song_home', home);
    console.log('[AUDIO] Home song reserved: ' + home);
    return home;
  }

  /* Assign a song to this page.  Returns existing assignment on reload.
     Returns null when this page has no eligible song (stay silent). */
  function assignSong(songs, folder) {
    var pool = songs;

    if (folder === 'seasons') {
      var home = reserveHome(songs);          /* always reserved first */
      if (_page === 'home') return home;
      pool = songs.filter(function (s) { return s !== home; });
      if (!pool.length) return null;          /* only song belongs to Home */
    }

    var key      = 'af_song_' + _page;
    var existing = ss(key);
    if (existing && pool.indexOf(existing) >= 0) {
      console.log('[AUDIO] Restoring previous session: ' + existing);
      return existing;
    }
    var song = dequeue(pool, folder);
    sw(key, song);
    console.log('[AUDIO] Playing ' + song + ' on ' + _page);
    return song;
  }

  /* ================================================================
     PLAYBACK POSITION  (per page; survives navigation and reload)
     ================================================================ */
  function savePos() {
    /* Already saved when the page was left (the element may since have
       been paused by the fade-out — don't record that as the user's
       choice).  Nothing loaded yet (fast navigation) -> keep the
       previously saved position instead of overwriting it with 0. */
    if (_left || !_audio || !_page || _audio.readyState < 2) return;
    sw('af_pos_'    + _page, String(_audio.currentTime));
    /* "Paused" only counts once playback actually started; a track that
       was merely autoplay-blocked at 0s should try again on return. */
    sw('af_paused_' + _page, (_audio.paused && _audio.currentTime > 0) ? '1' : '0');
  }

  function loadPos()    { var v = ss('af_pos_'    + _page); return v ? parseFloat(v) : 0; }
  function loadPaused() { return ss('af_paused_'  + _page) === '1'; }

  /* ================================================================
     FADE HELPERS
     ================================================================ */
  function clearTimer() { if (_timer) { clearInterval(_timer); _timer = null; } }

  function fadeTo(target, ms, done) {
    clearTimer();
    if (!_audio) { if (done) done(); return; }
    /* Time-based (not tick-counted): a busy page (video background,
       preloading) delays timer ticks, and counting ticks stretched the
       fade well past its nominal length. Elapsed time keeps it exact. */
    var from = _audio.volume, delta = target - from, t0 = Date.now();
    _timer = setInterval(function () {
      if (!_audio) { clearTimer(); if (done) done(); return; }
      var k = Math.min(1, (Date.now() - t0) / ms);
      _audio.volume = Math.min(1, Math.max(0, from + delta * k));
      if (k >= 1) { clearTimer(); if (_audio) _audio.volume = target; if (done) done(); }
    }, 16);
  }

  /* ================================================================
     AUTOPLAY RESUME PROMPT
     Only for a genuinely blocked start (fresh tab / full reload, where
     the browser has no user activation yet). Normal navigation inside
     the shell never reaches it: the same element keeps its permission.
     ================================================================ */
  function showResumePrompt() {
    if (document.getElementById('af-resume-prompt')) return;
    var el = document.createElement('div');
    el.id  = 'af-resume-prompt';
    el.innerHTML = '◆ tap anywhere to resume';
    el.style.cssText =
      'position:fixed;bottom:30px;left:50%;' +
      'transform:translateX(-50%) translateY(10px);z-index:9999;' +
      'font-family:"Cormorant Garamond",Georgia,serif;font-style:italic;' +
      'font-size:13px;letter-spacing:5px;color:rgba(242,215,170,0.68);' +
      'text-shadow:0 0 22px rgba(242,215,170,0.28);white-space:nowrap;' +
      'pointer-events:none;opacity:0;' +
      'transition:opacity 0.55s ease,transform 0.55s ease';
    (document.body || document.documentElement).appendChild(el);
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        el.style.opacity   = '1';
        el.style.transform = 'translateX(-50%) translateY(0)';
      });
    });
  }

  function hideResumePrompt() {
    var el = document.getElementById('af-resume-prompt');
    if (!el) return;
    el.style.opacity   = '0';
    el.style.transform = 'translateX(-50%) translateY(-8px)';
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 600);
  }

  /* play() + fade-in, driven by the REAL outcome of play(): the fade only
     starts once the browser accepted playback.  If it rejects, volume is
     held at 0 (no fade runs against a paused element), so a later resume
     fades in smoothly instead of starting at full volume. */
  function playAndFade() {
    var a = _audio, gen = _gen;
    _blocked = false;
    var p = a.play();
    if (p === undefined) { fadeTo(TARGET_VOL, FADE_IN_MS); return; }
    p.then(function () {
      if (a !== _audio || gen !== _gen) return;
      if (!_leaving) fadeTo(TARGET_VOL, FADE_IN_MS);
    }, function () {
      if (a !== _audio || gen !== _gen) return;
      _blocked = true;
      clearTimer();
      a.volume = 0;
    });
  }

  function tryResume() {
    hideResumePrompt();
    if (!_blocked || !_audio || !_audio.paused) return;
    _leaving = false;
    _audio.volume = 0;
    playAndFade();
  }

  /* Gestures happen inside whichever document the user is looking at (the
     shell, or the framed page), so each document gets the listeners once. */
  function bindGesture(doc) {
    if (!doc || doc.__afAudioBound) return;
    try { doc.__afAudioBound = true; } catch (e) { return; }
    doc.addEventListener('click',      tryResume);
    doc.addEventListener('touchstart', tryResume);
    doc.addEventListener('keydown',    tryResume);
  }

  /* ================================================================
     VIDEO INTERACTION
     Fades music when an unmuted video plays; restores when it stops.
     (Standalone documents only — framed pages call onVideoPlay/Stop.)
     ================================================================ */
  function setupVideoInteraction() {
    var vids = document.querySelectorAll('video');
    for (var i = 0; i < vids.length; i++) {
      (function (vid) {
        if (vid.muted) return;
        vid.addEventListener('play', function () {
          if (!_audio || _audio.paused) return;
          fadeTo(0, FADE_OUT_MS, function () { if (_audio) _audio.pause(); });
        });
        function onStop() {
          if (!_audio || !vid.paused) return;
          _audio.play().catch(function () {});
          fadeTo(TARGET_VOL, VID_IN_MS);
        }
        vid.addEventListener('pause', onStop);
        vid.addEventListener('ended', onStop);
      })(vids[i]);
    }
  }

  /* ================================================================
     PLAYBACK START  (called when audio element is ready)
     ================================================================ */
  /* Can the loaded media jump to `pos`?  A static host WITHOUT HTTP Range
     support serves an un-seekable stream: assigning currentTime silently
     snaps back to 0 and every return to the page restarted the song.
     (Unknown/mocked elements count as seekable.) */
  function seekableTo(a, pos) {
    try {
      var s = a.seekable;
      if (!s) return true;
      return s.length > 0 && s.end(s.length - 1) >= pos - 0.5;
    } catch (e) { return true; }
  }

  /* Host can't seek: fetch the song once into memory and play it from a
     blob: URL, which is always seekable.  Cached per song, so every later
     return is instant and exact. Falls back to playing from the start only
     if the fetch itself fails. */
  function seekViaBlob(pos) {
    var a = _audio, gen = _gen, src = _cur;
    var resume = function () { if (gen === _gen && a === _audio && !loadPaused()) playAndFade(); };
    if (typeof fetch !== 'function') { resume(); return; }
    fetch(src).then(function (r) { return r.blob(); }).then(function (b) {
      if (gen !== _gen || a !== _audio) return;
      _blobs[src] = URL.createObjectURL(b);
      var onMeta = function () {
        a.removeEventListener('loadedmetadata', onMeta);
        if (gen !== _gen) return;
        try { a.currentTime = pos; } catch (e) {}
        console.log('[AUDIO] Position restored via blob at ' + Math.round(pos) + 's (host has no Range support)');
        resume();
      };
      a.addEventListener('loadedmetadata', onMeta);
      a.src = _blobs[src];
      a.load();
    }).catch(resume);
  }

  function startPlayback() {
    /* Primed by the profile click: play() was already issued inside that
       gesture; stay silent until Home's init() adopts the element. */
    if (_primed) return;
    var pos = loadPos();
    if (pos > 0) {
      if (!seekableTo(_audio, pos)) { seekViaBlob(pos); return; }
      try { _audio.currentTime = pos; } catch (e) {}
      console.log('[AUDIO] Playback restored at ' + Math.round(pos) + 's');
    }
    if (!loadPaused()) {
      playAndFade();
    }
  }

  /* Silence + invalidate everything in flight (used when the page changes). */
  function hardStop() {
    _gen++;
    clearTimer();
    hideResumePrompt();
    _blocked = false;
    if (_el) { try { _el.pause(); } catch (e) {} _el.volume = 0; }
    _audio = null;
  }

  /* ================================================================
     AUDIO ELEMENT SETUP
     The element is created ONCE and re-pointed at each page's song, so
     the same already-authorised element keeps playing across the whole
     visit (no new element, no new autoplay permission to earn).
     ================================================================ */
  function launch(song, folder) {
    var src = _base + folder + '/' + song;
    var gen = ++_gen;

    clearTimer();
    if (!_el) {
      _el = new Audio();
      _el.loop    = true;
      _el.preload = 'auto';
    }
    var a = _el;
    _audio = null;
    try { a.pause(); } catch (e) {}
    if (_onCan) a.removeEventListener('canplay', _onCan);
    if (_onErr) a.removeEventListener('error',   _onErr);
    a.volume = 0;

    var can = function () {
      a.removeEventListener('canplay', can);
      if (gen === _gen) startPlayback();
    };
    var err = function () {
      a.removeEventListener('error', err);
      if (gen !== _gen) return;
      try { a.pause(); a.removeAttribute('src'); } catch (e) {}
      /* Stale assignment (song deleted since the manifest was cached):
         drop the cached pool + this page's slot and re-pick ONCE from a
         fresh manifest; otherwise stay silent. */
      if (!_retried) {
        _retried = true;
        console.log('[AUDIO] Error loading ' + song + ' — refreshing song pool and retrying once');
        sr('af_songs_' + folder);
        sr('af_song_' + _page);
        sr('af_pos_' + _page);
        _audio = null;
        fetchAndInit(folder);
        return;
      }
      console.log('[AUDIO] Error loading ' + song + ' — aborting');
      _audio = null;
    };
    _onCan = can;
    _onErr = err;
    a.addEventListener('canplay', can);
    a.addEventListener('error',   err);

    if (!_bound) {
      _bound = true;

      /* BFCache: restore when user navigates back/forward */
      window.addEventListener('pageshow', function (e) {
        if (!e.persisted || !_audio) return;
        _leaving = false;
        _left    = false;
        /* Restored from the back/forward cache: the document (and its
           activation + audio element) survived, so play() is accepted
           without a click. Goes through playAndFade() so a genuine
           rejection still falls back to the tap-to-resume path. */
        if (!loadPaused()) playAndFade();
      });

      /* Persist position and silence before the document goes away
         (refresh / leaving the app) */
      var leave = function () {
        savePos();
        clearTimer();
        if (_audio) _audio.volume = 0;
      };
      window.addEventListener('beforeunload', leave);
      window.addEventListener('pagehide', leave);

      /* Lifecycle + periodic saves, so the position survives even an
         abrupt close, a tab discard or a crash (not just a clean unload). */
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'hidden') savePos();
      });
      setInterval(function () {
        if (_audio && !_audio.paused && !_left && !_primed) savePos();
      }, 2000);

      setupVideoInteraction();
    }

    _audio = a;
    _cur   = src;
    a.src  = _blobs[src] || src;
    a.load();

    /* If the browser genuinely blocked playback, say so (never hidden). */
    setTimeout(function () { if (gen === _gen && _blocked) showResumePrompt(); }, 900);
  }

  /* ================================================================
     FOLDER ROUTING
     All season pages (pre, season1 … seasonN) AND Home share one folder
     and one manifest.  Home gets one reserved song from that pool
     (reserveHome); seasons draw from the pool minus the Home song.  The
     'vault' landing page is silent unless given its own manifest at
     assets/audio/vault/manifest.json.

     Vault category pages ('vault-<id>', e.g. 'vault-cosas-locas') get
     their own independent folder + manifest + queue under
     assets/audio/vault/<id>/ — unlike seasons, each category plays
     from its own song pool.
     ================================================================ */
  function folderFor(pageId) {
    /* Home draws from the SAME season pool (it just gets one reserved song
       — see reserveHome()). No separate home folder / manifest. */
    if (pageId === 'home')  return 'seasons';
    if (pageId === 'vault') return 'vault';
    if (pageId.indexOf('vault-') === 0) return 'vault/' + pageId.slice(6);
    return 'seasons';
  }

  /* ================================================================
     FALLBACK SONG DISCOVERY  (file:// only)
     Used ONLY when the manifest fetch fails at the network level (xhr
     onerror) — which happens when the site is opened via file:// instead
     of a server. Browsers block XHR/fetch from a file:// page to other
     local files entirely, so manifest.json can never be read that way;
     Vercel and any local dev server serve over http(s), where the real
     manifest.json always loads and this fallback is never used.

     There is no browser API to list a file:// directory's contents from
     JavaScript, so this can't mirror generate-audio-manifest.js exactly.
     Instead it PROBES for song1.mp3 … songN.mp3 by attempting to load
     each one as an <audio> element — unlike XHR/fetch, browsers do allow
     a file:// page to load sibling local files as media resources (the
     same reason plain <img>/<video> tags already work for the gallery's
     offline preview, per fallbackPhotos/fallbackVideos in
     gallery-auto.js). Whichever numbers actually load become the
     fallback list, so adding song7.mp3, song8.mp3, etc. needs no edits
     here. FALLBACK_PROBE_MAX is just a generous upper bound on how high
     to probe — not a maintained song list.
     ================================================================ */
  var FALLBACK_ENABLED_FOLDERS = { seasons: true };
  var FALLBACK_PROBE_MAX = 50;

  function probeFallbackSongs(folder, done) {
    var hits    = [];
    var pending = FALLBACK_PROBE_MAX;

    function settle(name, ok) {
      if (ok) hits.push(name);
      pending--;
      if (pending === 0) {
        hits.sort(function (a, b) {
          return parseInt(a.replace(/\D/g, ''), 10) - parseInt(b.replace(/\D/g, ''), 10);
        });
        done(hits);
      }
    }

    for (var i = 1; i <= FALLBACK_PROBE_MAX; i++) {
      (function (n) {
        var name  = 'song' + n + '.mp3';
        var probe = new Audio();
        probe.addEventListener('loadedmetadata', function () { settle(name, true);  }, { once: true });
        probe.addEventListener('error',          function () { settle(name, false); }, { once: true });
        probe.src = _base + folder + '/' + name;
      })(i);
    }
  }

  /* ================================================================
     MANIFEST FETCH  (with sessionStorage cache)
     ================================================================ */
  /* Assign + play, or stay silent when this page has no eligible song. */
  function startWith(songs, folder) {
    var song = assignSong(songs, folder);
    if (!song) {
      console.log('[AUDIO] No eligible song for ' + _page + ' in ' + folder + ' — silent mode');
      return;
    }
    launch(song, folder);
  }

  function fetchAndInit(folder) {
    /* Pages can change while the manifest is in flight (fast navigation in
       the persistent shell): only act if we're still on the same page. */
    var token = _page;

    /* Use cached song list if available — avoids a network round-trip on
       every page after the first one in this session.                    */
    var cacheKey = 'af_songs_' + folder;
    var cached   = ss(cacheKey);
    if (cached) {
      try {
        var songs = JSON.parse(cached);
        if (songs && songs.length) {
          startWith(songs, folder);
          return;
        }
      } catch (e) {}
    }

    /* First page in session (or after cache miss) — fetch manifest */
    var url = _base + folder + '/manifest.json';
    var xhr = new XMLHttpRequest();
    xhr.open('GET', url, true);

    xhr.onload = function () {
      if (token !== _page) return;
      if (xhr.status >= 200 && xhr.status < 300) {
        var songs;
        try { songs = JSON.parse(xhr.responseText); } catch (e) { songs = []; }
        if (!songs || !songs.length) {
          console.log('[AUDIO] ' + folder + '/manifest.json is empty — silent mode');
          return;
        }
        sw(cacheKey, JSON.stringify(songs)); /* cache for remaining pages this session */
        startWith(songs, folder);
      } else {
        /* No manifest = no audio for this page type (vault landing) */
        console.log('[AUDIO] No manifest for ' + folder + ' (' + xhr.status + ') — silent mode');
      }
    };

    xhr.onerror = function () {
      if (token !== _page) return;
      if (!FALLBACK_ENABLED_FOLDERS[folder]) {
        console.log('[AUDIO] Manifest fetch error for ' + folder + ' — silent mode');
        return;
      }
      console.log('[AUDIO] Manifest fetch error for ' + folder + ' (likely file:// — probing for local songs)');
      probeFallbackSongs(folder, function (songs) {
        if (token !== _page) return;
        if (songs.length) {
          sw(cacheKey, JSON.stringify(songs));
          startWith(songs, folder);
        } else {
          console.log('[AUDIO] No songs found via probe for ' + folder + ' — silent mode');
        }
      });
    };

    xhr.send();
  }

  /* ================================================================
     LEAVING A PAGE
     Save the position, fade out, pause — THEN let the caller change
     page.  The element itself stays alive for the next page.
     ================================================================ */
  function doLeave(cb) {
    savePos();
    _left    = true;
    _leaving = true;
    var finish = function () {
      if (_el) { try { _el.pause(); } catch (e) {} }
      if (cb) cb();
    };
    if (_audio && !_audio.paused && _audio.volume > 0) {
      fadeTo(0, NAV_FADE_MS, finish);
    } else {
      clearTimer();
      finish();
    }
  }

  /* ================================================================
     PUBLIC API
     ================================================================ */
  window.AmourFlixAudio = {

    __host: true,   /* framed pages look for this to attach their proxy */

    /**
     * Call once on every page that participates in audio.
     *
     * @param {string} pageId
     *   Unique identifier for this page.
     *   Season pages: 'pre' | 'season1' | 'season2' … 'seasonN'
     *   Other pages:  'home' | 'vault'
     *   Future seasons automatically work — no registration needed.
     *
     * @param {string} audioBase
     *   Path to assets/audio/ relative to the calling HTML file.
     *   Root-level pages:   'assets/audio/'
     *   Pages in seasons/:  '../assets/audio/'
     *   (Framed pages are proxied: the base is resolved to an absolute
     *   URL for the shell, and the frame window is passed so gestures
     *   inside the page can resume a blocked start.)
     *
     * @param {Window} [frameWin]  internal — the framed page's window
     */
    init: function (pageId, audioBase, frameWin) {
      bindGesture(document);
      if (frameWin) { try { bindGesture(frameWin.document); } catch (e) {} }

      /* Home arriving after prime(): the song was already started by the
         real profile click (silently, volume 0) — adopt it and fade in. */
      if (_primed) {
        _primed = false;
        if (pageId === 'home' && _page === 'home' && _audio && !_audio.paused) {
          _base = (audioBase || 'assets/audio/').replace(/\/?$/, '/');
          _left = false; _leaving = false; _blocked = false;
          try { _audio.currentTime = 0; } catch (e) {}
          console.log('[AUDIO] Home song adopted from profile click');
          fadeTo(TARGET_VOL, FADE_IN_MS);
          return;
        }
      }

      /* Same page announced twice while already playing: leave it alone. */
      if (_page === pageId && _audio && !_audio.paused && !_left) return;

      /* A page change not preceded by navigateTo()/leave(): keep the old
         page's position, then silence before the new page takes over. */
      if (_page && _page !== pageId && !_left) savePos();
      hardStop();

      _page    = pageId;
      _base    = (audioBase || 'assets/audio/').replace(/\/?$/, '/');
      _left    = false;
      _leaving = false;
      console.log('[AUDIO] Init on page: ' + pageId);

      /* Belt-and-suspenders profile change detection */
      checkProfileChange();

      _folder  = folderFor(pageId);
      _retried = false;

      /* Reload / return visit: assignSong() restores this page's stored
         song (validated against the pool, so a stale one is re-assigned);
         first visit draws from the pool's queue. */
      fetchAndInit(_folder);
    },

    /**
     * Called synchronously from the profile-selection click (index.html,
     * framed in the shell). That click is the genuine user gesture, so the
     * Home song's play() is issued RIGHT HERE inside it — silently (volume
     * 0) so the intro video stays clear; Home's init() adopts it and fades
     * it in. Needs the manifest preloaded (warmManifest); if it isn't
     * ready, or play is refused, Home falls back to its normal start.
     */
    prime: function () {
      if (!_songsMem || !_songsMem.length) return;
      try {
        bindGesture(document);
        hardStop();
        _page = 'home'; _folder = 'seasons'; _retried = false;
        _base = new URL('assets/audio/', location.href).href;
        _left = false; _leaving = false;
        checkProfileChange();
        sw('af_songs_seasons', JSON.stringify(_songsMem));
        var song = reserveHome(_songsMem);
        _primed = true;
        launch(song, 'seasons');
        var a = _el, gen = _gen, p = a.play();
        if (p && p.catch) p.catch(function () {
          if (a !== _el || gen !== _gen) return;
          _blocked = true; clearTimer(); a.volume = 0;
          if (!_primed) showResumePrompt();
        });
      } catch (e) { _primed = false; }
    },

    /**
     * Fade out + save position, then run `cb`.  Used by the shell for
     * browser Back/Forward.
     */
    leave: function (cb) { doLeave(cb); },

    /**
     * Navigate with a smooth audio fade-out first.
     * Inside the shell this swaps the framed page (the audio element
     * survives); standalone it is a normal navigation.
     */
    navigateTo: function (url) {
      var shell = window.AmourFlixShell;
      if (shell && shell.isCurrent && shell.isCurrent(url)) return;
      doLeave(function () {
        if (shell && shell.go) shell.go(url);
        else window.location.href = url;
      });
    },

    /** Call when an unmuted gallery video begins playing */
    onVideoPlay: function () {
      if (!_audio || _audio.paused) return;
      fadeTo(0, FADE_OUT_MS, function () { if (_audio) _audio.pause(); });
    },

    /** Call when an unmuted gallery video pauses or ends */
    onVideoStop: function () {
      if (!_audio) return;
      _blocked = false;
      _audio.play().catch(function () {});
      fadeTo(TARGET_VOL, VID_IN_MS);
    }

  };

  /* Preload the season manifest into memory in the shell so prime() can
     pick the Home song synchronously inside the profile click. */
  (function warmManifest() {
    if (window.top !== window || !/^https?:$/.test(location.protocol)) return;
    try {
      var x = new XMLHttpRequest();
      x.open('GET', new URL('assets/audio/seasons/manifest.json', location.href).href, true);
      x.onload = function () {
        if (x.status < 200 || x.status >= 300) return;
        try { var l = JSON.parse(x.responseText); if (l && l.length) _songsMem = l; } catch (e) {}
      };
      x.send();
    } catch (e) {}
  })();

})();
