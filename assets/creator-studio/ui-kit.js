/* ================================================================
   CREATOR STUDIO — UI KIT

   Every panel in panels.js is built exclusively from these DOM
   builders — no panel creates a raw <button>/<input> directly, so
   the whole Studio stays visually consistent and there's no
   duplicated markup/styling logic across panels.
   ================================================================ */
window.CSUIKit = (function () {
  'use strict';

  function el(tag, className, text) {
    var e = document.createElement(tag);
    if (className) e.className = className;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  /* ================================================================
     BUTTON — primary (filled cream) / secondary (glass outline) /
     ghost (text-only). Replaces every raw <button> in the Studio.
     ================================================================ */
  function buildButton(label, opts) {
    opts = opts || {};
    var btn = el('button', 'cs-btn cs-btn-' + (opts.variant || 'secondary'));
    btn.type = 'button';
    btn.textContent = label;
    if (opts.onClick) btn.addEventListener('click', opts.onClick);
    if (opts.disabled) btn.disabled = true;
    if (opts.title) btn.title = opts.title;
    return btn;
  }

  /* ================================================================
     TEXT FIELD — custom-styled, no default browser input chrome.
     ================================================================ */
  function buildTextField(opts) {
    opts = opts || {};
    var wrap = el('div', 'cs-field');
    if (opts.label) wrap.appendChild(el('label', 'cs-field-label', opts.label));
    var input = document.createElement('input');
    input.type = 'text';
    input.className = 'cs-input';
    input.value = opts.value || '';
    if (opts.placeholder) input.placeholder = opts.placeholder;
    if (opts.onInput) input.addEventListener('input', function () { opts.onInput(input.value); });
    if (opts.onEnter) input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); opts.onEnter(input.value); }
    });
    wrap.appendChild(input);
    wrap.inputEl = input;
    return wrap;
  }

  /* ================================================================
     TOAST — brief in-studio feedback (e.g. "Copied to clipboard").
     Distinct from home.html's "Creator Studio Enabled" activation
     toast (different page/context, own tiny implementation there).
     ================================================================ */
  var _toastTimer = null;
  function showToast(message) {
    var existing = document.getElementById('cs-toast');
    if (existing) existing.parentNode.removeChild(existing);

    var toast = el('div', 'cs-toast', message);
    toast.id = 'cs-toast';
    document.body.appendChild(toast);
    requestAnimationFrame(function () { toast.classList.add('cs-toast-in'); });

    if (_toastTimer) clearTimeout(_toastTimer);
    _toastTimer = setTimeout(function () {
      toast.classList.remove('cs-toast-in');
      setTimeout(function () { if (toast.parentNode) toast.parentNode.removeChild(toast); }, 400);
    }, 1800);
  }

  /* ================================================================
     COPY BUTTON — Clipboard API (real capability, works in any
     browser context this Studio runs in).
     ================================================================ */
  function buildCopyButton(label, getText, opts) {
    opts = opts || {};
    return buildButton(label || 'Copy', {
      variant: opts.variant || 'primary',
      onClick: function () {
        var text = getText();
        var done = function () { showToast(opts.toastMessage || 'Copied to clipboard'); };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(done).catch(function () { fallbackCopy(text); done(); });
        } else {
          fallbackCopy(text);
          done();
        }
      }
    });
  }

  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
  }

  /* ================================================================
     DOWNLOAD BUTTON — Blob + <a download> (real capability — this
     genuinely saves a file to the user's Downloads folder; it just
     can't choose WHERE in the project it lands, hence showing the
     target path alongside it).
     ================================================================ */
  function buildDownloadButton(label, getFilename, getContent, opts) {
    opts = opts || {};
    return buildButton(label || 'Download', {
      variant: opts.variant || 'secondary',
      onClick: function () {
        var blob = new Blob([getContent()], { type: 'application/json' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = getFilename();
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
        showToast(opts.toastMessage || ('Downloaded ' + getFilename()));
      }
    });
  }

  /* ================================================================
     COMMAND PANEL — shows a ready-to-run CLI command with a copy
     button. This is the honest stand-in for every "write" action the
     Studio can't perform itself.
     ================================================================ */
  function buildCommandPanel(command, opts) {
    opts = opts || {};
    var wrap = el('div', 'cs-command-panel');
    if (opts.note) wrap.appendChild(el('p', 'cs-command-note', opts.note));
    var row = el('div', 'cs-command-row');
    var code = el('code', 'cs-command-text', command);
    row.appendChild(code);
    row.appendChild(buildCopyButton('Copy Command', function () { return command; }, { toastMessage: 'Command copied' }));
    wrap.appendChild(row);
    return wrap;
  }

  /* ================================================================
     GLASS CARD — Home grid tiles (icon + title + subtitle).
     ================================================================ */
  function buildGlassCard(opts) {
    var card = el('div', 'cs-card');
    card.appendChild(el('div', 'cs-card-icon', opts.icon || ''));
    card.appendChild(el('div', 'cs-card-title', opts.title || ''));
    if (opts.subtitle) card.appendChild(el('div', 'cs-card-subtitle', opts.subtitle));
    if (opts.onClick) {
      card.classList.add('cs-card-clickable');
      card.addEventListener('click', opts.onClick);
    }
    return card;
  }

  /* ================================================================
     STAT TILE — a single number + label (photo counts, song counts...).
     ================================================================ */
  function buildStatTile(value, label) {
    var tile = el('div', 'cs-stat');
    tile.appendChild(el('span', 'cs-stat-num', String(value)));
    tile.appendChild(el('span', 'cs-stat-label', label));
    return tile;
  }

  /* ================================================================
     SECTION HEADER — panel title + optional subtitle + back button.
     ================================================================ */
  function buildSectionHeader(title, subtitle, onBack) {
    var wrap = el('div', 'cs-section-header');
    if (onBack) wrap.appendChild(buildBackNav(onBack));
    var textWrap = el('div', 'cs-section-header-text');
    textWrap.appendChild(el('h2', 'cs-section-title', title));
    if (subtitle) textWrap.appendChild(el('p', 'cs-section-subtitle', subtitle));
    wrap.appendChild(textWrap);
    return wrap;
  }

  function buildBackNav(onClick) {
    var btn = el('button', 'cs-back-nav', '←');
    btn.type = 'button';
    btn.setAttribute('aria-label', 'Back');
    btn.addEventListener('click', onClick);
    return btn;
  }

  /* ================================================================
     STATUS ROW — Automation Health checklist line (green/red dot).
     ================================================================ */
  function buildStatusRow(label, ok, detail) {
    var row = el('div', 'cs-status-row' + (ok ? ' cs-status-ok' : ' cs-status-fail'));
    row.appendChild(el('span', 'cs-status-dot'));
    row.appendChild(el('span', 'cs-status-label', label));
    if (detail) row.appendChild(el('span', 'cs-status-detail', detail));
    return row;
  }

  /* ================================================================
     CHIP EDITOR — add / delete / drag-reorder. Shared by the
     Featured Moments panel AND Season Manager's creation flow (one
     implementation, zero duplication).
     ================================================================ */
  function buildChipEditor(initialItems, opts) {
    opts = opts || {};
    var items = (initialItems || []).slice();
    var wrap = el('div', 'cs-chip-editor');
    var chipRow = el('div', 'cs-chip-row');
    var dragIndex = null;

    function notify() { if (opts.onChange) opts.onChange(items.slice()); }

    function renderChips() {
      chipRow.innerHTML = '';
      items.forEach(function (text, idx) {
        var chip = el('div', 'cs-chip');
        chip.draggable = true;
        chip.setAttribute('data-idx', String(idx));

        chip.appendChild(el('span', 'cs-chip-text', text));

        var dup = el('button', 'cs-chip-dup', '⧉');
        dup.type = 'button';
        dup.setAttribute('aria-label', 'Duplicate');
        dup.title = 'Duplicate';
        dup.addEventListener('click', function () {
          items.splice(idx + 1, 0, text);
          renderChips();
          notify();
        });
        chip.appendChild(dup);

        var del = el('button', 'cs-chip-del', '×');
        del.type = 'button';
        del.setAttribute('aria-label', 'Remove');
        del.addEventListener('click', function () {
          confirmDelete(text, function () {
            items.splice(idx, 1);
            renderChips();
            notify();
          });
        });
        chip.appendChild(del);

        chip.addEventListener('dragstart', function () { dragIndex = idx; chip.classList.add('cs-chip-dragging'); });
        chip.addEventListener('dragend', function () { chip.classList.remove('cs-chip-dragging'); });
        chip.addEventListener('dragover', function (e) { e.preventDefault(); });
        chip.addEventListener('drop', function (e) {
          e.preventDefault();
          if (dragIndex === null || dragIndex === idx) return;
          var moved = items.splice(dragIndex, 1)[0];
          items.splice(idx, 0, moved);
          dragIndex = null;
          renderChips();
          notify();
        });

        chipRow.appendChild(chip);
      });
    }

    var addField = buildTextField({
      placeholder: opts.placeholder || 'Add a moment…',
      onEnter: function (value) {
        var trimmed = value.trim();
        if (!trimmed) return;
        items.push(trimmed);
        addField.inputEl.value = '';
        renderChips();
        notify();
      }
    });

    var addBtn = buildButton('+ Add', {
      variant: 'secondary',
      onClick: function () {
        var trimmed = addField.inputEl.value.trim();
        if (!trimmed) return;
        items.push(trimmed);
        addField.inputEl.value = '';
        renderChips();
        notify();
      }
    });

    var addRow = el('div', 'cs-chip-add-row');
    addRow.appendChild(addField);
    addRow.appendChild(addBtn);

    renderChips();
    wrap.appendChild(chipRow);
    wrap.appendChild(addRow);

    wrap.getValue = function () { return items.slice(); };
    return wrap;
  }

  /* ================================================================
     PILL PICKER — horizontal scrollable selection row, custom-styled
     (no default <select> chrome). Shared by Featured Moments, Gallery
     Manager, and Music Manager for season/vault selection.
     ================================================================ */
  function buildPillPicker(items, opts) {
    opts = opts || {};
    var wrap = el('div', 'cs-pill-row');
    var selected = opts.initial || (items[0] && items[0].id);

    function render() {
      wrap.innerHTML = '';
      items.forEach(function (item) {
        var pill = el('button', 'cs-pill' + (item.id === selected ? ' cs-pill-active' : ''), item.label);
        pill.type = 'button';
        pill.addEventListener('click', function () {
          if (selected === item.id) return;
          selected = item.id;
          render();
          if (opts.onSelect) opts.onSelect(selected);
        });
        wrap.appendChild(pill);
      });
    }
    render();

    wrap.getValue = function () { return selected; };
    return wrap;
  }

  /* ================================================================
     INFO CARD — a graceful, non-alarming explanation (e.g. Local
     Preview Mode). Deliberately uses the same cream/neutral palette
     as everything else — never the red "something's wrong" language,
     because from the user's point of view nothing IS wrong.
     ================================================================ */
  function buildInfoCard(title, lines) {
    var card = el('div', 'cs-info-card');
    card.appendChild(el('div', 'cs-info-card-title', title));
    (lines || []).forEach(function (line) {
      card.appendChild(el('p', 'cs-info-card-line', line));
    });
    return card;
  }

  /* ================================================================
     EMPTY STATE — friendly one-liner for "nothing here yet", never a
     technical error. e.g. "No photos yet.", "No decorations found."
     ================================================================ */
  function buildEmptyState(message, icon) {
    var wrap = el('div', 'cs-empty');
    if (icon) wrap.appendChild(el('div', 'cs-empty-icon', icon));
    wrap.appendChild(el('div', 'cs-empty-text', message));
    return wrap;
  }

  /* ================================================================
     STEP CARD — one numbered step in the post-Generate guide
     (Season Manager's "Step 1 / Step 2 / Step 3").
     ================================================================ */
  function buildStepCard(number, title, bodyEl) {
    var card = el('div', 'cs-step-card');
    var head = el('div', 'cs-step-head');
    head.appendChild(el('span', 'cs-step-num', String(number)));
    head.appendChild(el('span', 'cs-step-title', title));
    card.appendChild(head);
    var body = el('div', 'cs-step-body');
    if (bodyEl) body.appendChild(bodyEl);
    card.appendChild(body);
    return card;
  }

  /* ================================================================
     DISABLED CARD — reserved "coming soon" placeholder (Settings'
     Timeline/Export/Backup). Never clickable, never does anything.
     ================================================================ */
  function buildDisabledCard(icon, title) {
    var card = el('div', 'cs-card cs-card-disabled');
    card.appendChild(el('div', 'cs-card-icon', icon || ''));
    card.appendChild(el('div', 'cs-card-title', title || ''));
    card.appendChild(el('div', 'cs-card-subtitle', 'Coming soon'));
    return card;
  }

  /* ================================================================
     MEDIA CHECKLIST — season/vault card content. Only useful, plain-
     language info (a photo/video/moment count, or whether a cover/
     title image exists) — never manifest/registry-speak.
     ================================================================ */
  function buildChecklistRow() {
    return el('div', 'cs-checklist-row');
  }

  function buildChecklistCheckItem(label, ok) {
    var item = el('span', 'cs-checklist-item' + (ok ? ' cs-checklist-ok' : ' cs-checklist-missing'));
    item.appendChild(el('span', 'cs-checklist-icon', ok ? '✔' : '○'));
    item.appendChild(el('span', 'cs-checklist-label', label));
    return item;
  }

  function buildChecklistCountItem(icon, count, label) {
    var item = el('span', 'cs-checklist-item cs-checklist-count');
    item.appendChild(el('span', 'cs-checklist-icon', icon));
    item.appendChild(el('span', 'cs-checklist-label', count + ' ' + label));
    return item;
  }

  /* Published (real, committed, live on the public site) vs Local Only
     (created/edited on disk but not yet git-committed & pushed). */
  function buildStatusTag(published) {
    var tag = el('span', 'cs-tag-status ' + (published ? 'cs-tag-published' : 'cs-tag-local'), published ? 'PUBLISHED' : 'LOCAL ONLY');
    tag.title = published
      ? 'Live on the public site.'
      : 'Visible only inside your local project. Will appear publicly after git commit + git push.';
    return tag;
  }

  /* ================================================================
     COMPLETION CARD — one consolidated "you're done, here's what's
     next" card (replaces stacking several step cards). Used by
     Create Season / Create Vault's success screen.
     ================================================================ */
  function buildCompletionCard(opts) {
    opts = opts || {};
    var card = el('div', 'cs-completion-card');
    card.appendChild(el('div', 'cs-completion-title', opts.title || ''));

    if (opts.steps && opts.steps.length) {
      card.appendChild(el('div', 'cs-completion-steps-heading', 'Next Steps'));
      var stepsWrap = el('div', 'cs-completion-steps');
      opts.steps.forEach(function (step, i) {
        var row = el('div', 'cs-completion-step');
        row.appendChild(el('span', 'cs-completion-step-num', String(i + 1)));
        var textWrap = el('div', 'cs-completion-step-text');
        textWrap.appendChild(el('div', 'cs-completion-step-label', step.label));
        if (step.detail) {
          var codeEl = el('code', 'cs-completion-step-detail', step.detail);
          textWrap.appendChild(codeEl);
        }
        row.appendChild(textWrap);
        if (step.copyButton) {
          row.appendChild(buildCopyButton('Copy', step.copyButton.getText, { variant: 'secondary', toastMessage: step.copyButton.toastMessage || 'Copied' }));
        }
        stepsWrap.appendChild(row);
      });
      card.appendChild(stepsWrap);
    }

    if (opts.actions && opts.actions.length) {
      var actionsRow = el('div', 'cs-completion-actions');
      opts.actions.forEach(function (a) { actionsRow.appendChild(a); });
      card.appendChild(actionsRow);
    }

    return card;
  }

  /* ================================================================
     CONFIRM MODAL — generic Cancel/Delete or Save/Discard/Cancel
     prompt. Same glass-modal recipe as the rest of the Studio (reuses
     .cs-panel-body's translucency language, not a new visual system).
     Only one instance shown at a time.
     ================================================================ */
  function buildConfirmModal(opts) {
    opts = opts || {};
    var existing = document.getElementById('cs-modal-overlay');
    if (existing) existing.parentNode.removeChild(existing);

    var overlay = el('div', 'cs-modal-overlay');
    overlay.id = 'cs-modal-overlay';
    var modal = el('div', 'cs-modal');
    if (opts.title) modal.appendChild(el('div', 'cs-modal-title', opts.title));
    if (opts.message) modal.appendChild(el('div', 'cs-modal-message', opts.message));

    var actions = el('div', 'cs-modal-actions');
    (opts.buttons || []).forEach(function (btnDef) {
      actions.appendChild(buildButton(btnDef.label, {
        variant: btnDef.variant || 'secondary',
        onClick: function () {
          close();
          if (btnDef.onClick) btnDef.onClick();
        }
      }));
    });
    modal.appendChild(actions);
    overlay.appendChild(modal);

    function close() {
      overlay.classList.remove('cs-modal-in');
      setTimeout(function () { if (overlay.parentNode) overlay.parentNode.removeChild(overlay); }, 250);
    }
    overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });
    document.addEventListener('keydown', function escHandler(e) {
      if (e.key === 'Escape') { close(); document.removeEventListener('keydown', escHandler); }
    });

    document.body.appendChild(overlay);
    requestAnimationFrame(function () { overlay.classList.add('cs-modal-in'); });
    return { close: close };
  }

  /* Delete confirmation — "Delete “Garba Night”?" / Cancel / Delete. */
  function confirmDelete(itemLabel, onConfirm) {
    buildConfirmModal({
      title: 'Delete',
      message: '“' + itemLabel + '”?',
      buttons: [
        { label: 'Cancel', variant: 'secondary' },
        { label: 'Delete', variant: 'danger', onClick: onConfirm }
      ]
    });
  }

  /* Unsaved-changes prompt — Save / Discard / Cancel. */
  function confirmUnsavedChanges(opts) {
    buildConfirmModal({
      title: 'You have unsaved changes',
      buttons: [
        { label: 'Cancel', variant: 'secondary', onClick: opts.onCancel },
        { label: 'Discard', variant: 'danger', onClick: opts.onDiscard },
        { label: 'Save', variant: 'primary', onClick: opts.onSave }
      ]
    });
  }

  /* ================================================================
     OPEN FOLDER — a browser has no API to reveal a folder in the OS
     file explorer, so this honestly does the next best thing: copies
     the exact path to the clipboard (a real capability) rather than
     pretending to open anything.
     ================================================================ */
  function buildOpenFolderButton(path, opts) {
    opts = opts || {};
    return buildButton('📂 Open Folder', {
      variant: opts.variant || 'secondary',
      onClick: function () {
        var done = function () { showToast('Folder path copied — paste into Explorer/Finder'); };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(path).then(done).catch(function () { fallbackCopy(path); done(); });
        } else {
          fallbackCopy(path);
          done();
        }
      }
    });
  }

  /* ================================================================
     DROPZONE — click-to-browse AND drag-and-drop, funneled into one
     onFiles(fileList) callback either way, so callers have exactly one
     upload code path. Disabled (no listeners at all, not just a CSS
     dim) until the caller has somewhere real to write the files.
     ================================================================ */
  function buildDropzone(opts) {
    opts = opts || {};
    var wrap = el('div', 'cs-dropzone' + (opts.disabled ? ' cs-dropzone-disabled' : ''));
    wrap.appendChild(el('div', 'cs-dropzone-label', opts.label || 'Click or drop files here'));
    if (opts.hint) wrap.appendChild(el('div', 'cs-dropzone-hint', opts.hint));
    if (opts.disabled) return wrap;

    var input = document.createElement('input');
    input.type = 'file';
    if (opts.accept) input.accept = opts.accept;
    input.multiple = opts.multiple !== false;
    input.style.display = 'none';
    wrap.appendChild(input);

    wrap.addEventListener('click', function () { input.click(); });
    input.addEventListener('change', function () {
      if (input.files && input.files.length && opts.onFiles) opts.onFiles(input.files);
      input.value = '';
    });
    ['dragenter', 'dragover'].forEach(function (evt) {
      wrap.addEventListener(evt, function (e) { e.preventDefault(); wrap.classList.add('cs-dropzone-active'); });
    });
    ['dragleave', 'drop'].forEach(function (evt) {
      wrap.addEventListener(evt, function (e) { e.preventDefault(); wrap.classList.remove('cs-dropzone-active'); });
    });
    wrap.addEventListener('drop', function (e) {
      var files = e.dataTransfer && e.dataTransfer.files;
      if (files && files.length && opts.onFiles) opts.onFiles(files);
    });

    return wrap;
  }

  /* ================================================================
     SELECT — custom-styled <select>, used for sort-order pickers.
     ================================================================ */
  function buildSelect(opts) {
    opts = opts || {};
    var wrap = el('div', 'cs-field');
    if (opts.label) wrap.appendChild(el('label', 'cs-field-label', opts.label));
    var select = document.createElement('select');
    select.className = 'cs-select';
    (opts.options || []).forEach(function (o) {
      var optEl = document.createElement('option');
      optEl.value = o.value;
      optEl.textContent = o.label;
      if (o.value === opts.value) optEl.selected = true;
      select.appendChild(optEl);
    });
    if (opts.onChange) select.addEventListener('change', function () { opts.onChange(select.value); });
    wrap.appendChild(select);
    wrap.selectEl = select;
    return wrap;
  }

  /* ================================================================
     ASSET TILE — thumbnail + filename + delete, used by the
     Decoration Manager's thumbnail grids. Delete always confirms
     first via confirmDelete, same as every other delete in the Studio.
     ================================================================ */
  function buildAssetTile(opts) {
    opts = opts || {};
    var tile = el('div', 'cs-asset-tile');
    var thumb = el('div', 'cs-thumb');
    if (opts.isVideo) {
      var video = document.createElement('video');
      video.src = opts.src;
      video.muted = true;
      video.onerror = function () { thumb.innerHTML = ''; thumb.appendChild(el('div', 'cs-dropzone-label', '🎥')); };
      thumb.appendChild(video);
    } else {
      var img = document.createElement('img');
      img.src = opts.src;
      img.alt = '';
      img.loading = 'lazy';
      img.onerror = function () { thumb.innerHTML = ''; thumb.appendChild(el('div', 'cs-dropzone-label', '📸')); };
      thumb.appendChild(img);
    }
    tile.appendChild(thumb);
    tile.appendChild(el('div', 'cs-asset-tile-name', opts.name || ''));
    if (opts.onDelete) {
      var del = buildButton('🗑', {
        variant: 'danger',
        title: 'Delete ' + (opts.name || ''),
        onClick: function () { confirmDelete(opts.name || 'this decoration', opts.onDelete); }
      });
      del.classList.add('cs-asset-tile-delete');
      tile.appendChild(del);
    }
    return tile;
  }

  /* ================================================================
     IMAGE SLOT — single required image (Logo / Carousel Cover): a
     dropzone when empty, a preview + Replace/Remove once uploaded.
     One implementation shared by both Season Wizard slots so neither
     duplicates the other's upload/preview/remove wiring.
     ================================================================ */
  function buildImageSlot(opts) {
    opts = opts || {};
    var wrap = el('div', 'cs-image-slot');
    wrap.appendChild(el('label', 'cs-field-label', opts.label || ''));
    var body = el('div');
    wrap.appendChild(body);

    function renderEmpty() {
      body.innerHTML = '';
      body.appendChild(buildDropzone({
        label: opts.dropLabel || 'Click or drop a file here',
        hint: opts.hint || null,
        accept: opts.accept || '.jpg,.jpeg',
        multiple: false,
        disabled: !opts.enabled,
        onFiles: function (files) { if (files && files.length && opts.onUpload) opts.onUpload(files[0], renderState); }
      }));
    }

    function renderPreview(src) {
      body.innerHTML = '';
      var previewWrap = el('div', 'cs-image-slot-preview');
      var img = document.createElement('img');
      img.src = src + (src.indexOf('?') === -1 ? '?t=' : '&t=') + Date.now(); /* bust cache after Replace */
      img.alt = '';
      img.onerror = renderEmpty; /* file vanished (e.g. Remove elsewhere) — fall back gracefully */
      previewWrap.appendChild(img);
      body.appendChild(previewWrap);

      var actions = el('div', 'cs-command-row');
      actions.appendChild(buildButton('Replace', { variant: 'secondary', disabled: !opts.enabled, onClick: renderEmpty }));
      if (opts.onRemove) {
        actions.appendChild(buildButton('Remove', {
          variant: 'danger',
          disabled: !opts.enabled,
          onClick: function () { confirmDelete(opts.label || 'this image', function () { opts.onRemove(renderState); }); }
        }));
      }
      body.appendChild(actions);
    }

    function renderState(hasImage, src) {
      if (hasImage) renderPreview(src); else renderEmpty();
    }

    renderState(opts.hasImage, opts.src);
    return wrap;
  }

  return {
    el: el,
    buildButton: buildButton,
    buildTextField: buildTextField,
    showToast: showToast,
    buildCopyButton: buildCopyButton,
    buildDownloadButton: buildDownloadButton,
    buildCommandPanel: buildCommandPanel,
    buildGlassCard: buildGlassCard,
    buildStatTile: buildStatTile,
    buildSectionHeader: buildSectionHeader,
    buildBackNav: buildBackNav,
    buildStatusRow: buildStatusRow,
    buildChipEditor: buildChipEditor,
    buildPillPicker: buildPillPicker,
    buildInfoCard: buildInfoCard,
    buildEmptyState: buildEmptyState,
    buildStepCard: buildStepCard,
    buildDisabledCard: buildDisabledCard,
    buildConfirmModal: buildConfirmModal,
    confirmDelete: confirmDelete,
    confirmUnsavedChanges: confirmUnsavedChanges,
    buildOpenFolderButton: buildOpenFolderButton,
    buildCompletionCard: buildCompletionCard,
    buildChecklistRow: buildChecklistRow,
    buildChecklistCheckItem: buildChecklistCheckItem,
    buildChecklistCountItem: buildChecklistCountItem,
    buildStatusTag: buildStatusTag,
    buildDropzone: buildDropzone,
    buildSelect: buildSelect,
    buildAssetTile: buildAssetTile,
    buildImageSlot: buildImageSlot
  };
})();
