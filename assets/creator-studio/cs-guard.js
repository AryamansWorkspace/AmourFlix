/* ================================================================
   CREATOR STUDIO — ACCESS GUARD

   Include as the SECOND <script> in <head> on creator-studio.html,
   right after assets/auth/app-lock-guard.js (which gates the whole
   app first). This guard is a separate, stricter gate on top of that.

   Only Aryaman, and only after performing the 7-tap gesture on the
   home page (home.html sets the sessionStorage flag below right
   before navigating here) may see this page. Typing the URL directly,
   or being logged in as Arshiya, bounces straight back to home.html —
   sessionStorage clears per browser session, so the gesture is the
   only way in, every time, matching the "secret" spirit rather than
   a permanent bypass.

   Self-locating, same technique as app-lock-guard.js: derives the
   site root from this script's own <script src="..."> path.
   ================================================================ */
(function () {
  'use strict';

  /* No localhost special-casing — localhost behaves exactly like Vercel.
     Reaching Creator Studio always requires the hidden 7-tap gesture on
     Home (which sets af_cs_unlocked), on top of the app password. Whether
     the studio can actually EDIT (Live mode) is a separate concern decided
     only by the page's origin (served by the studio server), never here. */
  function authorized() {
    try {
      return localStorage.getItem('user') === 'Aryaman' &&
             sessionStorage.getItem('af_cs_unlocked') === '1';
    } catch (e) {
      return false;
    }
  }

  if (authorized()) return;

  var scriptEl = document.currentScript;
  var src  = scriptEl ? scriptEl.getAttribute('src') : 'assets/creator-studio/cs-guard.js';
  var root = src.replace(/assets\/creator-studio\/cs-guard\.js.*$/, '');

  window.location.replace(root + 'home.html');
})();
