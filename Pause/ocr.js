/**
 * ocr.js
 * Local browser OCR engine powered by Tesseract.js with adaptive image preprocessing
 * tailored for XX:XX:XX:XX timecodes in light/dark video & audio editor screenshots.
 */
(function (global) {
  'use strict';

  const TESSERACT_CDNS = [
    'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js',
    'https://unpkg.com/tesseract.js@5/dist/tesseract.min.js'
  ];

  let tesseractLoadPromise = null;
  let workerPromise = null;

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error(`Failed to load ${src}`));
      document.head.appendChild(s);
    });
  }

  async function ensureTesseractLoaded() {
    if (global.Tesseract) return global.Tesseract;
    if (!tesseractLoadPromise) {
      tesseractLoadPromise = (async () => {
        let lastErr;
        for (const url of TESSERACT_CDNS) {
          try {
            await loadScript(url);
            if (global.Tesseract) return global.Tesseract;
          } catch (err) {
            lastErr = err;
          }
        }
        tesseractLoadPromise = null;
        throw lastErr || new Error('无法加载 Tesseract.js OCR 引擎，请检查网络连接。');
      })();
    }
    return tesseractLoadPromise;
  }

  async function getWorker(onProgress) {
    const Tesseract = await ensureTesseractLoaded();
    if (!workerPromise) {
      workerPromise = (async () => {
        const isFileProtocol = global.location && global.location.protocol === 'file:';
        const baseOpts = {
          workerBlobURL: true,
          logger: (m) => {
            if (onProgress && m && typeof m.progress === 'number') {
              onProgress(m.status || 'working', m.progress);
            }
          }
        };
        if (isFileProtocol) {
          // Avoid IndexedDB SecurityError on opaque file:// origins
          baseOpts.cacheMethod = 'none';
        }
        try {
          return await Tesseract.createWorker('eng', 1, baseOpts);
        } catch (err) {
          if (baseOpts.cacheMethod !== 'none') {
            return await Tesseract.createWorker('eng', 1, Object.assign({}, baseOpts, { cacheMethod: 'none' }));
          }
          workerPromise = null;
          throw err;
        }
      })();
    }
    return workerPromise;
  }

  /**
   * Computes Otsu threshold for a grayscale array (0..255).
   */
  function computeOtsuThreshold(gray) {
    const hist = new Uint32Array(256);
    for (let i = 0; i < gray.length; i++) hist[gray[i]]++;

    const total = gray.length;
    let sum = 0;
    for (let i = 0; i < 256; i++) sum += i * hist[i];

    let sumB = 0;
    let wB = 0;
    let maxVar = 0;
    let threshold = 128;

    for (let t = 0; t < 256; t++) {
      wB += hist[t];
      if (wB === 0) continue;
      const wF = total - wB;
      if (wF === 0) break;

      sumB += t * hist[t];
      const mB = sumB / wB;
      const mF = (sum - sumB) / wF;
      const diff = mB - mF;
      const betweenVar = wB * wF * diff * diff;
      if (betweenVar > maxVar) {
        maxVar = betweenVar;
        threshold = t;
      }
    }
    return threshold;
  }

  /**
   * Creates a preprocessed canvas optimized for OCR:
   * - Crops optional region (in natural image coordinates)
   * - Upscales small text (up to 3x, capped at 2400px)
   * - Converts to grayscale, auto-inverts dark UI screenshots (or honors forceInvert)
   * - Stretches contrast or applies Otsu binarization
   * - Adds clean white padding around edges (crucial for Tesseract line segmentation)
   */
  function preprocessCanvas(sourceImageOrCanvas, options) {
    const opts = Object.assign(
      {
        crop: null, // { x, y, w, h } in source natural pixels
        forceInvert: false,
        binarize: false,
        invertOverride: null // true | false | null(auto)
      },
      options
    );

    const srcW = sourceImageOrCanvas.naturalWidth || sourceImageOrCanvas.width;
    const srcH = sourceImageOrCanvas.naturalHeight || sourceImageOrCanvas.height;

    const sx = opts.crop ? Math.max(0, Math.floor(opts.crop.x)) : 0;
    const sy = opts.crop ? Math.max(0, Math.floor(opts.crop.y)) : 0;
    const sw = opts.crop ? Math.min(srcW - sx, Math.max(1, Math.floor(opts.crop.w))) : srcW;
    const sh = opts.crop ? Math.min(srcH - sy, Math.max(1, Math.floor(opts.crop.h))) : srcH;

    // Upscale factor: small crops/screenshots benefit enormously from 2x-3x scaling
    let scale = 1;
    const maxDim = Math.max(sw, sh);
    if (maxDim < 400) scale = 3;
    else if (maxDim < 900) scale = 2.2;
    else if (maxDim < 1400) scale = 1.6;
    if (maxDim * scale > 2400) {
      scale = 2400 / maxDim;
    }

    const pad = 28;
    const outW = Math.round(sw * scale);
    const outH = Math.round(sh * scale);

    const canvas = document.createElement('canvas');
    canvas.width = outW + pad * 2;
    canvas.height = outH + pad * 2;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    // Draw scaled region first
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(sourceImageOrCanvas, sx, sy, sw, sh, pad, pad, outW, outH);

    // Read only the inner image region for stats & contrast enhancement
    const imgData = ctx.getImageData(pad, pad, outW, outH);
    const data = imgData.data;
    const pixelCount = outW * outH;
    const gray = new Uint8Array(pixelCount);

    let lumSum = 0;
    let minL = 255;
    let maxL = 0;

    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      // Weighted perceptual luminance (works well even for blue/cyan Premiere timecode text!)
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      // Boost max channel slightly so colored UI digits (e.g., Premiere cyan/blue on dark gray) have crisp separation
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      const maxCh = Math.max(r, g, b);
      const val = Math.round(0.65 * luma + 0.35 * maxCh);
      gray[p] = val;
      lumSum += val;
      if (val < minL) minL = val;
      if (val > maxL) maxL = val;
    }

    const meanLum = lumSum / Math.max(1, pixelCount);
    const shouldInvert =
      opts.invertOverride !== null
        ? opts.invertOverride
        : opts.forceInvert || meanLum < 128;

    const range = Math.max(1, maxL - minL);

    // Apply inversion + contrast normalization
    for (let p = 0; p < pixelCount; p++) {
      let v = ((gray[p] - minL) * 255) / range;
      if (shouldInvert) v = 255 - v;
      gray[p] = v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
    }

    if (opts.binarize) {
      const thresh = computeOtsuThreshold(gray);
      for (let p = 0; p < pixelCount; p++) {
        gray[p] = gray[p] > thresh ? 255 : 0;
      }
    } else {
      // Mild S-curve contrast boost so anti-aliased digits stay readable and crisp
      for (let p = 0; p < pixelCount; p++) {
        const norm = gray[p] / 255;
        const boosted = norm < 0.5
          ? 2 * norm * norm
          : 1 - Math.pow(-2 * norm + 2, 2) / 2;
        gray[p] = Math.round(boosted * 255);
      }
    }

    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      const v = gray[p];
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = 255;
    }

    ctx.putImageData(imgData, pad, pad);
    return { canvas, wasInverted: shouldInvert, meanLum };
  }

  /**
   * Maps common OCR character confusions inside numeric timecode tokens back to digits.
   */
  function repairDigits(token) {
    const map = {
      O: '0', o: '0', D: '0', Q: '0',
      I: '1', l: '1', '|': '1', '!': '1', i: '1',
      Z: '2', z: '2',
      S: '5', s: '5',
      b: '6',
      T: '7',
      B: '8',
      g: '9', q: '9'
    };
    return token.replace(/./g, (ch) => (map[ch] !== undefined ? map[ch] : ch));
  }

  /**
   * Extracts all valid XX:XX:XX:XX timecodes from raw OCR output.
   * Handles `:`, `;`, `.`, `,`, `'`, and occasional spaces between pairs.
   */
  function extractTimecodes(rawText) {
    if (!rawText) return [];
    const results = [];
    const seen = new Set();

    // Primary pattern: 4 pairs of digit-like chars separated by punctuation (or optional spaces)
    const D = '[0-9OoDQIl|!iZzSsBTgq]';
    const SEP = '\\s*[:;.,\'·\\-\\s]\\s*';
    // Require at least 2 punctuation separators overall so random spaced numbers don't match
    const regex = new RegExp(
      `(?<![0-9A-Za-z])(${D}{2})(${SEP})(${D}{2})(${SEP})(${D}{2})(${SEP})(${D}{2})(?![0-9A-Za-z])`,
      'g'
    );

    let m;
    while ((m = regex.exec(rawText)) !== null) {
      const seps = [m[2], m[4], m[6]];
      const punctCount = seps.filter((s) => /[:;.,'·\-]/.test(s)).length;
      if (punctCount < 2) continue;

      const p1 = repairDigits(m[1]);
      const p2 = repairDigits(m[3]);
      const p3 = repairDigits(m[5]);
      const p4 = repairDigits(m[7]);

      if (!/^\d{2}$/.test(p1) || !/^\d{2}$/.test(p2) || !/^\d{2}$/.test(p3) || !/^\d{2}$/.test(p4)) {
        continue;
      }

      const mm = parseInt(p2, 10);
      const ss = parseInt(p3, 10);
      if (mm > 59 || ss > 59) continue;

      const normalized = `${p1}:${p2}:${p3}:${p4}`;
      if (!seen.has(normalized)) {
        seen.add(normalized);
        results.push(normalized);
      }
    }

    // Fallback pattern: sometimes Tesseract merges a colon into nothing on one pair, e.g., 00:01:2345 or 0001:23:45
    if (results.length === 0) {
      const compactRegex = /(?<!\d)(\d{2})[:;.,](\d{2})[:;.,](\d{4})(?!\d)|(?<!\d)(\d{4})[:;.,](\d{2})[:;.,](\d{2})(?!\d)/g;
      while ((m = compactRegex.exec(rawText)) !== null) {
        let p1, p2, p3, p4;
        if (m[1]) {
          p1 = m[1];
          p2 = m[2];
          p3 = m[3].slice(0, 2);
          p4 = m[3].slice(2, 4);
        } else {
          p1 = m[4].slice(0, 2);
          p2 = m[4].slice(2, 4);
          p3 = m[5];
          p4 = m[6];
        }
        if (parseInt(p2, 10) <= 59 && parseInt(p3, 10) <= 59) {
          const normalized = `${p1}:${p2}:${p3}:${p4}`;
          if (!seen.has(normalized)) {
            seen.add(normalized);
            results.push(normalized);
          }
        }
      }
    }

    return results;
  }

  /**
   * Runs multi-pass OCR on an image or cropped region to maximize timecode hit rate.
   */
  async function recognizeTimecodes(sourceImage, options) {
    const opts = Object.assign(
      {
        crop: null,
        forceInvert: false,
        onProgress: null
      },
      options
    );

    const report = (label, pct) => {
      if (typeof opts.onProgress === 'function') {
        opts.onProgress(label, Math.min(100, Math.max(0, Math.round(pct))));
      }
    };

    report('正在加载本地 OCR 引擎…', 8);
    const worker = await getWorker((status, p) => {
      if (status === 'loading tesseract core' || status === 'initializing tesseract') {
        report('正在初始化 OCR 内核…', 10 + p * 25);
      } else if (status === 'loading language traineddata') {
        report('首次运行：正在下载英文数字识别模型…', 35 + p * 35);
      } else if (status === 'recognizing text') {
        report('正在识别截图中的时间码…', 70 + p * 25);
      }
    });

    // If user cropped a tight region, restrict character set & use single-block PSM for higher precision
    const isCropped = Boolean(opts.crop);
    await worker.setParameters({
      tessedit_pageseg_mode: isCropped ? '6' : '3',
      tessedit_char_whitelist: isCropped ? '0123456789:;., -' : ''
    });

    // Pass 1: Smart grayscale + contrast + auto dark-mode invert
    report('正在增强截图清晰度并识别…', 72);
    const pass1 = preprocessCanvas(sourceImage, {
      crop: opts.crop,
      forceInvert: opts.forceInvert,
      binarize: false
    });
    const res1 = await worker.recognize(pass1.canvas);
    let rawText = (res1 && res1.data && res1.data.text) ? res1.data.text.trim() : '';
    let timecodes = extractTimecodes(rawText);

    // Pass 2: If nothing found, try Otsu binarization with opposite polarity (helps when a bright window has a dark timecode widget, or vice versa)
    if (timecodes.length === 0) {
      report('首次未检测到标准时码，正在尝试高对比度二值化重识…', 84);
      const pass2 = preprocessCanvas(sourceImage, {
        crop: opts.crop,
        binarize: true,
        invertOverride: !pass1.wasInverted
      });
      await worker.setParameters({
        tessedit_pageseg_mode: isCropped ? '6' : '11',
        tessedit_char_whitelist: ''
      });
      const res2 = await worker.recognize(pass2.canvas);
      const text2 = (res2 && res2.data && res2.data.text) ? res2.data.text.trim() : '';
      const tc2 = extractTimecodes(text2);
      if (tc2.length > 0) {
        timecodes = tc2;
        rawText = text2;
      } else if (text2 && !rawText) {
        rawText = text2;
      }
    }

    // Pass 3: If still nothing found, try binarization with same polarity as pass 1
    if (timecodes.length === 0) {
      report('正在进行深度增强扫描…', 93);
      const pass3 = preprocessCanvas(sourceImage, {
        crop: opts.crop,
        binarize: true,
        invertOverride: pass1.wasInverted
      });
      const res3 = await worker.recognize(pass3.canvas);
      const text3 = (res3 && res3.data && res3.data.text) ? res3.data.text.trim() : '';
      const tc3 = extractTimecodes(text3);
      if (tc3.length > 0) {
        timecodes = tc3;
        rawText = text3;
      }
    }

    report('识别完成', 100);
    return {
      timecodes,
      rawText,
      wasInverted: pass1.wasInverted
    };
  }

  global.TimecodeOCR = {
    recognizeTimecodes,
    extractTimecodes,
    preprocessCanvas
  };
})(window);
