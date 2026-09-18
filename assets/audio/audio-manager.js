/* ================================================================
   AMOURFLIX AUDIO MANAGER  v2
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

   Global queue   — all songs shuffled once.  Pages draw from it
                    in sequence.  No song repeats until every song
                    has played exactly once, then the queue reshuffles.

   Per-page slot  — each page remembers its assigned song so that
                    refreshing the page restores the same song.

   Profile reset  — switching profiles calls sessionStorage.clear()
                    (already wired in index.html), which wipes the
                    queue and all slot assignments.  Fresh start.

   ================================================================ */

(function () {

  /* ---- Playback constants ---- */
  var TARGET_VOL  = 0.30;   /* ambient level                           */
  var FADE_IN_MS  = 2000;   /* fade in on page arrive                  */
  var FADE_OUT_MS = 700;    /* fade out on navigate / video play       */
  var VID_IN_MS   = 1000;   /* fade in after video pause/end           */

  /* ---- Live state (current page) ---- */
  var _audio   = null;
  var _page    = null;
  var _base    = '';
  var _timer   = null;
  var _blocked = false;   /* true when browser autoplay policy blocked play() */

  /* ================================================================
     SESSION STORAGE HELPERS
     ================================================================ */
  function ss(key)      { try { return sessionStorage.getItem(key); } catch (e) { return null; } }
  function sw(key, val) { try { sessionStorage.setItem(key, val);   } catch (e) {} }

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

  function getQueue() {
    var r = ss('af_queue');
    try { return r ? JSON.parse(r) : null; } catch (e) { return null; }
  }

  function getIdx() {
    var v = ss('af_queue_idx');
    return (v !== null) ? (parseInt(v, 10) || 0) : 0;
  }

  function buildNewQueue(songs) {
    var q = shuffle(songs);
    sw('af_queue',     JSON.stringify(q));
    sw('af_queue_idx', '0');
    console.log('[AUDIO] Queue initialized: ' + q.join(', '));
    return q;
  }

  /* Draw the next unique song.  Reshuffles automatically when exhausted. */
  function dequeue(songs) {
    var q   = getQueue();
    var idx = getIdx();

    if (!q || !q.length || idx >= q.length) {
      if (q && idx >= q.length) console.log('[AUDIO] Session exhausted, reshuffling');
      q   = buildNewQueue(songs);
      idx = 0;
    }

    var song = q[idx];
    sw('af_queue_idx', String(idx + 1));
    console.log('[AUDIO] Advancing to next track: ' + song + ' (slot ' + (idx + 1) + '/' + q.length + ')');
    return song;
  }

  /* Assign a song to this page.  Returns existing assignment on reload. */
  function assignSong(songs) {
    var key      = 'af_song_' + _page;
    var existing = ss(key);
    if (existing && songs.indexOf(existing) >= 0) {
      console.log('[AUDIO] Restoring previous session: ' + existing);
      return existing;
    }
    var song = dequeue(songs);
    sw(key, song);
    console.log('[AUDIO] Playing ' + song + ' on ' + _page);
    return song;
  }

  /* ================================================================
     PLAYBACK POSITION  (survive page reload)
     ================================================================ */
  function savePos() {
    if (!_audio || !_page) return;
    sw('af_pos_'    + _page, String(_audio.currentTime));
    sw('af_paused_' + _page, _audio.paused ? '1' : '0');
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
    var from = _audio.volume, delta = target - from;
    var steps = Math.max(1, Math.round(ms / 16)), n = 0;
    _timer = setInterval(function () {
      n++;
      if (!_audio) { clearTimer(); if (done) done(); return; }
      _audio.volume = Math.min(1, Math.max(0, from + delta * (n / steps)));
      if (n >= steps) { clearTimer(); if (_audio) _audio.volume = target; if (done) done(); }
    }, ms / steps);
  }

  /* ================================================================
     AUTOPLAY RESUME PROMPT
     Shown ~900ms after load if browser autoplay policy blocked playback.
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

  function setupAutoplayResume() {
    function tryResume() {
      hideResumePrompt();
      if (!_blocked || !_audio || !_audio.paused) return;
      _blocked = false;
      var p = _audio.play();
      if (p !== undefined) { p.catch(function () { _blocked = true; }); }
      if (_audio.volume < TARGET_VOL / 2) fadeTo(TARGET_VOL, FADE_IN_MS);
    }
    document.addEventListener('click',      tryResume);
    document.addEventListener('touchstart', tryResume);
    document.addEventListener('keydown',    tryResume);
    setTimeout(function () { if (_blocked) showResumePrompt(); }, 900);
  }

  /* ================================================================
     VIDEO INTERACTION
     Fades music when an unmuted video plays; restores when it stops.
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
  function startPlayback() {
    var pos = loadPos();
    if (pos > 0) {
      try { _audio.currentTime = pos; } catch (e) {}
      console.log('[AUDIO] Playback restored after refresh at ' + Math.round(pos) + 's');
    }
    if (!loadPaused()) {
      _blocked = false;
      var p = _audio.play();
      if (p !== undefined) { p.catch(function () { _blocked = true; }); }
      fadeTo(TARGET_VOL, FADE_IN_MS);
    }
  }

  /* ================================================================
     AUDIO ELEMENT SETUP
     ================================================================ */
  function launch(song, folder) {
    var src = _base + folder + '/' + song;

    _audio         = new Audio();
    _audio.loop    = true;
    _audio.volume  = 0;
    _audio.preload = 'auto';

    _audio.addEventListener('canplay', startPlayback, { once: true });

    _audio.addEventListener('error', function () {
      console.log('[AUDIO] Error loading ' + song + ' — aborting');
      _audio = null;
    }, { once: true });

    /* BFCache: restore when user navigates back/forward */
    window.addEventListener('pageshow', function (e) {
      if (!e.persisted || !_audio) return;
      if (!loadPaused()) {
        _audio.play().catch(function () {});
        fadeTo(TARGET_VOL, FADE_IN_MS);
      }
    });

    /* Persist position and silence before leaving the page */
    window.addEventListener('beforeunload', function () {
      savePos();
      clearTimer();
      if (_audio) _audio.volume = 0;
    });

    setupVideoInteraction();
    setupAutoplayResume();

    _audio.src = src;
    _audio.load();
  }

  /* ================================================================
     FOLDER ROUTING
     All season pages (pre, season1 … seasonN) share one folder and
     one manifest.  Home and vault are silent unless given their own
     manifest at assets/audio/home/manifest.json or vault/manifest.json.

     Vault category pages ('vault-<id>', e.g. 'vault-cosas-locas') get
     their own independent folder + manifest + queue under
     assets/audio/vault/<id>/ — unlike seasons, each category plays
     from its own song pool.
     ================================================================ */
  function folderFor(pageId) {
    if (pageId === 'home')  return 'home';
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
  function fetchAndInit(folder) {
    /* Use cached song list if available — avoids a network round-trip on
       every page after the first one in this session.                    */
    var cacheKey = 'af_songs_' + folder;
    var cached   = ss(cacheKey);
    if (cached) {
      try {
        var songs = JSON.parse(cached);
        if (songs && songs.length) {
          var song = assignSong(songs);
          launch(song, folder);
          return;
        }
      } catch (e) {}
    }

    /* First page in session (or after cache miss) — fetch manifest */
    var url = _base + folder + '/manifest.json';
    var xhr = new XMLHttpRequest();
    xhr.open('GET', url, true);

    xhr.onload = function () {
      if (xhr.status >= 200 && xhr.status < 300) {
        var songs;
        try { songs = JSON.parse(xhr.responseText); } catch (e) { songs = []; }
        if (!songs || !songs.length) {
          console.log('[AUDIO] ' + folder + '/manifest.json is empty — silent mode');
          return;
        }
        sw(cacheKey, JSON.stringify(songs)); /* cache for remaining pages this session */
        var song = assignSong(songs);
        launch(song, folder);
      } else {
        /* No manifest = no audio for this page type (home, vault) */
        console.log('[AUDIO] No manifest for ' + folder + ' (' + xhr.status + ') — silent mode');
      }
    };

    xhr.onerror = function () {
      if (!FALLBACK_ENABLED_FOLDERS[folder]) {
        console.log('[AUDIO] Manifest fetch error for ' + folder + ' — silent mode');
        return;
      }
      console.log('[AUDIO] Manifest fetch error for ' + folder + ' (likely file:// — probing for local songs)');
      probeFallbackSongs(folder, function (songs) {
        if (songs.length) {
          sw(cacheKey, JSON.stringify(songs));
          launch(assignSong(songs), folder);
        } else {
          console.log('[AUDIO] No songs found via probe for ' + folder + ' — silent mode');
        }
      });
    };

    xhr.send();
  }

  /* ================================================================
     PUBLIC API
     ================================================================ */
  window.AmourFlixAudio = {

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
     */
    init: function (pageId, audioBase) {
      _page = pageId;
      _base = (audioBase || 'assets/audio/').replace(/\/?$/, '/');
      console.log('[AUDIO] Init on page: ' + pageId);

      /* Belt-and-suspenders profile change detection */
      checkProfileChange();

      var folder = folderFor(pageId);

      /* Reload recovery — page already has an assigned song in this session */
      var existing = ss('af_song_' + pageId);
      if (existing) {
        console.log('[AUDIO] Restoring previous session: ' + existing);
        launch(existing, folder);
        return;
      }

      /* First visit to this page in this session — draw from queue */
      fetchAndInit(folder);
    },

    /**
     * Navigate with a smooth audio fade-out first.
     * Use instead of window.location.href for seamless transitions.
     */
    navigateTo: function (url) {
      savePos();
      if (_audio && !_audio.paused && _audio.volume > 0) {
        fadeTo(0, FADE_OUT_MS, function () { window.location.href = url; });
      } else {
        window.location.href = url;
      }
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

})();
