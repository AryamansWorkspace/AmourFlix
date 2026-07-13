/* ================================================================
   CREATOR STUDIO — PANELS  (v3.0 — local-editor model)

   Creator Studio behaves like a local editor, not a browser file
   manager. When the studio server is running (start-studio.bat /
   `npm run studio`) every edit writes straight to disk — Save persists
   meta.json, Upload drops a PNG into the decoration folder, the folder
   contents ARE the pool. When it isn't running the whole Studio is a
   clean read-only view built from the committed manifests, with Save
   and Upload plainly disabled — never a fake success, never a permission
   prompt, never a "connect folder" step.

   One render function per screen, all built from CSUIKit components and
   CSBackend/CSServer data. app.js's router calls CSPanels.render(...).
   ================================================================ */
window.CSPanels = (function () {
  'use strict';

  var UI = window.CSUIKit;
  var BE = window.CSBackend;
  var SV = window.CSServer;

  function panelShell(container) {
    container.innerHTML = '';
    var panel = UI.el('div', 'cs-panel');
    container.appendChild(panel);
    return panel;
  }

  /* ================================================================
     HOME — 6 cards.
     ================================================================ */
  function renderHome(container, navigate) {
    var panel = panelShell(container);

    var live = SV.isAvailable();

    var header = UI.el('div', 'cs-header');
    header.appendChild(UI.el('div', 'cs-header-eyebrow', 'AMOURFLIX'));
    header.appendChild(UI.el('h1', 'cs-title', 'CREATOR STUDIO'));
    header.appendChild(UI.el('p', 'cs-subtitle', 'AmourFlix Internal Production Suite'));

    var statusLine = UI.el('div', 'cs-header-status');
    statusLine.appendChild(UI.el('span', 'cs-header-status-item' + (live ? ' cs-header-status-ok' : ''), live ? '🟢 Editing Live' : '⚪ Read-Only'));
    statusLine.appendChild(UI.el('span', 'cs-header-status-sep', '·'));
    statusLine.appendChild(UI.el('span', 'cs-header-status-item', 'Creator Studio v3.0'));
    statusLine.appendChild(UI.el('span', 'cs-header-status-sep', '·'));
    statusLine.appendChild(UI.el('span', 'cs-header-status-item', live ? 'Saves write to disk' : 'Start the studio server to edit'));
    header.appendChild(statusLine);

    header.appendChild(UI.el('div', 'cs-divider'));
    panel.appendChild(header);

    var grid = UI.el('div', 'cs-grid');
    var cards = [
      { icon: '🎬', title: 'Seasons', subtitle: 'Create & manage', key: 'seasons' },
      { icon: '🎞', title: 'Vault', subtitle: 'Create & manage', key: 'vault' },
      { icon: '⭐', title: 'Featured Moments', subtitle: 'Edit highlights', key: 'moments' },
      { icon: '🖼', title: 'Gallery', subtitle: 'Photos & videos', key: 'gallery' },
      { icon: '🎨', title: 'Decorations', subtitle: 'Sticker catalog', key: 'decor' },
      { icon: '⚙', title: 'Settings', subtitle: 'Preferences & tools', key: 'settings' }
    ];
    cards.forEach(function (c, i) {
      var card = UI.buildGlassCard({
        icon: c.icon, title: c.title, subtitle: c.subtitle,
        onClick: function () { navigate(c.key); }
      });
      card.style.animationDelay = (i * 0.05) + 's';
      grid.appendChild(card);
    });
    panel.appendChild(grid);
  }

  /* Simple image-existence probe — used for the Season Card / Title
     Image checklist items (no manifest involved, just "does it load"). */
  function checkImageExists(src) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () { resolve(true); };
      img.onerror = function () { resolve(false); };
      img.src = src;
    });
  }

  function setChecklistOk(item) {
    item.classList.add('cs-checklist-ok');
    item.classList.remove('cs-checklist-missing');
    item.querySelector('.cs-checklist-icon').textContent = '✔';
  }

  /* ================================================================
     SEASON CARD — title + a plain-language media checklist + Open/Edit.
     ================================================================ */
  function buildSeasonCard(entry, opts) {
    var card = UI.el('div', 'cs-list-row');
    var left = UI.el('div');
    var titleRow = UI.el('div');
    var titleSpan = UI.el('span', 'cs-list-row-title', entry.title);
    titleRow.appendChild(titleSpan);
    titleRow.appendChild(UI.buildStatusTag(true));
    left.appendChild(titleRow);

    var checklist = UI.buildChecklistRow();
    var coverItem = UI.buildChecklistCheckItem('Season Card', false);
    var logoItem = UI.buildChecklistCheckItem('Title Image', false);
    var photoItem = UI.buildChecklistCountItem('📸', '—', 'Photos');
    var videoItem = UI.buildChecklistCountItem('🎥', '—', 'Videos');
    var momentItem = UI.buildChecklistCountItem('⭐', String(opts.momentsCount), 'Moments');
    [coverItem, logoItem, photoItem, videoItem, momentItem].forEach(function (i) { checklist.appendChild(i); });
    left.appendChild(checklist);
    card.appendChild(left);

    var actions = UI.el('div', 'cs-list-row-actions');
    actions.appendChild(UI.buildButton('Open', { variant: 'secondary', onClick: opts.onOpen }));
    actions.appendChild(UI.buildButton('Edit', { variant: 'secondary', onClick: opts.onEdit }));
    card.appendChild(actions);

    opts.getManifest().then(function (manifest) {
      var split = BE.splitMedia(manifest);
      photoItem.querySelector('.cs-checklist-label').textContent = split.photos.length + ' Photos';
      videoItem.querySelector('.cs-checklist-label').textContent = split.videos.length + ' Videos';
    }).catch(function () {
      photoItem.querySelector('.cs-checklist-label').textContent = '– Photos';
      videoItem.querySelector('.cs-checklist-label').textContent = '– Videos';
    });

    checkImageExists('assets/carousel/' + entry.poster).then(function (ok) { if (ok) setChecklistOk(coverItem); });
    checkImageExists('assets/profiles/logo_' + entry.poster).then(function (ok) { if (ok) setChecklistOk(logoItem); });

    /* With the server running, live meta.json is the source of truth —
       a just-saved title/moment count shows here without leaving the list. */
    if (SV.isAvailable()) {
      SV.readMeta('season', entry.id).then(function (meta) {
        if (!meta) return;
        if (meta.title) titleSpan.textContent = meta.title;
        if (Array.isArray(meta.featuredMoments)) {
          momentItem.querySelector('.cs-checklist-label').textContent = meta.featuredMoments.length + ' Moments';
        }
      }).catch(function () {});
    }

    return card;
  }

  /* ================================================================
     LOCAL-ONLY CARD — a folder that exists on disk (Create just wrote
     it) but isn't in the committed registry yet.
     ================================================================ */
  function buildUnpublishedCard(id, basePath, onEdit) {
    var card = UI.el('div', 'cs-list-row');
    var left = UI.el('div');
    var titleRow = UI.el('div');
    titleRow.appendChild(UI.el('span', 'cs-list-row-title', id));
    titleRow.appendChild(UI.buildStatusTag(false));
    left.appendChild(titleRow);

    var checklist = UI.buildChecklistRow();
    var photoItem = UI.buildChecklistCountItem('📸', '—', 'Photos');
    var videoItem = UI.buildChecklistCountItem('🎥', '—', 'Videos');
    checklist.appendChild(photoItem);
    checklist.appendChild(videoItem);
    left.appendChild(checklist);
    card.appendChild(left);

    BE.fetchJSON(basePath + id + '/manifest.json').then(function (manifest) {
      var split = BE.splitMedia(manifest);
      photoItem.querySelector('.cs-checklist-label').textContent = split.photos.length + ' Photos';
      videoItem.querySelector('.cs-checklist-label').textContent = split.videos.length + ' Videos';
    }).catch(function () {});

    if (onEdit) {
      var actions = UI.el('div', 'cs-list-row-actions');
      actions.appendChild(UI.buildButton('Edit', { variant: 'secondary', onClick: onEdit }));
      card.appendChild(actions);
    }
    return card;
  }

  /* Lists on-disk folders (server only) and appends a card for each one
     NOT already in the committed registry. */
  function appendUnpublishedEntries(list, type, knownIds, buildCard) {
    if (!SV.isAvailable()) return;
    SV.listDirs(type).then(function (dirs) {
      dirs.filter(function (name) { return knownIds.indexOf(name) === -1; })
        .forEach(function (name) { list.appendChild(buildCard(name)); });
    }).catch(function () {});
  }

  /* ================================================================
     SEASONS
     ================================================================ */
  function renderSeasonManager(container, navigate) {
    var panel = panelShell(container);
    panel.appendChild(UI.buildSectionHeader('SEASONS', 'Create a season or touch up an existing one', function () { navigate('home'); }));
    var body = UI.el('div', 'cs-panel-body');
    panel.appendChild(body);

    function showList() {
      body.innerHTML = '';
      body.appendChild(UI.buildButton('+ Create Season', { variant: 'primary', onClick: showCreate }));

      var list = UI.el('div', 'cs-list');
      body.appendChild(list);

      var seasons = BE.getSeasons();
      if (!seasons.length) { list.appendChild(UI.buildEmptyState('No seasons yet.', '🎬')); }

      seasons.forEach(function (s) {
        list.appendChild(buildSeasonCard(s, {
          momentsCount: s.moments.length,
          getManifest: function () { return BE.getSeasonManifest(s.id); },
          onOpen: function () { window.open(s.url, '_blank'); },
          onEdit: function () { navigate('moments', s.id); }
        }));
      });

      appendUnpublishedEntries(list, 'season', seasons.map(function (s) { return s.id; }), function (id) {
        return buildUnpublishedCard(id, 'assets/seasons/', function () { navigate('moments', id); });
      });
    }

    function showCreate() {
      body.innerHTML = '';
      var info = BE.prepareCreateSeason();

      var numberField = UI.el('div', 'cs-field');
      numberField.appendChild(UI.el('label', 'cs-field-label', 'Season Number (auto)'));
      var numVal = UI.el('div', 'cs-stat-num', String(info.n));
      numVal.style.fontSize = '22px';
      numberField.appendChild(numVal);
      body.appendChild(numberField);

      var titleField = UI.buildTextField({ label: 'Season Title', value: info.defaultTitle });
      body.appendChild(titleField);

      body.appendChild(UI.el('label', 'cs-field-label', 'Featured Moments'));
      var chipEditor = UI.buildChipEditor([], { placeholder: 'Add a moment…' });
      body.appendChild(chipEditor);

      var live = SV.isAvailable();

      var generateBtn = UI.buildButton('Generate', { variant: 'primary', onClick: onGenerate });
      var btnRow = UI.el('div', 'cs-command-row');
      btnRow.appendChild(generateBtn);
      btnRow.appendChild(UI.buildButton('Cancel', { variant: 'secondary', onClick: showList }));
      body.appendChild(btnRow);

      function onGenerate() {
        if (!live) { showGenerated(info, false); return; }
        generateBtn.disabled = true;
        generateBtn.textContent = 'Creating…';
        SV.createSeason().then(function (result) {
          var id = result.id || info.id;
          var n = result.n || info.n;
          var moments = chipEditor.getValue();
          var titleVal = titleField.inputEl.value.trim() || info.defaultTitle;
          var savedInfo = { id: id, n: n, shortId: 's' + n };
          if (moments.length || titleVal !== info.defaultTitle) {
            return SV.writeMeta('season', id, { title: titleVal, featuredMoments: moments })
              .then(function () { showGenerated(savedInfo, true); });
          }
          showGenerated(savedInfo, true);
        }).catch(function (err) {
          generateBtn.disabled = false;
          generateBtn.textContent = 'Generate';
          UI.showToast('Could not create season — ' + (err && err.message ? err.message : 'unknown error'));
        });
      }

      function showGenerated(seasonInfo, createdOnDisk) {
        body.innerHTML = '';

        var gitCmd = 'git add .\ngit commit -m "Add ' + seasonInfo.id + '"\ngit push';
        var folderPath = 'assets/seasons/' + seasonInfo.id + '/';
        var steps = [];

        if (!createdOnDisk) {
          var cmd = 'node scripts/new-season.js ' + seasonInfo.n;
          steps.push({ label: 'Run this command', detail: cmd, copyButton: { getText: function () { return cmd; }, toastMessage: 'Command copied' } });
        }
        steps.push({ label: 'Upload Season Card', detail: 'assets/carousel/' + seasonInfo.shortId + '.jpg' });
        steps.push({ label: 'Upload Title Image', detail: 'assets/profiles/logo_' + seasonInfo.shortId + '.jpg' });
        steps.push({ label: 'Upload Photos & Videos', detail: folderPath });
        steps.push({ label: 'Publish', detail: gitCmd });

        var actions = [];
        if (createdOnDisk) actions.push(UI.buildOpenFolderButton(folderPath));
        actions.push(UI.buildCopyButton('📋 Copy Git Commands', function () { return gitCmd; }, { variant: 'secondary', toastMessage: 'Git commands copied' }));
        actions.push(UI.buildButton('✓ Done', { variant: 'primary', onClick: showList }));

        body.appendChild(UI.buildCompletionCard({
          title: createdOnDisk ? ('✓ Season ' + seasonInfo.n + ' Created') : ('Season ' + seasonInfo.n + ' — Ready to Create'),
          steps: steps,
          actions: actions
        }));
      }
    }

    showList();
  }

  /* ================================================================
     VAULT
     ================================================================ */
  function renderVaultManager(container, navigate) {
    var panel = panelShell(container);
    panel.appendChild(UI.buildSectionHeader('VAULT', 'Create a vault category or touch up an existing one', function () { navigate('home'); }));
    var body = UI.el('div', 'cs-panel-body');
    panel.appendChild(body);

    function showList() {
      body.innerHTML = '';
      body.appendChild(UI.buildButton('+ Create Vault Category', { variant: 'primary', onClick: showCreate }));

      var list = UI.el('div', 'cs-list');
      body.appendChild(list);

      var vaults = BE.getVaults();
      if (!vaults.length) { list.appendChild(UI.buildEmptyState('No vault categories yet.', '🎞')); }

      vaults.forEach(function (v) {
        var row = UI.el('div', 'cs-list-row');
        var left = UI.el('div');
        var titleRow = UI.el('div');
        titleRow.appendChild(UI.el('span', 'cs-list-row-title', v.title));
        titleRow.appendChild(UI.buildStatusTag(true));
        left.appendChild(titleRow);

        var checklist = UI.buildChecklistRow();
        var coverItem = UI.buildChecklistCheckItem('Cover Image', false);
        var logoItem = UI.buildChecklistCheckItem('Title Image', false);
        var photoItem = UI.buildChecklistCountItem('📸', '—', 'Photos');
        var videoItem = UI.buildChecklistCountItem('🎥', '—', 'Videos');
        [coverItem, logoItem, photoItem, videoItem].forEach(function (i) { checklist.appendChild(i); });
        left.appendChild(checklist);
        row.appendChild(left);

        var actions = UI.el('div', 'cs-list-row-actions');
        actions.appendChild(UI.buildButton('Open', { variant: 'secondary', onClick: function () { window.open(v.page, '_blank'); } }));
        row.appendChild(actions);
        list.appendChild(row);

        BE.getVaultManifest(v.id).then(function (manifest) {
          var split = BE.splitMedia(manifest);
          photoItem.querySelector('.cs-checklist-label').textContent = split.photos.length + ' Photos';
          videoItem.querySelector('.cs-checklist-label').textContent = split.videos.length + ' Videos';
        }).catch(function () {
          photoItem.querySelector('.cs-checklist-label').textContent = '– Photos';
          videoItem.querySelector('.cs-checklist-label').textContent = '– Videos';
        });

        checkImageExists('assets/vault/covers/' + v.poster).then(function (ok) { if (ok) setChecklistOk(coverItem); });
        checkImageExists('assets/profiles/' + v.id.replace(/-/g, '') + '.png').then(function (ok) { if (ok) setChecklistOk(logoItem); });
      });

      appendUnpublishedEntries(list, 'vault', vaults.map(function (v) { return v.id; }), function (id) {
        return buildUnpublishedCard(id, 'assets/vault/', null);
      });
    }

    function showCreate() {
      body.innerHTML = '';
      var titleField = UI.buildTextField({ label: 'Category Title', placeholder: 'e.g. Our Wedding' });
      body.appendChild(titleField);

      var idPreview = UI.el('div', 'cs-field');
      idPreview.appendChild(UI.el('label', 'cs-field-label', 'Slug (auto)'));
      var idValue = UI.el('div', 'cs-stat-num', '—');
      idValue.style.fontSize = '18px';
      idPreview.appendChild(idValue);
      body.appendChild(idPreview);

      var cmdHolder = UI.el('div');
      body.appendChild(cmdHolder);

      var live = SV.isAvailable();
      var generateBtn = null;

      function update() {
        var info = BE.prepareCreateVault(titleField.inputEl.value);
        idValue.textContent = info.id || '—';
        cmdHolder.innerHTML = '';
        if (!info.valid) return;

        if (live) {
          generateBtn = UI.buildButton('Generate', {
            variant: 'primary',
            onClick: function () { onGenerate(info); }
          });
          cmdHolder.appendChild(UI.el('div', 'cs-hint', 'Creates vault/' + info.id + '.html, assets/vault/' + info.id + '/, and assets/audio/vault/' + info.id + '/ — directly on disk.'));
          cmdHolder.appendChild(generateBtn);
        } else {
          cmdHolder.appendChild(UI.buildCommandPanel(info.command, {
            note: 'Read-only — start the studio server to create directly, or run this in a terminal.'
          }));
        }
      }
      titleField.inputEl.addEventListener('input', update);
      update();

      function onGenerate(info) {
        generateBtn.disabled = true;
        generateBtn.textContent = 'Creating…';
        SV.createVault(info.title).then(function () {
          UI.showToast('✓ ' + info.title + ' created on disk');
          body.innerHTML = '';

          var galleryPath = 'assets/vault/' + info.id + '/';
          var gitCmd = 'git add .\ngit commit -m "Add ' + info.id + '"\ngit push';
          var steps = [
            { label: 'Upload Cover Image', detail: 'assets/vault/covers/' + info.id + '.jpg' },
            { label: 'Upload Title Image', detail: 'assets/profiles/' + info.idNoHyphens + '.png' },
            { label: 'Upload Photos & Videos', detail: galleryPath },
            { label: 'Upload Songs', detail: 'assets/audio/vault/' + info.id + '/' },
            { label: 'Publish', detail: gitCmd }
          ];
          var actions = [
            UI.buildOpenFolderButton(galleryPath),
            UI.buildCopyButton('📋 Copy Git Commands', function () { return gitCmd; }, { variant: 'secondary', toastMessage: 'Git commands copied' }),
            UI.buildButton('✓ Done', { variant: 'primary', onClick: showList })
          ];

          body.appendChild(UI.buildCompletionCard({ title: '✓ ' + info.title + ' Created', steps: steps, actions: actions }));
        }).catch(function (err) {
          generateBtn.disabled = false;
          generateBtn.textContent = 'Generate';
          UI.showToast('Could not create — ' + (err && err.message ? err.message : 'unknown error'));
        });
      }

      var btnRow = UI.el('div', 'cs-command-row');
      btnRow.appendChild(UI.buildButton('Cancel', { variant: 'secondary', onClick: showList }));
      body.appendChild(btnRow);
    }

    showList();
  }

  /* ================================================================
     FEATURED MOMENTS — season picker + shared chip editor. Saved
     straight to meta.json. Reloading and switching seasons restore
     exactly what's on disk; the Save button is always present and is
     enabled precisely when there are changes to save.
     ================================================================ */
  function renderFeaturedMoments(container, navigate, initialSeasonId) {
    var panel = panelShell(container);
    panel.appendChild(UI.buildSectionHeader('FEATURED MOMENTS', 'Saved straight to meta.json — seasons.js is never touched', function () { navigate('home'); }));
    var body = UI.el('div', 'cs-panel-body');
    panel.appendChild(body);

    var seasons = BE.getSeasons();
    if (!seasons.length) { body.appendChild(UI.buildEmptyState('No seasons yet.', '⭐')); return; }

    var editorHolder = UI.el('div');
    var currentId = initialSeasonId || seasons[0].id;

    var picker = UI.buildPillPicker(seasons.map(function (s) { return { id: s.id, label: s.title }; }), {
      initial: currentId,
      onSelect: function (id) {
        /* Switching seasons discards whatever's mid-edit unless saved
           first — same guard as leaving the panel entirely. */
        window.CSStudio.guardedProceed(function () {
          currentId = id;
          renderEditor(id);
        });
      }
    });
    body.appendChild(picker);
    body.appendChild(editorHolder);

    function renderEditor(id) {
      window.CSStudio.clearDirtyState();
      editorHolder.innerHTML = '';
      editorHolder.appendChild(UI.el('div', 'cs-hint', 'Loading…'));

      var season = seasons.filter(function (s) { return s.id === id; })[0];
      var live = SV.isAvailable();

      /* With the server up, the LIVE meta.json on disk is the source of
         truth (not the committed registry) — that's what makes "refresh
         and it's still there" true for changes saved but not yet committed. */
      var loadPromise = live
        ? SV.readMeta('season', id).catch(function () { return null; })
        : Promise.resolve(null);

      loadPromise.then(function (liveMeta) {
        editorHolder.innerHTML = '';

        var initialTitle = (liveMeta && liveMeta.title) || season.title;
        var initialMoments = (liveMeta && liveMeta.featuredMoments) || season.moments.slice();

        if (!live) { renderReadOnly(initialTitle, initialMoments); return; }
        renderEditable(id, season, initialTitle, initialMoments);
      });
    }

    /* ---- Read-only view (server not running) ---- */
    function renderReadOnly(title, moments) {
      editorHolder.appendChild(UI.buildInfoCard('Read-Only — start the studio server to edit', [
        'Run start-studio.bat (or npm run studio) and reopen Creator Studio to add, remove, reorder, and save moments directly to meta.json.',
        'Below is the current published version.'
      ]));

      editorHolder.appendChild(UI.el('label', 'cs-field-label', 'Season Title'));
      editorHolder.appendChild(UI.el('div', 'cs-readonly-value', title));

      editorHolder.appendChild(UI.el('label', 'cs-field-label', 'Featured Moments'));
      if (!moments.length) { editorHolder.appendChild(UI.buildEmptyState('No featured moments yet.')); return; }
      var chipRow = UI.el('div', 'cs-chip-row');
      moments.forEach(function (text) {
        var chip = UI.el('div', 'cs-chip');
        chip.appendChild(UI.el('span', 'cs-chip-text', text));
        chipRow.appendChild(chip);
      });
      editorHolder.appendChild(chipRow);
    }

    /* ---- Editable view (server running) ---- */
    function renderEditable(id, season, initialTitle, initialMoments) {
      var savedSnapshot = { title: initialTitle, moments: initialMoments.slice() };

      var statusPill = UI.el('div', 'cs-save-status cs-save-status-clean', '✓ All Changes Saved');
      editorHolder.appendChild(statusPill);

      var titleField = UI.buildTextField({ label: 'Season Title', value: initialTitle, onInput: function () { checkDirty(); } });
      editorHolder.appendChild(titleField);

      editorHolder.appendChild(UI.el('label', 'cs-field-label', 'Featured Moments'));
      var chipEditor = UI.buildChipEditor(initialMoments, { onChange: function () { checkDirty(); } });
      editorHolder.appendChild(chipEditor);

      if (!initialMoments.length) editorHolder.appendChild(UI.buildEmptyState('No featured moments yet.'));

      /* Everything editable funnels through one object — adding a future
         field just means adding one key here and to the form above. */
      function collectFormData() {
        return { title: titleField.inputEl.value.trim() || season.title, featuredMoments: chipEditor.getValue() };
      }

      function isDirty() {
        var data = collectFormData();
        return data.title !== savedSnapshot.title || JSON.stringify(data.featuredMoments) !== JSON.stringify(savedSnapshot.moments);
      }

      function checkDirty() {
        var dirty = isDirty();
        statusPill.textContent = dirty ? '● Unsaved Changes' : '✓ All Changes Saved';
        statusPill.className = 'cs-save-status ' + (dirty ? 'cs-save-status-dirty' : 'cs-save-status-clean');
        saveBtn.disabled = !dirty; /* enabled precisely when there's something to save */
      }

      /* Server-side write is already verified (writes, reads back, compares)
         before it reports ok — so a resolved promise genuinely means saved. */
      function doSave(onDone) {
        onDone = onDone || function () {};
        if (!isDirty()) { onDone(); return; }
        var data = collectFormData();
        saveBtn.disabled = true;
        saveBtn.textContent = 'Saving…';
        SV.writeMeta('season', id, { title: data.title, featuredMoments: data.featuredMoments }).then(function () {
          UI.showToast('✓ Saved');
          window.CSStudio.clearDirtyState();
          /* Re-render from the just-saved disk content — guarantees what's
             on screen matches what's truly saved, and resets the Save button. */
          renderEditor(id);
          onDone();
        }).catch(function () {
          saveBtn.textContent = '💾 Save';
          saveBtn.disabled = false;
          UI.showToast('Unable to save — check the studio server is running.');
          onDone();
        });
      }

      var saveBtn = UI.buildButton('💾 Save', { variant: 'primary', onClick: function () { doSave(); } });
      var actionsRow = UI.el('div', 'cs-command-row');
      actionsRow.appendChild(saveBtn);
      editorHolder.appendChild(actionsRow);

      /* Register with the DirtyGuard so leaving this panel (Home cards,
         back nav, Exit, Ctrl+S) never silently drops an edit. */
      window.CSStudio.registerDirtyState({ isDirty: isDirty, save: doSave });

      checkDirty();
    }

    renderEditor(currentId);
  }

  /* ================================================================
     GALLERY — thumbnails-first, read-only. Thumbnails work whenever
     the files are reachable (served by the studio server or a static
     host); counts alone still show otherwise.
     ================================================================ */
  function renderGalleryManager(container, navigate) {
    var panel = panelShell(container);
    panel.appendChild(UI.buildSectionHeader('GALLERY', 'Photos & videos per season', function () { navigate('home'); }));
    var body = UI.el('div', 'cs-panel-body');
    panel.appendChild(body);

    var seasons = BE.getSeasons();
    if (!seasons.length) { body.appendChild(UI.buildEmptyState('No seasons yet.', '🖼')); return; }

    var statsRow = UI.el('div', 'cs-stats-row');
    var actionsRow = UI.el('div', 'cs-command-row');
    var thumbGrid = UI.el('div', 'cs-thumb-grid');

    var picker = UI.buildPillPicker(seasons.map(function (s) { return { id: s.id, label: s.title }; }), {
      onSelect: function (id) { loadSeason(id); }
    });
    body.appendChild(picker);
    body.appendChild(actionsRow);
    body.appendChild(statsRow);
    body.appendChild(thumbGrid);

    function loadSeason(id) {
      statsRow.innerHTML = '';
      thumbGrid.innerHTML = '';
      actionsRow.innerHTML = '';
      var season = seasons.filter(function (s) { return s.id === id; })[0];

      actionsRow.appendChild(UI.buildButton('Refresh', { variant: 'secondary', onClick: function () { loadSeason(id); } }));
      actionsRow.appendChild(UI.buildButton('Preview Gallery', { variant: 'primary', onClick: function () { window.open(season.url, '_blank'); } }));

      BE.getSeasonManifest(id).then(function (manifest) {
        var split = BE.splitMedia(manifest);
        statsRow.appendChild(UI.buildStatTile(split.photos.length, '📸 Photos'));
        statsRow.appendChild(UI.buildStatTile(split.videos.length, '🎥 Videos'));

        if (!manifest.length) { thumbGrid.appendChild(UI.buildEmptyState('No media yet. Drop photos or videos into this season’s folder.')); return; }

        manifest.slice(0, 24).forEach(function (file) {
          var thumb = UI.el('div', 'cs-thumb');
          if (/\.(mp4|mov|webm)$/i.test(file)) {
            var video = document.createElement('video');
            video.src = 'assets/seasons/' + id + '/' + file;
            video.muted = true;
            video.onerror = function () { thumb.appendChild(UI.el('div', 'cs-dropzone-label', '🎥')); };
            thumb.appendChild(video);
          } else {
            var img = document.createElement('img');
            img.src = 'assets/seasons/' + id + '/' + file;
            img.alt = '';
            img.onerror = function () { thumb.innerHTML = ''; thumb.appendChild(UI.el('div', 'cs-dropzone-label', '📸')); };
            thumb.appendChild(img);
          }
          thumbGrid.appendChild(thumb);
        });
      }).catch(function () {
        statsRow.appendChild(UI.buildStatTile('—', '📸 Photos'));
        statsRow.appendChild(UI.buildStatTile('—', '🎥 Videos'));
        thumbGrid.appendChild(UI.buildEmptyState('Start the studio server to see thumbnails.'));
      });
    }

    loadSeason(seasons[0].id);
  }

  /* ================================================================
     DECORATIONS — a normal upload experience for the two sticker pools.
     The folder's contents ARE the pool: with the server running, each
     grid is a live scan of assets/gallery/decor/ (season) or
     assets/gallery/decor-vault/ (vault), so a PNG added or deleted in
     Explorer shows up / disappears on the next refresh automatically.
     Upload drops the PNG straight into that folder — no folder picker,
     no permission, no reconnect.
     ================================================================ */
  function renderDecorations(container, navigate) {
    var panel = panelShell(container);
    panel.appendChild(UI.buildSectionHeader('DECORATIONS', 'Upload a PNG or WebP to a pool below — the folder’s contents are the whole pool, automatically', function () { navigate('home'); }));
    var body = UI.el('div', 'cs-panel-body');
    panel.appendChild(body);

    var live = SV.isAvailable();

    if (!live) {
      body.appendChild(UI.buildInfoCard('Read-Only — start the studio server to upload', [
        'Run start-studio.bat (or npm run studio) and reopen Creator Studio to upload or delete decorations directly.',
        'Below is the current published catalog.'
      ]));
    }

    var topRow = UI.el('div', 'cs-command-row');
    topRow.appendChild(UI.buildButton('↻ Refresh Folder', {
      variant: 'secondary',
      onClick: function () { seasonPool.reload(); vaultPool.reload(); }
    }));
    body.appendChild(topRow);

    /* pool = API key ('season'|'vault'); dir = real path for <img src>. */
    var seasonPool = buildPoolSection('SEASON DECORATIONS', 'assets/gallery/decor', 'season', false, live);
    var vaultPool = buildPoolSection('VAULT DECORATIONS', 'assets/gallery/decor-vault', 'vault', true, live);
    body.appendChild(seasonPool.el);
    body.appendChild(vaultPool.el);

    seasonPool.reload();
    vaultPool.reload();

    /* One pool section = header + Upload button/dropzone + count +
       search/sort toolbar + thumbnail grid. Season and Vault are two
       instances of the exact same code. */
    function buildPoolSection(title, dir, pool, isVault, isLive) {
      var wrap = UI.el('div');
      var header = UI.el('h3', 'cs-section-subtitle', title);
      header.style.marginTop = '32px';
      wrap.appendChild(header);

      wrap.appendChild(UI.buildDropzone({
        label: isLive ? '⬆ Upload PNG — click to choose, or drop files here' : 'Start the studio server to upload',
        hint: isLive ? 'PNG or WebP · multiple at once · a matching filename overwrites' : null,
        accept: '.png,.webp',
        disabled: !isLive,
        onFiles: function (fileList) { handleFilesSelected(fileList, pool, reload); }
      }));

      var countHolder = UI.el('div', 'cs-stats-row');
      wrap.appendChild(countHolder);

      var toolbar = UI.el('div', 'cs-toolbar-row');
      var searchField = UI.buildTextField({ placeholder: 'Search filename…', onInput: function () { renderGrid(); } });
      searchField.classList.add('cs-toolbar-search');
      var sortField = UI.buildSelect({
        options: [
          { value: 'newest', label: 'Newest First' },
          { value: 'oldest', label: 'Oldest First' },
          { value: 'az', label: 'A – Z' },
          { value: 'za', label: 'Z – A' }
        ],
        value: 'newest'
      });
      sortField.selectEl.addEventListener('change', function () { renderGrid(); });
      toolbar.appendChild(searchField);
      toolbar.appendChild(sortField);
      wrap.appendChild(toolbar);

      var grid = UI.el('div', 'cs-thumb-grid');
      wrap.appendChild(grid);

      var items = [];

      function renderGrid() {
        var query = searchField.inputEl.value.trim().toLowerCase();
        var filtered = query ? items.filter(function (it) { return it.name.toLowerCase().indexOf(query) !== -1; }) : items.slice();

        var sort = sortField.selectEl.value;
        if (sort === 'az') {
          filtered.sort(function (a, b) { return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }); });
        } else if (sort === 'za') {
          filtered.sort(function (a, b) { return b.name.localeCompare(a.name, undefined, { numeric: true, sensitivity: 'base' }); });
        } else if (isLive && sort === 'newest') {
          filtered.sort(function (a, b) { return (b.mtime || 0) - (a.mtime || 0); });
        } else if (isLive && sort === 'oldest') {
          filtered.sort(function (a, b) { return (a.mtime || 0) - (b.mtime || 0); });
        }
        /* Newest/Oldest keep manifest order when read-only — there's no
           per-file timestamp without the live folder scan. */

        countHolder.innerHTML = '';
        countHolder.appendChild(UI.buildStatTile(items.length, isVault ? '🎨 Vault Stickers' : '🎨 Season Stickers'));

        grid.innerHTML = '';
        if (!items.length) { grid.appendChild(UI.buildEmptyState('No decorations yet. Upload a PNG or WebP above to add one.', '🎨')); return; }
        if (!filtered.length) { grid.appendChild(UI.buildEmptyState('No matches for “' + query + '”.')); return; }

        filtered.forEach(function (it) {
          grid.appendChild(UI.buildAssetTile({
            src: dir + '/' + it.name,
            name: it.name,
            onDelete: isLive ? function () { deleteItem(it.name); } : null
          }));
        });
      }

      function deleteItem(name) {
        SV.deleteDecor(pool, name).then(function () {
          UI.showToast('Deleted ' + name);
          reload();
        }).catch(function () {
          UI.showToast('Could not delete ' + name);
        });
      }

      function reload() {
        var loader = isLive
          ? SV.listDecor(pool)
              .then(function (files) { return files.map(function (f) { return { name: f.name, mtime: f.mtime }; }); })
          : (isVault ? BE.getDecorVaultManifest() : BE.getDecorManifest())
              .then(function (catalog) { return (catalog || []).map(function (d) { return { name: d.file, mtime: null }; }); })
              .catch(function () { return []; });

        return loader.then(function (loaded) {
          items = loaded;
          renderGrid();
        }).catch(function () { items = []; renderGrid(); });
      }

      return { el: wrap, reload: reload };
    }

    /* Single upload path for both click-to-browse AND drag-and-drop. */
    function handleFilesSelected(fileList, pool, reload) {
      var files = Array.prototype.filter.call(fileList, function (f) { return /\.(png|webp)$/i.test(f.name); });
      if (!files.length) { UI.showToast('Only PNG/WebP files are supported'); return; }
      Promise.all(files.map(function (f) { return SV.uploadDecor(pool, f); }))
        .then(function () {
          UI.showToast(files.length > 1 ? files.length + ' decorations uploaded' : 'Decoration uploaded');
          reload();
        })
        .catch(function () {
          UI.showToast('Upload failed — try again');
          reload();
        });
    }
  }

  /* ================================================================
     SETTINGS — every utility, one place.
     ================================================================ */
  function renderSettings(container, navigate) {
    var panel = panelShell(container);
    panel.appendChild(UI.buildSectionHeader('SETTINGS', 'Preferences & tools', function () { navigate('home'); }));
    var body = UI.el('div', 'cs-panel-body');
    panel.appendChild(body);

    var statusHolder = UI.el('div');
    body.appendChild(statusHolder);

    function row(title, buttonLabel, onClick) {
      var r = UI.el('div', 'cs-list-row');
      r.appendChild(UI.el('div', 'cs-list-row-title', title));
      var actions = UI.el('div', 'cs-list-row-actions');
      actions.appendChild(UI.buildButton(buttonLabel, { variant: 'secondary', onClick: onClick }));
      r.appendChild(actions);
      return r;
    }

    body.appendChild(row('Refresh Creator Studio', 'Refresh', function () { navigate('home'); }));

    body.appendChild(row('Reload Season & Vault Data', 'Reload', function () {
      UI.showToast('Season & vault data reloaded');
      navigate('settings');
    }));

    body.appendChild(row('Check Everything’s Okay', 'Check Now', function () {
      statusHolder.innerHTML = '';
      statusHolder.appendChild(UI.el('div', 'cs-hint', 'Checking…'));
      BE.runHealthCheck().then(function (result) {
        statusHolder.innerHTML = '';
        var coreOk = result.seasonManifests.every(function (r) { return r.ok; }) &&
                     result.vaultManifests.every(function (r) { return r.ok; });
        if (coreOk) {
          statusHolder.appendChild(UI.buildStatusRow('Content Ready', true, 'Everything looks good ✓'));
        } else {
          var missing = result.seasonManifests.concat(result.vaultManifests).filter(function (r) { return !r.ok; }).length;
          statusHolder.appendChild(UI.buildStatusRow('Needs Attention', false, missing + ' item(s) need a fresh commit'));
        }
        if (!result.mediaCounts.match) {
          statusHolder.appendChild(UI.buildStatusRow('Media Counts', false, 'Ready to publish — counts will refresh after your next commit'));
        }
      });
    }));

    var docsHolder = UI.el('div');
    body.appendChild(row('Documentation', 'Open', function () {
      if (docsHolder.childNodes.length) { docsHolder.innerHTML = ''; return; }
      docsHolder.appendChild(UI.buildInfoCard('Quick Reference', [
        'Start editing → double-click start-studio.bat (or run npm run studio), then open the studio link it prints.',
        'New season → Seasons panel → + Create Season.',
        'New vault category → Vault panel → + Create Vault Category.',
        'Edit highlights → Featured Moments (saved to meta.json, never seasons.js).',
        'New decoration → Decorations panel → Upload (or drop the file into assets/gallery/decor/ or decor-vault/ yourself) → commit.',
        'New song → drop an mp3 into the right assets/audio/ folder and commit.'
      ]));
    }));
    body.appendChild(docsHolder);

    var versionRow = UI.el('div', 'cs-list-row');
    versionRow.appendChild(UI.el('div', 'cs-list-row-title', 'Automation Version'));
    versionRow.appendChild(UI.el('div', 'cs-list-row-meta', BE.getAutomationVersion()));
    body.appendChild(versionRow);

    body.appendChild(row('Clear Creator Studio Cache', 'Clear', function () {
      var keys = [];
      for (var i = 0; i < sessionStorage.length; i++) {
        var k = sessionStorage.key(i);
        if (k && k.indexOf('af_') === 0) keys.push(k);
      }
      keys.forEach(function (k) { sessionStorage.removeItem(k); });
      localStorage.removeItem('carouselIndex');
      UI.showToast('Cache cleared');
    }));

    var futureHeader = UI.el('h3', 'cs-section-subtitle', 'COMING NEXT');
    futureHeader.style.marginTop = '32px';
    body.appendChild(futureHeader);
    var futureGrid = UI.el('div', 'cs-grid');
    futureGrid.style.marginTop = '14px';
    futureGrid.appendChild(UI.buildDisabledCard('🗓', 'Timeline'));
    futureGrid.appendChild(UI.buildDisabledCard('📦', 'Export'));
    futureGrid.appendChild(UI.buildDisabledCard('🗄', 'Backup'));
    body.appendChild(futureGrid);
  }

  var RENDERERS = {
    home: renderHome,
    seasons: renderSeasonManager,
    vault: renderVaultManager,
    moments: renderFeaturedMoments,
    gallery: renderGalleryManager,
    decor: renderDecorations,
    settings: renderSettings
  };

  function render(key, container, navigate, arg) {
    var fn = RENDERERS[key] || renderHome;
    fn(container, navigate, arg);
  }

  return { render: render };
})();
