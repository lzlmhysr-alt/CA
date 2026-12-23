/**
 * timecode.js
 * Pure utilities for XX:XX:XX:XX timecodes and Conversation Analysis (CA) pause durations.
 */
(function (global) {
  'use strict';

  function pad2(n) {
    return String(Math.floor(Math.abs(n))).padStart(2, '0');
  }

  /**
   * Auto-formats a raw user keystroke string into XX:XX:XX:XX as they type.
   * Accepts colons, semicolons, dots, spaces, or straight digits.
   */
  function formatTimecodeLive(raw) {
    if (!raw) return '';
    // Keep only digits
    const digits = String(raw).replace(/\D/g, '').slice(0, 8);
    if (!digits) return '';

    const parts = [];
    for (let i = 0; i < digits.length; i += 2) {
      parts.push(digits.slice(i, i + 2));
    }
    return parts.join(':');
  }

  /**
   * Parses a complete XX:XX:XX:XX timecode string.
   * Returns { valid, hh, mm, ss, ff, normalized, error, outOfRangeSubunit }
   */
  function parseTimecode(str, subRate) {
    const rate = Number(subRate) || 100;
    const trimmed = String(str || '').trim();
    if (!trimmed) {
      return { valid: false, empty: true, error: null };
    }

    const match = trimmed.match(/^(\d{2})[:;.,\s](\d{2})[:;.,\s](\d{2})[:;.,\s](\d{2})$/);
    if (!match) {
      const digitsOnly = trimmed.replace(/\D/g, '');
      if (digitsOnly.length < 8) {
        return {
          valid: false,
          incomplete: true,
          error: '请输入完整的 8 位时间码（XX:XX:XX:XX）'
        };
      }
      return {
        valid: false,
        error: '格式需为 XX:XX:XX:XX'
      };
    }

    const hh = parseInt(match[1], 10);
    const mm = parseInt(match[2], 10);
    const ss = parseInt(match[3], 10);
    const ff = parseInt(match[4], 10);
    const normalized = `${pad2(hh)}:${pad2(mm)}:${pad2(ss)}:${pad2(ff)}`;

    if (mm > 59) {
      return { valid: false, normalized, error: `分钟数 ${pad2(mm)} 不能超过 59` };
    }
    if (ss > 59) {
      return { valid: false, normalized, error: `秒数 ${pad2(ss)} 不能超过 59` };
    }

    const maxSub = Math.ceil(rate) - 1;
    if (ff > maxSub) {
      return {
        valid: false,
        normalized,
        outOfRangeSubunit: true,
        ff,
        rate,
        error: `末位 ${pad2(ff)} 超出当前单位上限（00–${pad2(maxSub)}）`
      };
    }

    const totalSeconds = hh * 3600 + mm * 60 + ss + ff / rate;
    return {
      valid: true,
      hh,
      mm,
      ss,
      ff,
      normalized,
      totalSeconds
    };
  }

  /**
   * Converts total seconds back to XX:XX:XX:XX at a given subRate (100 for cs, or fps).
   */
  function secondsToTimecode(seconds, subRate) {
    const rate = Number(subRate) || 100;
    const isNeg = seconds < 0;
    const absSec = Math.abs(seconds);

    // Round to nearest subunit tick to avoid floating-point drift like 0.299999999
    const totalTicks = Math.round(absSec * rate);
    const intRate = Math.round(rate);
    const ff = totalTicks % intRate;
    const totalWholeSec = Math.floor(totalTicks / intRate);
    const ss = totalWholeSec % 60;
    const totalMin = Math.floor(totalWholeSec / 60);
    const mm = totalMin % 60;
    const hh = Math.floor(totalMin / 60);

    const tc = `${pad2(hh)}:${pad2(mm)}:${pad2(ss)}:${pad2(ff)}`;
    return isNeg ? `-${tc}` : tc;
  }

  /**
   * Nudges a valid timecode by +/- delta ticks (1 centisecond or 1 frame).
   */
  function nudgeTimecode(str, deltaTicks, subRate) {
    const rate = Number(subRate) || 100;
    const parsed = parseTimecode(str, rate);
    if (!parsed.valid) {
      return secondsToTimecode(Math.max(0, deltaTicks / rate), rate);
    }
    const nextSec = Math.max(0, parsed.totalSeconds + deltaTicks / rate);
    return secondsToTimecode(nextSec, rate);
  }

  /**
   * Formats duration in seconds for Conversation Analysis (CA) transcription.
   */
  function calculateDuration(startStr, endStr, subRate, caDecimals) {
    const rate = Number(subRate) || 100;
    const decimals = caDecimals === 2 ? 2 : 1;

    const start = parseTimecode(startStr, rate);
    const end = parseTimecode(endStr, rate);

    if (!start.valid || !end.valid) {
      return { ready: false, start, end };
    }

    const diffSeconds = end.totalSeconds - start.totalSeconds;
    if (diffSeconds < -1e-9) {
      return {
        ready: true,
        negative: true,
        diffSeconds,
        start,
        end
      };
    }

    const safeDiff = Math.max(0, diffSeconds);
    const ms = Math.round(safeDiff * 1000);
    // Avoid IEEE-754 half-down artifacts (e.g. (1.45).toFixed(1) === "1.4")
    const factor = Math.pow(10, decimals);
    const caValue = (Math.round((safeDiff + 1e-9) * factor) / factor).toFixed(decimals);
    const caNotation = `(${caValue})`;
    // Micro-pause threshold: strictly under 0.1s (< 100ms), avoiding float drift on 0.10s
    const isMicroPause = ms > 0 && ms < 100;
    const diffTimecode = secondsToTimecode(safeDiff, rate);

    return {
      ready: true,
      negative: false,
      diffSeconds: safeDiff,
      ms,
      caNotation,
      isMicroPause,
      microNotation: '(.)',
      exactSecondsStr: `${safeDiff.toFixed(3).replace(/0$/, '')} s`,
      msStr: `${ms.toLocaleString('en-US')} ms`,
      diffTimecode,
      start,
      end
    };
  }

  global.TimecodeUtil = {
    pad2,
    formatTimecodeLive,
    parseTimecode,
    secondsToTimecode,
    nudgeTimecode,
    calculateDuration
  };
})(window);
