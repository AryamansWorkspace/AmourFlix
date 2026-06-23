/* ================================================================
   AMOURFLIX AUDIO MANAGER
   ================================================================

   HOW TO ADD MUSIC — 2 steps:

   1. Place audio files in the correct folder:
        Home music    →  assets/audio/home/
        Season music  →  assets/audio/seasons/
        Vault music   →  assets/audio/vault/

   2. Add filenames to AMOURFLIX_SONGS below. Done.
      Session assignment, playback memory, fades, and video
      interaction all activate automatically.

   ================================================================ */

var AMOURFLIX_SONGS = {
  home:    [],
  pre:     ['song1.mp3','song2.mp3','song3.mp3','song4.mp3','song5.mp3'],
  season1: ['song1.mp3','song2.mp3','song3.mp3','song4.mp3','song5.mp3'],
  season2: ['song1.mp3','song2.mp3','song3.mp3','song4.mp3','song5.mp3'],
  season3: ['song1.mp3','song2.mp3','song3.mp3','song4.mp3','song5.mp3'],
  season4: ['song1.mp3','song2.mp3','song3.mp3','song4.mp3','song5.mp3'],
  season5: ['song1.mp3','song2.mp3','song3.mp3','song4.mp3','song5.mp3'],
  season6: ['song1.mp3','song2.mp3','song3.mp3','song4.mp3','song5.mp3'],
  season7: ['song1.mp3','song2.mp3','song3.mp3','song4.mp3','song5.mp3'],
  vault:   [],
  /* song6.mp3: add 'song6.mp3' to each list above once the file is in assets/audio/seasons/ */
};

/* ================================================================
   ENGINE — no changes needed below this line
   ================================================================ */
