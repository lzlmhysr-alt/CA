// 5.2 Interactive Force-Directed Knowledge Graph (Canvas with Pan, Zoom, Node Drag, Relations + Shared-Tag Edges)
import { store } from '../store.js';
import { STATUS_META, RELATION_TYPES, escapeHtml } from '../utils.js';

let animFrame = null;

export function cleanupGraph() {
  if (animFrame) {
    cancelAnimationFrame(animFrame);
    animFrame = null;
  }
}

export function renderGraph(container) {
  cleanupGraph();
  const { state } = store;
  let showTagLinks = true;
  let colorBy = 'status'; // status | collection
  let selectedNodeId = null;

  container.innerHTML = `
    <div class="graph-wrap">
      <div class="graph-controls">
        <label class="row small" style="cursor:pointer;gap:5px">
          <input type="checkbox" id="graph-tag-links" checked />
          <span>显示同标签虚线关联</span>
        </label>
        <select class="select" id="graph-color-mode" style="width:auto;padding:3px 8px;font-size:12px">
          <option value="status">按阅读状态着色</option>
          <option value="collection">按研究合集着色</option>
        </select>
        <button class="btn btn-sm" id="graph-reset-view">重置视角</button>
        <span class="small muted" style="align-self:center">拖拽节点 · 滚轮缩放 · 点击节点查看详情</span>
      </div>
      <canvas class="graph-canvas" id="kg-canvas"></canvas>
      <div class="graph-inspector" id="graph-inspector" style="display:none"></div>
    </div>
  `;

  const canvas = container.querySelector('#kg-canvas');
  const inspector = container.querySelector('#graph-inspector');
  const ctx = canvas.getContext('2d');

  const colMap = Object.fromEntries(state.collections.map(c => [c.id, c]));

  let width = 800, height = 600;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  const resize = () => {
    const rect = canvas.parentElement.getBoundingClientRect();
    width = rect.width || 800;
    height = rect.height || 600;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
  };
  resize();

  // Build physics nodes
  const nodes = state.papers.map((p, idx) => {
    const angle = (idx / Math.max(1, state.papers.length)) * Math.PI * 2;
    const rad = Math.min(width, height) * 0.24;
    return {
      id: p.id,
      paper: p,
      x: width / 2 + Math.cos(angle) * rad + (Math.random() - 0.5) * 30,
      y: height / 2 + Math.sin(angle) * rad + (Math.random() - 0.5) * 30,
      vx: 0,
      vy: 0,
      r: 14 + (p.rating || 0) * 1.8,
    };
  });
  const nodeMap = Object.fromEntries(nodes.map(n => [n.id, n]));

  // Explicit directed relation edges
  const explicitEdges = (state.relations || [])
    .filter(r => nodeMap[r.fromId] && nodeMap[r.toId])
    .map(r => ({
      source: nodeMap[r.fromId],
      target: nodeMap[r.toId],
      kind: 'explicit',
      type: r.type,
      label: RELATION_TYPES[r.type]?.label || '',
      color: RELATION_TYPES[r.type]?.color || '#64748b',
      note: r.note,
    }));

  // Implicit shared-tag edges
  const tagEdges = [];
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const tA = new Set(nodes[i].paper.tags || []);
      const shared = (nodes[j].paper.tags || []).filter(t => tA.has(t));
      if (shared.length > 0) {
        tagEdges.push({
          source: nodes[i],
          target: nodes[j],
          kind: 'tag',
          label: `#${shared[0]}`,
        });
      }
    }
  }

  // Camera transform
  let camX = 0, camY = 0, zoom = 1;
  let draggingNode = null;
  let panning = false;
  let panStartX = 0, panStartY = 0;
  let hoveredNode = null;

  const screenToWorld = (sx, sy) => ({
    x: (sx - width / 2 - camX) / zoom + width / 2,
    y: (sy - height / 2 - camY) / zoom + height / 2,
  });

  const hitTest = (wx, wy) => {
    for (let i = nodes.length - 1; i >= 0; i--) {
      const n = nodes[i];
      if (Math.hypot(wx - n.x, wy - n.y) <= n.r + 6) return n;
    }
    return null;
  };

  const renderInspector = (node) => {
    if (!node) {
      inspector.style.display = 'none';
      return;
    }
    const p = node.paper;
    const sm = STATUS_META[p.status] || STATUS_META.to_read;
    const rels = state.relations.filter(r => r.fromId === p.id || r.toId === p.id);
    inspector.style.display = 'block';
    inspector.innerHTML = `
      <div class="row-between" style="margin-bottom:6px">
        <span class="status-badge" style="color:${sm.color};background:${sm.bg}">${sm.label}</span>
        <button class="btn btn-sm btn-ghost" id="close-gi">✕</button>
      </div>
      <div style="font-weight:700;font-size:14px;margin-bottom:4px;line-height:1.35">${escapeHtml(p.title)}</div>
      <div class="small muted" style="margin-bottom:6px">${escapeHtml(p.venue || '')} ${p.year || ''} · ${p.rating ? '★'.repeat(p.rating) : '未评分'}</div>
      ${p.tldr ? `<div class="small" style="margin-bottom:8px;color:var(--text-secondary)">${escapeHtml(p.tldr)}</div>` : ''}
      <div class="small muted" style="margin-bottom:10px">关联数：${rels.length} 条 · 标签：${(p.tags || []).map(t => `#${t}`).join(' ') || '无'}</div>
      <button class="btn btn-primary btn-sm" style="width:100%" id="gi-open-paper">打开精读工作台 →</button>
    `;
    inspector.querySelector('#close-gi')?.addEventListener('click', () => {
      selectedNodeId = null;
      inspector.style.display = 'none';
    });
    inspector.querySelector('#gi-open-paper')?.addEventListener('click', () => store.openPaper(p.id));
  };

  // Mouse interactions
  canvas.addEventListener('mousedown', (e) => {
    const rect = canvas.getBoundingClientRect();
    const { x, y } = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
    const hit = hitTest(x, y);
    if (hit) {
      draggingNode = hit;
      selectedNodeId = hit.id;
      renderInspector(hit);
    } else {
      panning = true;
      panStartX = e.clientX - camX;
      panStartY = e.clientY - camY;
    }
  });

  canvas.addEventListener('mousemove', (e) => {
    const rect = canvas.getBoundingClientRect();
    const { x, y } = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
    if (draggingNode) {
      draggingNode.x = x;
      draggingNode.y = y;
      draggingNode.vx = 0;
      draggingNode.vy = 0;
    } else if (panning) {
      camX = e.clientX - panStartX;
      camY = e.clientY - panStartY;
    } else {
      hoveredNode = hitTest(x, y);
      canvas.style.cursor = hoveredNode ? 'pointer' : 'grab';
    }
  });

  window.addEventListener('mouseup', () => { draggingNode = null; panning = false; });

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.09 : 0.92;
    zoom = Math.max(0.35, Math.min(2.6, zoom * factor));
  }, { passive: false });

  container.querySelector('#graph-tag-links')?.addEventListener('change', (e) => {
    showTagLinks = e.target.checked;
  });
  container.querySelector('#graph-color-mode')?.addEventListener('change', (e) => {
    colorBy = e.target.value;
  });
  container.querySelector('#graph-reset-view')?.addEventListener('click', () => {
    camX = 0; camY = 0; zoom = 1;
  });

  // Physics & render loop
  const step = () => {
    if (!document.body.contains(canvas)) {
      cleanupGraph();
      return;
    }

    // 1. Force simulation
    const repulsion = 9200;
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      // Gentle center gravity
      a.vx += (width / 2 - a.x) * 0.0008;
      a.vy += (height / 2 - a.y) * 0.0008;
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        let dx = a.x - b.x;
        let dy = a.y - b.y;
        const distSq = dx * dx + dy * dy + 1;
        const dist = Math.sqrt(distSq);
        const force = repulsion / distSq;
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;
        a.vx += fx * 0.05;
        a.vy += fy * 0.05;
        b.vx -= fx * 0.05;
        b.vy -= fy * 0.05;
      }
    }

    const activeEdges = showTagLinks ? [...explicitEdges, ...tagEdges] : explicitEdges;
    for (const e of activeEdges) {
      const targetLen = e.kind === 'explicit' ? 210 : 250;
      const strength = e.kind === 'explicit' ? 0.012 : 0.003;
      const dx = e.target.x - e.source.x;
      const dy = e.target.y - e.source.y;
      const dist = Math.hypot(dx, dy) || 1;
      const diff = (dist - targetLen) * strength;
      const fx = (dx / dist) * diff;
      const fy = (dy / dist) * diff;
      e.source.vx += fx;
      e.source.vy += fy;
      e.target.vx -= fx;
      e.target.vy -= fy;
    }

    for (const n of nodes) {
      if (n === draggingNode) continue;
      n.vx *= 0.84;
      n.vy *= 0.84;
      n.x += n.vx;
      n.y += n.vy;
    }

    // 2. Draw frame
    const style = getComputedStyle(document.documentElement);
    const textPrimary = style.getPropertyValue('--text-primary').trim() || '#111827';
    const textMuted = style.getPropertyValue('--text-muted').trim() || '#6b7280';
    const borderCol = style.getPropertyValue('--border-strong').trim() || '#d1d5db';
    const surfaceCol = style.getPropertyValue('--bg-surface').trim() || '#ffffff';

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.translate(width / 2 + camX, height / 2 + camY);
    ctx.scale(zoom, zoom);
    ctx.translate(-width / 2, -height / 2);

    // Draw tag edges
    if (showTagLinks) {
      ctx.save();
      ctx.setLineDash([4, 5]);
      ctx.lineWidth = 1.1;
      ctx.strokeStyle = borderCol;
      for (const e of tagEdges) {
        ctx.beginPath();
        ctx.moveTo(e.source.x, e.source.y);
        ctx.lineTo(e.target.x, e.target.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Draw explicit directed edges + arrowheads + relation label
    for (const e of explicitEdges) {
      const dx = e.target.x - e.source.x;
      const dy = e.target.y - e.source.y;
      const dist = Math.hypot(dx, dy) || 1;
      const ux = dx / dist, uy = dy / dist;
      const startX = e.source.x + ux * (e.source.r + 3);
      const startY = e.source.y + uy * (e.source.r + 3);
      const endX = e.target.x - ux * (e.target.r + 7);
      const endY = e.target.y - uy * (e.target.r + 7);

      ctx.strokeStyle = e.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(startX, startY);
      ctx.lineTo(endX, endY);
      ctx.stroke();

      // Arrowhead
      const angle = Math.atan2(dy, dx);
      ctx.fillStyle = e.color;
      ctx.beginPath();
      ctx.moveTo(endX, endY);
      ctx.lineTo(endX - 9 * Math.cos(angle - 0.36), endY - 9 * Math.sin(angle - 0.36));
      ctx.lineTo(endX - 9 * Math.cos(angle + 0.36), endY - 9 * Math.sin(angle + 0.36));
      ctx.closePath();
      ctx.fill();

      // Edge label pill
      const mx = (startX + endX) / 2;
      const my = (startY + endY) / 2;
      ctx.font = '600 10.5px sans-serif';
      const tw = ctx.measureText(e.label).width + 10;
      ctx.fillStyle = surfaceCol;
      ctx.fillRect(mx - tw / 2, my - 9, tw, 17);
      ctx.fillStyle = e.color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(e.label, mx, my);
    }

    // Draw nodes
    for (const n of nodes) {
      const fill = colorBy === 'collection'
        ? (colMap[n.paper.collectionId]?.color || '#64748b')
        : (STATUS_META[n.paper.status]?.color || '#2563eb');
      const isFocus = n.id === selectedNodeId || n === hoveredNode;

      ctx.beginPath();
      ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = isFocus ? 3.5 : 2;
      ctx.strokeStyle = isFocus ? textPrimary : surfaceCol;
      ctx.stroke();

      // Year inside circle
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 10px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(n.paper.year || '').slice(-2) || 'P', n.x, n.y);

      // Title label underneath
      const shortTitle = n.paper.title.length > 26 ? n.paper.title.slice(0, 25) + '…' : n.paper.title;
      ctx.font = isFocus ? '600 12px sans-serif' : '500 11.5px sans-serif';
      ctx.fillStyle = isFocus ? textPrimary : textMuted;
      ctx.fillText(shortTitle, n.x, n.y + n.r + 14);
    }

    ctx.restore();
    animFrame = requestAnimationFrame(step);
  };

  animFrame = requestAnimationFrame(step);
}
