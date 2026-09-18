/* ================================================================
   CREATOR STUDIO — PANELS  (v4.0 — live content management model)

   Creator Studio behaves like a local editor, not a browser file
   manager. When the studio server is running (start-studio.bat /
   `npm run studio`) every screen reads the REAL filesystem live and
   every edit writes straight to disk — the content folders (season
   photos/videos, logo/cover images, the global song folder, decoration
   folders) ARE the source of truth. Generated manifests/registries are
   derived data, rebuilt on demand by Publish; nothing in this file
   trusts a stale generated JSON file when a live filesystem read is
   possible. When the server isn't running the whole Studio is a clean
   read-only view built from the committed manifests, with Save/Upload
   plainly disabled — never a fake success, never a permission prompt.

   ONE editor implementation (openContentEditor) handles both Seasons
   and Vault categories, both creating and editing — Details, Visuals,
   Photos, Videos, Preview, Publish. The Gallery panel and the editor's
   own Photos/Videos steps share the exact same buildMediaPanel(); the
   Songs panel's season pool and every vault's pool share the exact
   same buildAudioPoolSection(). There is no second implementation of
   any of these anywhere in this file.

   app.js's router calls CSPanels.render(key, container, navigate, arg).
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

  /* season8 -> s8, pre -> pre — mirrors generate-seasons-registry.js's
     shortId() exactly (that script has no exports to import from). */
  function seasonShortId(id) {
    var m = /^season(\d+)$/i.exec(id);
    return m ? 's' + m[1] : id;
  }

  /* ================================================================
     HOME — 7 cards.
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
    statusLine.appendChild(UI.el('span', 'cs-header-status-item', 'Creator Studio v4.0'));
    statusLine.appendChild(UI.el('span', 'cs-header-status-sep', '·'));
    statusLine.appendChild(UI.el('span', 'cs-header-status-item', live ? 'Saves write to disk' : 'Start the studio server to edit'));
    header.appendChild(statusLine);

    header.appendChild(UI.el('div', 'cs-divider'));
    panel.appendChild(header);

    var grid = UI.el('div', 'cs-grid');
    var cards = [
      { icon: '🎬', title: 'Seasons', subtitle: 'Create & manage', key: 'seasons' },
      { icon: '🎞', title: 'Vault', subtitle: 'Create & manage', key: 'vault' },
      { icon: '🖼', title: 'Gallery', subtitle: 'Photos & videos, live', key: 'gallery' },
      { icon: '🎵', title: 'Songs', subtitle: 'Season & vault music', key: 'songs' },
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

  /* Simple image-existence probe — used for card checklists and the
     Visuals step's logo/cover preview (no manifest involved). */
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

    opts.getMediaCounts().then(function (counts) {
      photoItem.querySelector('.cs-checklist-label').textContent = counts.photos + ' Photos';
      videoItem.querySelector('.cs-checklist-label').textContent = counts.videos + ' Videos';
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
  function buildUnpublishedCard(id, type, onEdit) {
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

    if (SV.isAvailable()) {
      SV.listMedia(type, id).then(function (r) {
        photoItem.querySelector('.cs-checklist-label').textContent = (r.photos || []).length + ' Photos';
        videoItem.querySelector('.cs-checklist-label').textContent = (r.videos || []).length + ' Videos';
      }).catch(function () {});
    }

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
     SHARED MEDIA PANEL — live photo/video management. ONE
     implementation used by the content Editor's Photos/Videos steps
     AND the standalone Gallery panel. Always does a real
     fs.readdirSync-backed live scan (SV.listMedia) — never trusts a
     locally-cached array — so files added/removed/replaced outside
     Creator Studio (Windows Explorer) appear the moment you load or
     click Refresh.
     ================================================================ */
  function buildMediaPanel(opts) {
    var wrap = UI.el('div', 'cs-media-panel');
    var topRow = UI.el('div', 'cs-command-row');
    topRow.appendChild(UI.buildButton('↻ Refresh', { variant: 'secondary', onClick: function () { load(); } }));
    wrap.appendChild(topRow);

    var statusLine = UI.el('div', 'cs-hint');
    wrap.appendChild(statusLine);

    var statsRow = UI.el('div', 'cs-stats-row');
    var statTile = UI.buildStatTile('—', opts.icon + ' ' + opts.label);
    statsRow.appendChild(statTile);
    wrap.appendChild(statsRow);

    wrap.appendChild(UI.buildDropzone({
      label: '⬆ Add ' + opts.label + ' — click or drop multiple files',
      hint: opts.hint,
      accept: opts.accept,
      onFiles: function (fileList) { uploadBatch(fileList); }
    }));

    var grid = UI.el('div', 'cs-thumb-grid');
    wrap.appendChild(grid);

    var current = [];

    function renderGrid() {
      grid.innerHTML = '';
      var num = statTile.querySelector('.cs-stat-num');
      if (num) num.textContent = String(current.length);
      if (!current.length) { grid.appendChild(UI.buildEmptyState('No ' + opts.label.toLowerCase() + ' yet.', opts.icon)); return; }
      current.forEach(function (name) {
        grid.appendChild(UI.buildAssetTile({
          src: opts.mediaBase + name,
          name: name,
          isVideo: opts.kind === 'video',
          onDelete: function () {
            SV.deleteMedia(opts.type, opts.id, name).then(function () { load(); })
              .catch(function () { UI.showToast('Could not delete ' + name); });
          }
        }));
      });
    }

    function load() {
      statusLine.textContent = 'Reading the actual folder…';
      SV.listMedia(opts.type, opts.id).then(function (r) {
        current = (opts.kind === 'photo' ? r.photos : r.videos) || [];
        statusLine.textContent = '';
        renderGrid();
        if (opts.onCount) opts.onCount(current.length);
      }).catch(function () {
        statusLine.textContent = 'Could not read the folder — check the studio server is running.';
      });
    }

    function uploadBatch(fileList) {
      var files = Array.prototype.slice.call(fileList);
      var total = files.length;
      var failed = 0;
      statusLine.textContent = 'Uploading 0 / ' + total + '…';

      function uploadNext(i) {
        if (i >= files.length) {
          statusLine.textContent = failed
            ? ('Added ' + (total - failed) + ' of ' + total + ' — ' + failed + ' failed')
            : ('✓ Added ' + total + ' ' + opts.label.toLowerCase());
          load();
          return;
        }
        var f = files[i];
        SV.uploadMedia(opts.type, opts.id, opts.kind, f).then(function () {
          statusLine.textContent = 'Uploading ' + (i + 1) + ' / ' + total + '…';
        }).catch(function (err) {
          failed++;
          var msg = (err && err.message) || 'upload error';
          UI.showToast(f.name + ' failed — ' + (msg === 'unsupported-extension' ? 'unsupported file type' : msg === 'file-too-large' ? 'file too large' : msg));
        }).then(function () {
          uploadNext(i + 1);
        });
      }
      uploadNext(0);
    }

    load();
    wrap.reload = load;
    return wrap;
  }

  /* ================================================================
     SHARED IMAGE EDITOR — logo/cover, live existence check + upload/
     replace/remove. ONE implementation for both Season (logo=JPG,
     cover=JPG) and Vault (logo=PNG, cover=JPG) — the extension/path
     differences are resolved entirely server-side; this just shows
     whatever comes back.
     ================================================================ */
  function buildImageEditor(opts) {
    var holder = UI.el('div');
    function renderState(hasImage) {
      holder.innerHTML = '';
      holder.appendChild(UI.buildImageSlot({
        label: opts.label,
        dropLabel: opts.dropLabel,
        hint: opts.hint,
        accept: opts.accept,
        enabled: true,
        hasImage: hasImage,
        src: opts.srcUrl,
        onUpload: function (file, setState) {
          SV.uploadImage(opts.type, opts.id, opts.target, file).then(function () {
            setState(true, opts.srcUrl);
            UI.showToast(opts.label + ' uploaded');
          }).catch(function (err) {
            var msg = (err && err.message) || 'try again';
            var nice = msg === 'jpeg-required' ? 'please use a JPG file' : msg === 'png-required' ? 'please use a PNG file' : msg;
            UI.showToast(opts.label + ' upload failed — ' + nice);
          });
        },
        onRemove: function (setState) {
          SV.deleteImage(opts.type, opts.id, opts.target).then(function () {
            setState(false);
            UI.showToast(opts.label + ' removed');
          });
        }
      }));
    }
    renderState(false); /* honest placeholder while the probe below is in flight */
    checkImageExists(opts.srcUrl).then(function (ok) { renderState(ok); });
    return holder;
  }

  /* ================================================================
     DANGER ZONE — permanently deletes a season/vault category's folder,
     page, logo, cover (and audio folder, for vault) from disk. This is
     the one truly irreversible action in Creator Studio, so it asks for
     the exact id to be typed back before the button even enables —
     stronger than the single confirm() modal used everywhere else,
     proportional to "no undo, no trash, gone".  It only removes it from
     the FILESYSTEM; the season/vault stays in the committed registry
     (stale) until the next Publish regenerates it from the folders that
     now exist — same "filesystem is truth, Publish syncs the registry"
     rule as everything else.
     ================================================================ */
  function buildDangerZone(type, id, isSeasonType, navigate, backKey) {
    var wrap = UI.el('div', 'cs-danger-zone');
    wrap.appendChild(UI.el('h3', 'cs-section-subtitle', 'DANGER ZONE'));
    wrap.appendChild(UI.el('p', 'cs-hint', 'Permanently deletes this ' + (isSeasonType ? 'season' : 'vault category') + ' — the folder, page, logo, and cover. This cannot be undone. It stays on the homepage until you Publish afterward.'));

    var confirmField = UI.buildTextField({ placeholder: 'Type "' + id + '" to confirm' });
    wrap.appendChild(confirmField);

    var deleteBtn = UI.buildButton('🗑 Delete ' + id + ' Permanently', {
      variant: 'danger',
      disabled: true,
      onClick: function () {
        deleteBtn.disabled = true;
        deleteBtn.textContent = 'Deleting…';
        SV.deleteContent(type, id).then(function () {
          UI.showToast('Deleted ' + id);
          window.CSStudio.clearDirtyState();
          navigate(backKey);
        }).catch(function (err) {
          deleteBtn.disabled = false;
          deleteBtn.textContent = '🗑 Delete ' + id + ' Permanently';
          UI.showToast('Could not delete — ' + ((err && err.message) || 'unknown error'));
        });
      }
    });
    wrap.appendChild(deleteBtn);

    confirmField.inputEl.addEventListener('input', function () {
      deleteBtn.disabled = confirmField.inputEl.value.trim() !== id;
    });

    return wrap;
  }

  /* ================================================================
     ONE CONTENT EDITOR — Details / Visuals / Photos / Videos / Preview
     / Publish. Used to EDIT any existing season or vault category.
     Creation is a separate short form (below) that hands off into this
     exact editor the moment the folder exists — there is no separate
     "creation wizard" reimplementing any of these steps.
     ================================================================ */
  function openContentEditor(container, navigate, opts) {
    var type = opts.type;
    var id = opts.id;
    var isSeasonType = type === 'season';
    var backKey = isSeasonType ? 'seasons' : 'vault';

    var panel = panelShell(container);
    panel.appendChild(UI.buildSectionHeader(
      (isSeasonType ? 'SEASON — ' : 'VAULT — ') + id,
      'Details, visuals, photos, videos, preview, and publish — all live',
      function () { window.CSStudio.guardedProceed(function () { navigate(backKey); }); }
    ));
    var body = UI.el('div', 'cs-panel-body');
    panel.appendChild(body);

    if (!SV.isAvailable()) {
      body.appendChild(UI.buildInfoCard('Read-Only — start the studio server to edit', [
        'Run start-studio.bat (or npm run studio) and reopen Creator Studio to edit this ' + (isSeasonType ? 'season' : 'vault category') + ' directly.'
      ]));
      return;
    }

    var sid = isSeasonType ? seasonShortId(id) : id.replace(/-/g, '');
    var logoUrl = isSeasonType ? ('assets/profiles/logo_' + sid + '.jpg') : ('assets/profiles/' + sid + '.png');
    var coverUrl = isSeasonType ? ('assets/carousel/' + sid + '.jpg') : ('assets/vault/covers/' + id + '.jpg');
    var mediaBase = (isSeasonType ? 'assets/seasons/' : 'assets/vault/') + id + '/';
    var pageUrl = isSeasonType
      ? ((BE.getSeasons().filter(function (s) { return s.id === id; })[0] || {}).url || ('seasons/' + id + '.html'))
      : ((BE.getVaults().filter(function (v) { return v.id === id; })[0] || {}).page || ('vault/' + id + '.html'));

    var step = 1;
    var STEP_NAMES = ['Details', 'Visuals', 'Photos', 'Videos', 'Preview', 'Publish'];

    function renderStepper() {
      var row = UI.el('div', 'cs-wizard-steps');
      STEP_NAMES.forEach(function (label, i) {
        var n = i + 1;
        var pill = UI.el('button', 'cs-wizard-step' + (n === step ? ' cs-wizard-step-active' : ''), label);
        pill.type = 'button';
        pill.addEventListener('click', function () {
          window.CSStudio.guardedProceed(function () { step = n; render(); });
        });
        row.appendChild(pill);
      });
      return row;
    }

    function render() {
      window.CSStudio.clearDirtyState();
      body.innerHTML = '';
      body.appendChild(renderStepper());
      var stepBody = UI.el('div', 'cs-wizard-body');
      body.appendChild(stepBody);
      if (step === 1) renderDetails(stepBody);
      else if (step === 2) renderVisuals(stepBody);
      else if (step === 3) renderPhotos(stepBody);
      else if (step === 4) renderVideos(stepBody);
      else if (step === 5) renderPreviewStep(stepBody);
      else renderPublishStep(stepBody);
    }

    /* ---- STEP 1 — DETAILS ---- */
    function renderDetails(c) {
      c.appendChild(UI.el('div', 'cs-hint', 'Loading…'));
      SV.readMeta(type, id).then(function (meta) {
        c.innerHTML = '';

        var registryEntry = isSeasonType
          ? BE.getSeasons().filter(function (s) { return s.id === id; })[0]
          : BE.getVaults().filter(function (v) { return v.id === id; })[0];

        var savedTitle = (meta && meta.title) || (registryEntry && registryEntry.title) || id;
        var savedMoments = (meta && meta.featuredMoments) || (registryEntry && registryEntry.moments) || [];

        var statusPill = UI.el('div', 'cs-save-status cs-save-status-clean', '✓ All Changes Saved');
        c.appendChild(statusPill);

        var titleField = UI.buildTextField({ label: isSeasonType ? 'Season Name' : 'Category Title', value: savedTitle, onInput: checkDirty });
        c.appendChild(titleField);

        var chipEditor = null;
        if (isSeasonType) {
          c.appendChild(UI.el('label', 'cs-field-label', 'Featured Moments'));
          chipEditor = UI.buildChipEditor(savedMoments, { placeholder: 'Add a moment…', onChange: checkDirty });
          c.appendChild(chipEditor);
        }

        function collect() {
          return {
            title: titleField.inputEl.value.trim() || savedTitle,
            featuredMoments: chipEditor ? chipEditor.getValue() : savedMoments
          };
        }
        function isDirty() {
          var d = collect();
          return d.title !== savedTitle || JSON.stringify(d.featuredMoments) !== JSON.stringify(savedMoments);
        }
        function checkDirty() {
          var dirty = isDirty();
          statusPill.textContent = dirty ? '● Unsaved Changes' : '✓ All Changes Saved';
          statusPill.className = 'cs-save-status ' + (dirty ? 'cs-save-status-dirty' : 'cs-save-status-clean');
          saveBtn.disabled = !dirty;
        }
        function doSave(onDone) {
          onDone = onDone || function () {};
          if (!isDirty()) { onDone(); return; }
          var data = collect();
          saveBtn.disabled = true;
          saveBtn.textContent = 'Saving…';
          var payload = isSeasonType ? { title: data.title, featuredMoments: data.featuredMoments } : { title: data.title };
          SV.writeMeta(type, id, payload).then(function () {
            UI.showToast('✓ Saved');
            savedTitle = data.title;
            savedMoments = data.featuredMoments;
            saveBtn.textContent = '💾 Save';
            window.CSStudio.clearDirtyState();
            checkDirty();
            onDone();
          }).catch(function () {
            saveBtn.disabled = false;
            saveBtn.textContent = '💾 Save';
            UI.showToast('Could not save — check the studio server is running.');
            onDone();
          });
        }

        var saveBtn = UI.buildButton('💾 Save', { variant: 'primary', onClick: function () { doSave(); } });
        var row = UI.el('div', 'cs-command-row');
        row.appendChild(saveBtn);
        c.appendChild(row);

        window.CSStudio.registerDirtyState({ isDirty: isDirty, save: doSave });
        checkDirty();

        c.appendChild(buildDangerZone(type, id, isSeasonType, navigate, backKey));
      });
    }

    /* ---- STEP 2 — VISUALS ---- */
    function renderVisuals(c) {
      c.appendChild(buildImageEditor({
        type: type, id: id, target: 'logo',
        label: isSeasonType ? 'Season Logo' : 'Title Image',
        dropLabel: '⬆ Upload — click or drop a ' + (isSeasonType ? 'JPG' : 'PNG'),
        hint: isSeasonType ? 'Shown at the top of the season page. JPG only.' : 'Shown at the top of the category page. PNG only.',
        accept: isSeasonType ? '.jpg,.jpeg' : '.png',
        srcUrl: logoUrl
      }));
      c.appendChild(buildImageEditor({
        type: type, id: id, target: 'cover',
        label: isSeasonType ? 'Carousel Cover' : 'Cover Image',
        dropLabel: '⬆ Upload — click or drop a JPG',
        hint: isSeasonType ? 'Shown on the homepage carousel. JPG only.' : 'Shown on the Vault carousel. JPG only.',
        accept: '.jpg,.jpeg',
        srcUrl: coverUrl
      }));
      c.appendChild(UI.buildInfoCard('Optional', [
        'This works fine without one — the site automatically falls back to a plain title and a default image.'
      ]));
    }

    /* ---- STEP 3 / 4 — PHOTOS / VIDEOS ---- */
    function renderPhotos(c) {
      c.appendChild(buildMediaPanel({ type: type, id: id, kind: 'photo', label: 'Photos', icon: '📸', accept: '.jpg,.jpeg,.png,.webp', hint: 'JPG, PNG, or WEBP · any number at once', mediaBase: mediaBase }));
    }
    function renderVideos(c) {
      c.appendChild(buildMediaPanel({ type: type, id: id, kind: 'video', label: 'Videos', icon: '🎥', accept: '.mp4,.mov,.webm', hint: 'MP4, MOV, or WEBM · any number at once', mediaBase: mediaBase }));
    }

    /* ---- STEP 5 — PREVIEW ---- */
    function renderPreviewStep(c) {
      c.appendChild(UI.buildInfoCard('Ready to review', [
        'Open the real page — it reflects the current folder contents right now (uploads and deletes update it immediately, even before Publish).'
      ]));
      c.appendChild(UI.buildButton('👁 Preview', {
        variant: 'primary',
        onClick: function () { window.open(pageUrl, '_blank'); }
      }));
    }

    /* ---- STEP 6 — PUBLISH ---- */
    function renderPublishStep(c) {
      c.appendChild(UI.buildInfoCard('What Publish does', [
        'Regenerates every derived file (gallery manifests, media counts, audio manifest, season & vault registries, decorations) from the current filesystem, then validates the whole project.',
        'It does NOT touch git — you still commit and push yourself, whenever you’re ready.'
      ]));

      var checklistHolder = UI.el('div');
      c.appendChild(checklistHolder);

      var STEP_LABELS = {
        manifests: 'Gallery manifests', counts: 'Media counts', audio: 'Audio manifest',
        registry: 'Season registry', vaultRegistry: 'Vault registry', decor: 'Decorations', validate: 'Validation'
      };

      var publishBtn = UI.buildButton('🚀 Publish', { variant: 'primary', onClick: doPublish });
      var row = UI.el('div', 'cs-command-row');
      row.appendChild(publishBtn);
      c.appendChild(row);

      var resultHolder = UI.el('div');
      c.appendChild(resultHolder);

      function doPublish() {
        publishBtn.disabled = true;
        publishBtn.textContent = 'Publishing…';
        checklistHolder.innerHTML = '';
        resultHolder.innerHTML = '';

        SV.publish().then(function (result) {
          (result.steps || []).forEach(function (s) {
            checklistHolder.appendChild(UI.buildStatusRow(STEP_LABELS[s.name] || s.name, s.ok, s.ok ? 'OK' : 'Failed'));
          });
          publishBtn.disabled = false;
          publishBtn.textContent = '🚀 Publish';

          if (result.ok) {
            var gitCmd = 'git add .\ngit commit -m "Update ' + id + '"\ngit push origin main';
            resultHolder.appendChild(UI.buildCompletionCard({
              title: '✓ Published locally',
              steps: [
                { label: 'The current state is now live on your local site', detail: null },
                { label: 'When you’re ready, make it public with', detail: gitCmd, copyButton: { getText: function () { return gitCmd; }, toastMessage: 'Git commands copied' } }
              ],
              actions: [
                UI.buildCopyButton('📋 Copy Git Commands', function () { return gitCmd; }, { variant: 'secondary', toastMessage: 'Git commands copied' }),
                UI.buildButton('✓ Done', { variant: 'primary', onClick: function () { navigate(backKey); } })
              ]
            }));
            if (result.warnings && result.warnings.length) {
              resultHolder.appendChild(UI.buildInfoCard('Warnings (non-blocking)', result.warnings));
            }
          } else {
            var niceStep = STEP_LABELS[result.step] || result.step || 'publish';
            resultHolder.appendChild(UI.buildInfoCard('Publish failed at: ' + niceStep, (result.errors && result.errors.length) ? result.errors : ['An unknown error occurred. Try Publish again.']));
            resultHolder.appendChild(UI.buildButton('Retry Publish', { variant: 'primary', onClick: doPublish }));
          }
        }).catch(function (err) {
          publishBtn.disabled = false;
          publishBtn.textContent = '🚀 Publish';
          var msg = (err && err.message) || 'Unknown error — check the studio server is running.';
          resultHolder.appendChild(UI.buildInfoCard('Publish failed', [msg === 'publish-in-progress' ? 'A publish is already running — wait for it to finish.' : msg]));
        });
      }
    }

    render();
  }

  function renderEditorRoute(container, navigate, arg) {
    arg = arg || {};
    openContentEditor(container, navigate, { type: arg.type, id: arg.id });
  }

  /* ================================================================
     SEASONS
     ================================================================ */
  function renderSeasonManager(container, navigate) {
    var panel = panelShell(container);
    panel.appendChild(UI.buildSectionHeader('SEASONS', 'Create a season or edit an existing one', function () { navigate('home'); }));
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
          getMediaCounts: function () {
            return SV.isAvailable()
              ? SV.listMedia('season', s.id).then(function (r) { return { photos: (r.photos || []).length, videos: (r.videos || []).length }; })
              : BE.getSeasonManifest(s.id).then(function (m) { var split = BE.splitMedia(m); return { photos: split.photos.length, videos: split.videos.length }; });
          },
          onOpen: function () { window.open(s.url, '_blank'); },
          onEdit: function () { navigate('editor', { type: 'season', id: s.id }); }
        }));
      });

      appendUnpublishedEntries(list, 'season', seasons.map(function (s) { return s.id; }), function (id) {
        return buildUnpublishedCard(id, 'season', function () { navigate('editor', { type: 'season', id: id }); });
      });
    }

    /* Creation is intentionally SHORT: number + name + moments, then
       hand off into the real editor (openContentEditor) for everything
       else. There is no separate wizard reimplementing Visuals/Photos/
       Videos/Preview/Publish. */
    function showCreate() {
      body.innerHTML = '';

      if (!SV.isAvailable()) {
        var info = BE.prepareCreateSeason();
        body.appendChild(UI.buildInfoCard('Read-Only — start the studio server to create a season', [
          'Run start-studio.bat (or npm run studio) and reopen Creator Studio to create, edit, and publish a season directly.'
        ]));
        body.appendChild(UI.buildCommandPanel('node scripts/new-season.js ' + info.n, {
          note: 'Or run this once the server is up, then continue in Creator Studio.'
        }));
        body.appendChild(UI.buildButton('← Back', { variant: 'secondary', onClick: showList }));
        return;
      }

      var precheck = BE.prepareCreateSeason();

      var numberField = UI.el('div', 'cs-field');
      numberField.appendChild(UI.el('label', 'cs-field-label', 'Season Number (auto)'));
      var numVal = UI.el('div', 'cs-stat-num', String(precheck.n));
      numVal.style.fontSize = '22px';
      numberField.appendChild(numVal);
      body.appendChild(numberField);

      var titleField = UI.buildTextField({ label: 'Season Name', value: precheck.defaultTitle });
      body.appendChild(titleField);

      body.appendChild(UI.el('label', 'cs-field-label', 'Featured Moments'));
      var chipEditor = UI.buildChipEditor([], { placeholder: 'Add a moment…' });
      body.appendChild(chipEditor);

      var errorHolder = UI.el('div', 'cs-hint');
      body.appendChild(errorHolder);

      var createBtn = UI.buildButton('Create Season →', {
        variant: 'primary',
        onClick: function () {
          var title = titleField.inputEl.value.trim() || precheck.defaultTitle;
          var moments = chipEditor.getValue();
          errorHolder.textContent = '';
          createBtn.disabled = true;
          createBtn.textContent = 'Creating…';

          SV.createSeason().then(function (result) {
            return SV.writeMeta('season', result.id, { title: title, featuredMoments: moments }).then(function () { return result; });
          }).then(function (result) {
            navigate('editor', { type: 'season', id: result.id });
          }).catch(function (err) {
            createBtn.disabled = false;
            createBtn.textContent = 'Create Season →';
            errorHolder.textContent = 'Could not create the season — ' + ((err && err.message) || 'unknown error') + '. If another Season ' + precheck.n + ' was just created elsewhere, reopen Seasons and try again.';
          });
        }
      });

      var btnRow = UI.el('div', 'cs-command-row');
      btnRow.appendChild(createBtn);
      btnRow.appendChild(UI.buildButton('Cancel', { variant: 'secondary', onClick: showList }));
      body.appendChild(btnRow);
    }

    showList();
  }

  /* ================================================================
     VAULT
     ================================================================ */
  function renderVaultManager(container, navigate) {
    var panel = panelShell(container);
    panel.appendChild(UI.buildSectionHeader('VAULT', 'Create a vault category or edit an existing one', function () { navigate('home'); }));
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
        actions.appendChild(UI.buildButton('Edit', { variant: 'secondary', onClick: function () { navigate('editor', { type: 'vault', id: v.id }); } }));
        row.appendChild(actions);
        list.appendChild(row);

        var mediaCounts = SV.isAvailable()
          ? SV.listMedia('vault', v.id).then(function (r) { return { photos: (r.photos || []).length, videos: (r.videos || []).length }; })
          : BE.getVaultManifest(v.id).then(function (m) { var split = BE.splitMedia(m); return { photos: split.photos.length, videos: split.videos.length }; });

        mediaCounts.then(function (counts) {
          photoItem.querySelector('.cs-checklist-label').textContent = counts.photos + ' Photos';
          videoItem.querySelector('.cs-checklist-label').textContent = counts.videos + ' Videos';
        }).catch(function () {
          photoItem.querySelector('.cs-checklist-label').textContent = '– Photos';
          videoItem.querySelector('.cs-checklist-label').textContent = '– Videos';
        });

        checkImageExists('assets/vault/covers/' + v.poster).then(function (ok) { if (ok) setChecklistOk(coverItem); });
        checkImageExists('assets/profiles/' + v.id.replace(/-/g, '') + '.png').then(function (ok) { if (ok) setChecklistOk(logoItem); });
      });

      appendUnpublishedEntries(list, 'vault', vaults.map(function (v) { return v.id; }), function (id) {
        return buildUnpublishedCard(id, 'vault', function () { navigate('editor', { type: 'vault', id: id }); });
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
          generateBtn = UI.buildButton('Create Category →', {
            variant: 'primary',
            onClick: function () { onGenerate(info); }
          });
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
          navigate('editor', { type: 'vault', id: info.id });
        }).catch(function (err) {
          generateBtn.disabled = false;
          generateBtn.textContent = 'Create Category →';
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
     GALLERY — live media management. Picks a season or vault category,
     then reuses the EXACT same buildMediaPanel() the content Editor
     uses for its Photos/Videos steps — no second implementation.
     ================================================================ */
  function renderGalleryManager(container, navigate) {
    var panel = panelShell(container);
    panel.appendChild(UI.buildSectionHeader('GALLERY', 'Live photos & videos — add, delete, refresh', function () { navigate('home'); }));
    var body = UI.el('div', 'cs-panel-body');
    panel.appendChild(body);

    var seasons = BE.getSeasons();
    var vaults = BE.getVaults();
    var items = seasons.map(function (s) { return { key: 'season:' + s.id, type: 'season', id: s.id, label: s.title, url: s.url }; })
      .concat(vaults.map(function (v) { return { key: 'vault:' + v.id, type: 'vault', id: v.id, label: 'Vault: ' + v.title, url: v.page }; }));

    if (!items.length) { body.appendChild(UI.buildEmptyState('No seasons or vault categories yet.', '🖼')); return; }

    if (!SV.isAvailable()) {
      body.appendChild(UI.buildInfoCard('Read-Only — start the studio server to manage media', [
        'Run start-studio.bat (or npm run studio) and reopen Creator Studio to add or delete photos and videos directly.'
      ]));
    }

    var actionsRow = UI.el('div', 'cs-command-row');
    var sectionsHolder = UI.el('div');

    var picker = UI.buildPillPicker(items.map(function (x) { return { id: x.key, label: x.label }; }), {
      onSelect: function (key) { loadItem(key); }
    });
    body.appendChild(picker);
    body.appendChild(actionsRow);
    body.appendChild(sectionsHolder);

    function loadItem(key) {
      var entry = items.filter(function (x) { return x.key === key; })[0];
      if (!entry) return;

      actionsRow.innerHTML = '';
      actionsRow.appendChild(UI.buildButton('👁 Preview', { variant: 'secondary', onClick: function () { window.open(entry.url, '_blank'); } }));
      actionsRow.appendChild(UI.buildButton('Open Full Editor', { variant: 'primary', onClick: function () { navigate('editor', { type: entry.type, id: entry.id }); } }));

      sectionsHolder.innerHTML = '';
      if (!SV.isAvailable()) {
        sectionsHolder.appendChild(UI.buildEmptyState('Start the studio server to see live photos and videos.'));
        return;
      }

      var mediaBase = (entry.type === 'season' ? 'assets/seasons/' : 'assets/vault/') + entry.id + '/';

      var photoHeader = UI.el('h3', 'cs-section-subtitle', 'PHOTOS');
      sectionsHolder.appendChild(photoHeader);
      sectionsHolder.appendChild(buildMediaPanel({ type: entry.type, id: entry.id, kind: 'photo', label: 'Photos', icon: '📸', accept: '.jpg,.jpeg,.png,.webp', hint: 'JPG, PNG, or WEBP · any number at once', mediaBase: mediaBase }));

      var videoHeader = UI.el('h3', 'cs-section-subtitle', 'VIDEOS');
      videoHeader.style.marginTop = '32px';
      sectionsHolder.appendChild(videoHeader);
      sectionsHolder.appendChild(buildMediaPanel({ type: entry.type, id: entry.id, kind: 'video', label: 'Videos', icon: '🎥', accept: '.mp4,.mov,.webm', hint: 'MP4, MOV, or WEBM · any number at once', mediaBase: mediaBase }));
    }

    loadItem(items[0].key);
  }

  /* ================================================================
     SONGS — live music management. The Global Season Music folder
     (assets/audio/seasons/) is ONE shared pool every season page draws
     from; each Vault category has its OWN separate pool. Same
     buildAudioPoolSection() renders both — one implementation.
     ================================================================ */
  function buildAudioPoolSection(title, type, id, isLive, mediaBase) {
    var wrap = UI.el('div');
    var header = UI.el('h3', 'cs-section-subtitle', title);
    header.style.marginTop = '32px';
    wrap.appendChild(header);

    var topRow = UI.el('div', 'cs-command-row');
    topRow.appendChild(UI.buildButton('↻ Refresh', { variant: 'secondary', onClick: function () { load(); } }));
    wrap.appendChild(topRow);

    var statusLine = UI.el('div', 'cs-hint');
    wrap.appendChild(statusLine);

    wrap.appendChild(UI.buildDropzone({
      label: isLive ? '⬆ Upload a Song — click or drop files here' : 'Start the studio server to upload',
      hint: isLive ? 'MP3, WAV, or M4A · multiple at once' : null,
      accept: '.mp3,.wav,.m4a',
      disabled: !isLive,
      onFiles: function (fileList) { uploadBatch(fileList); }
    }));

    var statsRow = UI.el('div', 'cs-stats-row');
    wrap.appendChild(statsRow);
    var list = UI.el('div', 'cs-list');
    wrap.appendChild(list);

    var current = [];

    function renderList() {
      statsRow.innerHTML = '';
      statsRow.appendChild(UI.buildStatTile(current.length, '🎵 Songs'));
      list.innerHTML = '';
      if (!current.length) { list.appendChild(UI.buildEmptyState('No songs yet. Upload an MP3 above.', '🎵')); return; }
      current.forEach(function (name) {
        var row = UI.el('div', 'cs-list-row');
        var left = UI.el('div');
        left.appendChild(UI.el('div', 'cs-list-row-title', name));
        var audio = document.createElement('audio');
        audio.controls = true;
        audio.preload = 'none';
        audio.className = 'cs-audio-preview';
        audio.src = mediaBase + name;
        left.appendChild(audio);
        row.appendChild(left);
        if (isLive) {
          var actions = UI.el('div', 'cs-list-row-actions');
          actions.appendChild(UI.buildButton('🗑 Delete', {
            variant: 'danger',
            onClick: function () {
              UI.confirmDelete(name, function () {
                SV.deleteAudio(type, id, name).then(function () { UI.showToast('Deleted ' + name); load(); })
                  .catch(function () { UI.showToast('Could not delete ' + name); });
              });
            }
          }));
          row.appendChild(actions);
        }
        list.appendChild(row);
      });
    }

    function load() {
      if (!isLive) { renderList(); return; }
      statusLine.textContent = 'Reading the actual folder…';
      SV.listAudio(type, id).then(function (r) {
        current = r.songs || [];
        statusLine.textContent = '';
        renderList();
      }).catch(function () { statusLine.textContent = 'Could not read the folder — check the studio server is running.'; });
    }

    function uploadBatch(fileList) {
      var files = Array.prototype.slice.call(fileList);
      var total = files.length;
      var failed = 0;
      statusLine.textContent = 'Uploading 0 / ' + total + '…';

      function next(i) {
        if (i >= files.length) {
          statusLine.textContent = failed ? (failed + ' of ' + total + ' failed') : ('✓ Uploaded ' + total + ' song' + (total === 1 ? '' : 's'));
          load();
          return;
        }
        SV.uploadAudio(type, id, files[i]).then(function () {
          statusLine.textContent = 'Uploading ' + (i + 1) + ' / ' + total + '…';
        }).catch(function (err) {
          failed++;
          var msg = (err && err.message) || 'upload error';
          UI.showToast(files[i].name + ' failed — ' + (msg === 'unsupported-extension' ? 'only MP3, WAV, or M4A is supported' : msg));
        }).then(function () { next(i + 1); });
      }
      next(0);
    }

    load();
    return wrap;
  }

  function renderSongsManager(container, navigate) {
    var panel = panelShell(container);
    panel.appendChild(UI.buildSectionHeader('SONGS', 'The folder is the pool — drop an MP3 in, it plays; delete it, it stops', function () { navigate('home'); }));
    var body = UI.el('div', 'cs-panel-body');
    panel.appendChild(body);

    var live = SV.isAvailable();
    if (!live) {
      body.appendChild(UI.buildInfoCard('Read-Only — start the studio server to upload', [
        'Run start-studio.bat (or npm run studio) and reopen Creator Studio to add or remove songs directly.'
      ]));
    }

    body.appendChild(buildAudioPoolSection('GLOBAL SEASON MUSIC', 'season', null, live, 'assets/audio/seasons/'));

    var vaults = BE.getVaults();
    vaults.forEach(function (v) {
      body.appendChild(buildAudioPoolSection('VAULT MUSIC — ' + v.title.toUpperCase(), 'vault', v.id, live, 'assets/audio/vault/' + v.id + '/'));
    });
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
          statusHolder.appendChild(UI.buildStatusRow('Needs Attention', false, missing + ' item(s) need a fresh Publish'));
        }
        if (!result.mediaCounts.match) {
          statusHolder.appendChild(UI.buildStatusRow('Media Counts', false, 'Ready to publish — counts will refresh after your next Publish'));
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
        'Edit anything about an existing season/category → Seasons or Vault panel → Edit.',
        'Add/remove photos or videos any time → Gallery panel, or the Editor’s Photos/Videos steps.',
        'Manually added a file in Windows Explorer? Open Gallery (or the Editor) and click Refresh — it re-reads the real folder.',
        'New song → Songs panel → Upload (or drop an MP3/WAV/M4A into the folder yourself, then Refresh).',
        'When you’re happy → Publish, then commit/push whenever you’re ready — Creator Studio never touches git.'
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
    editor: renderEditorRoute,
    gallery: renderGalleryManager,
    songs: renderSongsManager,
    decor: renderDecorations,
    settings: renderSettings
  };

  function render(key, container, navigate, arg) {
    var fn = RENDERERS[key] || renderHome;
    fn(container, navigate, arg);
  }

  return { render: render };
})();
