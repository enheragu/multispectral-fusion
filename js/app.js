// js/app.js — Main UI, state, pipeline, and init for Multispectral Fusion.
// Depends on: app-math.js (window.FusionMath), app-compute.js (window.FusionCompute).
(() => {
  'use strict';

  /* ════════════════════════════════════════════════════════════════
     CONSTANTS
  ════════════════════════════════════════════════════════════════ */

  // Preloaded example pairs (paths relative to the tool root). `fused` starts the names of their exact results, computed
  // beforehand by scripts/render_fusion_examples.py at FUSED_SIDE, so that the examples do not need Python.
  const EXAMPLES = [
    { label: 'KAIST Day', rgb: 'media/KAIST_day_visible_image.png', lwir: 'media/KAIST_day_lwir_image.png', fused: 'media/fused/KAIST_day', credit: 'kaist' },
    { label: 'LLVIP', rgb: 'media/LLVIP_visible_image.png', lwir: 'media/LLVIP_lwir_image.png', fused: 'media/fused/LLVIP', credit: 'llvip' },
  ];
  const FUSED_SIDE = 512;
  const BUILD = new URL(document.currentScript.src).search;   // ?v=<build>: each build asks for its own files

  // Source of each example pair, shown under the selector (same citations as the
  // Model & Data Inspector of mlv-tools). The LLVIP pair is image 210263 of its
  // test set; its terms of use allow non-commercial use with a reference to the paper.
  const EXAMPLE_CREDITS = {
    kaist: {
      name: 'KAIST',
      citation: 'Hwang, S., Park, J., Kim, N., Choi, Y. &amp; Kweon, I. S. (2015). Multispectral Pedestrian Detection: Benchmark Dataset and Baselines. <em>Proceedings of CVPR 2015</em>.',
      license: { name: 'CC BY-NC-SA 4.0', url: 'https://creativecommons.org/licenses/by-nc-sa/4.0/' },
    },
    llvip: {
      name: 'LLVIP',
      citation: 'Jia, X., Zhu, C., Li, M., Tang, W. &amp; Zhou, W. (2021). LLVIP: A visible-infrared paired dataset for low-light vision. <em>Proceedings of the IEEE/CVF International Conference on Computer Vision Workshops</em>, 3489–3497.',
      termsOfUse: 'https://github.com/bupt-ai-cz/LLVIP/blob/main/Term%20of%20Use%20and%20License.md',
      website: 'https://bupt-ai-cz.github.io/LLVIP/',
    },
  };

  // Families of methods. The first method of each opens with it.
  const STRATEGIES = {
    'static-early': {
      methods: ['rgbt', 'hsvt', 'vths', 'vt'],
      tabsId: 'method-tabs', hintId: 'strategy-hint', listId: 'strategy-methods-static',
    },
    repr: {
      methods: ['wavelet', 'waveletmax', 'curvelet', 'curveletmax', 'pca', 'fa'],
      tabsId: 'method-tabs-repr', hintId: 'strategy-hint-repr', listId: 'strategy-methods-repr',
    },
    alpha: {
      methods: ['sobel', 'ssim', 'superpixel'],
      tabsId: 'method-tabs-alpha', hintId: 'strategy-hint-alpha', listId: 'strategy-methods-alpha',
    },
  };
  const ALL_METHODS = Object.values(STRATEGIES).flatMap((strategy) => strategy.methods);

  // Their intermediate cards show previews with enhanced contrast, marked with an asterisk.
  const STAR_METHODS = new Set(['wavelet', 'waveletmax', 'curvelet', 'curveletmax', 'sobel', 'ssim', 'superpixel', 'fa']);

  /* ════════════════════════════════════════════════════════════════
     I18N
  ════════════════════════════════════════════════════════════════ */

  const i18nApi = window.FusionI18n;
  const copy = () => i18nApi.getCopy(i18nApi.getLang());   // for the nested texts: t() only returns strings

  /* ════════════════════════════════════════════════════════════════
     IMPORTS FROM COMPANION MODULES
  ════════════════════════════════════════════════════════════════ */

  const { bitmapToImageData, workingSize, equalizeToOffscreenCanvas } = window.FusionMath;
  const { COMPUTE_FN } = window.FusionCompute;
  const { downloadCanvas } = window.SharedUiCore;

  /* ════════════════════════════════════════════════════════════════
     STATE
  ════════════════════════════════════════════════════════════════ */

  const state = {
    activeExample: null,
    activeStrategy: 'static-early',
    activeMethod: 'rgbt',
    pipelineResults: {},
    pipelineImageData: {},  // canvasId → full-res ImageData
    diagramHeight: 0,       // of the last diagram drawn
    anchor: null,           // bottom tab that was pressed, and where it was (see releaseAnchor)
    generating: false,
    maxWorkSide: FUSED_SIDE,   // resolution cap (longer side); user-selectable, 0 = full res
    // The two images: the one loaded, the one the user gave (kept while an example is shown) and whether it is equalized.
    images: {
      rgb:  { raw: null, label: '', custom: null, customLabel: '', equalize: false },
      lwir: { raw: null, label: '', custom: null, customLabel: '', equalize: false },
    },
    loadingExample: new Set(),   // images of the active example still on their way
    loadError:    null,    // status key of a picture that could not be read
    runError:     false,   // the last run could not prepare the images
    histLog:      true,    // histogram Y axis: false=linear, true=logarithmic (thumbnails and enlarged one).
                           // Default log: image histograms have a huge dynamic range (a spike at one
                           // intensity dwarfs the rest) so linear collapses most channels to a flat line.
    pipelineConnectionData: {},  // method → { cardEls, opNodeEls, connections }
    fusionInput:  null,    // { rgbData, lwirData, w, h, … } of the last run; what every result belongs to
    pyOutputs:    {},      // method → ImageData of the Python reference
    pyPending:    {},      // method → where it is coming from: 'file' (computed beforehand) or 'python'
    pyFailed:     {},      // method → true when Python could not compute it and the JS approximation stays
    isCustomMode: false,
  };

  ALL_METHODS.forEach((m) => { state.pipelineResults[m] = null; });

  /* ════════════════════════════════════════════════════════════════
     DOM CACHE
  ════════════════════════════════════════════════════════════════ */

  const dom = {
    selectExample:    document.getElementById('select-example'),
    selectResolution: document.getElementById('select-resolution'),
    histRgb:          document.getElementById('hist-rgb'),
    histLwir:         document.getElementById('hist-lwir'),
    btnExpandHistRgb: document.getElementById('btn-expand-hist-rgb'),
    btnExpandHistLwir:document.getElementById('btn-expand-hist-lwir'),
    histLogScale:     document.getElementById('hist-log-scale'),
    chkEqualizeRgb:   document.getElementById('chk-equalize-rgb'),
    chkEqualizeLwir:  document.getElementById('chk-equalize-lwir'),

    btnGenerate:      document.getElementById('btn-generate'),
    btnDownload:      document.getElementById('btn-download-active'),

    pipelineContainer: document.querySelector('.pipeline-container'),
    pipelinePanels:   Object.fromEntries(
      ALL_METHODS.map((m) => [m, document.getElementById(`pipeline-${m}`)])
    ),

  };

  /* ════════════════════════════════════════════════════════════════
     HISTOGRAM  (Chart.js)
  ════════════════════════════════════════════════════════════════ */

  /**
   * Compute per-channel pixel histograms from a bitmap.
   * Returns { hR, hG, hB } Uint32Array[256] each.
   */
  function computePixelHistogram(bitmap) {
    if (!bitmap) return null;
    const oc = new OffscreenCanvas(bitmap.width, bitmap.height);
    oc.getContext('2d').drawImage(bitmap, 0, 0);
    const { data, width, height } = oc.getContext('2d').getImageData(0, 0, bitmap.width, bitmap.height);
    const n = width * height;
    const hR = new Uint32Array(256), hG = new Uint32Array(256), hB = new Uint32Array(256);
    for (let i = 0; i < n; i++) { hR[data[i*4]]++; hG[data[i*4+1]]++; hB[data[i*4+2]]++; }
    return { hR, hG, hB };
  }

  function histPointData(hist, log) {
    // In log mode zero counts must become gaps (null) — a logarithmic axis can't
    // plot 0 and would otherwise break the line / fill.
    return Array.from(hist, (y, x) => ({ x, y: (log && y <= 0) ? null : y }));
  }

  /** Read a CSS custom property value from the document root. */
  function cssVar(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || name;
  }

  function histChannelColors(type) {
    return (type === 'rgb' ? ['--clr-ch-r', '--clr-ch-g', '--clr-ch-b'] : ['--clr-ch-t']).map(cssVar);
  }

  function histChannels(type, bitmap) {
    const { hR, hG, hB } = computePixelHistogram(bitmap);
    return type === 'rgb' ? [hR, hG, hB] : [hR];
  }

  function histChannelLabels(type) {
    return type === 'rgb'
      ? [i18nApi.t('histChannelR'), i18nApi.t('histChannelG'), i18nApi.t('histChannelB')]
      : [i18nApi.t('histChannelT')];
  }

  /** Chart of the enlarged histogram, with one line per channel. */
  function createHistogramChart(canvas, type, channels) {
    const L = window.SharedChartLegend;
    const theme = L.getChartTheme();
    const log = state.histLog;
    const FILL_BASE = 0.12;

    const colors = histChannelColors(type);
    const labels = histChannelLabels(type);
    const datasets = channels.map((counts, i) => ({
      parsing: false, fill: true, pointRadius: 0, tension: 0.1, borderWidth: 1.5,
      label: labels[i],
      data: histPointData(counts, log),
      borderColor: colors[i],
      backgroundColor: L.withAlpha(colors[i], FILL_BASE),
    }));

    // Start from the shared legend (theme-aware labels) but REPLACE its hover
    // handlers with a much stronger highlight: the hovered channel goes fully
    // solid + thicker line + brought to front, the others fade right back.
    // (We OVERRIDE, not stack onto, the shared onHover/onLeave — stacking caused a
    // double-mutation that captured the dimmed colour as "original" and left
    // channels stuck. _baseBorder is captured once, before any mutation.)
    const legendWithHighlight = L.createLegendOptions({ position: 'top' });
    legendWithHighlight.onHover = (_e, item, legend) => {
      const ci = legend.chart;
      ci.data.datasets.forEach((ds) => { if (ds._baseBorder == null) ds._baseBorder = ds.borderColor; });
      ci.data.datasets.forEach((ds, i) => {
        const active = i === item.datasetIndex;
        ds.borderColor     = active ? ds._baseBorder : L.withAlpha(ds._baseBorder, 0.12);
        ds.backgroundColor = L.withAlpha(ds._baseBorder, active ? 0.45 : 0.03);
        ds.borderWidth     = active ? 2.6 : 1;
        // NOTE: do NOT touch ds.order — Chart.js sorts the LEGEND items by order,
        // so raising the hovered dataset shoved its label to the end (the legend
        // "jumped to the right" on hover). The solid-vs-faded colours already make
        // the active channel dominant, so no z-reordering is needed.
      });
      ci.update('none');
    };
    legendWithHighlight.onLeave = (_e, _item, legend) => {
      const ci = legend.chart;
      ci.data.datasets.forEach((ds) => {
        if (ds._baseBorder == null) ds._baseBorder = ds.borderColor;
        ds.borderColor     = ds._baseBorder;
        ds.backgroundColor = L.withAlpha(ds._baseBorder, FILL_BASE);
        ds.borderWidth     = 1.5;
      });
      ci.update('none');
    };

    // Log: from 1 to the peak, so that both the spike and the long tail are legible (image histograms have a huge
    // dynamic range). Linear: the whole range, the dominant peak at full height.
    const peak = channels.reduce((max, counts) => counts.reduce((m, n) => Math.max(m, n), max), 0);
    const yMin = log ? 1 : 0;
    const yMax = log ? (peak > 1 ? peak : undefined) : (peak > 0 ? Math.ceil(peak * 1.02) : undefined);

    return new window.Chart(canvas, {
      type: 'line',
      data: { datasets },
      options: L.buildChartOptions({
        maintainAspectRatio: false,
        parsing: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: legendWithHighlight,
          tooltip: L.createTooltipOptions({
            mode: 'index',
            intersect: false,
            callbacks: {
              title: (items) => items[0] ? `${i18nApi.t('histIntensity')}: ${items[0].parsed.x}` : '',
              label: (item) => `${item.dataset.label}: ${item.parsed.y.toLocaleString('en-US')}`,
            },
          }),
        },
        scales: {
          x: L.buildLinearScale(i18nApi.t('histIntensity'), 0, 255, { ticks: { maxTicksLimit: 9, color: theme.text } }),
          y: Object.assign(L.buildLinearScale(i18nApi.t('histCount'), yMin, yMax, { ticks: { maxTicksLimit: 5, color: theme.text } }),
            { type: log ? 'logarithmic' : 'linear' }),
        },
      }),
    });
  }

  /**
   * Draw the per-channel histogram directly on the small thumbnail canvas.
   * Chart.js mis-renders the line on this tiny canvas (the line drew flat at the
   * top regardless of the — verified correct — scale mapping). A direct 2D draw
   * sidesteps that entirely and is all a non-interactive preview needs. The
   * enlarged one keeps Chart.js (which renders fine at full size).
   */
  function drawThumbnailHistogram(canvas, channels, colors, log) {
    const dpr = window.devicePixelRatio || 1;
    const cssW = canvas.clientWidth || 200;
    const cssH = canvas.clientHeight || 100;
    canvas.width = Math.max(1, Math.round(cssW * dpr));
    canvas.height = Math.max(1, Math.round(cssH * dpr));
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    let peak = 0;
    for (const ch of channels) for (let i = 0; i < ch.length; i++) if (ch[i] > peak) peak = ch[i];
    if (peak <= 0) return;

    const pad = 2, W = cssW, H = cssH, n = channels[0].length;
    const lmax = Math.log10(peak + 1);
    const yOf = (v) => log
      ? H - pad - (Math.log10(v + 1) / lmax) * (H - 2 * pad)
      : H - pad - (v / peak) * (H - 2 * pad);
    const xOf = (i) => pad + (i / (n - 1)) * (W - 2 * pad);
    const withA = window.SharedChartLegend ? window.SharedChartLegend.withAlpha : (c) => c;

    channels.forEach((ch, ci) => {
      const col = colors[ci];
      ctx.beginPath();
      ctx.moveTo(xOf(0), H - pad);
      for (let i = 0; i < n; i++) ctx.lineTo(xOf(i), yOf(ch[i]));
      ctx.lineTo(xOf(n - 1), H - pad);
      ctx.closePath();
      ctx.fillStyle = withA(col, 0.12);
      ctx.fill();
      ctx.beginPath();
      for (let i = 0; i < n; i++) { const x = xOf(i), y = yOf(ch[i]); if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.2;
      ctx.stroke();
    });
  }

  function updateHistogramChart(type, bitmap) {
    const isRgb = type === 'rgb';
    const canvas = isRgb ? dom.histRgb : dom.histLwir;
    (isRgb ? dom.btnExpandHistRgb : dom.btnExpandHistLwir).disabled = !bitmap;
    if (!bitmap) {
      canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    drawThumbnailHistogram(canvas, histChannels(type, bitmap), histChannelColors(type), state.histLog);
  }

  /** An image as it is shown: equalized or not. */
  function displayedImage(type) {
    const { raw, equalize } = state.images[type];
    return raw && equalize ? equalizeToOffscreenCanvas(raw, type) : raw;
  }

  const histWindow = window.SharedChartInteractions.createWindow('hist-window');

  function openHistogram(type) {
    if (!displayedImage(type)) return;
    histWindow.open({
      title: () => document.getElementById(`hist-${type}-title`).textContent,
      draw: (canvas) => createHistogramChart(canvas, type, histChannels(type, displayedImage(type))),
      zoom: 'x',
    });
  }

  function redrawHistograms() {
    updateHistogramChart('rgb', displayedImage('rgb'));
    updateHistogramChart('lwir', displayedImage('lwir'));
    histWindow.redraw();
  }

  /* ════════════════════════════════════════════════════════════════
     EQUALIZATION MANAGEMENT
  ════════════════════════════════════════════════════════════════ */

  function updateCardEqualization(type) {
    const display = displayedImage(type);
    if (!display) return;
    cards[type].setImage(display, state.images[type].label);
    updateHistogramChart(type, display);
  }

  function setEqualization(type, enabled) {
    state.images[type].equalize = enabled;
    updateCardEqualization(type);
    onImageChange();
  }

  /* ════════════════════════════════════════════════════════════════
     MODE MANAGEMENT (example vs custom)
  ════════════════════════════════════════════════════════════════ */

  function applyMode(isCustom) {
    state.isCustomMode = isCustom;
    cards.rgb.setExample(!isCustom);
    cards.lwir.setExample(!isCustom);
  }

  /* ════════════════════════════════════════════════════════════════
     IMAGE CARDS (shared widget wiring)
  ════════════════════════════════════════════════════════════════ */

  const cards = { rgb: null, lwir: null };

  function onImageChange() {
    if (state.loadingExample.size) return;   // the other image of the example is on its way
    clearPipelines();
    if (hasBothImages()) Promise.resolve().then(runFusion);
  }

  function hasBothImages() {
    return Boolean(cards.rgb?.hasImage() && cards.lwir?.hasImage());
  }

  /** Drops every result: they belong to images that are no longer the current ones. With both images in place a run
   *  follows, and the page keeps its height until the new diagram is there. */
  function clearPipelines() {
    state.fusionInput = null;
    state.pyOutputs = {};
    state.pyPending = {};
    state.pyFailed = {};
    state.pipelineConnectionData = {};
    state.pipelineImageData = {};
    state.runError = false;
    const runFollows = hasBothImages();
    dom.pipelineContainer.style.minHeight = runFollows ? `${state.diagramHeight}px` : '';
    ALL_METHODS.forEach((m) => {
      state.pipelineResults[m] = null;
      showPipelineNotice(m, runFollows ? 'statusRunning' : 'statusNeedBoth');
    });
    redrawAllConnections();
    updateStatus();
  }

  function initImageCard(type) {
    const image = state.images[type];

    cards[type] = window.SharedImageCard.create({
      canvasId: `preview-${type}`,
      onLoad: (bitmap, fileName, origin) => {
        image.raw = bitmap;
        image.label = fileName;
        state.loadError = null;
        if (origin === 'url') {
          state.loadingExample.delete(type);
        } else {
          image.custom = bitmap;
          image.customLabel = fileName;
          leaveExample();
          window.FusionPy.ready().catch(() => {});   // it takes a while: it starts before the other image. A failure is told by the run
        }
        updateCardEqualization(type);
        onImageChange();
      },
      onClear: () => {
        image.raw = null;
        image.label = '';
        if (state.isCustomMode) { image.custom = null; image.customLabel = ''; }
        leaveExample();
        updateHistogramChart(type, null);
        onImageChange();
      },
      onExpand: () => openViewer(type),
      onError: () => {
        state.loadError = state.isCustomMode ? 'statusFileError' : 'statusLoadError';
        updateStatus();
      },
    });
  }

  /* ════════════════════════════════════════════════════════════════
     EXAMPLE SELECTOR
  ════════════════════════════════════════════════════════════════ */

  /** The images are no longer those of an example. */
  function leaveExample() {
    state.loadError = null;
    state.activeExample = null;
    state.loadingExample.clear();
    applyMode(true);
    syncExampleSelect();
  }

  function syncExampleSelect() {
    if (!dom.selectExample) return;
    dom.selectExample.value = state.activeExample === null ? 'custom' : String(state.activeExample);
    updateExampleCredit();
  }

  /** Citation and license of the active example pair; hidden for custom images. */
  function updateExampleCredit() {
    const el = document.getElementById('example-credit');
    if (!el) return;
    const ex = state.activeExample === null ? null : EXAMPLES[state.activeExample];
    const c = ex ? EXAMPLE_CREDITS[ex.credit] : null;
    if (!c) { el.hidden = true; el.innerHTML = ''; return; }
    const { t } = i18nApi;
    const link = (url, text) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${text}</a>`;
    let html = `<strong>${t('exampleCreditLabel')} (${c.name}):</strong> ${c.citation}`;
    if (c.license) html += ` ${t('exampleLicenseLabel')}: ${link(c.license.url, c.license.name)}.`;
    if (c.termsOfUse) html += ` ${t('exampleTermsLabel')}: ${link(c.termsOfUse, t('exampleTermsText'))}.`;
    if (c.website) html += ` ${link(c.website, t('exampleWebsiteLink'))}.`;
    el.innerHTML = html;
    el.hidden = false;
  }

  function loadExample(idx) {
    const ex = EXAMPLES[idx];
    if (!ex) return;
    state.loadError = null;
    state.activeExample = idx;
    state.loadingExample = new Set(['rgb', 'lwir']);
    applyMode(false);
    syncExampleSelect();
    updateStatus();
    ['rgb', 'lwir'].forEach((type) => cards[type].loadUrl(ex[type]));
  }

  /** The images that the user gave, or the empty cards to give them. */
  function showCustomImages() {
    leaveExample();
    ['rgb', 'lwir'].forEach((type) => {
      const image = state.images[type];
      if (!image.custom) {
        cards[type].clear();
        return;
      }
      image.raw = image.custom;
      image.label = image.customLabel;
      updateCardEqualization(type);
    });
    onImageChange();
  }

  /* ════════════════════════════════════════════════════════════════
     INPUT SECTION CONNECTION LINES
  ════════════════════════════════════════════════════════════════ */

  function drawInputConnections() {
    const container = document.querySelector('.fusion-diagram-wrapper');
    if (!container) return;
    container.querySelectorAll('.input-conn-svg').forEach((e) => e.remove());

    const cardRgbEl  = document.getElementById('card-rgb');
    const cardLwirEl = document.getElementById('card-lwir');
    const histRgbEl  = document.getElementById('hist-rgb-card');
    const histLwirEl = document.getElementById('hist-lwir-card');
    if (!cardRgbEl || !cardLwirEl || !histRgbEl || !histLwirEl) return;

    const cRect = container.getBoundingClientRect();
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'input-conn-svg');
    svg.setAttribute('aria-hidden', 'true');

    [
      { from: cardRgbEl,  to: histRgbEl,  color: 'var(--clr-visible)',  fromSide: 'left'  },
      { from: cardLwirEl, to: histLwirEl, color: 'var(--clr-thermal)',  fromSide: 'right' },
    ].forEach(({ from, to, color, fromSide }) => {
      const fRect = from.getBoundingClientRect();
      const tRect = to.getBoundingClientRect();

      const x1 = (fromSide === 'left' ? fRect.left : fRect.right) - cRect.left;
      const y1 = fRect.top + fRect.height / 2 - cRect.top;
      const x2 = tRect.left + tRect.width / 2 - cRect.left;
      const y2 = tRect.top - cRect.top;

      const dx = x2 - x1;
      const dy = y2 - y1;
      const r  = Math.min(10, Math.abs(dx) / 2, Math.abs(dy) / 2);
      const sx = dx >= 0 ? 1 : -1;
      let pathD;
      if (Math.abs(dx) < 2) {
        pathD = `M ${x1} ${y1} L ${x2} ${y2}`;
      } else {
        pathD = [
          `M ${x1} ${y1}`,
          `L ${x1 + sx * (Math.abs(dx) - r)} ${y1}`,
          `Q ${x2} ${y1} ${x2} ${y1 + r}`,
          `L ${x2} ${y2}`,
        ].join(' ');
      }

      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', pathD);
      path.setAttribute('stroke', color);
      path.setAttribute('stroke-width', '2');
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke-linecap', 'round');
      svg.appendChild(path);

      const aw = 5, ah = 7;
      const arr = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
      arr.setAttribute('points', `${x2} ${y2} ${x2 - aw} ${y2 - ah} ${x2 + aw} ${y2 - ah}`);
      arr.setAttribute('fill', color);
      svg.appendChild(arr);
    });

    container.appendChild(svg);
  }

  /* ════════════════════════════════════════════════════════════════
     PIPELINE DIAGRAM BUILDER
  ════════════════════════════════════════════════════════════════ */

  function buildPipelineDiagram(method, stages, connections) {
    const container = dom.pipelinePanels[method];
    container.innerHTML = '';

    const cardEls   = {};
    const opNodeEls = {};
    const stageEls  = {};

    stages.forEach((stage) => {
      if (stage.opNode) {
        const opRowEl = document.createElement('div');
        opRowEl.className = 'pipeline-op-row';
        const opEl = makePipeOpNode(`ps-${method}-${stage.opNode.id}`, stage.opNode.labelKey);
        opRowEl.appendChild(opEl);
        container.appendChild(opRowEl);
        opNodeEls[stage.opNode.id] = opEl;
      }

      const stageEl = makePipelineStage(stage.key);

      stage.cards.forEach((card) => {
        if (card.separateBefore) {
          const spacer = document.createElement('div');
          spacer.className = 'pipe-stage-spacer';
          stageEl.appendChild(spacer);
        }

        const canvasId = `ps-${method}-${card.id}`;
        const cardEl = makePipeCard(card, canvasId, method);
        stageEl.appendChild(cardEl);
        cardEls[card.id] = cardEl;
      });

      container.appendChild(stageEl);
      stageEls[stage.key] = stageEl;
    });

    if (connections?.length) {
      const cardStageIndex   = {};
      const opNodeStageIndex = {};
      stages.forEach((stage, idx) => {
        stage.cards.forEach((c) => { cardStageIndex[c.id] = idx; });
        if (stage.opNode) opNodeStageIndex[stage.opNode.id] = idx;
      });
      state.pipelineConnectionData[method] = {
        cardEls, opNodeEls, connections, stageEls, stages,
        cardStageIndex, opNodeStageIndex,
      };
      requestAnimationFrame(redrawAllConnections);
    }
  }

  function alignPipelineStages() {
    const method = state.activeMethod;
    const data   = state.pipelineConnectionData[method];
    if (!data?.stageEls) return;

    const { cardEls, opNodeEls, connections, stageEls, stages } = data;

    const srcMap = {
      'src-rgb':  document.getElementById('card-rgb'),
      'src-lwir': document.getElementById('card-lwir'),
    };
    function resolveEl(id) {
      return id.startsWith('src-') ? srcMap[id]
           : id.startsWith('op-')  ? opNodeEls[id]
           : cardEls[id];
    }
    function midX(el) {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return r.width ? r.left + r.width / 2 : null;
    }
    function avg(xs) { return xs.reduce((a, b) => a + b, 0) / xs.length; }

    /** Moves a row sideways, as far as its boxes stay inside the diagram. */
    const frame = dom.pipelinePanels[method].getBoundingClientRect();
    function shiftRow(row, dx) {
      const boxes = Array.from(row.children, (el) => el.getBoundingClientRect());
      const minDx = frame.left - Math.min(...boxes.map((r) => r.left));
      const maxDx = frame.right - Math.max(...boxes.map((r) => r.right));
      const shift = Math.max(minDx, Math.min(maxDx, dx));
      if (Math.abs(shift) > 0.5) row.style.transform = `translateX(${shift.toFixed(1)}px)`;
    }

    // Reset all transforms (stages + op-node rows)
    Object.values(stageEls).forEach((el) => { el.style.transform = ''; });
    Object.values(opNodeEls).forEach((el) => {
      if (el.parentElement) el.parentElement.style.transform = '';
    });

    // ── Align card stages (non-opNode stages) ──
    const offsets = {};
    stages.forEach((stage) => {
      if (stage.opNode) return;
      const stageEl = stageEls[stage.key];
      if (!stageEl) return;

      const cardIdSet = new Set(stage.cards.map((c) => c.id));
      const upXs = [];
      connections.forEach((conn) => {
        if (cardIdSet.has(conn.to)) {
          const x = midX(resolveEl(conn.from));
          if (x !== null) upXs.push(x);
        }
      });

      const downXs = [];
      connections.forEach((conn) => {
        if (cardIdSet.has(conn.from)) {
          const x = midX(resolveEl(conn.to));
          if (x !== null) downXs.push(x);
        }
      });

      if (!upXs.length && !downXs.length) return;

      const targetX = (upXs.length && downXs.length)
        ? (avg(upXs) + avg(downXs)) / 2
        : upXs.length ? avg(upXs) : avg(downXs);

      const sRect = stageEl.getBoundingClientRect();
      if (!sRect.width) return;
      const currentX = sRect.left + sRect.width / 2;
      offsets[stage.key] = targetX - currentX;
    });

    Object.entries(offsets).forEach(([key, dx]) => shiftRow(stageEls[key], dx));

    // ── Align op-node rows based on their upstream/downstream connections ──
    stages.forEach((stage) => {
      if (!stage.opNode) return;
      const opId = stage.opNode.id;
      const opEl = opNodeEls[opId];
      if (!opEl) return;

      const upXs = [];
      connections.forEach((conn) => {
        if (conn.to === opId) {
          const x = midX(resolveEl(conn.from));
          if (x !== null) upXs.push(x);
        }
      });
      const downXs = [];
      connections.forEach((conn) => {
        if (conn.from === opId) {
          const x = midX(resolveEl(conn.to));
          if (x !== null) downXs.push(x);
        }
      });

      if (!upXs.length && !downXs.length) return;

      // A SINGLE downstream (e.g. a merge / inverse-transform node feeding only
      // the Output card) → sit directly above it so the connector is a straight
      // vertical (the upstream cards fan in). Averaging up+down pulled the node
      // off-centre from the Output when the upstream cards were lopsided (e.g. FA
      // factors), bending the merge→output link. Multi-downstream nodes keep the
      // balanced average.
      const targetX = downXs.length === 1 ? downXs[0]
        : (upXs.length && downXs.length) ? (avg(upXs) + avg(downXs)) / 2
        : upXs.length ? avg(upXs) : avg(downXs);

      const opRect = opEl.getBoundingClientRect();
      if (!opRect.width) return;
      const currentX = opRect.left + opRect.width / 2;
      shiftRow(opEl.parentElement, targetX - currentX);
    });
  }

  function redrawAllConnections() {
    const wrapper = document.querySelector('.fusion-diagram-wrapper');
    if (!wrapper) return;
    wrapper.querySelectorAll('.pipeline-flow-svg').forEach((e) => e.remove());

    const method = state.activeMethod;
    const data   = state.pipelineConnectionData[method];
    if (!data) return;

    const pipelineEl = dom.pipelinePanels[method];
    if (!pipelineEl || pipelineEl.classList.contains('hidden')) return;

    /* ── Tuning constants ─────────────────────────────────────── */
    const CORNER_R    = 8;   // rounded-corner radius for path bends
    const CHANNEL_GAP = 8;   // min vertical separation between channels
    const OBS_PAD     = 4;   // clearance around obstacle bounding boxes
    const MAX_SPREAD  = 30;  // max fan-out spread at a shared port (px)
    const PORT_STEP   = 13;  // per-port step when spreading a fan across a shared node
    const GUTTER      = 14;  // offset of a side lane from the cards it bypasses
    const LANE_STEP   = 12;  // spacing between parallel side lanes
    const MIN_OVERLAP = 3;   // two lines on top of each other for longer than this count as an overlap (px)

    /* ── Adaptive vertical spacing ─────────────────────────────
       Count how many connections cross each inter-element gap.
       Adjust the margin-bottom of DOM children so dense corridors
       get more room and sparse ones stay compact.
    ──────────────────────────────────────────────────────────── */
    const pipeChildren = Array.from(pipelineEl.children);
    pipeChildren.forEach((ch) => { ch.style.marginBottom = ''; });
    pipelineEl.style.gap = '';   // reset adaptive gap override

    // Run alignment with default spacing first
    alignPipelineStages();

    // Count edges crossing each gap between consecutive pipeline children
    const srcMap0 = {
      'src-rgb':  document.getElementById('card-rgb'),
      'src-lwir': document.getElementById('card-lwir'),
    };
    function resolveEl0(id) {
      return id.startsWith('src-') ? srcMap0[id]
           : id.startsWith('op-')  ? data.opNodeEls[id]
           : data.cardEls[id];
    }

    if (pipeChildren.length > 1 && data.connections.length > 0) {
      // Collect bottom Y of each child
      const childBottoms = pipeChildren.map((ch) => ch.getBoundingClientRect().bottom);
      const childTops    = pipeChildren.map((ch) => ch.getBoundingClientRect().top);
      const gapCounts    = new Array(pipeChildren.length - 1).fill(0);

      // Which pipeline child (row) contains an element's centre.
      function childIndexOf(el) {
        if (!el) return -1;
        const r = el.getBoundingClientRect();
        const cy = (r.top + r.bottom) / 2;
        for (let i = 0; i < pipeChildren.length; i++) {
          if (cy >= childTops[i] - 4 && cy <= childBottoms[i] + 4) return i;
        }
        return -1;
      }
      // Count, per gap, only the connections that actually TURN there — i.e. that
      // have a horizontal run in that corridor. An edge turns leaving its source
      // child (gap = srcChild) and entering its target child (gap = tgtChild-1);
      // the gaps strictly between are a vertical pass-through (a side-lane drop)
      // that does NOT add a horizontal channel. Counting spans (the old way)
      // over-inflated tall diagrams whose long R/G/B lanes pass through every
      // corridor, leaving big empty vertical gaps between blocks.
      data.connections.forEach((conn) => {
        const sc = childIndexOf(resolveEl0(conn.from));
        const tc = childIndexOf(resolveEl0(conn.to));
        if (sc < 0 || tc < 0) return;
        const lo = Math.min(sc, tc), hi = Math.max(sc, tc);
        if (lo < gapCounts.length) gapCounts[lo]++;          // turn leaving source
        const tgtGap = hi - 1;
        if (tgtGap !== lo && tgtGap >= 0 && tgtGap < gapCounts.length) gapCounts[tgtGap]++; // turn entering target
      });

      // Apply adaptive margins: a corridor must be tall enough for ALL the
      // horizontal runs that stack inside it (Phase 5) to sit at least
      // CHANNEL_GAP apart, plus stub clearance at each band for the rounded
      // corner turns. Without this geometry-aware floor, dense fan-in/out
      // corridors (e.g. T + wT fanning into R/G/B) collapsed every run onto
      // ~2px spacing — visually "pegadas". n ≈ runs that turn in this gap.
      const BASE_GAP_REM = 1.5;
      const MIN_GAP_REM  = 0.9;
      const REM_PX       = 16;
      const STUB_EST     = CORNER_R + 3;   // corner-rounding clearance at each band
      let needsReflow = false;
      // Override CSS gap with 0 — margins handle all spacing
      pipelineEl.style.gap = '0px';
      for (let i = 0; i < gapCounts.length; i++) {
        const n = gapCounts[i];
        // ≤1 run turns here → no stacking, keep the base gap (avoids bloating
        // trivial corridors). ≥2 runs → grow to fit them at CHANNEL_GAP spacing.
        const needRem = n >= 2 ? ((n - 1) * CHANNEL_GAP + 2 * STUB_EST) / REM_PX : 0;
        const gap = Math.max(MIN_GAP_REM, BASE_GAP_REM, needRem);
        pipeChildren[i].style.marginBottom = `${gap.toFixed(2)}rem`;
        needsReflow = true;
      }

      if (needsReflow) {
        // Force reflow so subsequent rect queries reflect new spacing
        pipelineEl.offsetHeight; // eslint-disable-line no-unused-expressions
        alignPipelineStages();
      }
    }

    const wRect = wrapper.getBoundingClientRect();

    /* ── Element resolution ───────────────────────────────────── */
    const srcMap = {
      'src-rgb':  document.getElementById('card-rgb'),
      'src-lwir': document.getElementById('card-lwir'),
    };

    function resolveEl(id) {
      return id.startsWith('src-') ? srcMap[id]
           : id.startsWith('op-')  ? data.opNodeEls[id]
           : data.cardEls[id];
    }

    /** Bounding rect of `el` relative to the wrapper. */
    function rr(el) {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      if (!r.width) return null;
      return {
        l: r.left - wRect.left,  r: r.right  - wRect.left,
        t: r.top  - wRect.top,   b: r.bottom - wRect.top,
        cx: (r.left + r.right) / 2 - wRect.left,
        w: r.width, h: r.height,
      };
    }

    /** Convert an array of waypoints to an SVG path string
     *  with smooth quadratic curves at every orthogonal corner. */
    /** Drop consecutive points <1px apart: zero-length segments otherwise hit
     *  the straight-L branch below (no corner rounding → pointy corners) and
     *  produce degenerate all-same-point paths. */
    function dedupePts(pts) {
      if (!pts || pts.length < 2) return pts || [];
      const out = [pts[0]];
      for (let i = 1; i < pts.length; i++) {
        const p = out[out.length - 1], c = pts[i];
        if (Math.hypot(c.x - p.x, c.y - p.y) >= 1) out.push(c);
      }
      return out;
    }

    function ptsToD(pts) {
      pts = dedupePts(pts);
      if (pts.length < 2) return '';
      if (pts.length === 2) {
        return `M ${pts[0].x} ${pts[0].y} L ${pts[1].x} ${pts[1].y}`;
      }
      let d = `M ${pts[0].x} ${pts[0].y}`;
      for (let i = 1; i < pts.length; i++) {
        if (i < pts.length - 1) {
          const p = pts[i - 1], c = pts[i], n = pts[i + 1];
          const d1x = c.x - p.x, d1y = c.y - p.y;
          const d2x = n.x - c.x, d2y = n.y - c.y;
          const l1 = Math.hypot(d1x, d1y), l2 = Math.hypot(d2x, d2y);
          if (l1 < 1 || l2 < 1) { d += ` L ${c.x} ${c.y}`; continue; }
          const cr = Math.min(CORNER_R, l1 * 0.45, l2 * 0.45);
          d += ` L ${c.x - (d1x / l1) * cr} ${c.y - (d1y / l1) * cr}`
            +  ` Q ${c.x} ${c.y} ${c.x + (d2x / l2) * cr} ${c.y + (d2y / l2) * cr}`;
        } else {
          d += ` L ${pts[i].x} ${pts[i].y}`;
        }
      }
      return d;
    }

    /* ════════════════════════════════════════════════════════════
       PHASE 1 — Obstacle collection
    ════════════════════════════════════════════════════════════ */
    const obstacles = [];
    for (const el of Object.values(data.cardEls))   { const rc = rr(el); if (rc) obstacles.push(rc); }
    for (const el of Object.values(data.opNodeEls)) { const rc = rr(el); if (rc) obstacles.push(rc); }

    /* ════════════════════════════════════════════════════════════
       PHASE 2 — Detect horizontal element bands & routing corridors
       A "band" is a horizontal row of elements.
       A "corridor" is the vertical gap between two consecutive bands
       where horizontal routing segments are allowed.
    ════════════════════════════════════════════════════════════ */
    const bands = [];
    const BAND_TOL = 12;

    function addToBand(rect) {
      const cy = (rect.t + rect.b) / 2;
      for (const band of bands) {
        if (Math.abs(band.cy - cy) < BAND_TOL) {
          band.t = Math.min(band.t, rect.t);
          band.b = Math.max(band.b, rect.b);
          return;
        }
      }
      bands.push({ t: rect.t, b: rect.b, cy });
    }

    obstacles.forEach(addToBand);
    for (const id of Object.keys(srcMap)) {
      const rc = rr(srcMap[id]);
      if (rc) addToBand(rc);
    }
    bands.sort((a, b) => a.cy - b.cy);

    const corridors = [];
    for (let i = 0; i < bands.length - 1; i++) {
      const gapH = bands[i + 1].t - bands[i].b;
      if (gapH > 4) {
        corridors.push({
          t: bands[i].b,  b: bands[i + 1].t,
          cy: (bands[i].b + bands[i + 1].t) / 2,
          h: gapH,  idx: corridors.length,
          above: i,  below: i + 1,
        });
      }
    }

    /* ════════════════════════════════════════════════════════════
       PHASE 3 — Build edges & apply port spread
    ════════════════════════════════════════════════════════════ */
    const edges = data.connections.map((conn) => {
      const fromR = rr(resolveEl(conn.from));
      const toR   = rr(resolveEl(conn.to));
      if (!fromR || !toR) return null;
      return {
        conn,
        fid: conn.from, tid: conn.to,
        x1: fromR.cx, y1: fromR.b,
        x2: toR.cx,   y2: toR.t,
        fromW: fromR.w, toW: toR.w,
        fromCx: fromR.cx, toCx: toR.cx,
        fromCy: (fromR.t + fromR.b) / 2, toCy: (toR.t + toR.b) / 2,
      };
    }).filter(Boolean);

    /* ── Routing helpers (shared by classification & path building) ── */
    /** Horizontal line at `y` spanning [xMin,xMax] hits an obstacle? */
    function isBlockedAt(y, xMin, xMax) {
      return obstacles.some((o) =>
        y >= o.t - OBS_PAD && y <= o.b + OBS_PAD &&
        xMax >= o.l - OBS_PAD && xMin <= o.r + OBS_PAD);
    }
    /** Vertical line at `x` spanning [yTop,yBot] is clear of obstacles? */
    function clearVertical(x, yTop, yBot) {
      return !obstacles.some((o) =>
        x >= o.l - OBS_PAD && x <= o.r + OBS_PAD &&
        yBot >= o.t - OBS_PAD && yTop <= o.b + OBS_PAD);
    }
    function bandIndexOf(y) {
      let bi = 0, bd = Infinity;
      for (let i = 0; i < bands.length; i++) {
        const d = Math.abs(bands[i].cy - y);
        if (d < bd) { bd = d; bi = i; }
      }
      return bi;
    }
    const srcCorrOf = (bi) => corridors.find((c) => c.above === bi);
    const tgtCorrOf = (bi) => corridors.find((c) => c.below === bi);
    const pipeCx = obstacles.length
      ? obstacles.reduce((s, o) => s + o.cx, 0) / obstacles.length
      : wRect.width / 2;
    /** Obstacle x-extent crossing the vertical span [top,bot]. */
    function laneSpan(top, bot) {
      let l = Infinity, r = -Infinity;
      obstacles.forEach((o) => {
        if (o.b > top && o.t < bot) { l = Math.min(l, o.l); r = Math.max(r, o.r); }
      });
      return { l, r };
    }

    /* ── Classify each edge BEFORE spreading ports ──────────────────
       We work out where every edge first heads (its target column for a
       single jog, or the vertical lane it will drop down for a band-skip).
       Ports are then ordered by that heading X so the line leaving a node
       on the side nearest its destination never crosses a sibling — the
       generic "near/far" rule that is invariant to left vs right side.
    ──────────────────────────────────────────────────────────────── */
    edges.forEach((e) => {
      // Classify by each node's CENTRE (tall source/output cards would be
      // mis-assigned if we used their top/bottom edge).
      e.bS = bandIndexOf(e.fromCy);
      e.bT = bandIndexOf(e.toCy);
      e.sCorr = srcCorrOf(e.bS);
      e.tCorr = tgtCorrOf(e.bT);

      if (Math.abs(e.fromCx - e.toCx) < 3) { e.kind = 'v'; }
      else if (e.sCorr && e.tCorr && e.sCorr === e.tCorr) { e.kind = 'jog'; }
      else if (!e.sCorr || !e.tCorr) { e.kind = 'jog'; }
      else { e.kind = 'lane'; }

      if (e.kind === 'lane') {
        const top = e.sCorr.cy, bot = e.tCorr.cy;
        if (clearVertical(e.fromCx, top, bot))      e.laneHint = e.fromCx;
        else if (clearVertical(e.toCx, top, bot))   e.laneHint = e.toCx;
        else {
          const span = laneSpan(top, bot);
          e.laneHint = e.fromCx <= pipeCx ? span.l - GUTTER : span.r + GUTTER;
        }
        e.headFrom = e.laneHint;   // heads toward its lane
        e.headTo   = e.laneHint;   // arrives from its lane
      } else {
        e.headFrom = e.toCx;       // heads toward the target column
        e.headTo   = e.fromCx;     // arrives from the source column
      }
    });

    // Fan-out / fan-in: spread exit/entry ports across a shared node
    const grpFrom = new Map(), grpTo = new Map();
    edges.forEach((e, i) => {
      if (!grpFrom.has(e.fid)) grpFrom.set(e.fid, []);
      grpFrom.get(e.fid).push(i);
      if (!grpTo.has(e.tid)) grpTo.set(e.tid, []);
      grpTo.get(e.tid).push(i);
    });

    /* ── Coordinated band-skip fan-out (channel card → fused cards) ──
       A non-op source card that band-skips to ≥2 cards all on ONE side
       (e.g. thermal T → fus-r/g/b). Phase 5's conv/far ordering is
       unstable for these (the source ties with a 3-input fused card,
       flipping opAbove), so its run-Y order would not match whatever
       port order Phase 3 picks → same-colour drops cut sibling runs.
       We stamp a STABLE rank from destination distance only (never from
       the spread x1/x2). Both spreadPorts (below) and Phase 5 read this
       same rank, so port order and channel order can no longer disagree.
       fanRank 0 = farthest-reaching target → away-side exit port (Phase 3)
       + run closest to the cards (Phase 5), so its long drop nests on the
       outside and clears every shorter sibling run. */
    grpFrom.forEach((idxArr, fid) => {
      if (fid.startsWith('op-')) return;                 // leave op-node fans untouched
      // Stamp only the LANE (band-skip) edges of this source. A channel/thermal
      // card frequently ALSO jogs to an op-node (e.g. T → SOBELEDGEOP) — that jog
      // must NOT disqualify the fused-card lane fan that actually crosses. The
      // earlier all-lane requirement saw the jog and skipped stamping entirely,
      // so the fan fell back to the generic order and its same-colour lines
      // crossed (the whole fanRank machinery was effectively dead for sobel/
      // ssim/superpixel — confirmed: every ch-t group was rejected 'not-all-lane').
      const laneIdx = idxArr.filter((i) => edges[i].kind === 'lane');
      if (laneIdx.length < 2) return;
      const fromCx = edges[laneIdx[0]].fromCx;
      const sides  = laneIdx.map((i) => Math.sign(edges[i].toCx - fromCx));
      if (!sides.every((s) => s === sides[0]) || sides[0] === 0) return; // must be one-sided
      const dir = sides[0];                              // -1 targets left, +1 targets right
      // Rank by |toCx - fromCx| desc → farthest target = rank 0.
      const order = laneIdx.slice().sort((a, b) =>
        Math.abs(edges[b].toCx - fromCx) - Math.abs(edges[a].toCx - fromCx));
      order.forEach((i, rank) => {
        edges[i].fanRank  = rank;     // stable, destination-only ordering key
        edges[i].fanGroup = fid;      // tag so Phase 5 can re-nest this group's runs
        edges[i].fanDir   = dir;      // side the targets lie on
      });
    });

    function spreadPorts(group, isSrc) {
      group.forEach((idxArr) => {
        if (idxArr.length < 2) return;
        const ref    = edges[idxArr[0]];
        const nodeW  = isSrc ? ref.fromW : ref.toW;
        const nodeCx = isSrc ? ref.x1    : ref.x2;

        // Coordinated fan-out exit ports for a stamped one-sided band-skip fan
        // (channel card → fused cards). MONOTONIC with target side: rank 0 (the
        // farthest-reaching target) takes the exit port on the SAME side as its
        // target and turns on the TOP run (ASC channel re-deal in Phase 5);
        // nearer targets take inner ports and lower runs. Each clustered-source
        // drop then descends past — never through — the shorter siblings' runs
        // (hand-enumerated crossing-free). Only fires when EVERY edge of the
        // group is stamped (pure lane fan); mixed groups that also jog to an
        // op-node fall through to the generic head-order, which is already
        // monotonic. fanRank is destination-only, so this never reads x1 → no
        // Phase3↔Phase5 feedback loop.
        if (isSrc && idxArr.every((i) => edges[i].fanRank !== undefined)) {
          idxArr.sort((a, b) =>
            edges[a].fanDir < 0 ? edges[a].fanRank - edges[b].fanRank
                                : edges[b].fanRank - edges[a].fanRank);
        } else {
          // Order ports by where each line actually heads (its lane / target
          // column), so the run nearest a side takes the port on that side.
          idxArr.sort((a, b) =>
            isSrc ? edges[a].headFrom - edges[b].headFrom
                  : edges[a].headTo   - edges[b].headTo);
        }

        const n = idxArr.length;
        // Scale spread with the port count so 2-port fans stay tight and
        // the inputs don't land on the far corners of a wide card.
        let spread = Math.min(nodeW * 0.8, MAX_SPREAD, (n - 1) * PORT_STEP);

        // Narrow op-node targets (e.g. CURVFUSEOP/MERGE badges) have a tiny
        // nodeW, which would stack every incoming arrow on the centre even
        // when the source cards span a wide band. Widen the entry spread to
        // the span of the other endpoints (capped) so the arrows fan out and
        // stop overlapping; the lines still converge toward the node centre.
        const otherX = idxArr.map((idx) => (isSrc ? edges[idx].x2 : edges[idx].x1));
        const otherSpan = Math.max(...otherX) - Math.min(...otherX);
        if (otherSpan > spread) {
          spread = Math.min(otherSpan, MAX_SPREAD, (n - 1) * PORT_STEP);
        }

        idxArr.forEach((idx, j) => {
          const off = n === 1 ? 0 : -spread / 2 + (j / (n - 1)) * spread;
          if (isSrc) edges[idx].x1 = nodeCx + off;
          else       edges[idx].x2 = nodeCx + off;
        });
      });
    }
    spreadPorts(grpFrom, true);
    spreadPorts(grpTo,   false);

    // Straighten genuine 1-to-1 links (both endpoints sole connections),
    // by sliding the exit/entry onto the wider node's column. Avoids the
    // little "hook" on links like source→split or blend→output. Fan-out
    // children are skipped so their arrows still land on their own card.
    edges.forEach((e) => {
      if (Math.abs(e.x1 - e.x2) < 1) return;
      if (grpFrom.get(e.fid).length !== 1 || grpTo.get(e.tid).length !== 1) return;
      if (Math.abs(e.x2 - e.fromCx) <= e.fromW / 2 - 2)      e.x1 = e.x2; // wide source
      else if (Math.abs(e.x1 - e.toCx) <= e.toW / 2 - 2)     e.x2 = e.x1; // wide target
    });

    /* ════════════════════════════════════════════════════════════
       PHASE 4 — Build each edge's path through corridors / side lanes
         • jog   → a single horizontal run in the shared corridor
         • lane  → drop down a clear vertical lane so the line never
                   crosses the cards/op-nodes in between
       Edges were already classified (kind, sCorr, tCorr) before the
       ports were spread; here we finalise the actual lane X.
    ════════════════════════════════════════════════════════════ */
    corridors.forEach((c) => { c.segs = []; });
    // Register a horizontal run [xa,xb] at corridor `c`, tying its two
    // waypoint indices so Phase 5 can set their shared Y.
    function regSeg(c, e, ptA, ptB, xa, xb) {
      if (Math.abs(xa - xb) < 0.5) return;          // degenerate, stays vertical
      c.segs.push({ edge: e, ptA, ptB,
        x1: Math.min(xa, xb), x2: Math.max(xa, xb) });
    }

    const gutterEdges = [];
    edges.forEach((e) => {
      // Straight vertical when aligned and the column is clear.
      if (Math.abs(e.x1 - e.x2) < 3 && clearVertical(e.x1, e.y1, e.y2)) {
        e.pts = [{ x: e.x1, y: e.y1 }, { x: e.x2, y: e.y2 }];
        return;
      }

      // Single jog (adjacent bands, or no usable corridor pair).
      if (e.kind !== 'lane' || !e.sCorr || !e.tCorr) {
        const corr  = (e.sCorr && e.sCorr === e.tCorr) ? e.sCorr : null;
        const forkY = corr ? corr.cy : (e.y1 + e.y2) / 2;
        e.pts = [
          { x: e.x1, y: e.y1 },
          { x: e.x1, y: forkY },
          { x: e.x2, y: forkY },
          { x: e.x2, y: e.y2 },
        ];
        if (corr) regSeg(corr, e, 1, 2, e.x1, e.x2);
        return;
      }

      // Band-skip → choose the final lane from the spread ports.
      // Prefer dropping straight at the source/target column; otherwise
      // detour into a side gutter (assigned below).
      if (clearVertical(e.x1, e.sCorr.cy, e.tCorr.cy))      e.laneX = e.x1;
      else if (clearVertical(e.x2, e.sCorr.cy, e.tCorr.cy)) e.laneX = e.x2;
      else { e.laneX = null; gutterEdges.push(e); }
    });

    // Assign gutter lanes (only the edges that couldn't drop straight).
    const leftG  = gutterEdges.filter((e) => e.x1 <= pipeCx)
      .sort((a, b) => Math.min(a.x1, a.x2) - Math.min(b.x1, b.x2));
    const rightG = gutterEdges.filter((e) => e.x1 > pipeCx)
      .sort((a, b) => Math.max(b.x1, b.x2) - Math.max(a.x1, a.x2));
    function assignGutter(group, side) {
      group.forEach((e, rank) => {
        const span = laneSpan(e.sCorr.cy, e.tCorr.cy);
        const base = side < 0 ? span.l - GUTTER : span.r + GUTTER;
        e.laneX = base + side * rank * LANE_STEP; // outermost first
      });
    }
    assignGutter(leftG, -1);
    assignGutter(rightG, 1);

    // Build the skip-edge paths now that every lane is known.
    edges.forEach((e) => {
      if (e.kind !== 'lane' || e.laneX == null || !e.sCorr) return;
      const lx = e.laneX;
      e.pts = [
        { x: e.x1, y: e.y1 },
        { x: e.x1, y: e.sCorr.cy },
        { x: lx,   y: e.sCorr.cy },
        { x: lx,   y: e.tCorr.cy },
        { x: e.x2, y: e.tCorr.cy },
        { x: e.x2, y: e.y2 },
      ];
      regSeg(e.sCorr, e, 1, 2, e.x1, lx);
      regSeg(e.tCorr, e, 3, 4, lx, e.x2);
    });

    /* ════════════════════════════════════════════════════════════
       PHASE 5 — Stack horizontal runs on ordered channels
       Within a corridor the runs all converge on (or diverge from)
       one op-node. They are nested so the run reaching the card
       farthest from that node hugs the node itself, while inner runs
       turn nearer the cards. This is the order that lets every
       perpendicular drop clear the others — no avoidable line-jumps.
       The nesting flips depending on whether the op-node sits above
       the corridor (fan-out) or below it (fan-in).
    ════════════════════════════════════════════════════════════ */
    corridors.forEach((c) => {
      const segs = c.segs;
      if (!segs.length) return;

      // Convergence node = the one shared by the most runs in this corridor.
      const tally = new Map();
      function bump(id, cx, asFrom) {
        let t = tally.get(id);
        if (!t) { t = { n: 0, cx, from: 0, to: 0 }; tally.set(id, t); }
        t.n++; if (asFrom) t.from++; else t.to++;
      }
      segs.forEach(({ edge: e }) => { bump(e.fid, e.fromCx, true); bump(e.tid, e.toCx, false); });
      let conv = null, bestN = -1;
      tally.forEach((t) => { if (t.n > bestN) { bestN = t.n; conv = t; } });
      const convergeX = conv ? conv.cx : c.cy;
      // op-node mostly a source → it is above the corridor → fan-out.
      const opAbove = conv ? conv.from >= conv.to : false;

      // Distance of each run's far end from the convergence point. The run
      // reaching farthest must hug the op-node, so it is placed first.
      segs.forEach((s) => {
        s.far = Math.max(Math.abs(s.x1 - convergeX), Math.abs(s.x2 - convergeX));
      });
      segs.sort((a, b) => b.far - a.far);

      // Interval packing: runs that do NOT overlap horizontally SHARE a Y
      // channel — so symmetric, non-touching runs line up at the SAME height and
      // the corridor stays compact; only runs that would actually overlap open a
      // new channel. Channel 0 hugs the op-node; segs are sorted by far-distance
      // desc so the farthest-reaching run anchors channel 0. Phase 6c undoes the
      // avoidable crossings between runs on different channels.
      const HGAP = 8;        // min horizontal clearance to treat two runs as disjoint
      const channels = [];   // each: array of placed segs
      segs.forEach((s) => {
        let ci = 0;
        for (; ci < channels.length; ci++) {
          const clash = channels[ci].some((o) => s.x1 <= o.x2 + HGAP && o.x1 <= s.x2 + HGAP);
          if (!clash) break;
        }
        if (ci === channels.length) channels.push([]);
        channels[ci].push(s);
        s.ch = ci;
      });

      // Keep a stub clear of each band so the turns into a node always
      // have room for a rounded corner (no squashed right-angles).
      const K    = channels.length;
      // Stub clearance at each band for the rounded-corner turn. Must MATCH the
      // adaptive-margin STUB_EST so the corridor height provisioned there yields
      // gap ≥ CHANNEL_GAP here (otherwise runs collapse → pegadas). CORNER_R+3
      // still exceeds CORNER_R so corners round fully, while keeping corridors
      // compact (less empty vertical space between blocks).
      const STUB = Math.min(CORNER_R + 3, c.h * 0.4);
      const gap  = K > 1 ? (c.h - 2 * STUB) / (K - 1) : 0;
      segs.forEach((s) => {
        // Channel 0 hugs the op-node (top for fan-out, bottom for fan-in).
        const y = K === 1 ? c.cy
          : opAbove ? c.t + STUB + s.ch * gap
                    : c.b - STUB - s.ch * gap;
        s.edge.pts[s.ptA].y = y;
        s.edge.pts[s.ptB].y = y;
      });

      /* ── Stable nesting for coordinated band-skip fan-outs ──────────
         The generic conv/far ordering above is UNSTABLE for a channel
         card that band-skips to several fused cards on one side (e.g.
         thermal ch-t → fus-r/g/b): ch-t (from=3) ties with each 3-input
         fused card (to=3), so `conv`/`opAbove` flip arbitrarily and the
         run-Y order no longer matches the exit-port order Phase 3 chose.
         The same-colour result is ch-t's own lines crossing each other.

         Fix WITHOUT disturbing any other run: take only this group's segs
         in THIS corridor, keep the exact set of Y slots they already
         occupy (so no other-colour run moves and the corridor envelope is
         unchanged), and re-deal those Y values in the destination-stable
         fanRank order. The farthest-reaching target (fanRank 0) gets the
         slot CLOSEST to the cards — which, paired with the matching away-side
         exit port from Phase 3, makes every vertical drop nest instead of
         cutting a sibling run. fanRank derives only from destination X, so
         this is immune to the Phase3↔Phase5 x1/x2 feedback that undid the
         earlier port-only attempt. op-node fans are never stamped, so they
         are byte-identical here. */
      const fanIds = new Set(
        segs.filter((s) => s.edge.fanGroup !== undefined)
            .map((s) => s.edge.fanGroup));
      fanIds.forEach((fid) => {
        const gSegs = segs.filter((s) => s.edge.fanGroup === fid);
        if (gSegs.length < 2) return;
        const ys = gSegs.map((s) => s.edge.pts[s.ptA].y);
        // Slots ordered farthest-from-cards (top) → nearest-cards (bottom).
        ys.sort((a, b) => a - b);
        // Pair with fanRank ASCENDING: rank 0 (farthest target) turns at the TOP
        // run (ys[0], nearest the source/op-node) with the shortest drop on its
        // target side; nearer targets take progressively lower runs and ports
        // further toward the source. So each clustered-source vertical drop
        // descends to the right (for a left fan) of every higher sibling run and
        // clears it — hand-verified crossing-free, and matches the monotonic
        // exit-port order set in Phase 3.
        gSegs.slice().sort((a, b) => a.edge.fanRank - b.edge.fanRank)
          .forEach((s, i) => {
            s.edge.pts[s.ptA].y = ys[i];
            s.edge.pts[s.ptB].y = ys[i];
          });
      });

      // De-coincidence: the fan re-deal can land a (wide) fan run on a channel the
      // interval packing had filled with narrow X-disjoint NON-fan runs (e.g. the
      // thermal rank-0 run spans over the weight jogs sharing the top channel) →
      // two different-colour lines drawn on top of each other. Nudge such a fan run
      // a fraction of the gap toward the corridor interior so the thermal fan and
      // the weight/channel runs stay visually separate. Only fan runs move; the
      // small offset keeps them between their own rank siblings (no new same-colour
      // crossing) and the corridor envelope is unchanged.
      if (gap > 0) {
        const nonFan = segs.filter((s) => s.edge.fanGroup === undefined)
          .map((s) => ({ y: s.edge.pts[s.ptA].y, x1: s.x1, x2: s.x2 }));
        segs.filter((s) => s.edge.fanGroup !== undefined).forEach((s) => {
          const y = s.edge.pts[s.ptA].y;
          const hit = nonFan.some((o) => Math.abs(o.y - y) < 3
            && s.x1 <= o.x2 + HGAP && o.x1 <= s.x2 + HGAP);
          if (!hit) return;
          const ny = y + (y <= c.cy ? 1 : -1) * gap * 0.45; // toward corridor interior
          s.edge.pts[s.ptA].y = ny;
          s.edge.pts[s.ptB].y = ny;
        });
      }
    });

    /** A run stays between both ends of its line. Beyond them the line would pass over its own cards, and would reach
     *  the arrow from the wrong side. */
    const isBetweenEnds = (e, y) => y > e.y1 + 2 && y < e.y2 - 2;

    /* ════════════════════════════════════════════════════════════
       PHASE 6 — Nudge any horizontal run still hitting an obstacle
    ════════════════════════════════════════════════════════════ */
    edges.forEach((e) => {
      if (!e.pts || e.pts.length < 4) return;
      for (let i = 0; i < e.pts.length - 1; i++) {
        const a = e.pts[i], b = e.pts[i + 1];
        if (Math.abs(a.y - b.y) > 0.5) continue;        // skip verticals
        const xMin = Math.min(a.x, b.x), xMax = Math.max(a.x, b.x);
        if (!isBlockedAt(a.y, xMin, xMax)) continue;
        for (let d = 1; d < 80; d++) {
          let moved = false;
          for (const cand of [a.y - d, a.y + d]) {
            if (isBetweenEnds(e, cand) && !isBlockedAt(cand, xMin, xMax)) { a.y = b.y = cand; moved = true; break; }
          }
          if (moved) break;
        }
      }
    });

    // Drop repeated waypoints: the repair below works segment by segment.
    edges.forEach((e) => { if (e.pts) e.pts = dedupePts(e.pts); });

    /* ════════════════════════════════════════════════════════════
       PHASE 6c — Monotone turn-height repair
       Shift interior horizontal runs to a better turn-height, KEEPING a
       shift only if it lowers a cost = (#inter-edge crossings) + a small
       penalty for parallel overlaps. By construction this can only REDUCE
       crossings, never add them — it "manages where each line turns" to
       undo the avoidable double-cuts at dense fan-ins. Skipped entirely
       when a diagram is already crossing-free (the clean ones cost nothing).
    ════════════════════════════════════════════════════════════ */
    function routeStats() {
      let coinc = 0, crossSum = 0, dbl = 0, len = 0, kink = 0;
      for (let i = 0; i < edges.length; i++) {
        const pi = edges[i].pts; if (!pi) continue;
        for (let k = 0; k < pi.length - 1; k++)           // total orthogonal path length
          len += Math.abs(pi[k].x - pi[k + 1].x) + Math.abs(pi[k].y - pi[k + 1].y);
        // Cramped corners: an interior segment with a real bend at BOTH ends that
        // is shorter than 2·CORNER_R can't fit the full corner radius on each side
        // → a tight "quiebro apurado" (arrow + radius colliding). Penalise it.
        for (let k = 1; k < pi.length - 2; k++) {
          const s1h = Math.abs(pi[k - 1].y - pi[k].y) < 0.5;
          const s2h = Math.abs(pi[k].y - pi[k + 1].y) < 0.5;
          const s3h = Math.abs(pi[k + 1].y - pi[k + 2].y) < 0.5;
          if (s1h === s2h || s2h === s3h) continue;       // need a bend at both ends of seg k
          if (Math.abs(pi[k].x - pi[k + 1].x) + Math.abs(pi[k].y - pi[k + 1].y) < 2 * CORNER_R) kink++;
        }
        for (let j = i + 1; j < edges.length; j++) {
          const pj = edges[j].pts; if (!pj) continue;
          let pc = 0;                                       // crossings between THIS pair
          for (let a = 0; a < pi.length - 1; a++) {
            const aH = Math.abs(pi[a].y - pi[a + 1].y) < 0.5;
            for (let b = 0; b < pj.length - 1; b++) {
              const bH = Math.abs(pj[b].y - pj[b + 1].y) < 0.5;
              if (aH !== bH) {                              // perpendicular → crossing
                const h = aH ? pi : pj, hi = aH ? a : b, v = aH ? pj : pi, vi = aH ? b : a;
                const hy = h[hi].y, hx1 = Math.min(h[hi].x, h[hi + 1].x), hx2 = Math.max(h[hi].x, h[hi + 1].x);
                const vx = v[vi].x, vy1 = Math.min(v[vi].y, v[vi + 1].y), vy2 = Math.max(v[vi].y, v[vi + 1].y);
                if (vx > hx1 + 1 && vx < hx2 - 1 && hy > vy1 + 1 && hy < vy2 - 1) pc++;
              } else if (aH) {                              // both horizontal → X-extent overlap (Y coincidence)
                if (Math.abs(pi[a].y - pj[b].y) < 5) {
                  const ov = Math.min(Math.max(pi[a].x, pi[a + 1].x), Math.max(pj[b].x, pj[b + 1].x))
                           - Math.max(Math.min(pi[a].x, pi[a + 1].x), Math.min(pj[b].x, pj[b + 1].x));
                  if (ov > MIN_OVERLAP) coinc++;
                }
              } else {                                      // both vertical → Y-extent overlap (X coincidence)
                if (Math.abs(pi[a].x - pj[b].x) < 5) {
                  const ov = Math.min(Math.max(pi[a].y, pi[a + 1].y), Math.max(pj[b].y, pj[b + 1].y))
                           - Math.max(Math.min(pi[a].y, pi[a + 1].y), Math.min(pj[b].y, pj[b + 1].y));
                  if (ov > MIN_OVERLAP) coinc++;
                }
              }
            }
          }
          crossSum += pc;
          if (pc >= 2) dbl += pc - 1;                       // pair crossing ≥2× = double-cross; the extra crossings are pointless
        }
      }
      return { coinc, crossSum, dbl, len, kink };
    }
    // Cost of a route, in order of priority: (1) NO X/Y overlaps (always avoidable), (2) NO double-crosses (two lines
    // crossing each other twice, always avoidable), (3) few cramped corners and normal crossings (some are forced by
    // genuine interleaves). A tiny length term prefers, among equal options, the shorter and cleaner path: it kills
    // gratuitous kinks and wandering detours, and never overrides a crossing, an overlap or a double-cross.
    // Per-edge cost: edge e's OWN length+kinks plus its crossings/overlaps with the
    // OTHER edges. Shifting one of e's segments changes ONLY this (every other-other
    // pair is constant), so the repair evaluates a candidate in O(E·S²) instead of
    // re-scanning all pairs O(E²·S²) — the heavy full-scan per candidate is what
    // made dense diagrams hang.
    function edgeStats(e) {
      const pe = e.pts; let coinc = 0, crossSum = 0, dbl = 0, len = 0, kink = 0;
      if (!pe) return { coinc, crossSum, dbl, len, kink };
      for (let k = 0; k < pe.length - 1; k++) len += Math.abs(pe[k].x - pe[k + 1].x) + Math.abs(pe[k].y - pe[k + 1].y);
      for (let k = 1; k < pe.length - 2; k++) {
        const s1h = Math.abs(pe[k - 1].y - pe[k].y) < 0.5, s2h = Math.abs(pe[k].y - pe[k + 1].y) < 0.5, s3h = Math.abs(pe[k + 1].y - pe[k + 2].y) < 0.5;
        if (s1h === s2h || s2h === s3h) continue;
        if (Math.abs(pe[k].x - pe[k + 1].x) + Math.abs(pe[k].y - pe[k + 1].y) < 2 * CORNER_R) kink++;
      }
      for (const o of edges) {
        const po = o.pts; if (o === e || !po) continue;
        let pc = 0;
        for (let a = 0; a < pe.length - 1; a++) {
          const aH = Math.abs(pe[a].y - pe[a + 1].y) < 0.5;
          for (let b = 0; b < po.length - 1; b++) {
            const bH = Math.abs(po[b].y - po[b + 1].y) < 0.5;
            if (aH !== bH) {
              const h = aH ? pe : po, hi = aH ? a : b, v = aH ? po : pe, vi = aH ? b : a;
              const hy = h[hi].y, hx1 = Math.min(h[hi].x, h[hi + 1].x), hx2 = Math.max(h[hi].x, h[hi + 1].x);
              const vx = v[vi].x, vy1 = Math.min(v[vi].y, v[vi + 1].y), vy2 = Math.max(v[vi].y, v[vi + 1].y);
              if (vx > hx1 + 1 && vx < hx2 - 1 && hy > vy1 + 1 && hy < vy2 - 1) pc++;
            } else if (aH) {
              if (Math.abs(pe[a].y - po[b].y) < 5) {
                const ov = Math.min(Math.max(pe[a].x, pe[a + 1].x), Math.max(po[b].x, po[b + 1].x)) - Math.max(Math.min(pe[a].x, pe[a + 1].x), Math.min(po[b].x, po[b + 1].x));
                if (ov > MIN_OVERLAP) coinc++;
              }
            } else if (Math.abs(pe[a].x - po[b].x) < 5) {
              const ov = Math.min(Math.max(pe[a].y, pe[a + 1].y), Math.max(po[b].y, po[b + 1].y)) - Math.max(Math.min(pe[a].y, pe[a + 1].y), Math.min(po[b].y, po[b + 1].y));
              if (ov > MIN_OVERLAP) coinc++;
            }
          }
        }
        crossSum += pc; if (pc >= 2) dbl += pc - 1;
      }
      return { coinc, crossSum, dbl, len, kink };
    }
    function edgeCost(e) { const s = edgeStats(e); return 1000 * s.coinc + 100 * s.dbl + 2 * s.kink + s.crossSum + 0.002 * s.len; }
    const s0 = routeStats();
    if (s0.coinc + s0.dbl + s0.kink + s0.crossSum > 0) {   // skip diagrams with no structural issue
      const OFFS = [-70, -55, -40, -30, -20, -12, -8, -5, 5, 8, 12, 20, 30, 40, 55, 70];
      let pass = 0, improved = true;
      while (improved && pass++ < 4) {
        improved = false;
        for (const e of edges) {
          const p = e.pts; if (!p || p.length < 4) continue;
          // Only repair edges that ARE part of a problem (both partners of a
          // crossing/overlap qualify, so no fix is missed). Skipping the many clean
          // edges is the bulk of the speed-up.
          const es0 = edgeStats(e);
          if (es0.coinc + es0.dbl + es0.kink + es0.crossSum === 0) continue;
          for (let i = 1; i < p.length - 2; i++) {
            if (Math.abs(p[i].y - p[i + 1].y) > 0.5) continue;     // run must be horizontal
            if (Math.abs(p[i].x - p[i + 1].x) < 4) continue;       // long enough to matter
            if (Math.abs(p[i - 1].x - p[i].x) > 0.5) continue;     // flanked by verticals (true interior run)
            if (Math.abs(p[i + 2].x - p[i + 1].x) > 0.5) continue;
            const y0 = p[i].y;
            const xMin = Math.min(p[i].x, p[i + 1].x), xMax = Math.max(p[i].x, p[i + 1].x);
            let bestY = y0, bestC = edgeCost(e);
            for (const dy of OFFS) {
              const cy = y0 + dy;
              if (!isBetweenEnds(e, cy) || isBlockedAt(cy, xMin, xMax)) continue;
              p[i].y = cy; p[i + 1].y = cy;
              const cc = edgeCost(e);
              if (cc < bestC - 1e-6) { bestC = cc; bestY = cy; }
            }
            p[i].y = bestY; p[i + 1].y = bestY;            // commit best (or restore y0)
            if (bestY !== y0) improved = true;
          }
          // Mirror in X: shift interior VERTICAL segments to a clear lane, same
          // monotone rule. Y-shifts alone can't always undo an overlap/double-cross
          // in a crowded corridor; the X freedom lets a lane step aside.
          for (let i = 1; i < p.length - 2; i++) {
            if (Math.abs(p[i].x - p[i + 1].x) > 0.5) continue;   // segment must be vertical
            if (Math.abs(p[i].y - p[i + 1].y) < 4) continue;     // long enough to matter
            if (Math.abs(p[i - 1].y - p[i].y) > 0.5) continue;   // flanked by horizontals
            if (Math.abs(p[i + 2].y - p[i + 1].y) > 0.5) continue;
            const x0 = p[i].x;
            const yMin = Math.min(p[i].y, p[i + 1].y), yMax = Math.max(p[i].y, p[i + 1].y);
            let bestX = x0, bestC = edgeCost(e);
            for (const dx of OFFS) {
              const cx = x0 + dx;
              if (!clearVertical(cx, yMin, yMax)) continue;
              p[i].x = cx; p[i + 1].x = cx;
              const cc = edgeCost(e);
              if (cc < bestC - 1e-6) { bestC = cc; bestX = cx; }
            }
            p[i].x = bestX; p[i + 1].x = bestX;
            if (bestX !== x0) improved = true;
          }
          // Entry-port slide, CONSTRAINED: move the arrival point within the target
          // card ONLY when it removes a STRUCTURAL problem (overlap/double-cross/
          // crossing) — never merely to shorten. This unties same-target double-
          // crosses (two lines into one card crossing twice) WITHOUT pulling the
          // many clean, single-input arrivals off their card centre (the bug that
          // made "lines arrive anywhere"). Among structure-reducing spots, the
          // shortest is chosen so the fixed arrival still sits sensibly.
          const L = p.length;
          if (L >= 3 && e.toW && Math.abs(p[L - 1].x - p[L - 2].x) < 0.5
              && Math.abs(p[L - 2].y - p[L - 3].y) < 0.5) {
            const x0 = p[L - 1].x, lo = e.toCx - e.toW / 2 + 6, hi = e.toCx + e.toW / 2 - 6;
            // struct = overlaps + double-crosses ONLY (NOT plain crossings): the
            // arrival is moved only to undo a nonsensical overlap/double-cross,
            // never to dodge a tolerable single crossing (which would needlessly
            // pull the arrow off its card centre).
            const struct = () => { const s = edgeStats(e); return { st: 1000 * s.coinc + 100 * s.dbl + 2 * s.kink, len: s.len }; };
            const base = struct().st;
            let bestX = null, bestSt = base, bestLen = Infinity;
            for (const dx of OFFS) {
              const cx = x0 + dx; if (cx < lo || cx > hi) continue;
              p[L - 1].x = cx; p[L - 2].x = cx;
              const r = struct();
              if (r.st < base - 1e-6 && (r.st < bestSt - 1e-6 || (Math.abs(r.st - bestSt) < 1e-6 && r.len < bestLen))) {
                bestSt = r.st; bestLen = r.len; bestX = cx;
              }
            }
            p[L - 1].x = bestX != null ? bestX : x0;       // move ONLY on a structural win, else stay put
            p[L - 2].x = p[L - 1].x;
            if (bestX != null) improved = true;
          }
        }
      }
      edges.forEach((e) => { if (e.pts) e.pts = dedupePts(e.pts); }); // shifts may collinearise
    }

    /* ════════════════════════════════════════════════════════════
       PHASE 7 — SVG generation
    ════════════════════════════════════════════════════════════ */
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'pipeline-flow-svg');
    svg.setAttribute('aria-hidden', 'true');

    edges.forEach((e) => {
      const color = e.conn.color;

      // Path: orthogonal polyline with rounded corners. Lines that cross do so plainly.
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('d', ptsToD(e.pts));
      p.setAttribute('stroke', color);
      p.setAttribute('stroke-width', '2');
      p.setAttribute('fill', 'none');
      p.setAttribute('stroke-linecap', 'round');
      svg.appendChild(p);

      // Arrowhead
      const last = e.pts[e.pts.length - 1];
      const aw = 5, ah = 7;
      const arr = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
      arr.setAttribute('points',
        `${last.x} ${last.y} ${last.x - aw} ${last.y - ah} ${last.x + aw} ${last.y - ah}`);
      arr.setAttribute('fill', color);
      svg.appendChild(arr);
    });

    wrapper.appendChild(svg);
    state.diagramHeight = pipelineEl.offsetHeight;
  }


  function makePipelineStage(key) {
    const el = document.createElement('div');
    el.className = 'pipeline-stage';
    el.dataset.stage = key;
    return el;
  }

  function stageLabelFor(labelKey) {
    return copy().stageLabel[labelKey];
  }

  function makePipeOpNode(id, labelKey) {
    const el = document.createElement('div');
    el.id = id;
    el.className = 'pipe-op-node';
    el.dataset.i18nStage = labelKey;
    el.textContent = stageLabelFor(labelKey) || labelKey;
    return el;
  }

  // Card label: `descKey` (+ `descVars`) points to cardLabel in the dictionary; `desc` is
  // language-neutral notation (R×T, DWT(R)…); a plain output card uses stageLabel.output.
  function setPipeCardLabel(lbl, spec) {
    if (spec.descKey) {
      lbl.dataset.i18nCard = spec.descKey;
      if (spec.descVars) lbl.dataset.i18nCardVars = JSON.stringify(spec.descVars);
      lbl.textContent = cardLabelFor(spec.descKey, spec.descVars);
    } else if (spec.isOutput) {
      lbl.dataset.i18nStage = 'output';
      lbl.textContent = stageLabelFor('output') || '';
    } else {
      lbl.textContent = spec.desc || '';
    }
  }

  function cardLabelFor(key, vars) {
    let text = copy().cardLabel[key] || key;
    Object.keys(vars || {}).forEach((token) => { text = text.replaceAll(`{${token}}`, vars[token]); });
    return text;
  }

  /** Name of a button that only has an icon. The page shell translates it with the marks. */
  function labelButton(button, key) {
    button.setAttribute('aria-label', i18nApi.t(key));
    button.title = i18nApi.t(key);
    button.dataset.i18nAriaLabel = key;
    button.dataset.i18nTitle = key;
  }

  function makePipeCard(card, canvasId, method) {
    const wrapper = document.createElement('div');
    wrapper.className = `pipe-card ${card.cardClass}`;
    wrapper.classList.toggle('pipe-card--result', Boolean(card.isOutput));

    const lbl = document.createElement('div');
    lbl.className = 'pipe-card-label';
    setPipeCardLabel(lbl, card);
    wrapper.appendChild(lbl);

    const wrap = document.createElement('div');
    wrap.className = 'pipe-card-wrap';

    // Twice the size it is shown at, for screens with a high density of pixels.
    const canvas = document.createElement('canvas');
    canvas.id = canvasId;
    canvas.className = 'pipe-card-canvas';
    [canvas.width, canvas.height] = card.isOutput ? [640, 360] : [240, 135];
    wrap.appendChild(canvas);

    const expBtn = document.createElement('button');
    expBtn.className = 'pipe-card-expand btn-chart-expand shared-icon-btn shared-icon-btn-sm shared-icon-btn-accent';
    expBtn.type = 'button';
    labelButton(expBtn, 'expandImage');
    wrap.appendChild(expBtn);

    // The button gives the keyboard a way in; with the mouse, the whole picture enlarges.
    wrap.addEventListener('click', () => openViewer(canvasId));

    wrapper.appendChild(wrap);

    if (card.imageData) {
      drawImageDataToCanvas(canvas, card.imageData);
      state.pipelineImageData[canvasId] = card.imageData;
    }

    if (card.isOutput) {
      // The output is the prominent result → a download icon sits directly on the
      // thumbnail (visible, not hover-only), replacing the old text button below.
      const dl = document.createElement('button');
      dl.className = 'pipe-card-download-vis shared-icon-btn shared-icon-btn-sm';
      dl.type = 'button';
      labelButton(dl, 'download');
      dl.innerHTML = '<span class="icon-close"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M8 11l4 4 4-4M5 20h14"/></svg></span>';
      dl.addEventListener('click', (e) => {
        e.stopPropagation();
        downloadOutput(method);
      });
      wrap.appendChild(dl);
    }

    return wrapper;
  }

  function drawImageDataToCanvas(canvas, imageData) {
    const oc = new OffscreenCanvas(imageData.width, imageData.height);
    oc.getContext('2d').putImageData(imageData, 0, 0);

    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const scale = Math.min(canvas.width / imageData.width, canvas.height / imageData.height);
    const dw = imageData.width * scale, dh = imageData.height * scale;
    const dx = (canvas.width - dw) / 2, dy = (canvas.height - dh) / 2;
    ctx.drawImage(oc, dx, dy, dw, dh);
  }

  /* ════════════════════════════════════════════════════════════════
     PIPELINE NOTICE
  ════════════════════════════════════════════════════════════════ */

  /** Text in the place of a diagram that cannot be drawn. */
  function showPipelineNotice(method, key) {
    dom.pipelinePanels[method].innerHTML = `
      <div class="pipeline-empty-notice">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="2"/>
          <path d="M3 9h18M9 21V9"/>
        </svg>
        <p data-i18n="${key}">${i18nApi.t(key)}</p>
      </div>`;
  }

  /* ════════════════════════════════════════════════════════════════
     RUN FUSION
  ════════════════════════════════════════════════════════════════ */

  /** Compute (once) and render the JS pipeline diagram for one method from the
   *  captured fusion input. The intermediate cards feed the diagram; the output
   *  card is later replaced by the faithful Python result. Returns true if the
   *  method's diagram is available. Cheap methods recompute fast; results are
   *  cached so revisiting a tab is instant. */
  function ensureMethodComputed(method) {
    if (state.pipelineResults[method]) return true;
    const { rgbData, lwirData, w, h } = state.fusionInput;
    try {
      const result = COMPUTE_FN[method](rgbData, lwirData, w, h);
      buildPipelineDiagram(method, result.stages, result.connections);
      state.pipelineResults[method] = result;
      return true;
    } catch (err) {
      console.error('[fusion] Error computing method', method, err);
      showPipelineNotice(method, 'statusFusionError');
      return false;
    }
  }

  /** Runs a task that blocks the page, once the browser has painted that the tool is computing. */
  function runBusy(task) {
    state.generating = true;
    dom.btnGenerate.disabled = true;
    updateStatus();
    setTimeout(() => {
      try {
        task();
      } catch (err) {
        console.error('[fusion] Error preparing the images:', err);
        state.runError = true;
      } finally {
        state.generating = false;
        dom.btnGenerate.disabled = false;
        updateStatus();
      }
      if (!state.fusionInput && !state.runError && hasBothImages()) runFusion();   // the images changed meanwhile
    }, 20);
  }

  function runFusion() {
    if (!hasBothImages()) {
      status.show('statusNeedBoth');
      return;
    }
    if (state.generating || state.loadingExample.size) return;   // a run follows when the example is whole
    runBusy(() => {
      clearPipelines();
      if (hasBothImages() && !state.loadingExample.size) prepareFusion();
    });
  }

  /** Takes both images at the working size and shows the active method. The others are computed when their tab is
   *  shown (see setActiveMethod), which bounds the time of a run and the memory to the methods that are looked at. */
  function prepareFusion() {
    const bmpRgb  = cards.rgb.getBitmap();
    const bmpLwir = cards.lwir.getBitmap();
    const { w, h, capped, fullW, fullH } = workingSize(bmpRgb, bmpLwir, state.maxWorkSide);
    state.fusionInput = {
      rgbData:  bitmapToImageData(bmpRgb,  w, h),
      lwirData: bitmapToImageData(bmpLwir, w, h),
      w, h,
      full: capped ? `${fullW}×${fullH}` : null,
      fused: fusedExample(),
    };
    showActiveDiagram();
  }

  /* ════════════════════════════════════════════════════════════════
     STRATEGY + TAB MANAGEMENT
  ════════════════════════════════════════════════════════════════ */

  const methodTabs = {};   // strategy → controller of its tabs (SharedTabs)

  function setActiveStrategy(strategy) {
    state.activeStrategy = strategy;
    Object.entries(STRATEGIES).forEach(([key, { methods, tabsId, hintId, listId }]) => {
      const isActive = key === strategy;
      [tabsId, hintId, listId].forEach((id) => document.getElementById(id)?.classList.toggle('hidden', !isActive));
      if (!isActive) methods.forEach((m) => dom.pipelinePanels[m].classList.add('hidden'));
    });
    methodTabs[strategy].selectByDataset('method', STRATEGIES[strategy].methods[0]);
  }

  function setActiveMethod(method) {
    state.activeMethod = method;
    syncBottomTabs();
    updateDiagramExplain(method);
    if (state.generating) return;   // the run that is starting will show it
    if (state.fusionInput && !state.pipelineResults[method]) {
      showPipelineNotice(method, 'statusRunning');
      dom.pipelineContainer.style.minHeight = `${state.diagramHeight}px`;   // the page keeps its height meanwhile
      runBusy(showActiveDiagram);
    } else {
      showActiveDiagram();
    }
  }

  /** Shows the diagram of the active method, computed the first time, and asks Python for its exact output. */
  function showActiveDiagram() {
    const method = state.activeMethod;
    if (state.fusionInput && ensureMethodComputed(method)) requestFaithfulOutput(method);
    dom.pipelineContainer.style.minHeight = '';
    updateStatus();
    requestAnimationFrame(redrawAllConnections);
    releaseAnchor();
  }

  /** Text beside the active diagram that goes through it, stage by stage. It names the steps and the cards with the very
   *  words that they show: {node:key} is the title of a step (its first part) and {card:key} that of a card. */
  function updateDiagramExplain(method) {
    const el = document.getElementById('diagram-explain');
    const { methodWalk, diagramWalkTitle, starLegend } = copy();

    const title = document.createElement('strong');
    title.className = 'diagram-explain-title';
    title.textContent = diagramWalkTitle;

    const text = document.createElement('p');
    methodWalk[method].split(/(\{(?:node|card):\w+\})/).forEach((part) => {
      const [, kind, key] = part.match(/^\{(node|card):(\w+)\}$/) || [];
      if (!kind) {
        text.append(part);
        return;
      }
      const name = document.createElement('strong');
      name.textContent = kind === 'node' ? stageLabelFor(key).split('  ')[0] : cardLabelFor(key, { ch: '·' });
      text.append(name);
    });
    el.replaceChildren(title, text);

    if (STAR_METHODS.has(method)) {
      const legend = document.createElement('p');
      legend.className = 'diagram-explain-legend';
      legend.textContent = starLegend;
      el.append(legend);
    }
  }

  /* ════════════════════════════════════════════════════════════════
     BOTTOM TAB BAR (multispectral-specific)
     A clone of the strategy + method tablists pinned to the viewport
     bottom while a tall pipeline is scrolled, so the user can switch
     strategy/method without scrolling back to the top. Clicks delegate
     to the real top buttons (reusing all existing logic); active state
     is mirrored by syncBottomTabs(). Shown only when the top tabs are
     scrolled out of view (IntersectionObserver guard).
  ════════════════════════════════════════════════════════════════ */
  function buildBottomTabs() {
    const methodShell = document.querySelector('.method-shell');
    if (!methodShell || document.getElementById('method-tabs-bottom')) return;
    const innerPanel    = methodShell.querySelector(':scope > .shared-tabbed-panel');
    const strategyShell = methodShell.closest('.strategy-shell');
    const outerPanel    = strategyShell && strategyShell.querySelector(':scope > .shared-tabbed-panel');
    if (!innerPanel || !strategyShell || !outerPanel) return;

    // Clone a top tablist into the BOTTOM edge of an EXISTING shell box. The
    // clone becomes a direct child of that shell, so it REUSES the shell's own
    // .shared-tabbed-shell-strip tab styling (no duplicated CSS); a CSS
    // transform flips it vertically and the labels are counter-flipped upright.
    function cloneBottom(srcId, newId) {
      const src = document.getElementById(srcId);
      if (!src) return null;
      const clone = src.cloneNode(true);
      clone.id = newId;
      // Only for the mouse: the keyboard and the screen readers use the tabs above.
      clone.removeAttribute('aria-label');
      clone.removeAttribute('data-i18n-aria-label');
      clone.setAttribute('aria-hidden', 'true');
      clone.classList.add('bottom-mirror', 'shared-tablist-joined', 'shared-tablist-fill');
      clone.querySelectorAll('.shared-tab').forEach((b) => {
        if (b.id) b.id = `${b.id}-bottom`;
        b.removeAttribute('aria-controls');   // not SharedTabs-managed; we delegate
        b.removeAttribute('data-i18n');       // applyTranslations copies the text of the tab above
        b.setAttribute('tabindex', '-1');
        b.innerHTML = `<span class="mirror-label">${b.innerHTML}</span>`;
      });
      return clone;
    }

    // Method tabs → bottom edge of the (inner) method box; strategy tabs →
    // bottom edge of the (outer) strategy box. This preserves the box hierarchy:
    // each row hangs from the very box it belongs to (inverted vs the top).
    Object.values(STRATEGIES).forEach(({ tabsId }) => {
      const c = cloneBottom(tabsId, `${tabsId}-bottom`);
      if (c) methodShell.appendChild(c);              // after the inner panel
    });
    const sTabs = cloneBottom('strategy-tabs', 'strategy-tabs-bottom');
    if (sTabs) strategyShell.appendChild(sTabs);       // after the outer panel

    // Delegate clicks to the corresponding TOP button (reuses every handler), and keep the pressed tab where it is.
    document.querySelectorAll('.bottom-mirror .shared-tab').forEach((b) => {
      b.addEventListener('click', () => {
        state.anchor = { tab: b, top: b.getBoundingClientRect().top };
        document.getElementById(b.id.replace(/-bottom$/, '')).click();
      });
    });

    // Guard: reveal the bottom edges only once the top tabs scroll above the
    // viewport. A 1px sentinel just below the top method tabs is the probe; it
    // toggles `show-bottom-tabs` on the outer shell (CSS reveals both rows).
    let sentinel = document.getElementById('top-tabs-sentinel');
    if (!sentinel) {
      sentinel = document.createElement('div');
      sentinel.id = 'top-tabs-sentinel';
      sentinel.setAttribute('aria-hidden', 'true');
      innerPanel.insertBefore(sentinel, innerPanel.firstChild);
    }
    if ('IntersectionObserver' in window) {
      const obs = new IntersectionObserver((entries) => {
        const e = entries[0];
        const off = !e.isIntersecting && e.boundingClientRect.top < 0;
        strategyShell.classList.toggle('show-bottom-tabs', off);
      }, { threshold: 0 });
      obs.observe(sentinel);
    }

    syncBottomTabs();
  }

  /** After a switch from the bottom, scrolls so that the pressed tab is where it was: the page grows or shrinks
   *  UPWARD instead of the tab jumping down. No jumps while comparing methods. */
  function releaseAnchor() {
    const { anchor } = state;
    if (!anchor) return;
    state.anchor = null;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const dy = anchor.tab.getBoundingClientRect().top - anchor.top;
      if (Math.abs(dy) > 1) window.scrollBy(0, dy);
    }));
  }

  /** Mirror the active strategy/method + visible method-tablist onto the
   *  cloned bottom bar. No-op until buildBottomTabs() has run. */
  function syncBottomTabs() {
    if (!document.querySelector('.bottom-mirror')) return;
    document.querySelectorAll('.bottom-mirror .shared-tab[data-strategy]').forEach((b) => {
      const active = b.dataset.strategy === state.activeStrategy;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', String(active));
    });
    Object.entries(STRATEGIES).forEach(([key, { tabsId }]) => {
      document.getElementById(`${tabsId}-bottom`)?.classList.toggle('hidden', key !== state.activeStrategy);
    });
    document.querySelectorAll('.bottom-mirror .shared-tab[data-method]').forEach((b) => {
      const active = b.dataset.method === state.activeMethod;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', String(active));
    });
  }

  /* ════════════════════════════════════════════════════════════════
     OUTPUT OF THE PYTHON REFERENCE
     The diagram is drawn at once with an approximation in JS. Python
     then computes the exact output, which takes its place.
  ════════════════════════════════════════════════════════════════ */

  /** Puts the exact output in the card of the method, from which it is enlarged and downloaded. */
  function showFaithfulOutput(method, imageData) {
    const canvas = document.getElementById(`ps-${method}-out`);
    if (!canvas) return;
    canvas.width = imageData.width;
    canvas.height = imageData.height;
    canvas.getContext('2d').putImageData(imageData, 0, 0);
    state.pipelineImageData[canvas.id] = imageData;
    viewer.redraw();
  }

  /** The output card is marked while it shows the approximation because Python failed, and offers no download
   *  while Python is still working. */
  function updateOutputCard(method) {
    const card = document.getElementById(`ps-${method}-out`)?.closest('.pipe-card');
    if (!card) return;
    const failed = Boolean(state.pyFailed[method]);
    card.classList.toggle('pipe-card--py-fallback', failed);
    card.title = failed ? i18nApi.t('pyFellBack') : '';
    card.querySelector('.pipe-card-download-vis').disabled = Boolean(state.pyPending[method]);
  }

  /** Start of the names of the results computed beforehand, if they are valid: an example as it comes, at their size. */
  function fusedExample() {
    const { rgb, lwir } = state.images;
    if (state.activeExample === null || rgb.equalize || lwir.equalize || state.maxWorkSide !== FUSED_SIDE) return null;
    return EXAMPLES[state.activeExample].fused;
  }

  async function readFused(method, { fused, w, h }) {
    const response = await fetch(`${fused}_${method}.webp${BUILD}`);
    if (!response.ok) throw new Error(`${response.url}: ${response.status}`);
    const bitmap = await createImageBitmap(await response.blob());
    if (bitmap.width !== w || bitmap.height !== h) throw new Error(`${response.url}: not ${w}×${h}`);
    return bitmapToImageData(bitmap, w, h);
  }

  /** Asks for the exact output of a method: the file of the example or, without a valid one, Python. */
  function requestFaithfulOutput(method) {
    if (state.pyOutputs[method] || state.pyPending[method]) return;
    const input = state.fusionInput;
    const isCurrent = () => state.fusionInput === input;   // not after a run with other images

    delete state.pyFailed[method];
    const refreshStatus = () => { if (isCurrent() && state.activeMethod === method) updateStatus(); };
    const compute = () => {
      state.pyPending[method] = 'python';
      window.FusionPy.ready().then(refreshStatus, () => {});   // from loading Python to computing
      return window.FusionPy.computeOutput(method, input.rgbData, input.lwirData, input.w, input.h);
    };
    const read = () => {
      state.pyPending[method] = 'file';
      return readFused(method, input).catch((err) => {
        if (!isCurrent()) return null;
        console.warn('[fusion] No result computed beforehand, Python computes it:', err);
        const output = compute();
        refreshStatus();
        return output;
      });
    };
    (input.fused ? read() : compute())
      .then((imageData) => {
        if (!isCurrent()) return;
        state.pyOutputs[method] = imageData;
        showFaithfulOutput(method, imageData);
      })
      .catch((err) => {
        console.error('[fusion] Python output failed for', method, err);
        if (isCurrent()) state.pyFailed[method] = true;
      })
      .finally(() => {
        if (!isCurrent()) return;
        delete state.pyPending[method];
        updateOutputCard(method);
        if (state.activeMethod === method) updateStatus();
      });
  }

  /* ════════════════════════════════════════════════════════════════
     WINDOWS AND DOWNLOADS
     ui-core.js adds focus, Escape and the click beside the picture.
  ════════════════════════════════════════════════════════════════ */

  /** Picture of a card at its own size, which is larger than its preview. */
  function fullSizeCanvas(canvasId) {
    const imageData = state.pipelineImageData[canvasId];
    if (!imageData) return document.getElementById(canvasId);
    const canvas = document.createElement('canvas');
    canvas.width = imageData.width;
    canvas.height = imageData.height;
    canvas.getContext('2d').putImageData(imageData, 0, 0);
    return canvas;
  }

  const viewer = window.SharedLightbox.create('viewer');
  let viewerFile = '';   // name to save the picture on view with

  /** Every picture that can be enlarged, in the order of the page: the two images, and the cards of the active diagram. */
  function pictures() {
    const images = ['rgb', 'lwir'].filter((type) => cards[type].hasImage()).map((type) => ({
      id: type,
      caption: document.getElementById(`src-${type}-title`).textContent,
      get: cards[type].getBitmap,
      fileName: `fusion_${type}.png`,
    }));
    const stages = [...dom.pipelinePanels[state.activeMethod].querySelectorAll('.pipe-card-canvas')].map(({ id }) => ({
      id,
      caption: document.getElementById(id).closest('.pipe-card').querySelector('.pipe-card-label').textContent,
      get: () => fullSizeCanvas(id),
      fileName: `fusion_${id.replace(/^ps-/, '').replace(/-/g, '_')}.png`,
    }));
    return [...images, ...stages];
  }

  function openViewer(id) {
    const list = pictures();
    viewer.open(list.map(({ caption, get, fileName }) => ({
      caption,
      draw: (canvas) => {
        const picture = get();
        canvas.width = picture.width;
        canvas.height = picture.height;
        canvas.getContext('2d').drawImage(picture, 0, 0);
        viewerFile = fileName;
      },
    })), list.findIndex((picture) => picture.id === id));
  }

  function downloadOutput(method) {
    downloadCanvas(fullSizeCanvas(`ps-${method}-out`), `fusion_${method}.png`);
  }

  /* ════════════════════════════════════════════════════════════════
     STATUS
  ════════════════════════════════════════════════════════════════ */

  function methodName(method) {
    return document.getElementById(`btn-method-${method}`)?.textContent.trim() || method;
  }

  const status = window.SharedSimStatus.create('status', (key, vars) => {
    const text = i18nApi.t(key, vars?.method ? { ...vars, method: methodName(vars.method) } : vars);
    return vars?.full ? `${text} · ${i18nApi.t('statusCapped', { full: vars.full })}` : text;
  });

  /** Says what the active method shows, and offers its download once it is final. */
  function updateStatus() {
    const { activeMethod: method, fusionInput: input } = state;
    const result = state.pipelineResults[method];
    const pending = state.pyPending[method];
    dom.btnDownload.disabled = !result || Boolean(pending);
    updateOutputCard(method);

    if (state.loadError) status.show(state.loadError, null, { type: 'error' });
    else if (state.loadingExample.size) status.show('statusLoading', null, { busy: 'background' });
    else if (!hasBothImages()) status.show('statusReady');
    else if (state.generating) status.show('statusRunning', null, { busy: true });
    else if (state.runError || (input && !result)) status.show('statusFusionError', null, { type: 'error' });
    else if (pending === 'file') status.show('statusResultLoading', null, { busy: 'background' });
    else if (pending) status.show(window.FusionPy.isReady() ? 'statusPyRunning' : 'statusPyWarming', null, { busy: 'background' });
    else if (state.pyFailed[method]) status.show('pyFellBack', null, { type: 'warn' });
    else if (input) status.show('statusDone', { method, w: input.w, h: input.h, full: input.full }, { type: 'ok' });
  }

  /* ════════════════════════════════════════════════════════════════
     I18N APPLY
  ════════════════════════════════════════════════════════════════ */

  /** Render a bullet list of each strategy's methods (name + description) under
   *  its intro hint, REUSING the i18n methodDesc strings (same text as the tab
   *  tooltips). Re-run on language change; lists track their hint's visibility. */
  function populateStrategyMethodLists(methodDesc) {
    Object.values(STRATEGIES).forEach(({ methods, hintId, listId }) => {
      const hint = document.getElementById(hintId);
      let ul = document.getElementById(listId);
      if (!ul) {
        ul = document.createElement('ul');
        ul.id = listId;
        ul.className = 'strategy-methods-list shared-text-body';
        hint.insertAdjacentElement('afterend', ul);
      }
      ul.classList.toggle('hidden', hint.classList.contains('hidden'));
      ul.replaceChildren(...methods.map((m) => {
        const [name, ...text] = methodDesc[m].split('—');     // "Name — explanation"
        const li = document.createElement('li');
        const strong = document.createElement('strong');
        strong.textContent = name.trim();
        li.append(strong, ` — ${text.join('—').trim()}`);
        return li;
      }));
    });
  }

  /** The texts that the page shell cannot translate by itself, because they depend on the state of the tool. */
  function applyTranslations() {
    const { methodDesc } = copy();
    ALL_METHODS.forEach((m) => { document.getElementById(`btn-method-${m}`).title = methodDesc[m]; });
    populateStrategyMethodLists(methodDesc);
    updateDiagramExplain(state.activeMethod);
    document.querySelectorAll('[data-i18n-stage]').forEach((el) => { el.textContent = stageLabelFor(el.dataset.i18nStage); });
    document.querySelectorAll('[data-i18n-card]').forEach((el) => {
      const vars = el.dataset.i18nCardVars ? JSON.parse(el.dataset.i18nCardVars) : null;
      el.textContent = cardLabelFor(el.dataset.i18nCard, vars);
    });
    updateExampleCredit();
    // The tabs at the bottom are copies of the ones at the top.
    document.querySelectorAll('.bottom-mirror .shared-tab').forEach((b) => {
      b.querySelector('.mirror-label').innerHTML = document.getElementById(b.id.replace(/-bottom$/, '')).innerHTML;
    });
    updateStatus();
  }

  /* ════════════════════════════════════════════════════════════════
     INIT
  ════════════════════════════════════════════════════════════════ */

  function init() {
    initImageCard('rgb');
    initImageCard('lwir');

    ALL_METHODS.forEach((m) => showPipelineNotice(m, 'statusNeedBoth'));

    // The method tabs show and hide the panel in their aria-controls. The strategy tabs have no panel of their own.
    Object.entries(STRATEGIES).forEach(([key, { tabsId }]) => {
      methodTabs[key] = window.SharedTabs.bind(document.getElementById(tabsId), {
        onSelect: (tab) => setActiveMethod(tab.dataset.method),
      });
    });
    window.SharedTabs.bind(document.getElementById('strategy-tabs'), {
      onSelect: (tab) => setActiveStrategy(tab.dataset.strategy),
    });

    // Bottom tab bar: clone of the strategy+method tabs, pinned to the viewport
    // bottom while a tall pipeline is scrolled (shown only when the top tabs are
    // off-screen). Built after the top tabs are wired so the clones reuse them.
    buildBottomTabs();

    // Example selector (combobox)
    dom.selectExample.addEventListener('change', () => {
      if (dom.selectExample.value === 'custom') showCustomImages();
      else loadExample(Number(dom.selectExample.value));
    });

    // Resolution cap: friendly default (512) bounds Pyodide/WASM + JS-compute memory;
    // the user can raise it if they have RAM. If a fusion already ran, re-apply now.
    dom.selectResolution?.addEventListener('change', () => {
      const v = parseInt(dom.selectResolution.value, 10);
      state.maxWorkSide = Number.isFinite(v) ? v : 0;
      if (state.fusionInput) runFusion();
    });

    // Per-image equalization toggles
    dom.chkEqualizeRgb?.addEventListener('change',  () => setEqualization('rgb',  dom.chkEqualizeRgb.checked));
    dom.chkEqualizeLwir?.addEventListener('change', () => setEqualization('lwir', dom.chkEqualizeLwir.checked));

    // Histogram expand buttons
    dom.btnExpandHistRgb.addEventListener('click',  () => openHistogram('rgb'));
    dom.btnExpandHistLwir.addEventListener('click', () => openHistogram('lwir'));
    redrawHistograms();   // no image yet: nothing to enlarge

    // Histogram log/linear scale toggle (shared by thumbnails + modal)
    dom.histLogScale.checked = state.histLog;  // reflect default
    dom.histLogScale.addEventListener('change', () => {
      state.histLog = dom.histLogScale.checked;
      redrawHistograms();
    });

    // Inline histogram thumbnails are hand-drawn on demand (updateHistogramChart);
    // here we just wire click-to-expand.
    [['rgb', dom.histRgb], ['lwir', dom.histLwir]].forEach(([t, cv]) => {
      cv.addEventListener('click', () => openHistogram(t));
    });

    // Generate / Download buttons
    dom.btnGenerate.addEventListener('click', runFusion);
    dom.btnDownload.addEventListener('click', () => downloadOutput(state.activeMethod));

    document.getElementById('btn-download-viewer').addEventListener('click', () => downloadCanvas(viewer.media, viewerFile));

    window.SharedToolPageShell.initToolPage({
      toolId: 'multispectral-fusion-tool',
      i18nApi,
      onApplyLanguage: applyTranslations,
      onApplyTheme: redrawHistograms,   // their colours are read when they are drawn
    });

    setActiveMethod('rgbt');
    updateStatus();

    requestAnimationFrame(drawInputConnections);
    window.addEventListener('resize', () => {
      requestAnimationFrame(drawInputConnections);
      requestAnimationFrame(redrawAllConnections);
    });

    // Preload LLVIP example by default
    loadExample(1);
  }

  document.addEventListener('DOMContentLoaded', init);
})();
