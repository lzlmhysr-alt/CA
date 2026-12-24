// Utility helpers, Markdown + KaTeX + ==highlight== renderer, analytics & badges

export const STATUS_META = {
  to_read:   { label: '想读',   en: 'To Read',   color: '#64748b', bg: 'rgba(100,116,139,0.12)', icon: 'bookmark' },
  reading:   { label: '阅读中', en: 'Reading',   color: '#2563eb', bg: 'rgba(37,99,235,0.12)',   icon: 'book-open' },
  skimmed:   { label: '已泛读', en: 'Skimmed',   color: '#0891b2', bg: 'rgba(8,145,178,0.12)',   icon: 'eye' },
  completed: { label: '已精读', en: 'Completed', color: '#16a34a', bg: 'rgba(22,163,74,0.12)',   icon: 'check-circle-2' },
  reread:    { label: '需重读', en: 'Re-read',   color: '#d97706', bg: 'rgba(217,119,6,0.12)',   icon: 'rotate-cw' },
  dropped:   { label: '已弃坑', en: 'Dropped',   color: '#dc2626', bg: 'rgba(220,38,38,0.10)',   icon: 'archive-x' },
};

export const STATUS_ORDER = ['to_read', 'reading', 'skimmed', 'completed', 'reread', 'dropped'];

export const DIFFICULTY_META = {
  easy:   { label: '入门', color: '#16a34a' },
  medium: { label: '进阶', color: '#d97706' },
  hard:   { label: '硬核', color: '#dc2626' },
};

export const HIGHLIGHT_COLORS = {
  yellow: { label: '核心结论', hex: '#fde047', rgba: 'rgba(253, 224, 71, 0.44)', border: '#eab308' },
  green:  { label: '方法创新', hex: '#86efac', rgba: 'rgba(134, 239, 172, 0.42)', border: '#22c55e' },
  blue:   { label: '实验数据', hex: '#93c5fd', rgba: 'rgba(147, 197, 253, 0.44)', border: '#3b82f6' },
  pink:   { label: '疑问局限', hex: '#fda4af', rgba: 'rgba(253, 164, 175, 0.44)', border: '#f43f5e' },
  purple: { label: '灵感启发', hex: '#d8b4fe', rgba: 'rgba(216, 180, 254, 0.44)', border: '#a855f7' },
};

export const RELATION_TYPES = {
  improves:    { label: '改进了',   color: '#16a34a' },
  cites:       { label: '引用了',   color: '#2563eb' },
  extends:     { label: '扩展了',   color: '#9333ea' },
  compares:    { label: '对比了',   color: '#d97706' },
  related:     { label: '同期相关', color: '#64748b' },
};

export const TAG_PALETTE = [
  '#2563eb', '#7c3aed', '#0891b2', '#059669', '#d97706',
  '#dc2626', '#db2777', '#4f46e5', '#0d9488', '#ea580c',
];

export function uid(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function todayStr(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function daysAgoStr(days) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return todayStr(d);
}

export function formatMinutes(mins = 0) {
  const m = Math.round(mins);
  if (m < 60) return `${m} 分钟`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem > 0 ? `${h}h ${rem}m` : `${h} 小时`;
}

export function formatRelativeTime(iso) {
  if (!iso) return '—';
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return '刚刚';
  if (mins < 60) return `${mins} 分钟前`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} 小时前`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days} 天前`;
  return iso.slice(0, 10);
}

export function formatVenueYear(venue = '', year = '') {
  const v = String(venue || '').trim();
  const y = String(year || '').trim();
  if (!v) return y;
  if (!y) return v;
  return v.includes(y) ? v : `${v} ${y}`;
}

export function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function hashColor(str = '') {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return TAG_PALETTE[h % TAG_PALETTE.length];
}

/**
 * Render Markdown with KaTeX math ($...$, $$...$$), semantic ==highlights==,
 * and cached local images (paper-img://<id>).
 */
