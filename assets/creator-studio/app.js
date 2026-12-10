/* ================================================================
   CREATOR STUDIO — APP SHELL / ROUTER

   Tracks the active panel, mounts it into #cs-root, shows a passive
   server-status indicator, and owns the DirtyGuard — the single place
   that knows whether the current panel has unsaved edits, used to
   intercept navigation, the Exit link, and Ctrl+S.

   There is no "connect folder" flow anymore. Creator Studio is a local
   editor: the small studio server (start-studio.bat / `npm run studio`)
   gives it real disk access, so saves and uploads just work. When that
   server isn't running the whole Studio is a clean read-only view — the
   indicator says so, and no editing control pretends otherwise.
   ================================================================ */
(function () {
  'use strict';

  var UI = window.CSUIKit;
  var SV = window.CSServer;
  var root = document.getElementById('cs-root');
  if (!root) return;

  /* ================================================================
     DIRTY GUARD — a panel calls registerDirtyState({isDirty, save})
     when it has editable, savable content (currently Featured Moments).
     Anything that leaves that panel — Home cards, the back button, the
     Exit link, switching seasons inside the same panel — routes through
     guardedProceed() so edits are never silently lost.
     ================================================================ */
  var _dirtyState = null;

  function registerDirtyState(handlers) { _dirtyState = handlers; }
  function clearDirtyState() { _dirtyState = null; }

  function guardedProceed(proceedFn) {
    if (_dirtyState && _dirtyState.isDirty()) {
      UI.confirmUnsavedChanges({
        onSave: function () {
          _dirtyState.save(function () {
            clearDirtyState();
            proceedFn();
          });
        },
        onDiscard: function () {
          clearDirtyState();
          proceedFn();
        },
        onCancel: function () {}
      });
    } else {
      proceedFn();
    }
  }

  function navigate(key, arg) {
    guardedProceed(function () {
      window.CSPanels.render(key, root, navigate, arg);
      window.scrollTo(0, 0);
    });
  }

  /* ---- Ctrl/Cmd+S — saves the current panel if it registered a saver ---- */
  document.addEventListener('keydown', function (e) {
    var isSaveCombo = (e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S');
    if (!isSaveCombo) return;
    e.preventDefault();
    if (_dirtyState && _dirtyState.save) {
      _dirtyState.save(function () {});
    }
  });

  /* ---- Exit link — a real navigation away from the Studio, also guarded ---- */
  var exitLink = document.querySelector('.cs-exit');
  if (exitLink) {
    exitLink.addEventListener('click', function (e) {
      e.preventDefault();
      var href = exitLink.getAttribute('href');
      guardedProceed(function () {
        if (window.AmourFlixAudio) { AmourFlixAudio.navigateTo(href); } else { window.location.href = href; }
      });
    });
  }

  /* ---- Passive server-status indicator ----
     Not a button — nothing to click, nothing to connect. It just tells
     the truth: editing is live, or the Studio is read-only until the
     local server is started. */
  var statusEl = document.getElementById('csServerStatus');
  function refreshStatus() {
    if (!statusEl) return;
    if (SV.isAvailable()) {
      statusEl.textContent = '🟢 Editing Live';
      statusEl.title = 'Connected to the local studio server — saves and uploads write straight to disk.\n' +
        (SV.getVersion() || 'unknown version') +
        '\nIf you just had Claude Code change server code and things seem stuck, fully close the studio server window and run it again — Node does not reload code changes on its own.';
      statusEl.className = 'cs-connect-indicator cs-connect-active';
    } else {
      statusEl.textContent = '⚪ Read-Only';
      statusEl.title = 'Start the studio server (start-studio.bat or npm run studio) to edit and upload.';
      statusEl.className = 'cs-connect-indicator';
    }
  }

  window.CSStudio = {
    navigate: navigate,
    guardedProceed: guardedProceed,
    registerDirtyState: registerDirtyState,
    clearDirtyState: clearDirtyState,
    refreshStatus: refreshStatus,
    serverAvailable: function () { return SV.isAvailable(); }
  };

  /* Probe the server once, then render. Everything downstream reads
     SV.isAvailable() synchronously. */
  SV.init().then(function () {
    refreshStatus();
    navigate('home');
  });
})();
