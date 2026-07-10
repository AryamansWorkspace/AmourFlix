/* ================================================================
   AMOURFLIX APP LOCK GUARD

   Include as the FIRST <script> in <head> on every page except
   index.html (index.html hosts the password gate itself and must
   never redirect to itself). If this browser has never unlocked
   the app, sends it back to the site root before anything else on
   the page loads.

   Self-locating: derives the site root from this script's own
   <script src="...">  path, so the identical file works unmodified
   at any folder depth (root pages, seasons/, vault/, ...) — no
   per-page configuration, nothing to update when new pages are
   added.

   Completely independent of the Vault passcode (home.html's
   vault-overlay): separate storage key, separate password, no
   shared functions or state.
   ================================================================ */
(function () {
  'use strict';

  function unlocked() {
    try { return localStorage.getItem('af_app_unlocked') === '1'; } catch (e) { return false; }
  }

  if (unlocked()) return;

  var scriptEl = document.currentScript;
  var src  = scriptEl ? scriptEl.getAttribute('src') : 'assets/auth/app-lock-guard.js';
  var root = src.replace(/assets\/auth\/app-lock-guard\.js.*$/, '');

  window.location.replace(root + 'index.html');
})();
