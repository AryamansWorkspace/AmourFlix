/* ================================================================
   AMOURFLIX — SERVED-ORIGIN FORWARD

   Include as the VERY FIRST <script> in <head> on home.html and
   creator-studio.html (before app-lock-guard.js / cs-guard.js).

   Purpose: guarantee that "launching from Home" ends up in Live mode
   no matter how the page was opened. Creator Studio can only talk to
   the local studio server when it's loaded from that server's http
   origin (http://localhost:4321). If instead this page was opened as a
   local file (file:// — the classic double-click), it can never reach
   the server, so it would sit in Read-Only forever even while the
   server is running.

   This bridges that gap: when the page is on file:// AND the studio
   server is actually up, it forwards to the identical page served by
   the server, so the whole flow (Home -> Creator Studio) continues on
   the one http origin that can go Live.

   Does nothing on the public deployed site (that's https, not file://)
   and nothing when no local server is running (stays put, honestly
   Read-Only). Same default port as start-studio.bat / the server.
   ================================================================ */
(function () {
  'use strict';

  if (location.protocol !== 'file:') return; /* only the local file copy */

  var PORT = 4321; /* keep in sync with scripts/creator-studio-server.js + start-studio.bat */
  var base = 'http://localhost:' + PORT;

  /* These two pages live at the site root, so the served equivalent is
     just <base>/<filename><search><hash>. */
  var file = location.pathname.split('/').pop() || 'home.html';
  var target = base + '/' + file + location.search + location.hash;

  /* Simple GET, no custom headers -> no CORS preflight; the server sends
     Access-Control-Allow-Origin:* so this cross-origin probe is allowed. */
  fetch(base + '/__cs/ping', { cache: 'no-store' })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (data) {
      if (data && data.ok) window.location.replace(target);
    })
    .catch(function () { /* server not running — stay on the file:// copy */ });
})();
