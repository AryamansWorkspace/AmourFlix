/* ================================================================
   AMOURFLIX — PERSISTENT SHELL  (assets/shell/shell.js, used by app.html)

   The shell is the one document that stays alive for the whole visit.
   It owns the audio manager (assets/audio/audio-manager.js, one
   <audio> element) and shows every AmourFlix page inside a single
   full-window iframe. Navigating swaps the iframe's page; the shell —
   and therefore the already-authorised audio element — is never
   destroyed, so Home music resumes without any click.

   What this file does:
     - ROUTER     go(url) / isCurrent(url): the one navigation entry
                  point (AmourFlixAudio.navigateTo calls it after the
                  music has faded out).
     - HISTORY    every page change is a history.pushState() with the
                  page's REAL URL (/seasons/season1.html …), so the
                  address bar, Back and Forward behave as before — but
                  they traverse entries of this same document, so the
                  shell (and the audio element) survives them.
     - DIRECT URLS / REFRESH  a page opened directly is redirected by
                  app-lock-guard.js to app.html#<its path>; the shell
                  reads that, restores the clean URL, and loads it.
     - SCROLL     scroll position is remembered per page so Back/Forward
                  feels like before.
     - The lock screen and intro are framed too, so the profile click
       that starts the Home song happens in the document that owns the
       audio element. Only app.html itself and off-site URLs open normally.
   ================================================================ */
(function () {
  'use strict';

  var frame = document.getElementById('af-frame');
  if (!frame) return;

  var ROOT    = new URL('./', window.location.href).href;  /* site root (app.html lives there) */
  var DEFAULT = 'home.html';
  var NOT_FRAMED = { 'app.html': 1 };

  var current = null;      /* absolute URL of the page the frame is showing/loading */
  var scrollMap = {};      /* page URL -> last scrollY                              */
  var pendingScroll = 0;

  function resolve(u) {
    try { return new URL(u, ROOT).href; } catch (e) { return null; }
  }

  /* Is this one of OUR pages that should be shown inside the frame? */
  function framable(abs) {
    if (!abs || abs.indexOf(ROOT) !== 0) return false;
    var rel = abs.slice(ROOT.length).split(/[?#]/)[0];
    return /\.html$/i.test(rel) && !NOT_FRAMED[rel];
  }

  function sameDoc(a, b) {
    return a && b && a.split('#')[0] === b.split('#')[0];
  }

  function rememberScroll() {
    try {
      if (current && frame.contentWindow) scrollMap[current.split('#')[0]] = frame.contentWindow.pageYOffset || 0;
    } catch (e) {}
  }

  /* Load a page into the frame WITHOUT adding a joint-history entry
     (replace), so the only history entries are the shell's own. */
  function load(abs, restoreScroll) {
    current = abs;
    pendingScroll = restoreScroll ? (scrollMap[abs.split('#')[0]] || 0) : 0;
    frame.contentWindow.location.replace(abs);
  }

  /* ---- public: navigate (called after the music has faded out) ---- */
  function go(url) {
    var abs = resolve(url);
    if (!abs) return;
    if (!framable(abs)) { window.location.href = abs; return; } /* real top-level page */
    if (sameDoc(abs, current)) return;
    rememberScroll();
    try { window.history.pushState({ af: 1 }, '', abs); } catch (e) {}
    load(abs, false);
  }

  function isCurrent(url) {
    var abs = resolve(url);
    return !!abs && framable(abs) && sameDoc(abs, current);
  }

  /* ---- In-app refresh -------------------------------------------------
     A browser reload destroys the top document, and Chrome does NOT carry
     user activation across a reload of a document that never received a
     gesture itself (e.g. Home reached via profile click -> intro) — so
     the music would need a tap. Plain F5 / Ctrl+R / Cmd+R is therefore
     handled here: only the framed PAGE reloads; the shell, its single
     audio element and its autoplay permission stay alive, so the song
     keeps playing straight through. Ctrl/Cmd+Shift+R, Ctrl+F5 and the
     browser's toolbar button still do a full native reload (a page cannot
     intercept the toolbar button). */
  function reload() {
    rememberScroll();
    pendingScroll = scrollMap[(current || '').split('#')[0]] || 0;
    try { frame.contentWindow.location.reload(); } catch (e) { window.location.reload(); }
  }
  function onKey(e) {
    var k = (e.key || '').toLowerCase();
    var isReload = (k === 'f5' && !e.ctrlKey && !e.metaKey) ||
                   (k === 'r' && (e.ctrlKey || e.metaKey) && !e.shiftKey);
    if (!isReload || e.altKey) return;
    e.preventDefault();
    reload();
  }
  document.addEventListener('keydown', onKey);

  window.AmourFlixShell = { go: go, isCurrent: isCurrent, reload: reload };

  /* ---- Back / Forward: entries of THIS document, so no reload ---- */
  window.addEventListener('popstate', function () {
    var target = window.location.href;
    if (!framable(target)) { window.location.reload(); return; }
    if (sameDoc(target, current)) return;
    rememberScroll();
    var audio = window.AmourFlixAudio;
    var swap = function () { load(target, true); };
    if (audio && audio.leave) audio.leave(swap); else swap();
  });

  /* ---- frame loaded: keep URL / title / focus in sync ---- */
  frame.addEventListener('load', function () {
    var w = frame.contentWindow, href;
    try { href = w.location.href; } catch (e) { return; }
    if (!href || href === 'about:blank') return;

    if (!framable(href)) {            /* the page sent itself somewhere top-level (lock screen etc.) */
      window.location.replace(href);
      return;
    }
    if (!sameDoc(href, current)) {    /* page navigated itself: mirror it in the address bar */
      current = href;
      try { window.history.replaceState({ af: 1 }, '', href); } catch (e) {}
    }
    try { document.title = w.document.title || 'AmourFlix'; } catch (e) {}
    try { w.focus(); } catch (e) {}
    try { w.document.addEventListener('keydown', onKey); } catch (e) {}

    if (pendingScroll) {
      var y = pendingScroll, tries = 0;
      pendingScroll = 0;
      (function restore() {           /* galleries build asynchronously: retry briefly */
        try { w.scrollTo(0, y); } catch (e) { return; }
        if (++tries < 20 && Math.abs((w.pageYOffset || 0) - y) > 2) setTimeout(restore, 150);
      })();
    }
  });

  /* ---- first load: app.html#<page> (set by the guard / intro) ---- */
  var start = resolve(window.location.hash.slice(1) || DEFAULT);
  if (!framable(start)) start = resolve(DEFAULT);
  try { window.history.replaceState({ af: 1 }, '', start); } catch (e) {}
  current = start;
  frame.src = start;                  /* initial navigation: replaces about:blank, no extra entry */
})();