(function (SONGS) {

  /* Which subfolder under assets/audio/ each page draws from */
  var FOLDER = {
    home: 'home',
    pre: 'seasons', season1: 'seasons', season2: 'seasons',
    season3: 'seasons', season4: 'seasons', season5: 'seasons',
    season6: 'seasons', season7: 'seasons', vault: 'vault'
  };

  var TARGET_VOL  = 0.30;  /* subtle ambient level                   */
  var FADE_IN_MS  = 2000;  /* page enter fade duration               */
  var FADE_OUT_MS = 700;   /* page leave / video-play fade duration  */
  var VID_IN_MS   = 1000;  /* resume fade after video paused/ended   */

  var _audio   = null;
  var _page    = null;
  var _base    = '';
  var _timer   = null;
  var _blocked = false; /* true when browser autoplay policy rejected play() */

  /* ---- fade helpers ---- */

  function clearTimer() {
    if (_timer) { clearInterval(_timer); _timer = null; }
  }

  function fadeTo(target, ms, done) {
    clearTimer();
    if (!_audio) { if (done) done(); return; }
    var from  = _audio.volume;
    var delta = target - from;
    var steps = Math.max(1, Math.round(ms / 16)); /* ~60 fps */
    var n     = 0;
    _timer = setInterval(function () {
      n++;
      if (!_audio) { clearTimer(); if (done) done(); return; }
      _audio.volume = Math.min(1, Math.max(0, from + delta * (n / steps)));
      if (n >= steps) {
        clearTimer();
        if (_audio) _audio.volume = target;
        if (done) done();
      }
    }, ms / steps);
  }

  /* ---- state persistence (sessionStorage) ---- */

  function saveState() {
    if (!_audio || !_page) return;
    try {
      sessionStorage.setItem('af_state_' + _page, JSON.stringify({
        pos: _audio.currentTime, paused: _audio.paused
      }));
    } catch (e) {}
  }

  function loadState() {
    try {
      var raw = sessionStorage.getItem('af_state_' + _page);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  /* ---- session-based song assignment ---- */

  function assignSong() {
    var list = SONGS[_page];
    if (!list || !list.length) return null; /* no songs configured */
    var key      = 'af_song_' + _page;
    var assigned = sessionStorage.getItem(key);
    if (!assigned || list.indexOf(assigned) < 0) {
      assigned = list[Math.floor(Math.random() * list.length)];
      try { sessionStorage.setItem(key, assigned); } catch (e) {}
    }
    return assigned;
  }

  /* ---- playback ---- */

  function startAudio() {
    var state = loadState();
    if (state && typeof state.pos === 'number') {
      try { _audio.currentTime = state.pos; } catch (e) {}
    }
    if (!state || !state.paused) {
      _blocked = false;
      var p = _audio.play();
      if (p !== undefined) {
        p.catch(function () { _blocked = true; });
      }
      fadeTo(TARGET_VOL, FADE_IN_MS);
    }
  }

  /* ---- Cinematic "tap to resume" prompt ---- */
  function showResumePrompt() {
    if (document.getElementById('af-resume-prompt')) return;
    var el = document.createElement('div');
    el.id = 'af-resume-prompt';
    el.innerHTML = '◆ tap anywhere to resume';

    /* Inline styles — no external CSS dependency required */
    el.style.cssText = [
      'position:fixed',
      'bottom:30px',
      'left:50%',
      'transform:translateX(-50%) translateY(10px)',
      'z-index:9999',
      'font-family:"Cormorant Garamond",Georgia,serif',
      'font-style:italic',
      'font-size:13px',
      'letter-spacing:5px',
      'color:rgba(242,215,170,0.68)',
      'text-shadow:0 0 22px rgba(242,215,170,0.28)',
      'white-space:nowrap',
      'pointer-events:none',
      'opacity:0',
      'transition:opacity 0.55s ease,transform 0.55s ease'
    ].join(';');

    var body = document.body || document.documentElement;
    body.appendChild(el);

    /* Trigger fade-in on next frame */
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        el.style.opacity    = '1';
        el.style.transform  = 'translateX(-50%) translateY(0)';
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

  /* Resume playback on first user interaction if autoplay was blocked on load */
  function setupAutoplayResume() {
    function tryResume() {
      hideResumePrompt();
      if (!_blocked || !_audio || !_audio.paused) return;
      _blocked = false;
      var p = _audio.play();
      if (p !== undefined) { p.catch(function () { _blocked = true; }); }
      /* Volume may already be at TARGET_VOL from the prior fade run;
         only re-fade from 0 if volume was somehow reset */
      if (_audio.volume < TARGET_VOL / 2) {
        fadeTo(TARGET_VOL, FADE_IN_MS);
      }
    }
    document.addEventListener('click',      tryResume);
    document.addEventListener('touchstart', tryResume);
    document.addEventListener('keydown',    tryResume);

    /* Show the prompt ~900ms after load if still blocked */
    setTimeout(function () {
      if (_blocked) showResumePrompt();
    }, 900);
  }

  /* ---- video interaction ---- */

  function setupVideoInteraction() {
    var vids = document.querySelectorAll('video');
    for (var i = 0; i < vids.length; i++) {
      (function (vid) {
        if (vid.muted) return; /* skip muted background / decorative videos */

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
     PUBLIC API
     ================================================================ */
  window.AmourFlixAudio = {

    /**
     * Call once on each page.
     * @param {string} pageId    - matches a key in AMOURFLIX_SONGS
     * @param {string} audioBase - path to assets/audio/ relative to the page
     */
    init: function (pageId, audioBase) {
      _page = pageId;
      _base = (audioBase || 'assets/audio/').replace(/\/?$/, '/');

      var song = assignSong();
      if (!song) return; /* no songs configured — silent mode, no UI errors */

      var src = _base + (FOLDER[pageId] || pageId) + '/' + song;

      _audio         = new Audio();
      _audio.loop    = true;
      _audio.volume  = 0;
      _audio.preload = 'auto';

      _audio.addEventListener('canplay', startAudio, { once: true });
      _audio.addEventListener('error', function () { _audio = null; }, { once: true });

      /* Restore state if browser serves page from BFCache (back button) */
      window.addEventListener('pageshow', function (e) {
        if (!e.persisted || !_audio) return;
        var state = loadState();
        if (!state || !state.paused) {
          _audio.play().catch(function () {});
          fadeTo(TARGET_VOL, FADE_IN_MS);
        }
      });

      /* Save position and silence audio when navigating away */
      window.addEventListener('beforeunload', function () {
        saveState();
        clearTimer();
        if (_audio) _audio.volume = 0;
      });

      setupVideoInteraction();
      setupAutoplayResume();

      _audio.src = src;
      _audio.load();
    },

    /**
     * Navigate with a smooth audio fade-out first.
     * Use instead of window.location.href for seamless transitions.
     */
    navigateTo: function (url) {
      saveState();
      if (_audio && !_audio.paused && _audio.volume > 0) {
        fadeTo(0, FADE_OUT_MS, function () { window.location.href = url; });
      } else {
        window.location.href = url;
      }
    },

    /**
     * Called by gallery video viewer when an unmuted video starts.
     * Fades music out. Mirror of the private video-play handler.
     */
    onVideoPlay: function () {
      if (!_audio || _audio.paused) return;
      fadeTo(0, FADE_OUT_MS, function () { if (_audio) _audio.pause(); });
    },

    /**
     * Called by gallery video viewer when video pauses or ends.
     * Resumes and fades music back in.
     */
    onVideoStop: function () {
      if (!_audio) return;
      _blocked = false;
      _audio.play().catch(function () {});
      fadeTo(TARGET_VOL, VID_IN_MS);
    }

  };

})(AMOURFLIX_SONGS);
