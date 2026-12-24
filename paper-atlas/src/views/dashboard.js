// 4.1 - 4.5 Analytics Dashboard: GitHub Heatmap, Goals, Charts, Streaks & 12 Badges, Share Card Trigger
import { store } from '../store.js';
import { computeAnalytics, escapeHtml, formatMinutes, hashColor, todayStr } from '../utils.js';

function buildHeatmapCells(dayMap) {
  // 52 weeks ending today (aligned to Sunday..Saturday rows)
  const end = new Date();
  const endDow = end.getDay();
  const totalDays = 52 * 7 + endDow + 1;
  const start = new Date(end);
  start.setDate(end.getDate() - totalDays + 1);

  const cells = [];
  const monthLabels = [];
  let lastMonth = -1;

  for (let i = 0; i < totalDays; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const key = todayStr(d);
    const info = dayMap[key];
    const mins = info?.minutes || 0;
    const pCount = info?.papers?.size || 0;
    const score = pCount * 30 + mins;
    let level = 0;
    if (score > 0) level = 1;
    if (score >= 35) level = 2;
    if (score >= 70) level = 3;
    if (score >= 110) level = 4;

    if (d.getDay() === 0 && d.getMonth() !== lastMonth) {
      monthLabels.push({ col: Math.floor(i / 7), label: `${d.getMonth() + 1}月` });
      lastMonth = d.getMonth();
    }
    cells.push({
      date: key,
      level,
      minutes: mins,
      papers: pCount,
      title: info
        ? `${key} · 涉及 ${pCount} 篇论文 · 专注 ${mins} 分钟`
        : `${key} · 暂无阅读记录`,
    });
  }
  return { cells, monthLabels };
}

