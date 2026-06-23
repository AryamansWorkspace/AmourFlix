/* ================================================================
   AMOURFLIX SIDEBAR ENGINE — sidebar.js
   Shared between index.html and vault.html.

   Pages wire up context by adding/omitting the "active" class
   on #sidebarHome and #sidebarVault.
   ================================================================ */
(function () {
  'use strict';

  var trigger = document.getElementById('sidebarTrigger');
  var sidebar = document.getElementById('sidebar');
  var dim     = document.getElementById('sidebarDim');

  if (!trigger || !sidebar || !dim) return;

  /* ================================================================
     OPEN / CLOSE
     ================================================================ */
  function openSidebar() {
    sidebar.classList.add('sidebar-open');
    trigger.classList.add('active');
    dim.classList.add('active');
  }

  function closeSidebar() {
    sidebar.classList.remove('sidebar-open');
    trigger.classList.remove('active');
    dim.classList.remove('active');
  }

  trigger.addEventListener('click', function () {
    sidebar.classList.contains('sidebar-open') ? closeSidebar() : openSidebar();
  });

  dim.addEventListener('click', closeSidebar);

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && sidebar.classList.contains('sidebar-open')) closeSidebar();
  });

  /* ================================================================
     NAV ITEMS
     ================================================================ */

  /* HOME — navigates away if not already on home */
  var homeItem = document.getElementById('sidebarHome');
  if (homeItem && !homeItem.classList.contains('active')) {
    homeItem.addEventListener('click', function () {
      closeSidebar();
      if (window.AmourFlixAudio && AmourFlixAudio.navigateTo) {
        AmourFlixAudio.navigateTo('index.html');
      } else {
        window.location.href = 'index.html';
      }
    });
  }

  /* THE VAULT — opens keypad modal if on home page */
  var vaultItem = document.getElementById('sidebarVault');
  if (vaultItem && !vaultItem.classList.contains('active')) {
    vaultItem.addEventListener('click', function () {
      closeSidebar();
      if (typeof openVault === 'function') openVault();
    });
  }

  /* SWITCH PROFILE — navigate to profiles.html (same flow as fresh launch) */
  var switchItem = document.getElementById('sidebarSwitchProfile');
  if (switchItem) {
    switchItem.addEventListener('click', function () {
      closeSidebar();
      if (window.AmourFlixAudio && AmourFlixAudio.navigateTo) {
        AmourFlixAudio.navigateTo('profiles.html');
      } else {
        window.location.href = 'profiles.html';
      }
    });
  }

  /* ================================================================
     MEDIA COUNTS
     ================================================================ */
  if (window.AF_MEDIA) {
    var s = AF_MEDIA.scenes     || 0;
    var c = AF_MEDIA.cinematics || 0;
    var scenesEl     = document.getElementById('sidebarScenes');
    var cinematicsEl = document.getElementById('sidebarCinematics');
    if (scenesEl)     scenesEl.textContent     = s > 0 ? s : '—';
    if (cinematicsEl) cinematicsEl.textContent = c > 0 ? c : '—';
  }

})();
