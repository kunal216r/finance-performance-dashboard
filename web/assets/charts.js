/* ==========================================================================
   Minimal dependency-free SVG chart kit.
   Exposes window.Charts: combo, lines, donut, sparkline.
   Colours are passed in by the caller (resolved CSS variables).
   ========================================================================== */
(function () {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  let uid = 0;

  function svgEl(tag, attrs) {
    const node = document.createElementNS(NS, tag);
    if (attrs) {
      for (const key in attrs) {
        if (attrs[key] == null) continue;
        node.setAttribute(key, attrs[key]);
      }
    }
    return node;
  }

  function textEl(x, y, value, anchor, extra) {
    const node = svgEl('text', Object.assign({ x, y, 'text-anchor': anchor || 'middle' }, extra || {}));
    node.textContent = value;
    return node;
  }

  function measure(el, fallbackH) {
    return {
      w: Math.max(el.clientWidth || 0, 280),
      h: Math.max(el.clientHeight || 0, fallbackH || 240),
    };
  }

  function niceScale(min, max, targetTicks) {
    if (!isFinite(min)) min = 0;
    if (!isFinite(max)) max = 1;
    if (max === min) max = min + (Math.abs(min) * 0.1 || 1);
    const range = max - min;
    const raw = range / (targetTicks || 4);
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const norm = raw / mag;
    let factor;
    if (norm <= 1) factor = 1;
    else if (norm <= 1.5) factor = 1.5;
    else if (norm <= 2) factor = 2;
    else if (norm <= 2.5) factor = 2.5;
    else if (norm <= 5) factor = 5;
    else factor = 10;
    const step = factor * mag;
    const niceMin = Math.floor(min / step) * step;
    const niceMax = Math.ceil(max / step) * step;
    return { min: niceMin, max: niceMax, step, count: Math.round((niceMax - niceMin) / step) };
  }

  function xLabels(container, labels, plot, stepHint) {
    const n = labels.length;
    if (!n) return;
    const per = plot.w / n;
    const step = Math.max(1, Math.ceil((stepHint || 42) / per));
    let lastX = -Infinity;
    for (let i = 0; i < n; i++) {
      const isEdge = i === 0 || i === n - 1;
      if (!isEdge && i % step !== 0) continue;
      const cx = plot.x + per * (i + 0.5);
      if (cx - lastX < 26 && !isEdge) continue;
      container.appendChild(textEl(cx, plot.y + plot.h + 16, labels[i], 'middle'));
      lastX = cx;
    }
  }

  function bindTip(node, html) {
    if (html) node.setAttribute('data-tip', html);
  }

  /* ------------------------------------------------------------------ */
  /* Combo: grouped bars + line, shared axis                             */
  /* ------------------------------------------------------------------ */
  function combo(el, opts) {
    el.innerHTML = '';
    const { w, h } = measure(el, 280);
    const labels = opts.labels || [];
    const n = labels.length;
    const pad = { l: 52, r: 10, t: 12, b: 26 };
    const plot = { x: pad.l, y: pad.t, w: Math.max(20, w - pad.l - pad.r), h: Math.max(20, h - pad.t - pad.b) };

    if (!n) {
      el.innerHTML = '<div class="chart-empty">No data for this selection</div>';
      return;
    }

    const bars = (opts.series || []).filter((s) => s.type === 'bar');
    const lines = (opts.series || []).filter((s) => s.type !== 'bar');

    let max = 0;
    let min = 0;
    for (const s of opts.series || []) {
      for (const v of s.data) {
        if (v == null || !isFinite(v)) continue;
        if (v > max) max = v;
        if (v < min) min = v;
      }
    }
    const scale = niceScale(min, max, 4);
    const y = (v) => plot.y + plot.h - ((v - scale.min) / (scale.max - scale.min)) * plot.h;

    const svg = svgEl('svg', { viewBox: `0 0 ${w} ${h}`, width: '100%', height: '100%', role: 'img' });

    /* grid + y labels */
    for (let i = 0; i <= scale.count; i++) {
      const v = scale.min + i * scale.step;
      const yy = y(v);
      svg.appendChild(svgEl('line', { x1: plot.x, x2: plot.x + plot.w, y1: yy, y2: yy, class: 'chart-grid-line' }));
      svg.appendChild(textEl(plot.x - 8, yy + 3, opts.yFormat ? opts.yFormat(v) : String(v), 'end'));
    }

    const groupW = plot.w / n;
    const inner = groupW * 0.64;
    const gap = bars.length > 1 ? 3 : 0;
    const barW = Math.max(2, (inner - gap * (bars.length - 1)) / Math.max(1, bars.length));
    const zeroY = y(0);

    /* bars */
    bars.forEach((series, bi) => {
      series.data.forEach((v, i) => {
        if (v == null || !isFinite(v)) return;
        const x = plot.x + groupW * i + (groupW - inner) / 2 + bi * (barW + gap);
        const top = Math.min(y(v), zeroY);
        const height = Math.max(1, Math.abs(zeroY - y(v)));
        svg.appendChild(svgEl('rect', {
          x, y: top, width: barW, height, rx: Math.min(3, barW / 2),
          fill: series.color, opacity: 0.9,
        }));
      });
    });

    /* lines */
    lines.forEach((series) => {
      let d = '';
      let pen = false;
      const pts = [];
      series.data.forEach((v, i) => {
        if (v == null || !isFinite(v)) { pen = false; return; }
        const cx = plot.x + groupW * (i + 0.5);
        const cy = y(v);
        d += `${pen ? 'L' : 'M'}${cx.toFixed(1)} ${cy.toFixed(1)} `;
        pen = true;
        pts.push({ cx, cy, v, i });
      });
      svg.appendChild(svgEl('path', {
        d: d.trim(), fill: 'none', stroke: series.color, 'stroke-width': 2.2,
        'stroke-dasharray': series.dash || null,
        'stroke-linecap': 'round', 'stroke-linejoin': 'round',
      }));
      if (n <= 14 && !series.dash) {
        for (const p of pts) {
          svg.appendChild(svgEl('circle', {
            cx: p.cx, cy: p.cy, r: 2.8, fill: series.color,
            stroke: 'var(--panel-solid)', 'stroke-width': 1.5,
          }));
        }
      }
    });

    /* baseline */
    svg.appendChild(svgEl('line', {
      x1: plot.x, x2: plot.x + plot.w, y1: zeroY, y2: zeroY,
      stroke: 'var(--border-strong)', 'stroke-width': 1,
    }));

    xLabels(svg, labels, plot, 44);

    /* hit areas */
    labels.forEach((label, i) => {
      const rect = svgEl('rect', {
        x: plot.x + groupW * i, y: plot.y, width: groupW, height: plot.h,
        class: 'chart-hit', 'pointer-events': 'all',
      });
      bindTip(rect, opts.tip ? opts.tip(i) : '');
      svg.appendChild(rect);
    });

    el.appendChild(svg);
  }

  /* ------------------------------------------------------------------ */
  /* Multi-line chart with optional dashed target lines                  */
  /* ------------------------------------------------------------------ */
  function lines(el, opts) {
    el.innerHTML = '';
    const { w, h } = measure(el, 280);
    const labels = opts.labels || [];
    const n = labels.length;
    const pad = { l: 46, r: 10, t: 12, b: 26 };
    const plot = { x: pad.l, y: pad.t, w: Math.max(20, w - pad.l - pad.r), h: Math.max(20, h - pad.t - pad.b) };

    if (!n) {
      el.innerHTML = '<div class="chart-empty">No data for this selection</div>';
      return;
    }

    let min = Infinity;
    let max = -Infinity;
    for (const s of opts.series || []) {
      for (const v of s.data) {
        if (v == null || !isFinite(v)) continue;
        if (v < min) min = v;
        if (v > max) max = v;
      }
    }
    if (!isFinite(min)) { min = 0; max = 1; }
    if (opts.includeZero) min = Math.min(0, min);
    const padY = (max - min) * 0.16 || 0.01;
    const scale = niceScale(min - padY, max + padY, 4);
    const y = (v) => plot.y + plot.h - ((v - scale.min) / (scale.max - scale.min)) * plot.h;

    const svg = svgEl('svg', { viewBox: `0 0 ${w} ${h}`, width: '100%', height: '100%', role: 'img' });

    for (let i = 0; i <= scale.count; i++) {
      const v = scale.min + i * scale.step;
      const yy = y(v);
      svg.appendChild(svgEl('line', { x1: plot.x, x2: plot.x + plot.w, y1: yy, y2: yy, class: 'chart-grid-line' }));
      svg.appendChild(textEl(plot.x - 8, yy + 3, opts.yFormat ? opts.yFormat(v) : String(v), 'end'));
    }

    const per = plot.w / n;
    const cx = (i) => plot.x + per * (i + 0.5);

    (opts.series || []).forEach((series) => {
      let d = '';
      let pen = false;
      const pts = [];
      series.data.forEach((v, i) => {
        if (v == null || !isFinite(v)) { pen = false; return; }
        d += `${pen ? 'L' : 'M'}${cx(i).toFixed(1)} ${y(v).toFixed(1)} `;
        pen = true;
        pts.push({ x: cx(i), y: y(v), i });
      });
      if (!d) return;

      if (series.area) {
        const first = pts[0];
        const last = pts[pts.length - 1];
        const base = plot.y + plot.h;
        const areaPath = `M${first.x.toFixed(1)} ${base} L${d.slice(1).trim().replace(/ M/g, ' L')} L${last.x.toFixed(1)} ${base} Z`;
        svg.appendChild(svgEl('path', { d: areaPath, fill: series.color, opacity: 0.07, stroke: 'none' }));
      }

      svg.appendChild(svgEl('path', {
        d: d.trim(), fill: 'none', stroke: series.color,
        'stroke-width': series.width || 2.2,
        'stroke-dasharray': series.dash || null,
        'stroke-linecap': 'round', 'stroke-linejoin': 'round',
        opacity: series.opacity || 1,
      }));

      if (n <= 16 && series.dots !== false && !series.dash) {
        for (const p of pts) {
          svg.appendChild(svgEl('circle', {
            cx: p.x, cy: p.y, r: 2.6, fill: series.color,
            stroke: 'var(--panel-solid)', 'stroke-width': 1.4,
          }));
        }
      }
    });

    xLabels(svg, labels, plot, 42);

    labels.forEach((label, i) => {
      const rect = svgEl('rect', {
        x: plot.x + per * i, y: plot.y, width: per, height: plot.h,
        class: 'chart-hit', 'pointer-events': 'all',
      });
      bindTip(rect, opts.tip ? opts.tip(i) : '');
      svg.appendChild(rect);
    });

    el.appendChild(svg);
  }

  /* ------------------------------------------------------------------ */
  /* Donut                                                               */
  /* ------------------------------------------------------------------ */
  function arcPath(cx, cy, rOuter, rInner, a0, a1) {
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const p0 = [cx + rOuter * Math.cos(a0), cy + rOuter * Math.sin(a0)];
    const p1 = [cx + rOuter * Math.cos(a1), cy + rOuter * Math.sin(a1)];
    const p2 = [cx + rInner * Math.cos(a1), cy + rInner * Math.sin(a1)];
    const p3 = [cx + rInner * Math.cos(a0), cy + rInner * Math.sin(a0)];
    return `M${p0[0]} ${p0[1]}A${rOuter} ${rOuter} 0 ${large} 1 ${p1[0]} ${p1[1]}` +
      `L${p2[0]} ${p2[1]}A${rInner} ${rInner} 0 ${large} 0 ${p3[0]} ${p3[1]}Z`;
  }

  function donut(el, opts) {
    el.innerHTML = '';
    const { w, h } = measure(el, 214);
    const items = (opts.items || []).filter((d) => d.value > 0);
    const total = items.reduce((sum, d) => sum + d.value, 0);
    const cx = w / 2;
    const cy = h / 2;
    const rOuter = Math.min(w, h) / 2 - 4;
    const rInner = rOuter * 0.63;

    if (!total) {
      el.innerHTML = '<div class="chart-empty">No expenses</div>';
      return;
    }

    const svg = svgEl('svg', { viewBox: `0 0 ${w} ${h}`, width: '100%', height: '100%', role: 'img' });
    const gap = items.length > 1 ? 0.022 : 0;
    let angle = -Math.PI / 2;

    items.forEach((item) => {
      const sweep = (item.value / total) * Math.PI * 2;
      const a0 = angle + gap / 2;
      const a1 = angle + sweep - gap / 2;
      if (a1 > a0) {
        const path = svgEl('path', {
          d: arcPath(cx, cy, rOuter, rInner, a0, a1),
          fill: item.color,
          'fill-opacity': 0.92,
          stroke: 'var(--panel-solid)',
          'stroke-width': 1.5,
        });
        bindTip(path, item.tip || '');
        path.style.transition = 'fill-opacity .15s ease';
        path.addEventListener('mouseenter', () => path.setAttribute('fill-opacity', '1'));
        path.addEventListener('mouseleave', () => path.setAttribute('fill-opacity', '0.92'));
        svg.appendChild(path);
      }
      angle += sweep;
    });

    el.appendChild(svg);

    const center = document.createElement('div');
    center.className = 'donut-center';
    center.innerHTML = `<span>${opts.centerLabel || 'Total'}</span><strong>${opts.centerValue || ''}</strong>`;
    el.appendChild(center);
  }

  /* ------------------------------------------------------------------ */
  /* Sparkline                                                           */
  /* ------------------------------------------------------------------ */
  function sparkline(el, opts) {
    el.innerHTML = '';
    const values = opts.values || [];
    const pts = [];
    values.forEach((v, i) => {
      if (v != null && isFinite(v)) pts.push({ v, i });
    });
    if (pts.length < 2) return;

    const w = Math.max(el.clientWidth || 0, 80);
    const h = Math.max(el.clientHeight || 0, 28);
    const pad = 3;
    let min = Math.min(...pts.map((p) => p.v));
    let max = Math.max(...pts.map((p) => p.v));
    if (max === min) { max = min + Math.abs(min) * 0.02 || 1; }

    const xAt = (i) => 2 + (i / Math.max(1, values.length - 1)) * (w - 4);
    const yAt = (v) => pad + (1 - (v - min) / (max - min)) * (h - pad * 2);

    let line = '';
    let first = null;
    let last = null;
    for (const p of pts) {
      const x = xAt(p.i);
      const y = yAt(p.v);
      line += `${line ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)} `;
      if (!first) first = { x, y };
      last = { x, y };
    }
    const area = `${line.trim()} L${last.x.toFixed(1)} ${h} L${first.x.toFixed(1)} ${h} Z`;

    const gid = `spark-grad-${uid++}`;
    const svg = svgEl('svg', { viewBox: `0 0 ${w} ${h}`, width: '100%', height: '100%', 'aria-hidden': 'true' });
    const defs = svgEl('defs');
    const gradient = svgEl('linearGradient', { id: gid, x1: 0, y1: 0, x2: 0, y2: 1 });
    gradient.appendChild(svgEl('stop', { offset: '0%', 'stop-color': opts.color, 'stop-opacity': 0.28 }));
    gradient.appendChild(svgEl('stop', { offset: '100%', 'stop-color': opts.color, 'stop-opacity': 0 }));
    defs.appendChild(gradient);
    svg.appendChild(defs);

    svg.appendChild(svgEl('path', { d: area, fill: `url(#${gid})`, stroke: 'none' }));
    svg.appendChild(svgEl('path', {
      d: line.trim(), fill: 'none', stroke: opts.color, 'stroke-width': 1.7,
      'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    }));
    if (last) {
      svg.appendChild(svgEl('circle', {
        cx: last.x, cy: last.y, r: 2.4, fill: opts.color,
        stroke: 'var(--panel-solid)', 'stroke-width': 1.2,
      }));
    }
    el.appendChild(svg);
  }

  window.Charts = { combo, lines, donut, sparkline };
})();
