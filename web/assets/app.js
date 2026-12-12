/* ==========================================================================
   Northwind Cloud | Financial performance dashboard
   Vanilla JS. Aggregates the fact table client-side and renders KPIs,
   charts, scorecard, regional bars and the monthly P&L.
   ========================================================================== */
(function () {
  'use strict';

  const DATA = window.FINANCE_DATA;
  if (!DATA) {
    document.body.innerHTML = '<main style="padding:40px;font-family:system-ui"><h1>Dataset unavailable</h1><p>Run <code>node scripts/generate_data.mjs</code> to create <code>web/data/finance.js</code>.</p></main>';
    return;
  }

  const META = DATA.meta;
  const MONTHS = META.months;
  const REGIONS = META.regions;
  const SEGMENTS = META.segments;
  const ACCOUNTS = META.accounts;
  const FACTS = DATA.facts;
  const TAX = META.taxRate;
  const N = MONTHS.length;

  const TYPE_CODE = ACCOUNTS.map((a) => (a.type === 'Revenue' ? 0 : a.type === 'COGS' ? 1 : 2));
  const EXPENSE_ACCOUNTS = ACCOUNTS.map((a, i) => i).filter((i) => TYPE_CODE[i] !== 0);
  const ACCOUNT_COLORS = {
    COGS_CLOUD: '#60a5fa',
    COGS_SUPPORT: '#22d3ee',
    COGS_PAY: '#818cf8',
    OPEX_SM: '#fbbf24',
    OPEX_RD: '#a78bfa',
    OPEX_GA: '#94a3b8',
    OPEX_CS: '#34d399',
  };

  const TARGETS = new Map();
  for (const t of META.targets) TARGETS.set(t.code + ':' + t.mi, t.value);

  const state = {
    period: 'L12M',
    region: -1,
    segment: -1,
    scenario: 0,
    mixPct: false,
  };

  const $ = (id) => document.getElementById(id);
  const els = {
    periodControl: $('periodControl'),
    scenarioControl: $('scenarioControl'),
    regionFilter: $('regionFilter'),
    segmentFilter: $('segmentFilter'),
    themeToggle: $('themeToggle'),
    contextPeriod: $('contextPeriod'),
    contextScope: $('contextScope'),
    contextMeta: $('contextMeta'),
    kpiGrid: $('kpiGrid'),
    chartTrend: $('chartTrend'),
    legendTrend: $('legendTrend'),
    chartMargin: $('chartMargin'),
    legendMargin: $('legendMargin'),
    chartPlan: $('chartPlan'),
    legendPlan: $('legendPlan'),
    chartMix: $('chartMix'),
    legendMix: $('legendMix'),
    mixToggle: $('mixToggle'),
    regionBars: $('regionBars'),
    scorecard: $('scorecard'),
    scorecardMonth: $('scorecardMonth'),
    insights: $('insights'),
    table: $('plTable'),
    tableSubtitle: $('tableSubtitle'),
    tableNote: $('tableNote'),
    tooltip: $('tooltip'),
  };

  /* ------------------------------------------------------------------ */
  /* Formatting                                                          */
  /* ------------------------------------------------------------------ */

  const MONTHS_SHORT = MONTHS.map((m) => m.short);

  function money(value, digits) {
    const d = digits == null ? 1 : digits;
    const sign = value < 0 ? '\u2212' : '';
    const abs = Math.abs(value);
    if (abs >= 1e9) return sign + '$' + (abs / 1e9).toFixed(2) + 'B';
    if (abs >= 1e6) return sign + '$' + (abs / 1e6).toFixed(d) + 'M';
    if (abs >= 1e3) return sign + '$' + Math.round(abs / 1e3) + 'K';
    return sign + '$' + Math.round(abs);
  }

  function moneyAxis(value) {
    const sign = value < 0 ? '\u2212' : '';
    const abs = Math.abs(value);
    if (abs >= 1e9) return sign + '$' + (abs / 1e9).toFixed(1) + 'B';
    if (abs >= 1e6) return sign + '$' + (abs / 1e6).toFixed(abs >= 1e7 ? 0 : 1) + 'M';
    if (abs >= 1e3) return sign + '$' + Math.round(abs / 1e3) + 'K';
    return sign + '$' + Math.round(abs);
  }

  function pct(fraction, digits) {
    if (fraction == null || !isFinite(fraction)) return '—';
    return (fraction * 100).toFixed(digits == null ? 1 : digits) + '%';
  }

  function signedPct(value, digits) {
    if (value == null || !isFinite(value)) return '—';
    const d = digits == null ? 1 : digits;
    return (value >= 0 ? '+' : '\u2212') + Math.abs(value).toFixed(d) + '%';
  }

  function signedPts(value, digits) {
    if (value == null || !isFinite(value)) return '—';
    const d = digits == null ? 1 : digits;
    return (value >= 0 ? '+' : '\u2212') + Math.abs(value).toFixed(d) + ' pts';
  }

  function points(value) {
    return value == null ? '—' : value.toFixed(1);
  }

  function cssVar(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }

  function palette() {
    return {
      accent: cssVar('--accent'),
      blue: cssVar('--blue'),
      amber: cssVar('--amber'),
      rose: cssVar('--rose'),
      violet: cssVar('--violet'),
      cyan: cssVar('--cyan'),
      muted: cssVar('--muted'),
      slate: cssVar('--slate'),
      text: cssVar('--text'),
    };
  }

  /* ------------------------------------------------------------------ */
  /* Aggregation                                                         */
  /* ------------------------------------------------------------------ */

  function buildAgg(region, segment, scenario) {
    const rev = new Float64Array(N);
    const cogs = new Float64Array(N);
    const opex = new Float64Array(N);
    const byAccount = ACCOUNTS.map(() => new Float64Array(N));

    for (let i = 0; i < FACTS.length; i++) {
      const row = FACTS[i];
      if (row[4] !== scenario) continue;
      if (region >= 0 && row[1] !== region) continue;
      if (segment >= 0 && row[2] !== segment) continue;

      const mi = row[0];
      const ai = row[3];
      const amount = row[5];
      byAccount[ai][mi] += amount;
      const type = TYPE_CODE[ai];
      if (type === 0) rev[mi] += amount;
      else if (type === 1) cogs[mi] += amount;
      else opex[mi] += amount;
    }
    return { rev, cogs, opex, byAccount };
  }

  function totalsFor(agg, mis) {
    const byAccount = new Array(ACCOUNTS.length).fill(0);
    let rev = 0;
    let cogs = 0;
    let opex = 0;
    for (let k = 0; k < mis.length; k++) {
      const mi = mis[k];
      rev += agg.rev[mi];
      cogs += agg.cogs[mi];
      opex += agg.opex[mi];
      for (let ai = 0; ai < ACCOUNTS.length; ai++) byAccount[ai] += agg.byAccount[ai][mi];
    }
    const gross = rev - cogs;
    const op = gross - opex;
    const net = op > 0 ? op * (1 - TAX) : op;
    return {
      rev,
      cogs,
      opex,
      gross,
      op,
      net,
      expenses: cogs + opex,
      gm: rev ? gross / rev : 0,
      om: rev ? op / rev : 0,
      nm: rev ? net / rev : 0,
      opexRatio: rev ? opex / rev : 0,
      byAccount,
    };
  }

  function monthTotals(agg, mi) {
    const rev = agg.rev[mi];
    const cogs = agg.cogs[mi];
    const opex = agg.opex[mi];
    const gross = rev - cogs;
    const op = gross - opex;
    const net = op > 0 ? op * (1 - TAX) : op;
    return {
      mi, rev, cogs, opex, gross, op, net,
      expenses: cogs + opex,
      gm: rev ? gross / rev : 0,
      om: rev ? op / rev : 0,
      nm: rev ? net / rev : 0,
    };
  }

  function allMonthIndexes() {
    return Array.from({ length: N }, (_, i) => i);
  }

  function periodMonths(period) {
    const last = N - 1;
    const lastYear = MONTHS[last].year;
    if (period === 'YTD') {
      return allMonthIndexes().filter((i) => MONTHS[i].year === lastYear);
    }
    if (period === 'FY2025') return allMonthIndexes().filter((i) => MONTHS[i].year === 2025);
    if (period === 'FY2024') return allMonthIndexes().filter((i) => MONTHS[i].year === 2024);
    if (period === 'ALL') return allMonthIndexes();
    return allMonthIndexes().slice(Math.max(0, N - 12));
  }

  function priorMonths(period, mis) {
    if (period === 'ALL' || period === 'FY2024') return null;
    if (period === 'YTD' || period === 'FY2025') {
      const p = mis.map((mi) => mi - 12);
      return p.every((mi) => mi >= 0) ? p : null;
    }
    const p = mis.map((mi) => mi - mis.length);
    return p.every((mi) => mi >= 0) ? p : null;
  }

  function targetValue(code, mi) {
    const v = TARGETS.get(code + ':' + mi);
    return v == null ? null : v;
  }

  function targetFraction(code, mi) {
    const v = targetValue(code, mi);
    return v == null ? null : v / 100;
  }

  function periodLabel(mis) {
    if (!mis.length) return '';
    return MONTHS[mis[0]].label + ' – ' + MONTHS[mis[mis.length - 1]].label;
  }

  function scopeName(region, segment) {
    return (region >= 0 ? REGIONS[region].name : 'All regions') + ' · ' +
      (segment >= 0 ? SEGMENTS[segment].name : 'All segments');
  }

  /* ------------------------------------------------------------------ */
  /* Tooltip                                                             */
  /* ------------------------------------------------------------------ */

  let tipVisible = false;

  function tipRow(label, value, color) {
    return '<div class="tt-row"><span>' + (color ? '<i style="background:' + color + '"></i>' : '') +
      label + '</span><b>' + value + '</b></div>';
  }

  function tipCard(title, rows) {
    return '<div class="tt-title">' + title + '</div>' + rows.map((r) => tipRow(r[0], r[1], r[2])).join('');
  }

  function showTip(e) {
    const host = e.target.closest ? e.target.closest('[data-tip]') : null;
    if (!host) return;
    const html = host.getAttribute('data-tip');
    if (!html) return;
    els.tooltip.innerHTML = html;
    els.tooltip.classList.add('show');
    els.tooltip.setAttribute('aria-hidden', 'false');
    tipVisible = true;
    moveTip(e);
  }

  function moveTip(e) {
    if (!tipVisible) return;
    const half = els.tooltip.offsetWidth / 2 + 10;
    const x = Math.min(Math.max(e.clientX, half), window.innerWidth - half);
    const y = Math.min(Math.max(e.clientY, els.tooltip.offsetHeight + 18), window.innerHeight - 10);
    els.tooltip.style.left = x + 'px';
    els.tooltip.style.top = y + 'px';
  }

  function hideTip() {
    tipVisible = false;
    els.tooltip.classList.remove('show');
    els.tooltip.setAttribute('aria-hidden', 'true');
  }

  document.addEventListener('pointerover', showTip);
  document.addEventListener('pointermove', moveTip);
  document.addEventListener('pointerout', (e) => {
    const from = e.target.closest ? e.target.closest('[data-tip]') : null;
    if (!from) return;
    const to = e.relatedTarget && e.relatedTarget.closest ? e.relatedTarget.closest('[data-tip]') : null;
    if (!to) hideTip();
  });
  window.addEventListener('scroll', hideTip, true);

  /* ------------------------------------------------------------------ */
  /* Legends                                                             */
  /* ------------------------------------------------------------------ */

  function setLegend(el, items) {
    el.innerHTML = items.map((item) => item.dash
      ? '<span class="legend-item"><span class="legend-dash"></span>' + item.label + '</span>'
      : '<span class="legend-item"><span class="legend-dot" style="background:' + item.color + '"></span>' + item.label + '</span>',
    ).join('');
  }

  /* ------------------------------------------------------------------ */
  /* KPI cards                                                           */
  /* ------------------------------------------------------------------ */

  function chip(text, tone) {
    return { text, tone: tone || 'flat' };
  }

  function toneFor(diff, higherIsBetter) {
    if (state.scenario === 1) return 'flat';
    if (diff == null || Math.abs(diff) < 0.05) return 'flat';
    return (diff > 0) === higherIsBetter ? 'good' : 'bad';
  }

  function renderKpis(cards) {
    els.kpiGrid.innerHTML = cards.map((card) => `
      <article class="kpi" style="--kpi-accent:${card.accent}">
        <div class="kpi-head">
          <span class="kpi-label">${card.label}</span>
          <span class="kpi-dot" aria-hidden="true"></span>
        </div>
        <div class="kpi-value">${card.value}</div>
        <div class="kpi-meta">${card.meta}</div>
        <div class="kpi-chips">${card.chips.map((c) => `<span class="delta ${c.tone}">${c.text}</span>`).join('')}</div>
        <div class="kpi-spark"></div>
      </article>`).join('');

    els.kpiGrid.querySelectorAll('.kpi-spark').forEach((el, i) => {
      Charts.sparkline(el, { values: cards[i].spark, color: cards[i].accent });
    });

    if (!els.kpiGrid.classList.contains('settled')) {
      requestAnimationFrame(() => els.kpiGrid.classList.add('settled'));
    }
  }

  /* ------------------------------------------------------------------ */
  /* Main render                                                         */
  /* ------------------------------------------------------------------ */

  function render() {
    const colors = palette();
    const mis = periodMonths(state.period);
    if (!mis.length) return;

    const mainAgg = buildAgg(state.region, state.segment, state.scenario);
    const otherAgg = buildAgg(state.region, state.segment, 1 - state.scenario);
    const actualAgg = state.scenario === 0 ? mainAgg : buildAgg(state.region, state.segment, 0);
    const budgetAgg = state.scenario === 1 ? mainAgg : otherAgg;

    const cur = totalsFor(mainAgg, mis);
    const other = totalsFor(otherAgg, mis);
    const actual = totalsFor(actualAgg, mis);
    const budget = totalsFor(budgetAgg, mis);

    const priorMis = priorMonths(state.period, mis);
    const prior = priorMis ? totalsFor(mainAgg, priorMis) : null;
    const hasPrior = !!prior;

    const canYoY = mis.every((mi) => mi >= 12);
    const yoyMis = canYoY ? mis.map((mi) => mi - 12) : null;
    const yoyActual = canYoY ? totalsFor(actualAgg, yoyMis) : null;
    let growth = yoyActual && yoyActual.rev ? actual.rev / yoyActual.rev - 1 : null;
    let growthBasis = 'period';
    /* Long ranges fall back to trailing-twelve-months growth so Rule of 40
       still has a meaningful basis when the window is longer than a year. */
    if (growth == null && mis.length >= 24) {
      const last12 = mis.slice(-12);
      const prev12 = last12.map((mi) => mi - 12);
      const lastRev = totalsFor(actualAgg, last12).rev;
      const prevRev = totalsFor(actualAgg, prev12).rev;
      if (prevRev) {
        growth = lastRev / prevRev - 1;
        growthBasis = 'ltm';
      }
    }
    const r40 = growth == null ? null : growth * 100 + actual.om * 100;
    const targetMonth = mis[mis.length - 1];

    const monthly = mis.map((mi) => monthTotals(mainAgg, mi));
    const monthlyValues = (key) => monthly.map((m) => m[key]);

    const r40Series = mis.map((mi) => {
      if (mi < 12) return null;
      const prev = mainAgg.rev[mi - 12];
      if (!prev) return null;
      return (mainAgg.rev[mi] / prev - 1) * 100 + monthTotals(mainAgg, mi).om * 100;
    });

    /* ---------------- context strip ---------------- */
    els.contextPeriod.textContent = periodLabel(mis) + ' · ' + mis.length + ' months';
    els.contextScope.textContent = scopeName(state.region, state.segment);
    let scopeFacts = 0;
    for (let i = 0; i < FACTS.length; i++) {
      const f = FACTS[i];
      if (state.region >= 0 && f[1] !== state.region) continue;
      if (state.segment >= 0 && f[2] !== state.segment) continue;
      scopeFacts++;
    }
    els.contextMeta.innerHTML =
      '<span class="badge ' + (state.scenario ? 'budget' : '') + '">' + (state.scenario ? 'Budget' : 'Actuals') + '</span>' +
      '<span>' + scopeFacts.toLocaleString() + ' GL rows</span><span>USD</span>';

    /* ---------------- KPI cards ---------------- */
    const crossLabel = state.scenario === 0 ? 'vs plan' : 'vs actual';
    const crossPct = (a, b) => (b ? ((a - b) / Math.abs(b)) * 100 : null);
    const crossPts = (a, b) => (a - b) * 100;

    const priorLabel = state.period === 'YTD' || state.period === 'FY2025' ? 'vs last year' : 'vs prior';
    const revDelta = hasPrior ? crossPct(cur.rev, prior.rev) : null;
    const expDelta = hasPrior ? crossPct(cur.expenses, prior.expenses) : null;
    const gmDelta = hasPrior ? crossPts(cur.gm, prior.gm) : null;
    const omDelta = hasPrior ? crossPts(cur.om, prior.om) : null;
    const netDelta = hasPrior ? crossPct(cur.net, prior.net) : null;

    const crossRev = crossPct(cur.rev, other.rev);
    const crossExp = crossPct(cur.expenses, other.expenses);
    const crossGm = crossPts(cur.gm, other.gm);
    const crossOm = crossPts(cur.om, other.om);
    const crossNet = crossPct(cur.net, other.net);

    const cards = [
      {
        label: 'Revenue',
        value: money(cur.rev),
        meta: 'Total recognised revenue',
        accent: colors.accent,
        spark: monthlyValues('rev'),
        chips: [
          revDelta == null ? chip('no prior period', 'flat') : chip(signedPct(revDelta) + ' ' + priorLabel, toneFor(revDelta, true)),
          chip(signedPct(crossRev) + ' ' + crossLabel, toneFor(crossRev, true)),
        ],
      },
      {
        label: 'Total expenses',
        value: money(cur.expenses),
        meta: 'COGS + operating expenses',
        accent: colors.rose,
        spark: monthlyValues('expenses'),
        chips: [
          expDelta == null ? chip('no prior period', 'flat') : chip(signedPct(expDelta) + ' ' + priorLabel, toneFor(expDelta, false)),
          chip(signedPct(crossExp) + ' ' + crossLabel, toneFor(crossExp, false)),
        ],
      },
      {
        label: 'Gross margin',
        value: pct(cur.gm),
        meta: 'Gross profit ÷ revenue',
        accent: colors.blue,
        spark: monthlyValues('gm'),
        chips: [
          gmDelta == null ? chip('no prior period', 'flat') : chip(signedPts(gmDelta) + ' ' + priorLabel, toneFor(gmDelta, true)),
          chip(signedPts(crossGm) + ' ' + crossLabel, toneFor(crossGm, true)),
        ],
      },
      {
        label: 'Operating margin',
        value: pct(cur.om),
        meta: 'Operating profit ÷ revenue',
        accent: colors.violet,
        spark: monthlyValues('om'),
        chips: [
          omDelta == null ? chip('no prior period', 'flat') : chip(signedPts(omDelta) + ' ' + priorLabel, toneFor(omDelta, true)),
          chip(signedPts(crossOm) + ' ' + crossLabel, toneFor(crossOm, true)),
        ],
      },
      {
        label: 'Net profit',
        value: money(cur.net),
        meta: pct(cur.nm) + ' net margin · after ' + Math.round(TAX * 100) + '% tax',
        accent: colors.cyan,
        spark: monthlyValues('net'),
        chips: [
          netDelta == null ? chip('no prior period', 'flat') : chip(signedPct(netDelta) + ' ' + priorLabel, toneFor(netDelta, true)),
          chip(signedPct(crossNet) + ' ' + crossLabel, toneFor(crossNet, true)),
        ],
      },
      {
        label: 'Rule of 40',
        value: r40 == null ? '—' : r40.toFixed(1),
        meta: growth == null ? 'YoY growth + operating margin'
          : pct(growth) + ' ' + (growthBasis === 'ltm' ? 'LTM ' : '') + 'growth + ' + pct(actual.om) + ' margin',
        accent: colors.amber,
        spark: r40Series,
        chips: (() => {
          const t = targetValue('rule_of_40', targetMonth);
          const delta = r40 == null || t == null ? null : r40 - t;
          return [
            chip(r40 == null ? 'no growth basis' : delta == null ? 'target n/a' : signedPts(delta) + ' vs target',
              toneFor(delta, true)),
            chip(growth == null ? 'prior year n/a'
              : signedPct(growth * 100) + (growthBasis === 'ltm' ? ' LTM YoY' : ' YoY'), 'flat'),
          ];
        })(),
      },
    ];
    renderKpis(cards);

    /* ---------------- chart 1: revenue / expenses / profit ---------------- */
    const labels = mis.map((mi) => MONTHS_SHORT[mi]);
    setLegend(els.legendTrend, [
      { label: 'Revenue', color: colors.accent },
      { label: 'Expenses', color: colors.rose },
      { label: 'Operating profit', color: colors.blue },
    ]);
    Charts.combo(els.chartTrend, {
      labels,
      series: [
        { name: 'Revenue', type: 'bar', color: colors.accent, data: mis.map((mi) => mainAgg.rev[mi]) },
        { name: 'Expenses', type: 'bar', color: colors.rose, data: mis.map((mi) => mainAgg.cogs[mi] + mainAgg.opex[mi]) },
        { name: 'Operating profit', type: 'line', color: colors.blue, data: mis.map((mi) => mainAgg.rev[mi] - mainAgg.cogs[mi] - mainAgg.opex[mi]) },
      ],
      yFormat: moneyAxis,
      tip: (i) => {
        const mi = mis[i];
        const rev = mainAgg.rev[mi];
        const cogs = mainAgg.cogs[mi];
        const opex = mainAgg.opex[mi];
        const op = rev - cogs - opex;
        return tipCard(MONTHS[mi].label, [
          ['Revenue', money(rev, 2), colors.accent],
          ['Cost of revenue', money(cogs, 2), colors.rose],
          ['Operating expenses', money(opex, 2), colors.amber],
          ['Operating profit', money(op, 2), colors.blue],
          ['Operating margin', rev ? pct(op / rev) : '—'],
        ]);
      },
    });

    /* ---------------- chart 2: margin trend ---------------- */
    setLegend(els.legendMargin, [
      { label: 'Gross margin', color: colors.blue },
      { label: 'Operating margin', color: colors.violet },
      { label: 'Targets', dash: true },
    ]);
    Charts.lines(els.chartMargin, {
      labels,
      series: [
        { name: 'Gross margin', data: mis.map((mi) => monthTotals(mainAgg, mi).gm), color: colors.blue, area: true },
        { name: 'Operating margin', data: mis.map((mi) => monthTotals(mainAgg, mi).om), color: colors.violet },
        { name: 'GM target', data: mis.map((mi) => targetFraction('gross_margin_pct', mi)), color: colors.muted, dash: '4 4', width: 1.4, dots: false },
        { name: 'OM target', data: mis.map((mi) => targetFraction('operating_margin_pct', mi)), color: colors.muted, dash: '2 3', width: 1.4, dots: false },
      ],
      yFormat: (v) => Math.round(v * 100) + '%',
      tip: (i) => {
        const mi = mis[i];
        const m = monthTotals(mainAgg, mi);
        return tipCard(MONTHS[mi].label, [
          ['Gross margin', pct(m.gm), colors.blue],
          ['Operating margin', pct(m.om), colors.violet],
          ['GM target', pct(targetFraction('gross_margin_pct', mi)), colors.muted],
          ['OM target', pct(targetFraction('operating_margin_pct', mi)), colors.muted],
        ]);
      },
    });

    /* ---------------- chart 3: actual vs plan ---------------- */
    setLegend(els.legendPlan, [
      { label: 'Actual', color: colors.accent },
      { label: 'Budget', color: colors.blue, dash: true },
    ]);
    Charts.combo(els.chartPlan, {
      labels,
      series: [
        { name: 'Actual', type: 'bar', color: colors.accent, data: mis.map((mi) => actualAgg.rev[mi]) },
        { name: 'Budget', type: 'line', color: colors.blue, dash: '4 4', data: mis.map((mi) => budgetAgg.rev[mi]) },
      ],
      yFormat: moneyAxis,
      tip: (i) => {
        const mi = mis[i];
        const a = actualAgg.rev[mi];
        const b = budgetAgg.rev[mi];
        return tipCard(MONTHS[mi].label, [
          ['Actual revenue', money(a, 2), colors.accent],
          ['Budget revenue', money(b, 2), colors.blue],
          ['Variance', (b ? signedPct(((a - b) / b) * 100) : '—')],
          ['Attainment', b ? pct(a / b) : '—'],
        ]);
      },
    });

    /* ---------------- chart 4: expense mix ---------------- */
    const expenseItems = EXPENSE_ACCOUNTS.map((ai) => ({
      label: ACCOUNTS[ai].name,
      value: cur.byAccount[ai],
      color: ACCOUNT_COLORS[ACCOUNTS[ai].id] || colors.slate,
    })).filter((d) => d.value > 0).sort((a, b) => b.value - a.value);

    const expenseTotal = expenseItems.reduce((sum, d) => sum + d.value, 0) || 1;
    if (!expenseItems.length) {
      els.chartMix.innerHTML = '<div class="chart-empty">No expenses</div>';
      els.legendMix.innerHTML = '';
    } else {
      Charts.donut(els.chartMix, {
        items: expenseItems.map((d) => Object.assign({}, d, {
          tip: tipCard(d.label, [
            ['Amount', money(d.value, 2)],
            ['Share of expenses', pct(d.value / expenseTotal)],
          ]),
        })),
        centerLabel: 'Expenses',
        centerValue: money(cur.expenses),
      });
      els.legendMix.innerHTML = expenseItems.map((d) => `
        <li>
          <span class="legend-dot" style="background:${d.color}"></span>
          <span class="legend-name" title="${d.label}">${d.label}</span>
          <span class="legend-val">${state.mixPct ? pct(d.value / expenseTotal) : money(d.value)}</span>
        </li>`).join('');
    }

    /* ---------------- region bars ---------------- */
    const regionRows = REGIONS.map((region, ri) => {
      const agg = buildAgg(ri, state.segment, state.scenario);
      const totals = totalsFor(agg, mis);
      const priorTotals = canYoY ? totalsFor(agg, yoyMis) : null;
      return {
        ri,
        name: region.name,
        totals,
        growth: priorTotals && priorTotals.rev ? totals.rev / priorTotals.rev - 1 : null,
      };
    });
    const regionRevenueSum = regionRows.reduce((sum, r) => sum + r.totals.rev, 0) || 1;
    const regionMax = Math.max(...regionRows.map((r) => r.totals.rev), 1);

    els.regionBars.innerHTML = regionRows.map((r) => {
      const share = r.totals.rev / regionRevenueSum;
      const cls = state.region === r.ri ? ' active' : state.region >= 0 ? ' dim' : '';
      const growthCls = r.growth == null ? 'na' : r.growth >= 0 ? 'up' : 'down';
      return `
        <div class="region-row${cls}">
          <div class="region-name">${r.name}<small>${pct(share)} of revenue</small></div>
          <div class="region-track"><div class="region-fill" style="width:${Math.max(2, (r.totals.rev / regionMax) * 100)}%"></div></div>
          <div class="region-value">${money(r.totals.rev)}</div>
          <span class="growth ${growthCls}">${r.growth == null ? '—' : signedPct(r.growth * 100)}</span>
        </div>`;
    }).join('');

    /* ---------------- KPI scorecard (always actuals) ---------------- */
    els.scorecardMonth.textContent = 'Targets · ' + MONTHS[targetMonth].label;
    const scoreDefs = [
      {
        label: 'Revenue growth', hint: growthBasis === 'ltm' ? 'Trailing twelve months' : 'Year over year',
        value: growth, target: targetValue('revenue_growth_yoy_pct', targetMonth) == null ? null : targetValue('revenue_growth_yoy_pct', targetMonth) / 100,
        direction: 'higher', tolerance: 0.02,
        format: (v) => pct(v), formatTarget: (v) => pct(v),
        spark: null,
      },
      {
        label: 'Gross margin', hint: 'Gross profit ÷ revenue',
        value: actual.gm, target: targetFraction('gross_margin_pct', targetMonth),
        direction: 'higher', tolerance: 0.01,
        format: (v) => pct(v), formatTarget: (v) => pct(v),
      },
      {
        label: 'Operating margin', hint: 'Operating profit ÷ revenue',
        value: actual.om, target: targetFraction('operating_margin_pct', targetMonth),
        direction: 'higher', tolerance: 0.01,
        format: (v) => pct(v), formatTarget: (v) => pct(v),
      },
      {
        label: 'Net margin', hint: 'Net profit ÷ revenue',
        value: actual.nm, target: targetFraction('net_margin_pct', targetMonth),
        direction: 'higher', tolerance: 0.01,
        format: (v) => pct(v), formatTarget: (v) => pct(v),
      },
      {
        label: 'Opex ratio', hint: 'Operating expenses ÷ revenue',
        value: actual.opexRatio, target: targetFraction('opex_ratio_pct', targetMonth),
        direction: 'lower', tolerance: 0.01,
        format: (v) => pct(v), formatTarget: (v) => pct(v),
      },
      {
        label: 'Rule of 40', hint: 'Growth + operating margin',
        value: r40, target: targetValue('rule_of_40', targetMonth),
        direction: 'higher', tolerance: 2,
        format: (v) => v.toFixed(1), formatTarget: (v) => v.toFixed(1),
      },
    ];

    els.scorecard.innerHTML = scoreDefs.map((def) => {
      const status = statusOf(def.value, def.target, def.direction, def.tolerance);
      const scale = Math.max(def.value || 0, def.target || 0) * 1.25 || 1;
      const fill = Math.min(100, Math.max(0, ((def.value || 0) / scale) * 100));
      const marker = Math.min(100, Math.max(0, ((def.target || 0) / scale) * 100));
      return `
        <div class="score-row">
          <div class="score-name">${def.label}<small>${def.hint}</small></div>
          <div class="score-value">${def.value == null ? '—' : def.format(def.value)}</div>
          <div class="score-target">target ${def.target == null ? '—' : def.formatTarget(def.target)}</div>
          <span class="status ${status}">${STATUS_LABEL[status]}</span>
          <div class="score-bar"><i class="${status}" style="width:${fill}%;background:${statusGradient(status, colors)}"></i><b style="left:${marker}%"></b></div>
        </div>`;
    }).join('');

    /* ---------------- insights ---------------- */
    const actualRegions = REGIONS.map((region, ri) => {
      const agg = buildAgg(ri, state.segment, 0);
      const totals = totalsFor(agg, mis);
      const priorTotals = canYoY ? totalsFor(agg, yoyMis) : null;
      return {
        name: region.name,
        totals,
        growth: priorTotals && priorTotals.rev ? totals.rev / priorTotals.rev - 1 : null,
      };
    });

    const topRegion = actualRegions.slice().sort((a, b) => (b.growth == null ? -Infinity : b.growth) - (a.growth == null ? -Infinity : a.growth))[0];
    const largestRegion = actualRegions.slice().sort((a, b) => b.totals.rev - a.totals.rev)[0];

    const largestExpenseAccount = ACCOUNTS.map((a, ai) => ({ ai, name: a.name, value: actual.byAccount[ai] }))
      .filter((d) => TYPE_CODE[d.ai] !== 0)
      .sort((a, b) => b.value - a.value)[0];

    const avgHeads = averageHeadcount(mis, state.region);
    const arrPerEmployee = avgHeads ? (actual.rev / mis.length) * 12 / avgHeads : null;
    const expenseShare = largestExpenseAccount && actual.expenses ? largestExpenseAccount.value / actual.expenses : null;
    const omVsPlan = (actual.om - budget.om) * 100;

    const insightText = [];
    if (growth != null) {
      const growthRev = growthBasis === 'ltm' ? totalsFor(actualAgg, mis.slice(-12)).rev : actual.rev;
      insightText.push({
        tag: 'Growth',
        icon: ICON_TREND,
        html: `<strong>${pct(growth)} revenue growth</strong> ` +
          (growthBasis === 'ltm' ? 'over the trailing twelve months' : 'year over year') +
          ` to <strong>${money(growthRev)}</strong>. ` +
          (topRegion.growth != null
            ? `${topRegion.name} leads with ${pct(topRegion.growth)} growth, ${pct(topRegion.totals.rev / (actual.rev || 1))} of revenue.`
            : `${largestRegion.name} is the largest region at ${pct(largestRegion.totals.rev / (actual.rev || 1))} of revenue.`),
      });
    } else {
      insightText.push({
        tag: 'Revenue',
        icon: ICON_TREND,
        html: `<strong>${money(actual.rev)}</strong> of revenue in the selected period. ` +
          `${largestRegion.name} contributes <strong>${pct(largestRegion.totals.rev / (actual.rev || 1))}</strong>, the largest regional share.`,
      });
    }

    insightText.push({
      tag: 'Profitability',
      icon: ICON_TARGET,
      html: `<strong>${pct(actual.om)} operating margin</strong>, ${omVsPlan >= 0 ? 'ahead of' : 'behind'} plan by ` +
        `<strong>${Math.abs(omVsPlan).toFixed(1)} pts</strong>. Gross margin is ${pct(actual.gm)} and net margin ${pct(actual.nm)}.`,
    });

    if (largestExpenseAccount) {
      insightText.push({
        tag: 'Cost base',
        icon: ICON_COST,
        html: `<strong>${largestExpenseAccount.name}</strong> is the largest cost line at ${pct(expenseShare)} of expenses ` +
          `(${money(largestExpenseAccount.value)}). ARR per employee is <strong>${money(arrPerEmployee)}</strong>.`,
      });
    }

    els.insights.innerHTML = insightText.map((item) => `
      <div class="insight">
        <div class="insight-icon">${item.icon}</div>
        <div class="insight-body">
          <span class="insight-tag">${item.tag} · actuals</span>
          <p>${item.html}</p>
        </div>
      </div>`).join('');

    /* ---------------- P&L table ---------------- */
    const scenarioLabel = state.scenario === 0 ? 'Actual' : 'Budget';
    els.tableSubtitle.textContent = periodLabel(mis) + ' · ' + mis.length + ' months · ' + scenarioLabel +
      ' · ' + scopeName(state.region, state.segment);
    els.tableNote.textContent = 'Δ = operating profit variance vs ' + (state.scenario === 0 ? 'plan' : 'actual');

    const columns = ['Month', 'Revenue', 'COGS', 'Gross profit', 'GM %', 'Opex', 'Op profit', 'OM %', 'Net profit', 'NM %',
      'Δ Op vs ' + (state.scenario === 0 ? 'plan' : 'actual')];
    els.table.querySelector('thead').innerHTML = '<tr>' + columns.map((c) => `<th scope="col">${c}</th>`).join('') + '</tr>';

    const tableRows = monthly.slice().reverse().map((m) => {
      const otherRev = otherAgg.rev[m.mi];
      const otherOp = otherRev - otherAgg.cogs[m.mi] - otherAgg.opex[m.mi];
      const variance = otherOp ? ((m.op - otherOp) / Math.abs(otherOp)) * 100 : null;
      const varianceCls = variance == null || state.scenario === 1 ? 'muted' : variance >= 0 ? 'pos' : 'neg';
      return `<tr>
        <td>${MONTHS[m.mi].label}</td>
        <td>${money(m.rev, 2)}</td>
        <td>${money(m.cogs, 2)}</td>
        <td>${money(m.gross, 2)}</td>
        <td>${pct(m.gm)}</td>
        <td>${money(m.opex, 2)}</td>
        <td>${money(m.op, 2)}</td>
        <td>${pct(m.om)}</td>
        <td>${money(m.net, 2)}</td>
        <td>${pct(m.nm)}</td>
        <td class="${varianceCls}">${variance == null ? '—' : signedPct(variance)}</td>
      </tr>`;
    }).join('');
    els.table.querySelector('tbody').innerHTML = tableRows;

    const totalVariance = other.op ? ((cur.op - other.op) / Math.abs(other.op)) * 100 : null;
    const totalVarianceCls = totalVariance == null || state.scenario === 1 ? 'muted' : totalVariance >= 0 ? 'pos' : 'neg';
    els.table.querySelector('tfoot').innerHTML = `<tr>
      <td>Total / average</td>
      <td>${money(cur.rev, 2)}</td>
      <td>${money(cur.cogs, 2)}</td>
      <td>${money(cur.gross, 2)}</td>
      <td>${pct(cur.gm)}</td>
      <td>${money(cur.opex, 2)}</td>
      <td>${money(cur.op, 2)}</td>
      <td>${pct(cur.om)}</td>
      <td>${money(cur.net, 2)}</td>
      <td>${pct(cur.nm)}</td>
      <td class="${totalVarianceCls}">${totalVariance == null ? '—' : signedPct(totalVariance)}</td>
    </tr>`;
  }

  function averageHeadcount(mis, region) {
    const rows = META.headcount;
    let total = 0;
    for (const mi of mis) {
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        if (row[0] === mi && (region < 0 || row[1] === region)) total += row[2];
      }
    }
    return mis.length ? total / mis.length : 0;
  }

  const STATUS_LABEL = { on: 'On track', risk: 'At risk', off: 'Off track', na: 'No data' };

  function statusOf(value, target, direction, tolerance) {
    if (value == null || target == null) return 'na';
    const gap = direction === 'higher' ? value - target : target - value;
    if (gap >= 0) return 'on';
    if (gap >= -tolerance) return 'risk';
    return 'off';
  }

  function statusGradient(status, colors) {
    if (status === 'on') return 'linear-gradient(90deg, ' + colors.accent + ', ' + colors.cyan + ')';
    if (status === 'risk') return 'linear-gradient(90deg, ' + colors.amber + ', ' + colors.rose + ')';
    if (status === 'off') return 'linear-gradient(90deg, ' + colors.rose + ', ' + colors.violet + ')';
    return 'linear-gradient(90deg, ' + colors.slate + ', ' + colors.slate + ')';
  }

  /* ------------------------------------------------------------------ */
  /* Icons                                                               */
  /* ------------------------------------------------------------------ */

  const ICON_TREND = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 17l6-6 4 4 7-8"/><path d="M15 7h5v5"/></svg>';
  const ICON_TARGET = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="13" r="8"/><circle cx="11" cy="13" r="4"/><path d="M11 13l8-8"/></svg>';
  const ICON_COST = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 2v20"/><path d="M17 6.5H9.5a2.75 2.75 0 000 5.5h5a2.75 2.75 0 010 5.5H7"/></svg>';
  const ICON_SUN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4"/></svg>';
  const ICON_MOON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A8.5 8.5 0 1111.2 3a7 7 0 009.8 9.8z"/></svg>';

  /* ------------------------------------------------------------------ */
  /* Theme                                                               */
  /* ------------------------------------------------------------------ */

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    els.themeToggle.innerHTML = theme === 'dark' ? ICON_SUN : ICON_MOON;
    els.themeToggle.setAttribute('aria-label', theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
    try { localStorage.setItem('nwc-theme', theme); } catch (err) { /* ignore */ }
  }

  /* ------------------------------------------------------------------ */
  /* Controls                                                            */
  /* ------------------------------------------------------------------ */

  function syncPressed(container, selector, attribute, value) {
    container.querySelectorAll(selector).forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset[attribute] === String(value)));
    });
  }

  els.periodControl.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-period]');
    if (!btn) return;
    state.period = btn.dataset.period;
    syncPressed(els.periodControl, 'button', 'period', state.period);
    render();
  });

  els.scenarioControl.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-scenario]');
    if (!btn) return;
    state.scenario = Number(btn.dataset.scenario);
    syncPressed(els.scenarioControl, 'button', 'scenario', state.scenario);
    render();
  });

  els.regionFilter.addEventListener('change', () => {
    state.region = Number(els.regionFilter.value);
    render();
  });

  els.segmentFilter.addEventListener('change', () => {
    state.segment = Number(els.segmentFilter.value);
    render();
  });

  els.mixToggle.addEventListener('click', () => {
    state.mixPct = !state.mixPct;
    els.mixToggle.setAttribute('aria-pressed', String(state.mixPct));
    els.mixToggle.textContent = state.mixPct ? 'Show $' : 'Show %';
    render();
  });

  els.themeToggle.addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    render();
  });

  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(render, 180);
  });

  /* ------------------------------------------------------------------ */
  /* Boot                                                                */
  /* ------------------------------------------------------------------ */

  els.regionFilter.innerHTML = '<option value="-1">All regions</option>' +
    REGIONS.map((r, i) => `<option value="${i}">${r.name}</option>`).join('');
  els.segmentFilter.innerHTML = '<option value="-1">All segments</option>' +
    SEGMENTS.map((s, i) => `<option value="${i}">${s.name}</option>`).join('');

  let savedTheme = 'dark';
  try {
    const saved = localStorage.getItem('nwc-theme');
    if (saved === 'light' || saved === 'dark') savedTheme = saved;
  } catch (err) { /* ignore */ }
  applyTheme(savedTheme);
  render();
})();
