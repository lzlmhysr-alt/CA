/**
 * app.js
 * Main UI controller for CA Pause Timer.
 */
(function () {
  'use strict';

  const STORAGE_KEYS = {
    theme: 'ca_pause_theme_v1',
    rate: 'ca_pause_rate_v1',
    decimals: 'ca_pause_decimals_v1',
    logs: 'ca_pause_logs_v1'
  };

  function storageGet(key) {
    try {
      return localStorage.getItem(key);
    } catch (_) {
      return null;
    }
  }

  function storageSet(key, val) {
    try {
      localStorage.setItem(key, val);
    } catch (_) {}
  }

  // Application state
  const state = {
    subRate: 100, // 100 = centiseconds (1/100s), or fps (24/25/30/60/custom)
    caDecimals: 1, // 1 => (0.8), 2 => (0.83)
    mode: 'manual', // 'manual' | 'ocr'
    ocrTarget: 'auto', // 'auto' | 'start' | 'end'
    nextAutoSlot: 'start', // tracks alternating single-timecode pastes
    currentResult: null,
    logs: [],
    ocrImage: null, // HTMLImageElement currently loaded in OCR canvas
    ocrBusy: false,
    pendingSlotUpload: 'auto'
  };

  // DOM refs
  const $ = (id) => document.getElementById(id);

  const els = {
    html: document.documentElement,
    themeToggle: $('theme-toggle'),
    unitSelector: $('unit-selector'),
    customFpsInput: $('custom-fps-input'),
    lastUnitCodes: document.querySelectorAll('.last-unit-code'),

    modeTabs: document.querySelectorAll('.mode-tab'),
    ocrPanel: $('ocr-panel'),

    startInput: $('start-input'),
    endInput: $('end-input'),
    startBox: $('start-slot-box'),
    endBox: $('end-slot-box'),
    startHint: $('start-hint'),
    endHint: $('end-hint'),
    slotAlert: $('slot-alert'),

    btnSwap: $('btn-swap'),
    btnChain: $('btn-chain'),
    btnClear: $('btn-clear'),

    resultCard: $('result-card'),
    btnCopyCa: $('btn-copy-ca'),
    caDisplay: $('ca-display'),
    btnCopyMicro: $('btn-copy-micro'),
    btnSaveLog: $('btn-save-log'),
    precBtns: document.querySelectorAll('.prec-btn'),
    metricSeconds: $('metric-seconds'),
    metricMs: $('metric-ms'),
    metricTc: $('metric-tc'),
    metricRate: $('metric-rate'),

    targetPills: document.querySelectorAll('.target-pill'),
    ocrDropzone: $('ocr-dropzone'),
    ocrFileInput: $('ocr-file-input'),
    slotFileInput: $('slot-file-input'),
    ocrProgress: $('ocr-progress'),
    ocrStatusText: $('ocr-status-text'),
    ocrStatusPct: $('ocr-status-pct'),
    ocrProgressBar: $('ocr-progress-bar'),
    ocrWorkspace: $('ocr-workspace'),
    canvasStage: $('canvas-stage'),
    previewCanvas: $('ocr-preview-canvas'),
    cropBox: $('crop-box'),
    forceInvert: $('ocr-force-invert'),
    btnOcrResetCrop: $('btn-ocr-reset-crop'),
    btnOcrClearImg: $('btn-ocr-clear-img'),
    candidateList: $('candidate-list'),
    ocrResultsMeta: $('ocr-results-meta'),
    ocrRawText: $('ocr-raw-text'),

    logCount: $('log-count'),
    logList: $('log-list'),
    logEmpty: $('log-empty'),
    logSummary: $('log-summary'),
    pauseNoteInput: $('pause-note-input'),
    btnCopyAll: $('btn-copy-all'),
    btnExportCsv: $('btn-export-csv'),
    btnClearLog: $('btn-clear-log'),

    toast: $('toast')
  };

  let toastTimer = null;
  function showToast(msg) {
    els.toast.textContent = msg;
    els.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.classList.remove('show');
    }, 2200);
  }

  async function copyText(text, label) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(label ? `已复制 ${label}：${text}` : `已复制：${text}`);
    } catch (_) {
      // Fallback for non-HTTPS/file:// environments
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      showToast(label ? `已复制 ${label}：${text}` : `已复制：${text}`);
    }
  }

  /* =====================
     Theme & Preferences
     ===================== */
  function initPreferences() {
    const savedTheme = storageGet(STORAGE_KEYS.theme);
    if (savedTheme === 'dark' || savedTheme === 'light') {
      els.html.setAttribute('data-theme', savedTheme);
    } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      els.html.setAttribute('data-theme', 'dark');
    }

    const savedRate = Number(storageGet(STORAGE_KEYS.rate));
    if (savedRate && savedRate > 0) {
      setSubRate(savedRate, false);
    } else {
      setSubRate(100, false);
    }

    const savedDec = Number(storageGet(STORAGE_KEYS.decimals));
    if (savedDec === 1 || savedDec === 2) {
      setCaDecimals(savedDec, false);
    }

    try {
      const rawLogs = storageGet(STORAGE_KEYS.logs);
      if (rawLogs) {
        const parsed = JSON.parse(rawLogs);
        if (Array.isArray(parsed)) state.logs = parsed;
      }
    } catch (_) {
      state.logs = [];
    }
    renderLogs();
  }

  function setSubRate(rate, persist = true) {
    const num = Number(rate);
    if (!Number.isFinite(num) || num <= 0) return;
    state.subRate = num;
    if (persist) storageSet(STORAGE_KEYS.rate, String(num));

    const presets = [100, 24, 25, 30, 60];
    let matchedPreset = false;
    els.unitSelector.querySelectorAll('.seg-btn').forEach((btn) => {
      const r = Number(btn.dataset.rate);
      const isActive = Math.abs(r - num) < 0.001;
      btn.classList.toggle('active', isActive);
      if (isActive) matchedPreset = true;
    });

    if (!matchedPreset) {
      els.customFpsInput.value = String(num);
    } else if (document.activeElement !== els.customFpsInput) {
      els.customFpsInput.value = '';
    }

    const unitCode = num === 100 ? 'CS' : 'FF';
    els.lastUnitCodes.forEach((el) => {
      el.textContent = unitCode;
    });
    els.metricRate.textContent =
      num === 100 ? '100/s (百分秒)' : `${num} fps (帧)`;

    recalculate();
  }

  function setCaDecimals(dec, persist = true) {
    state.caDecimals = dec === 2 ? 2 : 1;
    if (persist) storageSet(STORAGE_KEYS.decimals, String(state.caDecimals));
    els.precBtns.forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.decimals) === state.caDecimals);
    });
    recalculate();
  }

  function setMode(mode) {
    state.mode = mode;
    els.modeTabs.forEach((tab) => {
      const active = tab.dataset.mode === mode;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', String(active));
    });
    els.ocrPanel.classList.toggle('hidden', mode !== 'ocr');
  }

  function setOcrTarget(target) {
    state.ocrTarget = target;
    els.targetPills.forEach((pill) => {
      pill.classList.toggle('active', pill.dataset.target === target);
    });
  }

  /* =====================
     Timecode Input & Live Calculation
     ===================== */
  function flashSlot(slot) {
    const box = slot === 'start' ? els.startBox : els.endBox;
    box.classList.remove('flash-fill');
    void box.offsetWidth; // trigger reflow
    box.classList.add('flash-fill');
  }

  function setSlotValue(slot, value, flash = false) {
    const input = slot === 'start' ? els.startInput : els.endInput;
    input.value = value;
    if (flash) flashSlot(slot);
    recalculate();
  }

  function handleTimecodeInput(inputEl, e) {
    const raw = inputEl.value;
    // Allow user to backspace over a colon naturally
    if (e && e.inputType === 'deleteContentBackward') {
      const digits = raw.replace(/\D/g, '').slice(0, 8);
      const formatted = TimecodeUtil.formatTimecodeLive(digits);
      if (raw !== formatted) {
        inputEl.value = formatted;
      }
      recalculate();
      return;
    }

    const formatted = TimecodeUtil.formatTimecodeLive(raw);
    if (inputEl.value !== formatted) {
      inputEl.value = formatted;
    }
    recalculate();
  }

  function renderSlotState(slot, parsed) {
    const box = slot === 'start' ? els.startBox : els.endBox;
    const hint = slot === 'start' ? els.startHint : els.endHint;
    const defaultHint =
      slot === 'start' ? '支持直接连打 8 位数字或粘贴' : '按 Enter 可直接复制并记录';

    if (parsed.empty) {
      box.classList.remove('has-error');
      hint.classList.remove('error');
      hint.textContent = defaultHint;
      return;
    }

    if (!parsed.valid) {
      box.classList.toggle('has-error', !parsed.incomplete);
      hint.classList.toggle('error', !parsed.incomplete);
      hint.textContent = parsed.error || defaultHint;
      return;
    }

    box.classList.remove('has-error');
    hint.classList.remove('error');
    hint.textContent = `= ${parsed.totalSeconds.toFixed(2)} s`;
  }

  function showInlineAlert(type, message, actionText, actionHandler) {
    els.slotAlert.className = `inline-alert ${type}`;
    els.slotAlert.innerHTML = '';

    const msgSpan = document.createElement('span');
    msgSpan.textContent = message;
    els.slotAlert.appendChild(msgSpan);

    if (actionText && actionHandler) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'inline-alert-btn';
      btn.textContent = actionText;
      btn.addEventListener('click', actionHandler);
      els.slotAlert.appendChild(btn);
    }
  }

  function hideInlineAlert() {
    els.slotAlert.className = 'inline-alert hidden';
    els.slotAlert.innerHTML = '';
  }

  function recalculate() {
    const startVal = els.startInput.value;
    const endVal = els.endInput.value;
    const calc = TimecodeUtil.calculateDuration(startVal, endVal, state.subRate, state.caDecimals);

    renderSlotState('start', calc.start);
    renderSlotState('end', calc.end);
    hideInlineAlert();

    // Check if either slot exceeded current fps limit (e.g. typed 65 while on 30fps)
    const outOfRange = calc.start.outOfRangeSubunit
      ? calc.start
      : calc.end.outOfRangeSubunit
        ? calc.end
        : null;

    if (outOfRange && state.subRate < 100) {
      showInlineAlert(
        'warn',
        `检测到末位数字为 ${TimecodeUtil.pad2(outOfRange.ff)}，超出了当前 ${state.subRate} fps 的范围（00–${TimecodeUtil.pad2(Math.ceil(state.subRate) - 1)}）。如果你的软件末位是百分秒（00–99），可以一键切换。`,
        '切换为 1/100s (百分秒)',
        () => {
          setSubRate(100, true);
          showToast('已切换为百分秒 (1/100s) 模式');
        }
      );
    }

    if (!calc.ready) {
      state.currentResult = null;
      els.resultCard.dataset.state = 'idle';
      els.caDisplay.textContent = state.caDecimals === 2 ? '(0.00)' : '(0.0)';
      els.btnCopyCa.disabled = true;
      els.btnCopyMicro.classList.add('hidden');
      els.btnSaveLog.disabled = true;
      els.metricSeconds.textContent = '—';
      els.metricMs.textContent = '—';
      els.metricTc.textContent = '—';
      return;
    }

    if (calc.negative) {
      state.currentResult = null;
      els.resultCard.dataset.state = 'negative';
      els.caDisplay.textContent = '时间倒置';
      els.btnCopyCa.disabled = true;
      els.btnCopyMicro.classList.add('hidden');
      els.btnSaveLog.disabled = true;
      els.metricSeconds.textContent = `${calc.diffSeconds.toFixed(2)} s`;
      els.metricMs.textContent = `${Math.round(calc.diffSeconds * 1000)} ms`;
      els.metricTc.textContent = TimecodeUtil.secondsToTimecode(calc.diffSeconds, state.subRate);

      showInlineAlert(
        'error',
        `结束时间（${calc.end.normalized}）早于开始时间（${calc.start.normalized}），差值为负。`,
        '⇄ 一键对调起止时间',
        swapSlots
      );
      return;
    }

    state.currentResult = calc;
    els.resultCard.dataset.state = 'valid';
    els.caDisplay.textContent = calc.caNotation;
    els.btnCopyCa.disabled = false;
    els.btnSaveLog.disabled = false;
    els.btnCopyMicro.classList.toggle('hidden', !calc.isMicroPause);

    els.metricSeconds.textContent = calc.exactSecondsStr;
    els.metricMs.textContent = calc.msStr;
    els.metricTc.textContent = calc.diffTimecode;
  }

  function swapSlots() {
    const s = els.startInput.value;
    const e = els.endInput.value;
    els.startInput.value = e;
    els.endInput.value = s;
    flashSlot('start');
    flashSlot('end');
    recalculate();
  }

  function chainEndToStart() {
    const endVal = els.endInput.value.trim();
    if (!endVal) {
      showToast('结束时间槽当前为空');
      return;
    }
    els.startInput.value = endVal;
    els.endInput.value = '';
    flashSlot('start');
    recalculate();
    els.endInput.focus();
    showToast('已将结束时间移入开始时间，请继续输入下一段结束时间');
  }

  function clearSlots() {
    els.startInput.value = '';
    els.endInput.value = '';
    state.nextAutoSlot = 'start';
    recalculate();
    els.startInput.focus();
  }

  /* =====================
     Pause History Log
     ===================== */
  function persistLogs() {
    storageSet(STORAGE_KEYS.logs, JSON.stringify(state.logs));
  }

  function saveCurrentToLog() {
    if (!state.currentResult) return;
    const r = state.currentResult;
    const note = els.pauseNoteInput.value.trim();

    const entry = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      start: r.start.normalized,
      end: r.end.normalized,
      ca: r.caNotation,
      isMicro: r.isMicroPause,
      seconds: Number(r.diffSeconds.toFixed(3)),
      ms: r.ms,
      rate: state.subRate,
      note
    };

    state.logs.unshift(entry);
    persistLogs();
    els.pauseNoteInput.value = '';
    renderLogs();
    showToast(`已记录停顿 ${entry.ca}`);
  }

  function renderLogs() {
    els.logCount.textContent = String(state.logs.length);
    const totalSec = state.logs.reduce((acc, item) => acc + (item.seconds || 0), 0);
    els.logSummary.textContent =
      state.logs.length > 0
        ? `共 ${state.logs.length} 条 · 累计 ${totalSec.toFixed(1)} s`
        : '共 0 条';

    // Remove existing items (keep empty state element)
    els.logList.querySelectorAll('.log-item').forEach((n) => n.remove());

    if (state.logs.length === 0) {
      els.logEmpty.classList.remove('hidden');
      return;
    }

    els.logEmpty.classList.add('hidden');
    const frag = document.createDocumentFragment();

    state.logs.forEach((item, idx) => {
      const row = document.createElement('div');
      row.className = 'log-item';

      const top = document.createElement('div');
      top.className = 'log-item-top';

      const leftGroup = document.createElement('div');
      leftGroup.style.display = 'flex';
      leftGroup.style.alignItems = 'center';
      leftGroup.style.gap = '8px';

      const caBtn = document.createElement('button');
      caBtn.type = 'button';
      caBtn.className = 'log-ca-tag';
      caBtn.textContent = item.isMicro ? `${item.ca} / (.)` : item.ca;
      caBtn.title = '点击复制 CA 停顿记号';
      caBtn.addEventListener('click', () => copyText(item.ca, 'CA 记号'));

      const exact = document.createElement('span');
      exact.className = 'log-exact';
      exact.textContent = `${item.seconds.toFixed(2)}s`;

      leftGroup.appendChild(caBtn);
      leftGroup.appendChild(exact);

      const actions = document.createElement('div');
      actions.className = 'log-item-actions';

      const loadBtn = document.createElement('button');
      loadBtn.type = 'button';
      loadBtn.className = 'log-mini-btn';
      loadBtn.textContent = '回填';
      loadBtn.title = '重新载入到起止时间槽';
      loadBtn.addEventListener('click', () => {
        setSlotValue('start', item.start, true);
        setSlotValue('end', item.end, true);
        showToast('已回填到时间槽');
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'log-mini-btn del';
      delBtn.textContent = '✕';
      delBtn.title = '删除此条记录';
      delBtn.addEventListener('click', () => {
        state.logs = state.logs.filter((l) => l.id !== item.id);
        persistLogs();
        renderLogs();
      });

      actions.appendChild(loadBtn);
      actions.appendChild(delBtn);

      top.appendChild(leftGroup);
      top.appendChild(actions);

      const times = document.createElement('div');
      times.className = 'log-times';
      times.textContent = `#${state.logs.length - idx}  ${item.start} → ${item.end}`;

      row.appendChild(top);
      row.appendChild(times);

      if (item.note) {
        const noteEl = document.createElement('div');
        noteEl.className = 'log-note';
        noteEl.textContent = item.note;
        row.appendChild(noteEl);
      }

      frag.appendChild(row);
    });

    els.logList.appendChild(frag);
  }

  function exportLogsCsv() {
    if (state.logs.length === 0) {
      showToast('当前没有可导出的记录');
      return;
    }
    const headers = ['序号', '开始时间', '结束时间', 'CA记号', '精确秒数(s)', '毫秒(ms)', '备注'];
    const ordered = [...state.logs].reverse();
    const rows = ordered.map((item, idx) => [
      idx + 1,
      item.start,
      item.end,
      item.ca,
      item.seconds,
      item.ms,
      `"${String(item.note || '').replace(/"/g, '""')}"`
    ]);

    const csv = '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ca-pauses-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('已导出 CSV 文件');
  }

  /* =====================
     Screenshot OCR & Interactive Crop
     ===================== */
  const cropState = {
    dragging: false,
    startX: 0,
    startY: 0,
    rect: null // { x, y, w, h } relative to displayed canvas CSS box
  };

  function drawPreviewImage(img) {
    const canvas = els.previewCanvas;
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0);
  }

  function resetCropOverlay() {
    cropState.dragging = false;
    cropState.rect = null;
    els.cropBox.classList.add('hidden');
  }

  function applyDetectedTimecodes(timecodes, targetOverride) {
    const target = targetOverride || state.ocrTarget;
    if (!timecodes || timecodes.length === 0) return;

    if (target === 'start') {
      setSlotValue('start', timecodes[0], true);
      state.nextAutoSlot = 'end';
      showToast(`已识别并填入开始时间：${timecodes[0]}`);
      return;
    }

    if (target === 'end') {
      setSlotValue('end', timecodes[timecodes.length - 1], true);
      state.nextAutoSlot = 'start';
      showToast(`已识别并填入结束时间：${timecodes[timecodes.length - 1]}`);
      return;
    }

    // Auto target mode
    if (timecodes.length >= 2) {
      // Pick first two distinct timecodes; sort chronologically so Start <= End
      const firstTwo = timecodes.slice(0, 2);
      const pA = TimecodeUtil.parseTimecode(firstTwo[0], state.subRate);
      const pB = TimecodeUtil.parseTimecode(firstTwo[1], state.subRate);
      let startCode = firstTwo[0];
      let endCode = firstTwo[1];
      if (pA.valid && pB.valid && pA.totalSeconds > pB.totalSeconds) {
        startCode = firstTwo[1];
        endCode = firstTwo[0];
      }
      setSlotValue('start', startCode, true);
      setSlotValue('end', endCode, true);
      state.nextAutoSlot = 'start';
      showToast(`已自动识别起止时间：${startCode} → ${endCode}`);
    } else {
      // Only 1 timecode found in this screenshot: fill Start first, then End
      const tc = timecodes[0];
      const startEmpty = !els.startInput.value.trim();
      const endEmpty = !els.endInput.value.trim();
      let dest;
      if (startEmpty) dest = 'start';
      else if (endEmpty) dest = 'end';
      else dest = state.nextAutoSlot;

      setSlotValue(dest, tc, true);
      state.nextAutoSlot = dest === 'start' ? 'end' : 'start';
      showToast(
        dest === 'start'
          ? `已识别开始时间：${tc}（再粘贴一张截图将自动填入结束时间）`
          : `已识别结束时间：${tc}`
      );
    }
  }

  function renderOcrCandidates(timecodes, rawText) {
    els.candidateList.innerHTML = '';
    els.ocrRawText.textContent = rawText || '（未识别到可读文本）';

    if (timecodes.length === 0) {
      els.ocrResultsMeta.textContent = '未检测到 XX:XX:XX:XX 格式';
      const msg = document.createElement('div');
      msg.className = 'no-candidates';
      msg.textContent =
        '未在当前区域自动识别到 XX:XX:XX:XX 时间码。建议直接在上方截图中「按住鼠标框选」仅包含时间码的小区域，或勾选「强制反色」后重试。';
      els.candidateList.appendChild(msg);
      return;
    }

    els.ocrResultsMeta.textContent = `共发现 ${timecodes.length} 个候选时间码`;
    timecodes.forEach((tc) => {
      const chip = document.createElement('div');
      chip.className = 'candidate-chip';

      const code = document.createElement('span');
      code.className = 'candidate-code';
      code.textContent = tc;

      const btnS = document.createElement('button');
      btnS.type = 'button';
      btnS.className = 'chip-btn';
      btnS.textContent = '设为开始';
      btnS.addEventListener('click', () => {
        setSlotValue('start', tc, true);
        showToast(`已将 ${tc} 设为开始时间`);
      });

      const btnE = document.createElement('button');
      btnE.type = 'button';
      btnE.className = 'chip-btn';
      btnE.textContent = '设为结束';
      btnE.addEventListener('click', () => {
        setSlotValue('end', tc, true);
        showToast(`已将 ${tc} 设为结束时间`);
      });

      chip.appendChild(code);
      chip.appendChild(btnS);
      chip.appendChild(btnE);
      els.candidateList.appendChild(chip);
    });
  }

  async function runOcr(cropNaturalRect, targetOverride) {
    if (!state.ocrImage || state.ocrBusy) return;
    state.ocrBusy = true;

    els.ocrProgress.classList.remove('hidden');
    els.ocrStatusText.textContent = '准备识别截图…';
    els.ocrStatusPct.textContent = '5%';
    els.ocrProgressBar.style.width = '5%';

    try {
      const result = await TimecodeOCR.recognizeTimecodes(state.ocrImage, {
        crop: cropNaturalRect || null,
        forceInvert: els.forceInvert.checked,
        onProgress: (label, pct) => {
          els.ocrStatusText.textContent = label;
          els.ocrStatusPct.textContent = `${pct}%`;
          els.ocrProgressBar.style.width = `${pct}%`;
        }
      });

      renderOcrCandidates(result.timecodes, result.rawText);
      if (result.timecodes.length > 0) {
        applyDetectedTimecodes(result.timecodes, targetOverride);
      } else {
        showToast('未检测到 XX:XX:XX:XX，请尝试框选时间码区域');
      }
    } catch (err) {
      console.error(err);
      els.ocrResultsMeta.textContent = '识别出错';
      els.candidateList.innerHTML = '';
      const errBox = document.createElement('div');
      errBox.className = 'no-candidates';
      errBox.textContent = `OCR 识别失败：${err && err.message ? err.message : '请检查网络后重试'}`;
      els.candidateList.appendChild(errBox);
      showToast('截图识别失败，请查看提示');
    } finally {
      state.ocrBusy = false;
      setTimeout(() => {
        if (!state.ocrBusy) els.ocrProgress.classList.add('hidden');
      }, 600);
    }
  }

  function loadImageFile(file, targetOverride) {
    if (!file || !file.type.startsWith('image/')) {
      showToast('请提供有效的图片文件（PNG / JPG / WebP 等）');
      return;
    }

    // Switch to OCR tab so user can see preview & candidates
    setMode('ocr');
    if (targetOverride && targetOverride !== 'auto') {
      setOcrTarget(targetOverride);
    }

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        state.ocrImage = img;
        drawPreviewImage(img);
        resetCropOverlay();
        els.ocrWorkspace.classList.remove('hidden');
        runOcr(null, targetOverride);
      };
      img.onerror = () => showToast('图片解析失败，请重新截图');
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  function initCropInteraction() {
    const canvas = els.previewCanvas;

    function getRelativePos(clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      const stageRect = els.canvasStage.getBoundingClientRect();
      const x = Math.max(0, Math.min(rect.width, clientX - rect.left));
      const y = Math.max(0, Math.min(rect.height, clientY - rect.top));
      return {
        x,
        y,
        offsetLeft: rect.left - stageRect.left,
        offsetTop: rect.top - stageRect.top,
        displayW: rect.width,
        displayH: rect.height
      };
    }

    canvas.addEventListener('pointerdown', (e) => {
      if (!state.ocrImage || state.ocrBusy) return;
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      const pos = getRelativePos(e.clientX, e.clientY);
      cropState.dragging = true;
      cropState.startX = pos.x;
      cropState.startY = pos.y;
      els.cropBox.classList.remove('hidden');
      els.cropBox.style.left = `${pos.offsetLeft + pos.x}px`;
      els.cropBox.style.top = `${pos.offsetTop + pos.y}px`;
      els.cropBox.style.width = '0px';
      els.cropBox.style.height = '0px';
    });

    canvas.addEventListener('pointermove', (e) => {
      if (!cropState.dragging) return;
      const pos = getRelativePos(e.clientX, e.clientY);
      const left = Math.min(cropState.startX, pos.x);
      const top = Math.min(cropState.startY, pos.y);
      const width = Math.abs(pos.x - cropState.startX);
      const height = Math.abs(pos.y - cropState.startY);

      els.cropBox.style.left = `${pos.offsetLeft + left}px`;
      els.cropBox.style.top = `${pos.offsetTop + top}px`;
      els.cropBox.style.width = `${width}px`;
      els.cropBox.style.height = `${height}px`;
      cropState.rect = { left, top, width, height, displayW: pos.displayW, displayH: pos.displayH };
    });

    canvas.addEventListener('pointerup', (e) => {
      if (!cropState.dragging) return;
      cropState.dragging = false;
      try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}

      const r = cropState.rect;
      if (!r || r.width < 12 || r.height < 10) {
        resetCropOverlay();
        return;
      }

      // Convert CSS box coordinates to natural image coordinates
      const scaleX = state.ocrImage.naturalWidth / r.displayW;
      const scaleY = state.ocrImage.naturalHeight / r.displayH;
      const naturalCrop = {
        x: Math.round(r.left * scaleX),
        y: Math.round(r.top * scaleY),
        w: Math.round(r.width * scaleX),
        h: Math.round(r.height * scaleY)
      };

      runOcr(naturalCrop);
    });
  }

  /* =====================
     Event Bindings
     ===================== */
  function bindEvents() {
    // Theme toggle
    els.themeToggle.addEventListener('click', () => {
      const next = els.html.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      els.html.setAttribute('data-theme', next);
      storageSet(STORAGE_KEYS.theme, next);
    });

    // Unit selector
    els.unitSelector.addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      setSubRate(Number(btn.dataset.rate), true);
    });

    els.customFpsInput.addEventListener('change', () => {
      const val = parseFloat(els.customFpsInput.value);
      if (Number.isFinite(val) && val >= 1 && val <= 1000) {
        setSubRate(val, true);
      }
    });

    // Precision toggle
    els.precBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        setCaDecimals(Number(btn.dataset.decimals), true);
      });
    });

    // Mode tabs
    els.modeTabs.forEach((tab) => {
      tab.addEventListener('click', () => setMode(tab.dataset.mode));
    });

    // Timecode inputs
    els.startInput.addEventListener('input', (e) => handleTimecodeInput(els.startInput, e));
    els.endInput.addEventListener('input', (e) => handleTimecodeInput(els.endInput, e));

    els.startInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        els.endInput.focus();
        els.endInput.select();
      }
    });

    els.endInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (state.currentResult) {
          copyText(state.currentResult.caNotation, 'CA 停顿');
          saveCurrentToLog();
        }
      }
    });

    // Nudge buttons
    document.querySelectorAll('.nudge-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const slot = btn.dataset.slot;
        const delta = Number(btn.dataset.delta);
        const input = slot === 'start' ? els.startInput : els.endInput;
        input.value = TimecodeUtil.nudgeTimecode(input.value, delta, state.subRate);
        recalculate();
      });
    });

    // Quick slot actions
    els.btnSwap.addEventListener('click', swapSlots);
    els.btnChain.addEventListener('click', chainEndToStart);
    els.btnClear.addEventListener('click', clearSlots);

    // Copy & Save result actions
    els.btnCopyCa.addEventListener('click', () => {
      if (state.currentResult) {
        copyText(state.currentResult.caNotation, 'CA 停顿');
      }
    });

    els.btnCopyMicro.addEventListener('click', () => {
      copyText('(.)', 'CA 微停顿');
    });

    els.btnSaveLog.addEventListener('click', saveCurrentToLog);

    els.pauseNoteInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (state.currentResult) saveCurrentToLog();
        else showToast('请先输入有效的开始和结束时间');
      }
    });

    // Metric click-to-copy
    document.querySelectorAll('.metric-item[data-copy-target]').forEach((card) => {
      card.addEventListener('click', () => {
        const targetEl = $(card.dataset.copyTarget);
        if (!targetEl || targetEl.textContent === '—') return;
        copyText(targetEl.textContent);
      });
    });

    // OCR target selector
    els.targetPills.forEach((pill) => {
      pill.addEventListener('click', () => setOcrTarget(pill.dataset.target));
    });

    // OCR dropzone
    els.ocrDropzone.addEventListener('click', () => els.ocrFileInput.click());
    els.ocrDropzone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        els.ocrFileInput.click();
      }
    });
    els.ocrFileInput.addEventListener('change', () => {
      const file = els.ocrFileInput.files && els.ocrFileInput.files[0];
      if (file) loadImageFile(file);
      els.ocrFileInput.value = '';
    });

    ['dragenter', 'dragover'].forEach((evt) => {
      els.ocrDropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        els.ocrDropzone.classList.add('drag-over');
      });
    });
    ['dragleave', 'drop'].forEach((evt) => {
      els.ocrDropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        els.ocrDropzone.classList.remove('drag-over');
      });
    });
    els.ocrDropzone.addEventListener('drop', (e) => {
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) loadImageFile(file);
    });

    // Per-slot mini screenshot upload & drag-drop directly onto Start/End boxes
    document.querySelectorAll('.slot-upload-mini').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.pendingSlotUpload = btn.dataset.uploadSlot;
        els.slotFileInput.click();
      });
    });

    els.slotFileInput.addEventListener('change', () => {
      const file = els.slotFileInput.files && els.slotFileInput.files[0];
      if (file) loadImageFile(file, state.pendingSlotUpload);
      els.slotFileInput.value = '';
    });

    [els.startBox, els.endBox].forEach((box) => {
      const slot = box.dataset.slot;
      box.addEventListener('dragover', (e) => {
        if (e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')) {
          e.preventDefault();
          box.classList.add('drag-over');
        }
      });
      box.addEventListener('dragleave', () => box.classList.remove('drag-over'));
      box.addEventListener('drop', (e) => {
        const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (file && file.type.startsWith('image/')) {
          e.preventDefault();
          box.classList.remove('drag-over');
          loadImageFile(file, slot);
        }
      });
    });

    // Global Ctrl+V screenshot paste support
    window.addEventListener('paste', (e) => {
      const items = e.clipboardData && e.clipboardData.items;
      if (!items) return;

      let imageFile = null;
      for (let i = 0; i < items.length; i++) {
        if (items[i].type && items[i].type.startsWith('image/')) {
          imageFile = items[i].getAsFile();
          break;
        }
      }
      if (!imageFile) return;

      e.preventDefault();
      // If user focused directly inside Start or End input when pasting an image, fill that slot directly
      let targetOverride = null;
      if (document.activeElement === els.startInput) targetOverride = 'start';
      else if (document.activeElement === els.endInput) targetOverride = 'end';
      loadImageFile(imageFile, targetOverride);
    });

    // OCR toolbar actions
    els.forceInvert.addEventListener('change', () => {
      if (state.ocrImage) {
        resetCropOverlay();
        runOcr(null);
      }
    });

    els.btnOcrResetCrop.addEventListener('click', () => {
      if (state.ocrImage) {
        resetCropOverlay();
        runOcr(null);
      }
    });

    els.btnOcrClearImg.addEventListener('click', () => {
      state.ocrImage = null;
      resetCropOverlay();
      els.ocrWorkspace.classList.add('hidden');
      els.candidateList.innerHTML = '';
      els.ocrRawText.textContent = '';
    });

    // Log actions
    els.btnCopyAll.addEventListener('click', () => {
      if (state.logs.length === 0) {
        showToast('暂无可复制的停顿记录');
        return;
      }
      const ordered = [...state.logs].reverse();
      const text = ordered
        .map((item) => {
          const base = `${item.start} - ${item.end}\t${item.ca}`;
          return item.note ? `${base}\t${item.note}` : base;
        })
        .join('\n');
      copyText(text, `全部 ${ordered.length} 条记录`);
    });

    els.btnExportCsv.addEventListener('click', exportLogsCsv);

    els.btnClearLog.addEventListener('click', () => {
      if (state.logs.length === 0) return;
      state.logs = [];
      persistLogs();
      renderLogs();
      showToast('已清空停顿记录');
    });
  }

  // Initialize
  initPreferences();
  bindEvents();
  initCropInteraction();
  recalculate();
})();
