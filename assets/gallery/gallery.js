/* ================================================================
   AMOURFLIX GALLERY ENGINE — gallery.js
   ================================================================

   USAGE — define window.AF_GALLERY before this script loads:

   window.AF_GALLERY = {
     mediaBase: '../assets/seasons/s1/',
     blocks: [
       {
         layout: 'A',
         hero:     { type: 'photo', src: 'img1.jpg' },
         supports: [
           { type: 'photo', src: 'img2.jpg' },
           { type: 'photo', src: 'img3.jpg' }
         ]
       },
       {
         layout: 'B',
         hero:     { type: 'video', src: 'video1.mp4' },
         supports: [
           { type: 'photo', src: 'img4.jpg' },
           { type: 'photo', src: 'img5.jpg' }
         ]
       },
       {
         layout: 'C',
         hero:     { type: 'photo', src: 'img6.jpg' },
         supports: [
           { type: 'photo', src: 'img7.jpg' },
           { type: 'photo', src: 'img8.jpg' },
           { type: 'video', src: 'video2.mp4' }
         ]
       }
     ]
   };

   To add real media: place files in mediaBase folder and populate
   src values above. No other changes needed.
   ================================================================ */

(function () {
  'use strict';

  /* ---- state ---- */
  var _initialized  = false;
  var _photos      = [];    /* [{ src, el }] — all photo items, in render order */
  var _viewerIdx   = 0;
  var _viewer      = null;
  var _viewerImg   = null;
  var _viewerCtr   = null;
  var _videoOverlay = null;
  var _videoEl     = null;

  /* ================================================================
     RENDER — builds all blocks into #af-gallery
     ================================================================ */
  function buildGallery(config) {
    var container = document.getElementById('af-gallery');
    if (!container) return;

    var base   = (config.mediaBase || '').replace(/\/?$/, '/');
    var blocks = config.blocks || [];
    var wraps  = [];

    for (var i = 0; i < blocks.length; i++) {
      var wrap = buildBlock(blocks[i], base);
      container.appendChild(wrap);
      wraps.push(wrap);
    }

    if (window.AmourFlixGalleryDecor && typeof window.AmourFlixGalleryDecor.attach === 'function') {
      window.AmourFlixGalleryDecor.attach(wraps, { vault: !!config.vault });
    }
  }

  function buildBlock(block, base) {
    var layout = (block.layout || 'A').toLowerCase();

    var outer = document.createElement('div');
    outer.className = 'af-block-wrap af-wrap-' + layout;

    /* media grid */
    var wrap = document.createElement('div');
    wrap.className = 'af-block af-block-' + layout;

    if (block.hero) {
      wrap.appendChild(buildItem(block.hero, base, true));
    }

    var supports = block.supports || [];
    for (var i = 0; i < supports.length; i++) {
      wrap.appendChild(buildItem(supports[i], base, false));
    }

    /* Layout A's grid reserves exactly 2 support cells beside the hero.
       When a gallery's media count doesn't divide evenly across the
       layout cycle, the final block can be built with fewer items than
       Layout A expects (see buildConfig's tail handling in
       gallery-auto.js) — CSS Grid leaves any unassigned cell blank
       rather than collapsing it, which reads as a large empty gap.
       Stretch the item(s) that do exist to fill the grid completely. */
    if (layout === 'a' && supports.length < 2 && block.hero) {
      wrap.lastChild.classList.add('af-solo-fill');
    }

    outer.appendChild(wrap);

    return outer;
  }

  /* ---- single media card ---- */
  function buildItem(item, base, isHero) {
    var el = document.createElement('div');
    el.className = 'af-item' + (isHero ? ' af-hero' : ' af-support');

    var type = item ? item.type : 'photo';

    if (type === 'video') {
      el.classList.add('af-video-item');
      buildVideoItem(el, item, base);
    } else {
      el.classList.add('af-photo-item');
      buildPhotoItem(el, item, base);
    }

    return el;
  }

  /* ---- photo card ---- */
  function buildPhotoItem(el, item, base) {
    /* placeholder icon */
    el.appendChild(makePlaceholderIcon('photo'));

    var src = (item && item.src) ? base + item.src : null;
    if (!src) return;

    var img = document.createElement('img');
    img.className = 'af-img';
    img.alt = '';
    img.src = src;

    img.addEventListener('load', function () {
      img.classList.add('af-loaded');
      el.classList.add('af-has-media');
    });
    /* on error: placeholder stays visible — no class added */

    el.appendChild(img);

    /* register in photo list for viewer */
    var idx = _photos.length;
    _photos.push({ src: src, el: el });
    el.setAttribute('data-photo-idx', String(idx));
    el.addEventListener('click', function () { openViewer(idx); });
  }

  /* ---- video card ---- */
  function buildVideoItem(el, item, base) {
    el.appendChild(makePlaceholderIcon('video'));

    var src = (item && item.src) ? base + item.src : null;
    if (!src) return;

    /* muted decorative thumbnail (lets audio manager ignore it) */
    var thumb = document.createElement('video');
    thumb.className = 'af-thumb';
    thumb.muted    = true;
    thumb.loop     = true;
    thumb.autoplay = true;
    thumb.playsInline = true;
    var src_el = document.createElement('source');
    src_el.src = src;
    thumb.appendChild(src_el);
    thumb.addEventListener('loadeddata', function () {
      el.classList.add('af-has-media');
    });
    /* insert behind play icon */
    el.insertBefore(thumb, el.firstChild);

    el.addEventListener('click', function () { openVideoViewer(src); });
  }

  /* ---- placeholder icon helper ---- */
  function makePlaceholderIcon(type) {
    var wrap = document.createElement('div');
    wrap.className = 'af-placeholder-icon';

    var svg;
    if (type === 'video') {
      svg = '<svg viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.18)" stroke-width="1.2">' +
            '<polygon points="5,3 19,12 5,21"/>' +
            '</svg>';
    } else {
      svg = '<svg viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.18)" stroke-width="1.2">' +
            '<rect x="2" y="5" width="20" height="14" rx="2"/>' +
            '<circle cx="12" cy="12" r="3.5"/>' +
            '<circle cx="17.5" cy="7.5" r="1"/>' +
            '</svg>';
    }

    var iconEl = document.createElement('div');
    iconEl.innerHTML = svg;

    var label = document.createElement('span');
    label.className = 'af-placeholder-label';
    label.textContent = type === 'video' ? 'video' : 'photo';

    wrap.appendChild(iconEl);
    wrap.appendChild(label);
    return wrap;
  }

  /* ================================================================
     PHOTO VIEWER
     ================================================================ */
  function createViewer() {
    _viewer = document.createElement('div');
    _viewer.className = 'af-viewer';
    _viewer.setAttribute('role', 'dialog');
    _viewer.setAttribute('aria-modal', 'true');

    /* close */
    var closeBtn = document.createElement('button');
    closeBtn.className = 'af-viewer-close';
    closeBtn.innerHTML = '&times;';
    closeBtn.addEventListener('click', closeViewer);

    /* prev */
    var prevBtn = document.createElement('button');
    prevBtn.className = 'af-viewer-prev';
    prevBtn.innerHTML = '&#8592;';
    prevBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      viewerNav(-1);
    });

    /* next */
    var nextBtn = document.createElement('button');
    nextBtn.className = 'af-viewer-next';
    nextBtn.innerHTML = '&#8594;';
    nextBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      viewerNav(1);
    });

    /* image */
    var imgWrap = document.createElement('div');
    imgWrap.className = 'af-viewer-img-wrap';
    _viewerImg = document.createElement('img');
    _viewerImg.className = 'af-viewer-img';
    _viewerImg.alt = '';
    imgWrap.appendChild(_viewerImg);

    /* counter */
    _viewerCtr = document.createElement('div');
    _viewerCtr.className = 'af-viewer-counter';

    /* backdrop click closes */
    _viewer.addEventListener('click', function (e) {
      if (e.target === _viewer) closeViewer();
    });

    _viewer.appendChild(closeBtn);
    _viewer.appendChild(prevBtn);
    _viewer.appendChild(nextBtn);
    _viewer.appendChild(imgWrap);
    _viewer.appendChild(_viewerCtr);
    document.body.appendChild(_viewer);
  }

  function openViewer(idx) {
    _viewerIdx = idx;
    showPhoto(idx);
    _viewer.classList.add('af-viewer-open');
    document.body.style.overflow = 'hidden';
    /* music continues — photo viewer has no audio element */
  }

  function closeViewer() {
    _viewer.classList.remove('af-viewer-open');
    document.body.style.overflow = '';
  }

  function showPhoto(idx) {
    var photo = _photos[idx];
    if (!photo) return;

    /* retrigger animation */
    _viewerImg.style.animation = 'none';
    _viewerImg.offsetHeight; /* reflow */
    _viewerImg.style.animation = '';

    _viewerImg.src = photo.src;
    _viewerIdx = idx;
    _viewerCtr.textContent = (idx + 1) + ' / ' + _photos.length;
  }

  function viewerNav(dir) {
    var next = (_viewerIdx + dir + _photos.length) % _photos.length;
    showPhoto(next);
  }

  /* ================================================================
     VIDEO VIEWER
     ================================================================ */
  function createVideoOverlay() {
    _videoOverlay = document.createElement('div');
    _videoOverlay.className = 'af-video-overlay';

    var wrap = document.createElement('div');
    wrap.className = 'af-video-wrap';

    var closeBtn = document.createElement('button');
    closeBtn.className = 'af-video-close';
    closeBtn.innerHTML = '&times;';
    closeBtn.addEventListener('click', closeVideoViewer);

    _videoEl = document.createElement('video');
    _videoEl.controls   = true;
    _videoEl.playsInline = true;

    /* audio manager hooks */
    _videoEl.addEventListener('play', function () {
      if (window.AmourFlixAudio && AmourFlixAudio.onVideoPlay) {
        AmourFlixAudio.onVideoPlay();
      }
    });
    _videoEl.addEventListener('pause', function () {
      if (window.AmourFlixAudio && AmourFlixAudio.onVideoStop) {
        AmourFlixAudio.onVideoStop();
      }
    });
    _videoEl.addEventListener('ended', function () {
      if (window.AmourFlixAudio && AmourFlixAudio.onVideoStop) {
        AmourFlixAudio.onVideoStop();
      }
    });

    /* backdrop click closes */
    _videoOverlay.addEventListener('click', function (e) {
      if (e.target === _videoOverlay) closeVideoViewer();
    });

    wrap.appendChild(closeBtn);
    wrap.appendChild(_videoEl);
    _videoOverlay.appendChild(wrap);
    document.body.appendChild(_videoOverlay);
  }

  function openVideoViewer(src) {
    _videoEl.src = src;
    _videoOverlay.classList.add('af-video-open');
    document.body.style.overflow = 'hidden';
    _videoEl.play().catch(function () {});
  }

  function closeVideoViewer() {
    _videoEl.pause();
    _videoEl.src = '';
    _videoOverlay.classList.remove('af-video-open');
    document.body.style.overflow = '';
    /* resume music if it was paused by this video */
    if (window.AmourFlixAudio && AmourFlixAudio.onVideoStop) {
      AmourFlixAudio.onVideoStop();
    }
  }

  /* ================================================================
     KEYBOARD
     ================================================================ */
  function setupKeyboard() {
    document.addEventListener('keydown', function (e) {
      if (_viewer && _viewer.classList.contains('af-viewer-open')) {
        if (e.key === 'Escape')      { closeViewer(); return; }
        if (e.key === 'ArrowLeft')   { viewerNav(-1); return; }
        if (e.key === 'ArrowRight')  { viewerNav(1);  return; }
      }
      if (_videoOverlay && _videoOverlay.classList.contains('af-video-open')) {
        if (e.key === 'Escape') { closeVideoViewer(); }
      }
    });
  }

  /* ================================================================
     INIT
     ================================================================ */
  function init() {
    if (_initialized) return;
    var config = window.AF_GALLERY;
    if (!config) return;
    _initialized = true;

    buildGallery(config);
    createViewer();
    createVideoOverlay();
    setupKeyboard();
  }

  /* Exposed so gallery-auto.js can trigger render after async manifest load */
  window.AF_GALLERY_INIT = init;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})();
