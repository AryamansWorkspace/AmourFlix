/* ================================================================
   AMOURFLIX APP LOCK GUARD  (session-only)

   Include as the FIRST <script> in <head> on every page. On the lock
   page itself (index.html) set `window.__AF_LOCK_PAGE__ = true` BEFORE
   this script so it manages the overlay instead of redirecting to
   itself; every other page redirects here to index.html when the app
   isn't unlocked for the current browser session.

   AUTHENTICATION IS SESSION-ONLY AND NEVER PERSISTED. The unlocked flag
   lives solely in sessionStorage (never localStorage) and nothing else:
     • fresh visit / new tab   -> no flag  -> locked
     • closing & reopening the browser -> sessionStorage cleared -> locked
   The flag persists for the lifetime of the tab session, so moving
   between pages (and refreshing) stays unlocked within that one session.
   There is deliberately NO reload/referrer/navigation-timing logic and
   NO localhost special-casing — localhost behaves exactly like Vercel.

   This is intentionally independent of Creator Studio's "Live" mode:
   whether the studio can edit is decided ONLY by whether the page is
   served from the local studio server (its origin), never by auth.

   The single source of truth is exposed as window.AFAppLock so
   index.html's overlay uses the exact same flag.

   Self-locating: derives the site root from this script's own
   <script src="..."> path, so the identical file works at any depth
   (root pages, seasons/, vault/, ...). Completely independent of the
   Vault passcode (home.html's vault-overlay): separate storage key,
   separate password, no shared functions or state.
   ================================================================ */
(function () {
  'use strict';

  var KEY = 'af_app_unlocked';

  function get() { try { return sessionStorage.getItem(KEY) === '1'; } catch (e) { return false; } }
  function set(on) {
    try { if (on) sessionStorage.setItem(KEY, '1'); else sessionStorage.removeItem(KEY); } catch (e) {}
  }

  window.AFAppLock = {
    isUnlocked: get,
    unlock: function () { set(true); },
    lock: function () { set(false); }
  };

  var scriptEl = document.currentScript;
  var src  = scriptEl ? scriptEl.getAttribute('src') : 'assets/auth/app-lock-guard.js';
  var root = src.replace(/assets\/auth\/app-lock-guard\.js.*$/, '');
  var rootUrl = new URL(root || './', window.location.href).href; /* absolute site root, ends with '/' */
  var framed  = false;
  try { framed = window.top !== window; } catch (e) { framed = true; }

  /* Opened directly as a top-level http(s) page of this site -> belongs in
     the persistent shell (file:// can't frame same-origin pages, and the
     shell / opt-out pages set __AF_NO_SHELL__). */
  var intoShell = !framed && !window.__AF_NO_SHELL__ && /^https?:$/.test(window.location.protocol) &&
                  window.location.href.indexOf(rootUrl) === 0;
  function enterShell() {
    window.__AF_REDIRECTING__ = true; /* audio-manager.js stays inert on this doomed copy */
    window.location.replace(rootUrl + 'app.html#' + window.location.href.slice(rootUrl.length));
  }

  /* The lock page (index.html) shows its own password overlay and must
     never redirect to itself — it just reads AFAppLock state. It is shown
     inside the shell too, so the profile click that starts Home music
     happens in the document that owns the audio element. */
  if (window.__AF_LOCK_PAGE__) { if (intoShell) enterShell(); return; }

  if (get()) {
    /* Unlocked. A page opened directly (typed URL, refresh, bookmark,
       external link) is moved into the persistent shell (app.html) so the
       music element lives in a document that survives navigation. The
       visible URL stays the page's own (the shell restores it). Pages that
       must stay standalone set __AF_NO_SHELL__ (the shell itself);
       file:// can't frame same-origin pages, so it stays standalone. */
    if (intoShell) enterShell();
    return; /* unlocked this session — allow the page */
  }

  /* Locked: send to the password screen before anything else paints.
     (A framed page redirects the WHOLE window, not just its own frame.) */
  var lockTarget = rootUrl + 'index.html';
  try { (framed ? window.top : window).location.replace(lockTarget); }
  catch (e) { window.location.replace(lockTarget); }
})();