export function renderMarkdown(md = '', imageUrlMap = {}) {
  if (!md || !md.trim()) {
    return '<div class="md-empty">暂无笔记。点击上方「插入学术模板」或直接开始记录，支持 Markdown、LaTeX 公式（<code>$E=mc^2$</code>）、<code>==荧光高亮==</code> 和直接粘贴截图。</div>';
  }

  const mathBlocks = [];
  let text = md;

  // 1. Protect fenced code blocks so math/highlight inside code isn't touched
  const codeBlocks = [];
  text = text.replace(/```[\s\S]*?```/g, (m) => {
    const idx = codeBlocks.length;
    codeBlocks.push(m);
    return `@@CODEBLOCK_${idx}@@`;
  });
  text = text.replace(/`[^`\n]+`/g, (m) => {
    const idx = codeBlocks.length;
    codeBlocks.push(m);
    return `@@CODEBLOCK_${idx}@@`;
  });

  // 2. Display math $$...$$
  text = text.replace(/\$\$([\s\S]+?)\$\$/g, (_, expr) => {
    const idx = mathBlocks.length;
    let html;
    try {
      html = window.katex
        ? window.katex.renderToString(expr.trim(), { displayMode: true, throwOnError: false })
        : `<pre class="math-fallback">${escapeHtml(expr)}</pre>`;
    } catch {
      html = `<pre class="math-fallback">${escapeHtml(expr)}</pre>`;
    }
    mathBlocks.push(`<div class="katex-block">${html}</div>`);
    return `@@MATH_${idx}@@`;
  });

  // 3. Inline math $...$
  text = text.replace(/(?<!\\)\$([^\n$]+?)\$/g, (_, expr) => {
    const idx = mathBlocks.length;
    let html;
    try {
      html = window.katex
        ? window.katex.renderToString(expr.trim(), { displayMode: false, throwOnError: false })
        : `<code>${escapeHtml(expr)}</code>`;
    } catch {
      html = `<code>${escapeHtml(expr)}</code>`;
    }
    mathBlocks.push(html);
    return `@@MATH_${idx}@@`;
  });

  // 4. Highlighter syntax: ==[green]text== or ==text==
  text = text.replace(/==(?:\[(yellow|green|blue|pink|purple)\])?([^\n=]+?)==/g, (_, color, content) => {
    const c = color || 'yellow';
    return `<mark class="md-hl md-hl-${c}">${content}</mark>`;
  });

  // 5. Restore code blocks before marked parsing
  text = text.replace(/@@CODEBLOCK_(\d+)@@/g, (_, i) => codeBlocks[Number(i)]);

  // 6. Parse markdown
  let html = window.marked
    ? window.marked.parse(text, { gfm: true, breaks: true })
    : escapeHtml(text).replace(/\n/g, '<br>');

  // 7. Restore math blocks
  html = html.replace(/@@MATH_(\d+)@@/g, (_, i) => mathBlocks[Number(i)]);

  // 8. Replace paper-img://id URLs with blob URLs
  html = html.replace(/src="paper-img:\/\/([^"]+)"/g, (_, imgId) => {
    const resolved = imageUrlMap[imgId];
    return resolved
      ? `src="${resolved}" class="md-pasted-img"`
      : `src="" alt="图片加载中..." data-paper-img="${escapeHtml(imgId)}" class="md-pasted-img loading"`;
  });

  return html;
}

export const ACADEMIC_NOTE_TEMPLATE = `## 🎯 研究背景与痛点
- **核心问题**：这篇论文试图解决什么关键瓶颈？
- **现有方法不足**：==之前的方法在哪些场景下失效或开销过大？==

## 💡 核心方法与创新点
1. **创新点 1**：...
2. **创新点 2**：...

核心公式示例：
$$
\\text{Attention}(Q, K, V) = \\text{softmax}\\left(\\frac{QK^T}{\\sqrt{d_k}}\\right)V
$$

## 📊 实验结果与关键指标
| 数据集 / 基准 | Baseline | 本文方法 | 提升幅度 |
| :--- | :---: | :---: | :---: |
| Benchmark A | — | — | — |

## 🔍 局限性与个人启发
- ==[pink]局限性==：...
- ==[purple]对我自己工作的启发==：...
`;

/**
 * Calculate streaks, badges, and dashboard analytics from state
 */
export function computeAnalytics(state) {
  const papers = state.papers || [];
  const logs = state.readingLogs || [];
  const highlights = state.highlights || [];
  const relations = state.relations || [];

  const readPapers = papers.filter(p => ['completed', 'skimmed', 'reread'].includes(p.status));
  const completedPapers = papers.filter(p => p.status === 'completed' || p.status === 'reread');
  const skimmedPapers = papers.filter(p => p.status === 'skimmed');
  const readingPapers = papers.filter(p => p.status === 'reading');

  const totalPages = papers.reduce((acc, p) => {
    if (['completed', 'reread'].includes(p.status)) return acc + (Number(p.totalPages) || 0);
    return acc + (Number(p.currentPage) || 0);
  }, 0);

  const totalMinutes = logs.reduce((acc, l) => acc + (Number(l.minutes) || 0), 0);

  // Daily map for heatmap & streaks
  const dayMap = {};
  for (const l of logs) {
    if (!l.date) continue;
    if (!dayMap[l.date]) dayMap[l.date] = { date: l.date, minutes: 0, papers: new Set(), actions: 0 };
    dayMap[l.date].minutes += Number(l.minutes) || 0;
    if (l.paperId) dayMap[l.date].papers.add(l.paperId);
    dayMap[l.date].actions += 1;
  }
  for (const p of readPapers) {
    const d = p.completedAt || p.updatedAt?.slice(0, 10);
    if (!d) continue;
    if (!dayMap[d]) dayMap[d] = { date: d, minutes: 0, papers: new Set(), actions: 0 };
    dayMap[d].papers.add(p.id);
    dayMap[d].actions += 1;
  }

  // Compute streaks
  const activeDays = Object.keys(dayMap).sort();
  let longestStreak = 0;
  let running = 0;
  let prevTime = null;
  for (const d of activeDays) {
    const t = new Date(d + 'T00:00:00').getTime();
    if (prevTime !== null && Math.round((t - prevTime) / 86400000) === 1) {
      running += 1;
    } else {
      running = 1;
    }
    if (running > longestStreak) longestStreak = running;
    prevTime = t;
  }

  let currentStreak = 0;
  let cursor = new Date();
  let key = todayStr(cursor);
  if (!dayMap[key]) {
    cursor.setDate(cursor.getDate() - 1);
    key = todayStr(cursor);
  }
  while (dayMap[key]) {
    currentStreak += 1;
    cursor.setDate(cursor.getDate() - 1);
    key = todayStr(cursor);
  }

  // Period counts for goals
  const now = new Date();
  const thisYear = String(now.getFullYear());
  const thisMonth = `${thisYear}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const weekStart = new Date(now);
  const dow = (now.getDay() + 6) % 7; // Monday = 0
  weekStart.setDate(now.getDate() - dow);
  const weekStartStr = todayStr(weekStart);

  const countInPeriod = (predicate) =>
    readPapers.filter(p => {
      const d = p.completedAt || p.addedAt?.slice(0, 10) || '';
      return predicate(d);
    }).length;

  const yearCount = countInPeriod(d => d.startsWith(thisYear));
  const monthCount = countInPeriod(d => d.startsWith(thisMonth));
  const weekCount = countInPeriod(d => d >= weekStartStr);

  // Monthly trend (last 12 months)
  const monthlyTrend = [];
  for (let i = 11; i >= 0; i--) {
    const dt = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const ym = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
    const label = `${dt.getMonth() + 1}月`;
    const comp = completedPapers.filter(p => (p.completedAt || '').startsWith(ym)).length;
    const skim = skimmedPapers.filter(p => (p.completedAt || '').startsWith(ym)).length;
    const mins = logs.filter(l => (l.date || '').startsWith(ym)).reduce((a, b) => a + (b.minutes || 0), 0);
    monthlyTrend.push({ ym, label, completed: comp, skimmed: skim, total: comp + skim, minutes: mins });
  }

  // Venue distribution
  const venueCounts = {};
  for (const p of papers) {
    const v = (p.venue || '未标注').trim().replace(/\s+\d{4}$/, '');
    venueCounts[v] = (venueCounts[v] || 0) + 1;
  }
  const topVenues = Object.entries(venueCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([name, count]) => ({ name, count }));

  // Tag distribution
  const tagCounts = {};
  for (const p of papers) {
    for (const t of (p.tags || [])) {
      tagCounts[t] = (tagCounts[t] || 0) + 1;
    }
  }
  const topTags = Object.entries(tagCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([name, count]) => ({ name, count }));

  // Publication year distribution
  const pubYearCounts = {};
  for (const p of papers) {
    if (!p.year) continue;
    pubYearCounts[p.year] = (pubYearCounts[p.year] || 0) + 1;
  }
  const pubYears = Object.entries(pubYearCounts)
    .sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(([year, count]) => ({ year, count }));

  // Achievements / Badges (12 badges)
  const uniqueVenues = new Set(readPapers.map(p => (p.venue || '').replace(/\s+\d{4}$/, '').trim()).filter(Boolean));
  const classicCount = readPapers.filter(p => p.year && Number(p.year) <= now.getFullYear() - 5).length;
  const deepNotesCount = papers.filter(p => (p.notes || '').trim().length >= 300).length;

  const badges = [
    { id: 'first',      icon: '🌱', title: '学术启程',   desc: '完成第 1 篇论文阅读',       current: readPapers.length, target: 1 },
    { id: 'ten',        icon: '📚', title: '十篇入门',   desc: '累计读完 10 篇论文',        current: readPapers.length, target: 10 },
    { id: 'fifty',      icon: '🎓', title: '半百学者',   desc: '累计读完 50 篇论文',        current: readPapers.length, target: 50 },
    { id: 'hundred',    icon: '🏆', title: '百篇斩',     desc: '累计读完 100 篇论文',       current: readPapers.length, target: 100 },
    { id: 'streak7',    icon: '🔥', title: '七日连击',   desc: '连续阅读打卡 7 天',         current: longestStreak,     target: 7 },
    { id: 'streak30',   icon: '⚡', title: '月度坚持',   desc: '连续阅读打卡 30 天',        current: longestStreak,     target: 30 },
    { id: 'venues5',    icon: '🏛️', title: '顶会收割机', desc: '读过 5 个不同会议/期刊论文', current: uniqueVenues.size, target: 5 },
    { id: 'classic',    icon: '🦕', title: '学术考古家', desc: '精读/泛读 3 篇五年前经典',  current: classicCount,      target: 3 },
    { id: 'highlights', icon: '🖍️', title: '荧光笔达人', desc: '累计添加 15 条荧光笔高亮',  current: highlights.length, target: 15 },
    { id: 'notes',      icon: '✍️', title: '笔记大师',   desc: '撰写 5 篇 300 字以上精读笔记', current: deepNotesCount,  target: 5 },
    { id: 'focus10h',   icon: '⏱️', title: '深度专注',   desc: '累计专注阅读 10 小时',      current: Math.floor(totalMinutes / 60), target: 10 },
    { id: 'graph5',     icon: '🕸️', title: '脉络梳理者', desc: '建立 5 条论文引用/演进关联', current: relations.length,  target: 5 },
  ].map(b => ({ ...b, unlocked: b.current >= b.target, pct: Math.min(100, Math.round((b.current / b.target) * 100)) }));

  return {
    totalPapers: papers.length,
    readCount: readPapers.length,
    completedCount: completedPapers.length,
    skimmedCount: skimmedPapers.length,
    readingCount: readingPapers.length,
    totalPages,
    totalMinutes,
    highlightCount: highlights.length,
    relationCount: relations.length,
    currentStreak,
    longestStreak,
    dayMap,
    yearCount,
    monthCount,
    weekCount,
    monthlyTrend,
    topVenues,
    topTags,
    pubYears,
    badges,
    unlockedBadges: badges.filter(b => b.unlocked).length,
  };
}