export function renderDashboard(container) {
  const { state, ui } = store;
  const stats = computeAnalytics(state);
  const goals = state.goals || { yearly: 36, monthly: 4, weekly: 1 };
  const { cells } = buildHeatmapCells(stats.dayMap);

  const now = new Date();
  const dayOfYear = Math.floor((now - new Date(now.getFullYear(), 0, 0)) / 86400000);
  const expectedYearPace = Math.round((dayOfYear / 365) * goals.yearly);
  const paceDiff = stats.yearCount - expectedYearPace;

  const maxTrend = Math.max(1, ...stats.monthlyTrend.map(m => m.total));
  const maxVenue = Math.max(1, ...stats.topVenues.map(v => v.count));
  const maxYearPub = Math.max(1, ...stats.pubYears.map(y => y.count));

  const selectedDayLogs = ui.selectedDate
    ? state.readingLogs.filter(l => l.date === ui.selectedDate)
    : [];

  container.innerHTML = `
    <div class="row-between wrap" style="margin-bottom:16px">
      <div>
        <h2 style="margin:0;font-size:19px;letter-spacing:-0.02em">📊 科研阅读仪表盘</h2>
        <div class="small muted">每一次精读、高亮和专注计时都会自动汇入你的学术成长轨迹</div>
      </div>
      <div class="row" style="gap:8px">
        <button class="btn" id="dash-quick-checkin">
          <i data-lucide="calendar-check" style="width:15px;height:15px"></i>手动打卡今日阅读
        </button>
        <button class="btn btn-primary" id="dash-share-card-btn">
          <i data-lucide="share-2" style="width:15px;height:15px"></i>生成年度/月度总结卡
        </button>
      </div>
    </div>

    <!-- KPI Row -->
    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label"><span>累计已读论文</span><span>📚</span></div>
        <div class="kpi-val mono">${stats.readCount}</div>
        <div class="kpi-sub">精读 ${stats.completedCount} 篇 · 泛读 ${stats.skimmedCount} 篇 · 在读 ${stats.readingCount}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label"><span>累计阅读页数</span><span>📄</span></div>
        <div class="kpi-val mono">${stats.totalPages}</div>
        <div class="kpi-sub">荧光笔高亮 ${stats.highlightCount} 条 · 脉络 ${stats.relationCount} 条</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label"><span>累计专注时长</span><span>⏱️</span></div>
        <div class="kpi-val">${formatMinutes(stats.totalMinutes)}</div>
        <div class="kpi-sub">共记录 ${state.readingLogs.length} 次阅读日志</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label"><span>连续阅读打卡</span><span>🔥</span></div>
        <div class="kpi-val mono">${stats.currentStreak} <span style="font-size:14px;font-weight:500">天</span></div>
        <div class="kpi-sub">历史最长连击 ${stats.longestStreak} 天 · 徽章 ${stats.unlockedBadges}/${stats.badges.length}</div>
      </div>
    </div>

    <!-- 4.1 GitHub Style Reading Heatmap -->
    <div class="panel-card">
      <div class="panel-header">
        <div class="panel-title">
          <i data-lucide="grid-3x3" style="width:16px;height:16px;color:var(--accent)"></i>
          <span>过去一年阅读热力图</span>
          <span class="small muted" style="font-weight:400">（点击任意方格查看当天阅读日志）</span>
        </div>
        <div class="row small muted" style="gap:5px">
          <span>少</span>
          <span class="heat-cell"></span>
          <span class="heat-cell l1"></span>
          <span class="heat-cell l2"></span>
          <span class="heat-cell l3"></span>
          <span class="heat-cell l4"></span>
          <span>多</span>
        </div>
      </div>
      <div class="heatmap-scroll">
        <div class="heatmap-grid">
          ${cells.map(c => `
            <div class="heat-cell ${c.level ? `l${c.level}` : ''}"
                 data-heat-date="${c.date}"
                 title="${escapeHtml(c.title)}"
                 style="${ui.selectedDate === c.date ? 'outline:2px solid var(--accent)' : ''}"></div>
          `).join('')}
        </div>
      </div>
      ${ui.selectedDate ? `
        <div style="margin-top:12px;padding:10px 13px;border-radius:8px;background:var(--bg-sidebar);border:1px solid var(--border)">
          <div class="row-between" style="margin-bottom:6px">
            <span class="small" style="font-weight:650">📅 ${ui.selectedDate} 阅读记录（${selectedDayLogs.length} 条）</span>
            <button class="btn btn-sm btn-ghost" id="clear-heat-day">关闭</button>
          </div>
          ${selectedDayLogs.length === 0 ? `<div class="small muted">当天无详细阅读日志。</div>` : selectedDayLogs.map(l => {
            const p = store.getPaper(l.paperId);
            return `<div class="small" style="padding:3px 0">• <b>${l.minutes} 分钟</b> ${p ? `· <a href="javascript:void(0)" data-open-p="${p.id}">${escapeHtml(p.title)}</a>` : ''} ${l.note ? `— ${escapeHtml(l.note)}` : ''}</div>`;
          }).join('')}
        </div>
      ` : ''}
    </div>

    <!-- 4.2 Reading Goals -->
    <div class="panel-card">
      <div class="panel-header">
        <div class="panel-title">
          <i data-lucide="target" style="width:16px;height:16px;color:var(--accent)"></i>
          <span>阅读目标追踪</span>
        </div>
        <button class="btn btn-sm" id="edit-goals-btn">调整目标</button>
      </div>
      <div class="goals-grid">
        ${renderGoalBox('年度目标', stats.yearCount, goals.yearly, paceDiff >= 0 ? `领先时间进度 +${paceDiff} 篇` : `落后进度 ${Math.abs(paceDiff)} 篇，加油！`)}
        ${renderGoalBox('本月目标', stats.monthCount, goals.monthly, stats.monthCount >= goals.monthly ? '🎉 本月目标已达成！' : `本月还差 ${goals.monthly - stats.monthCount} 篇`)}
        ${renderGoalBox('本周目标', stats.weekCount, goals.weekly, stats.weekCount >= goals.weekly ? '🔥 本周任务已完成！' : `本周还差 ${goals.weekly - stats.weekCount} 篇`)}
      </div>
    </div>

    <!-- 4.3 Multi-Dimension Charts -->
    <div class="charts-2col">
      <div class="panel-card" style="margin-bottom:0">
        <div class="panel-header">
          <div class="panel-title"><i data-lucide="trending-up" style="width:16px;height:16px;color:var(--accent)"></i>近 12 个月阅读趋势</div>
          <span class="small muted">精读 + 泛读</span>
        </div>
        <div style="display:flex;align-items:flex-end;gap:8px;height:175px;padding-top:16px">
          ${stats.monthlyTrend.map(m => {
            const hTotal = Math.max(4, Math.round((m.total / maxTrend) * 130));
            const hComp = m.total ? Math.round((m.completed / m.total) * hTotal) : 0;
            return `
              <div style="flex:1;display:flex;flex-direction:column;align-items:center;gap:6px;height:100%;justify-content:flex-end" title="${m.ym}: 精读 ${m.completed} 篇, 泛读 ${m.skimmed} 篇, 专注 ${m.minutes} 分钟">
                <span class="mono" style="font-size:11px;color:var(--text-muted)">${m.total || ''}</span>
                <div style="width:100%;max-width:26px;height:${hTotal}px;border-radius:5px 5px 2px 2px;background:var(--heat-2);overflow:hidden;display:flex;flex-direction:column;justify-content:flex-end">
                  <div style="width:100%;height:${hComp}px;background:var(--accent)"></div>
                </div>
                <span style="font-size:10.5px;color:var(--text-faint)">${m.label}</span>
              </div>
            `;
          }).join('')}
        </div>
      </div>

      <div class="panel-card" style="margin-bottom:0">
        <div class="panel-header">
          <div class="panel-title"><i data-lucide="landmark" style="width:16px;height:16px;color:var(--accent)"></i>会议 / 期刊分布 (Top Venues)</div>
        </div>
        <div style="display:flex;flex-direction:column;gap:9px">
          ${stats.topVenues.length === 0 ? `<div class="muted small">暂无数据</div>` : stats.topVenues.map(v => `
            <div>
              <div class="row-between small" style="margin-bottom:3px">
                <span style="font-weight:500">${escapeHtml(v.name)}</span>
                <span class="mono muted">${v.count} 篇</span>
              </div>
              <div class="progress-track">
                <div class="progress-fill" style="width:${Math.round((v.count / maxVenue) * 100)}%"></div>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    </div>

    <div class="charts-2col">
      <div class="panel-card" style="margin-bottom:0">
        <div class="panel-header">
          <div class="panel-title"><i data-lucide="tags" style="width:16px;height:16px;color:var(--accent)"></i>研究方向 / 标签分布</div>
        </div>
        <div class="row wrap" style="gap:8px">
          ${stats.topTags.length === 0 ? `<div class="muted small">暂无标签</div>` : stats.topTags.map(t => `
            <span class="tag-pill clickable" data-jump-tag="${escapeHtml(t.name)}" style="padding:5px 11px;font-size:12.5px">
              <span class="col-dot" style="background:${hashColor(t.name)}"></span>
              <span>${escapeHtml(t.name)}</span>
              <span class="mono muted" style="margin-left:3px">${t.count}</span>
            </span>
          `).join('')}
        </div>
      </div>

      <div class="panel-card" style="margin-bottom:0">
        <div class="panel-header">
          <div class="panel-title"><i data-lucide="calendar-range" style="width:16px;height:16px;color:var(--accent)"></i>论文发表年代分布</div>
          <span class="small muted">追前沿 vs 补经典</span>
        </div>
        <div style="display:flex;align-items:flex-end;gap:10px;height:130px;padding-top:12px">
          ${stats.pubYears.length === 0 ? `<div class="muted small">暂无数据</div>` : stats.pubYears.map(y => `
            <div style="flex:1;display:flex;flex-direction:column;align-items:center;gap:5px;height:100%;justify-content:flex-end">
              <span class="mono small muted">${y.count}</span>
              <div style="width:100%;max-width:34px;height:${Math.max(8, Math.round((y.count / maxYearPub) * 84))}px;border-radius:5px 5px 2px 2px;background:var(--accent-soft);border:1px solid var(--accent)"></div>
              <span class="mono" style="font-size:11px;color:var(--text-muted)">${y.year}</span>
            </div>
          `).join('')}
        </div>
      </div>
    </div>

    <!-- 4.4 Achievement Badges -->
    <div class="panel-card">
      <div class="panel-header">
        <div class="panel-title">
          <i data-lucide="award" style="width:16px;height:16px;color:var(--warning)"></i>
          <span>学术成就徽章（已解锁 ${stats.unlockedBadges} / ${stats.badges.length}）</span>
        </div>
      </div>
      <div class="badges-grid">
        ${stats.badges.map(b => `
          <div class="badge-card ${b.unlocked ? 'unlocked' : ''}">
            <div class="badge-emoji">${b.icon}</div>
            <div style="flex:1;min-width:0">
              <div class="row-between">
                <span style="font-weight:650;font-size:13px">${b.title}</span>
                <span class="mono" style="font-size:11px;color:${b.unlocked ? 'var(--success)' : 'var(--text-faint)'}">${Math.min(b.current, b.target)}/${b.target}</span>
              </div>
              <div class="small muted" style="margin:2px 0 6px">${b.desc}</div>
              <div class="progress-track" style="height:4px">
                <div class="progress-fill" style="width:${b.pct}%;background:${b.unlocked ? 'var(--success)' : 'var(--text-faint)'}"></div>
              </div>
            </div>
          </div>
        `).join('')}
      </div>
    </div>
  `;

  // Bind Dashboard events
  container.querySelector('#dash-share-card-btn')?.addEventListener('click', () => store.openModal('shareCard'));

  container.querySelector('#dash-quick-checkin')?.addEventListener('click', () => {
    const mins = prompt('记录今日专注阅读时长（分钟）：', '30');
    if (mins === null) return;
    const note = prompt('简短打卡备注（可选）：', '日常论文精读打卡') || '';
    store.logReadingActivity('', Number(mins) || 20, 0, note);
    store.toast('今日阅读打卡成功！热力图已点亮 🔥', 'success');
  });

  container.querySelector('#edit-goals-btn')?.addEventListener('click', () => {
    const y = prompt('年度阅读目标（篇）：', String(goals.yearly));
    if (y === null) return;
    const m = prompt('月度阅读目标（篇）：', String(goals.monthly));
    if (m === null) return;
    const w = prompt('每周阅读目标（篇）：', String(goals.weekly));
    if (w === null) return;
    store.updateGoals({
      yearly: Math.max(1, Number(y) || 36),
      monthly: Math.max(1, Number(m) || 4),
      weekly: Math.max(1, Number(w) || 1),
    });
  });

  container.querySelectorAll('[data-heat-date]').forEach(cell => {
    cell.addEventListener('click', () => {
      store.ui.selectedDate = cell.dataset.heatDate;
      store.notify();
    });
  });
  container.querySelector('#clear-heat-day')?.addEventListener('click', () => {
    store.ui.selectedDate = null;
    store.notify();
  });
  container.querySelectorAll('[data-open-p]').forEach(a => {
    a.addEventListener('click', () => store.openPaper(a.dataset.openP));
  });
  container.querySelectorAll('[data-jump-tag]').forEach(el => {
    el.addEventListener('click', () => {
      store.ui.filters.tag = el.dataset.jumpTag;
      store.navigate('library');
    });
  });
}

function renderGoalBox(title, current, target, subtext) {
  const pct = Math.min(100, Math.round((current / Math.max(1, target)) * 100));
  return `
    <div class="goal-box">
      <div class="row-between" style="margin-bottom:7px">
        <span style="font-weight:650;font-size:13.5px">${title}</span>
        <span class="mono" style="font-weight:700;color:var(--accent-text)">${current} / ${target} 篇</span>
      </div>
      <div class="progress-track" style="height:8px">
        <div class="progress-fill" style="width:${pct}%"></div>
      </div>
      <div class="row-between small muted" style="margin-top:7px">
        <span>${subtext}</span>
        <span class="mono">${pct}%</span>
      </div>
    </div>
  `;
}
