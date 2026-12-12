/**
 * Generates a deterministic, realistic demo dataset for the
 * Northwind Cloud financial performance dashboard.
 *
 * Outputs:
 *   sql/02_seed.sql            -> loadable seed data (SQLite/DuckDB/Postgres)
 *   data/exports/*.csv         -> star-schema CSVs for Power BI "Get Data"
 *   web/data/finance.json      -> dataset consumed by the website
 *   web/data/finance.js        -> same payload as a plain script (file:// friendly)
 *
 * Run: node scripts/generate_data.mjs
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const SQL_DIR = join(ROOT, 'sql');
const DATA_DIR = join(ROOT, 'data');
const EXPORT_DIR = join(DATA_DIR, 'exports');
const WEB_DIR = join(ROOT, 'web', 'data');
for (const dir of [SQL_DIR, DATA_DIR, EXPORT_DIR, WEB_DIR]) mkdirSync(dir, { recursive: true });

/* ------------------------------------------------------------------ */
/* Deterministic RNG                                                    */
/* ------------------------------------------------------------------ */
let seed = 20261212;
function rand() {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const jitter = (pct) => 1 + (rand() * 2 - 1) * pct;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round0 = (v) => Math.round(v);

/* ------------------------------------------------------------------ */
/* Dimensions                                                          */
/* ------------------------------------------------------------------ */
const MONTH_NAMES = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const MONTH_SHORT = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const DAY_NAMES = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];

const N_MONTHS = 35; // Jan 2024 .. Nov 2026
const months = [];
for (let i = 0; i < N_MONTHS; i++) {
  const d = new Date(Date.UTC(2024, i, 1));
  months.push({
    index: i,
    key: d.getUTCFullYear() * 100 + d.getUTCMonth() + 1,
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    label: `${MONTH_NAMES[d.getUTCMonth()]} ${d.getUTCFullYear()}`,
    short: `${MONTH_SHORT[d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(2)}`,
  });
}

const regions = [
  { id: 'NA',    name: 'North America', macro: 'Americas', share: 0.44, drift: 1.0008, gmAdj:  0.010 },
  { id: 'EMEA',  name: 'EMEA',          macro: 'Europe',   share: 0.26, drift: 0.9995, gmAdj:  0.005 },
  { id: 'APAC',  name: 'APAC',          macro: 'Asia',     share: 0.21, drift: 1.0045, gmAdj: -0.022 },
  { id: 'LATAM', name: 'LATAM',         macro: 'Americas', share: 0.09, drift: 1.0025, gmAdj: -0.008 },
];

const segments = [
  { id: 'ENT', name: 'Enterprise', tier: 'Enterprise', share: 0.50, drift:  0.0010, gmBase: 0.705 },
  { id: 'MID', name: 'Mid-Market', tier: 'Mid-Market', share: 0.34, drift:  0.0000, gmBase: 0.625 },
  { id: 'SMB', name: 'SMB',        tier: 'SMB',        share: 0.16, drift: -0.0010, gmBase: 0.555 },
];

const accounts = [
  { id: 'REV_SUB',     name: 'Subscription',           type: 'Revenue', group: 'Recurring revenue',     sort: 1 },
  { id: 'REV_SVC',     name: 'Professional Services',  type: 'Revenue', group: 'Services revenue',      sort: 2 },
  { id: 'REV_LIC',     name: 'Perpetual Licensing',    type: 'Revenue', group: 'Non-recurring revenue', sort: 3 },
  { id: 'COGS_CLOUD',  name: 'Cloud Infrastructure',   type: 'COGS',    group: 'Cost of revenue',       sort: 4 },
  { id: 'COGS_SUPPORT',name: 'Support Delivery',       type: 'COGS',    group: 'Cost of revenue',       sort: 5 },
  { id: 'COGS_PAY',    name: 'Payment Processing',     type: 'COGS',    group: 'Cost of revenue',       sort: 6 },
  { id: 'OPEX_SM',     name: 'Sales & Marketing',      type: 'Opex',    group: 'Operating expense',     sort: 7 },
  { id: 'OPEX_RD',     name: 'Research & Development', type: 'Opex',    group: 'Operating expense',     sort: 8 },
  { id: 'OPEX_GA',     name: 'General & Administrative', type: 'Opex',  group: 'Operating expense',     sort: 9 },
  { id: 'OPEX_CS',     name: 'Customer Success',       type: 'Opex',    group: 'Operating expense',     sort: 10 },
];
const ACCOUNT_TYPE = Object.fromEntries(accounts.map((a, i) => [a.id, i]));
const REV = 0, COGS = 1, OPEX = 2;

/* Seasonality, normalised so it does not drift the growth curve. */
const rawSeasonal = [0.94, 0.96, 1.02, 1.00, 1.01, 1.03, 1.00, 0.99, 1.02, 1.05, 1.07, 1.12];
const seasonalMean = rawSeasonal.reduce((a, b) => a + b, 0) / 12;
const seasonal = rawSeasonal.map((v) => v / seasonalMean);

/* ------------------------------------------------------------------ */
/* Fact generation                                                     */
/* ------------------------------------------------------------------ */
const REVENUE_BIAS = { NA: 0.015, EMEA: -0.006, APAC: 0.022, LATAM: 0.004 };
const COGS_BIAS    = { NA: 0.008, EMEA:  0.012, APAC: -0.014, LATAM: 0.004 };
const OPEX_BIAS    = { NA: 0.006, EMEA:  0.012, APAC: -0.016, LATAM: 0.005 };

function budgetBias(type, regionId, accountId) {
  let bias =
    type === 'Revenue' ? REVENUE_BIAS[regionId] :
    type === 'COGS'    ? COGS_BIAS[regionId] :
                         OPEX_BIAS[regionId];
  if (accountId === 'COGS_CLOUD' && regionId === 'APAC') bias += 0.02;
  if (accountId === 'OPEX_SM' && regionId === 'EMEA') bias += 0.02;
  if (accountId === 'OPEX_RD') bias += 0.004;
  return bias + (rand() * 2 - 1) * 0.01;
}

function normalizeWeights(values) {
  const sum = values.reduce((a, b) => a + b, 0);
  return values.map((v) => v / sum);
}

const BASE_MONTHLY_REVENUE = 2_900_000;
const facts = [];      // [monthIdx, regionIdx, segmentIdx, accountIdx, scenario, amount]
const headcountRows = [];

for (let t = 0; t < N_MONTHS; t++) {
  const m = months[t];
  const totalRevenue = BASE_MONTHLY_REVENUE * Math.pow(1.019, t) * seasonal[m.month - 1];

  const regionWeights = normalizeWeights(regions.map((r) => r.share * Math.pow(r.drift, t)));
  const segmentWeights = normalizeWeights(segments.map((s) => Math.max(0.05, s.share + s.drift * t)));

  for (let ri = 0; ri < regions.length; ri++) {
    const region = regions[ri];

    /* Headcount plan per region (used for revenue per employee / KPI views). */
    const totalHeads = 420 * Math.pow(1.0115, t) * jitter(0.01);
    const headcount = Math.round(totalHeads * normalizeWeights(regions.map((r) => r.share / 0.44 * (r.id === 'APAC' ? 1 + t * 0.004 : 1)))[ri]);
    headcountRows.push({
      monthIndex: t, regionIndex: ri, headcount,
      newHires: Math.round(headcount * 0.022 * jitter(0.25)),
      exits: Math.round(headcount * 0.011 * jitter(0.3)),
    });

    for (let si = 0; si < segments.length; si++) {
      const seg = segments[si];
      const revenue = totalRevenue * regionWeights[ri] * segmentWeights[si] * jitter(0.03);

      const gm = clamp(
        seg.gmBase + t * 0.0016 + region.gmAdj + (rand() - 0.5) * 0.018,
        0.50, 0.80,
      );
      const cogs = revenue * (1 - gm);
      const opexRatio = clamp(0.525 - 0.0015 * t + (rand() - 0.5) * 0.012, 0.38, 0.62);
      const opex = revenue * opexRatio;

      /* --- Revenue account split --- */
      let subW = 0.70 + t * 0.0012 + (si === 0 ? 0.035 : si === 2 ? -0.035 : 0) + (rand() - 0.5) * 0.01;
      let svcW = 0.20 - t * 0.0006 + (si === 0 ? -0.02 : si === 2 ? 0.025 : 0) + (rand() - 0.5) * 0.008;
      let licW = 1 - subW - svcW;
      const revWeights = normalizeWeights([subW, svcW, licW]);

      /* --- COGS split (APAC runs a heavier cloud footprint) --- */
      let cloudW = 0.615 + (region.id === 'APAC' ? 0.025 : 0) + (rand() - 0.5) * 0.01;
      let supportW = 0.275 + (rand() - 0.5) * 0.008;
      let payW = 1 - cloudW - supportW;
      const cogsWeights = normalizeWeights([cloudW, supportW, payW]);

      /* --- Opex split (R&D slowly gains share; S&M remains largest) --- */
      const opexWeights = normalizeWeights([
        0.43 - t * 0.0008 + (rand() - 0.5) * 0.006,
        0.27 + t * 0.0012 + (rand() - 0.5) * 0.005,
        0.16 - t * 0.0004 + (rand() - 0.5) * 0.004,
        0.14 + (rand() - 0.5) * 0.004,
      ]);

      const amounts = [
        revenue * revWeights[0], revenue * revWeights[1], revenue * revWeights[2],
        cogs * cogsWeights[0], cogs * cogsWeights[1], cogs * cogsWeights[2],
        opex * opexWeights[0], opex * opexWeights[1], opex * opexWeights[2], opex * opexWeights[3],
      ];

      for (let ai = 0; ai < accounts.length; ai++) {
        const account = accounts[ai];
        const actual = Math.max(0, round0(amounts[ai]));
        facts.push([t, ri, si, ai, 0, actual]);

        const budget = Math.max(0, round0(actual / (1 + budgetBias(account.type, region.id, account.id))));
        facts.push([t, ri, si, ai, 1, budget]);
      }
    }
  }
}
// Sort so the payload is grouped by scenario then month for nicer diffs.
facts.sort((a, b) => a[4] - b[4] || a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3]);

/* ------------------------------------------------------------------ */
/* Targets                                                             */
/* ------------------------------------------------------------------ */
const targets = [];
for (let t = 0; t < N_MONTHS; t++) {
  const m = months[t];
  const rows = [
    ['gross_margin_pct',  65.0 + 0.15 * t, 'higher'],
    ['operating_margin_pct', 14.2 + 0.25 * t, 'higher'],
    ['net_margin_pct',    10.6 + 0.19 * t, 'higher'],
    ['opex_ratio_pct',    50.0 - 0.06 * t, 'lower'],
    ['revenue_growth_yoy_pct', 24.0, 'higher'],
    ['rule_of_40',        40.0, 'higher'],
    ['budget_attainment_pct', 100.0, 'higher'],
  ];
  for (const [code, value, direction] of rows) {
    targets.push({ monthIndex: t, monthKey: m.key, code, value: Math.round(value * 10) / 10, direction });
  }
}

/* ------------------------------------------------------------------ */
/* Date dimension (daily grain, Jan 2024 - Dec 2026)                   */
/* ------------------------------------------------------------------ */
const dateRows = [];
for (let d = new Date(Date.UTC(2024, 0, 1)); d <= new Date(Date.UTC(2026, 11, 31)); d.setUTCDate(d.getUTCDate() + 1)) {
  const y = d.getUTCFullYear(), mo = d.getUTCMonth() + 1, day = d.getUTCDate();
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  dateRows.push({
    dateKey: y * 10000 + mo * 100 + day,
    date: `${y}-${String(mo).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    year: y, quarter: Math.ceil(mo / 3), month: mo,
    monthName: MONTH_NAMES[mo - 1], monthShort: MONTH_SHORT[mo - 1],
    day, dayName: DAY_NAMES[d.getUTCDay()], isMonthEnd: day === last ? 1 : 0,
    fiscalYear: y, fiscalQuarter: Math.ceil(mo / 3),
  });
}
const monthStartKey = (t) => {
  const m = months[t];
  return m.year * 10000 + m.month * 100 + 1;
};

/* ------------------------------------------------------------------ */
/* SQL seed                                                            */
/* ------------------------------------------------------------------ */
const esc = (s) => String(s).replace(/'/g, "''");
const chunk = (arr, size) => {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
};
let sql = `-- AUTO-GENERATED by scripts/generate_data.mjs. Do not edit by hand.\n`;
sql += `-- Demo dataset for Northwind Cloud, Jan 2024 - Nov 2026 (USD).\n\n`;

sql += `-- Date dimension -------------------------------------------------\n`;
for (const batch of chunk(dateRows, 300)) {
  sql += `INSERT INTO dim_date (date_key, full_date, year, quarter, month, month_name, month_short, day, day_name, is_month_end, fiscal_year, fiscal_quarter) VALUES\n`;
  sql += batch.map((r) =>
    `  (${r.dateKey}, '${r.date}', ${r.year}, ${r.quarter}, ${r.month}, '${r.monthName}', '${r.monthShort}', ${r.day}, '${r.dayName}', ${r.isMonthEnd}, ${r.fiscalYear}, ${r.fiscalQuarter})`,
  ).join(',\n') + ';\n';
}

sql += `\n-- Regions --------------------------------------------------------\n`;
sql += `INSERT INTO dim_region (region_id, region_name, macro_region) VALUES\n`;
sql += regions.map((r) => `  ('${r.id}', '${esc(r.name)}', '${esc(r.macro)}')`).join(',\n') + ';\n';

sql += `\n-- Segments -------------------------------------------------------\n`;
sql += `INSERT INTO dim_segment (segment_id, segment_name, segment_tier) VALUES\n`;
sql += segments.map((s) => `  ('${s.id}', '${esc(s.name)}', '${esc(s.tier)}')`).join(',\n') + ';\n';

sql += `\n-- Accounts -------------------------------------------------------\n`;
sql += `INSERT INTO dim_account (account_id, account_name, account_type, account_group, sort_order) VALUES\n`;
sql += accounts.map((a) => `  ('${a.id}', '${esc(a.name)}', '${a.type}', '${esc(a.group)}', ${a.sort})`).join(',\n') + ';\n';

sql += `\n-- Scenarios ------------------------------------------------------\n`;
sql += `INSERT INTO dim_scenario (scenario_id, scenario_name) VALUES ('Actual', 'Actual'), ('Budget', 'Plan / Budget');\n`;

sql += `\n-- Financial facts ------------------------------------------------\n`;
for (const batch of chunk(facts, 250)) {
  sql += `INSERT INTO fact_financials (date_key, region_id, segment_id, account_id, scenario_id, amount) VALUES\n`;
  sql += batch.map(([mi, ri, si, ai, scen, amount]) =>
    `  (${monthStartKey(mi)}, '${regions[ri].id}', '${segments[si].id}', '${accounts[ai].id}', '${scen === 0 ? 'Actual' : 'Budget'}', ${amount})`,
  ).join(',\n') + ';\n';
}

sql += `\n-- Headcount ------------------------------------------------------\n`;
for (const batch of chunk(headcountRows, 100)) {
  sql += `INSERT INTO fact_headcount (date_key, region_id, headcount, new_hires, exits) VALUES\n`;
  sql += batch.map((r) =>
    `  (${monthStartKey(r.monthIndex)}, '${regions[r.regionIndex].id}', ${r.headcount}, ${r.newHires}, ${r.exits})`,
  ).join(',\n') + ';\n';
}

sql += `\n-- KPI targets ----------------------------------------------------\n`;
for (const batch of chunk(targets, 200)) {
  sql += `INSERT INTO kpi_target (month_key, kpi_code, target_value, direction) VALUES\n`;
  sql += batch.map((r) => `  (${r.monthKey}, '${r.code}', ${r.value}, '${r.direction}')`).join(',\n') + ';\n';
}

writeFileSync(join(SQL_DIR, '02_seed.sql'), sql);

/* ------------------------------------------------------------------ */
/* CSV exports for Power BI                                            */
/* ------------------------------------------------------------------ */
const csvEscape = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
const toCsv = (headers, rows) =>
  [headers.join(','), ...rows.map((r) => r.map(csvEscape).join(','))].join('\n') + '\n';

writeFileSync(join(EXPORT_DIR, 'dim_date.csv'), toCsv(
  ['date_key', 'date', 'year', 'quarter', 'month', 'month_name', 'month_short', 'day', 'day_name', 'is_month_end', 'fiscal_year', 'fiscal_quarter'],
  dateRows.map((r) => [r.dateKey, r.date, r.year, r.quarter, r.month, r.monthName, r.monthShort, r.day, r.dayName, r.isMonthEnd, r.fiscalYear, r.fiscalQuarter]),
));
writeFileSync(join(EXPORT_DIR, 'dim_region.csv'), toCsv(['region_id', 'region_name', 'macro_region'], regions.map((r) => [r.id, r.name, r.macro])));
writeFileSync(join(EXPORT_DIR, 'dim_segment.csv'), toCsv(['segment_id', 'segment_name', 'segment_tier'], segments.map((s) => [s.id, s.name, s.tier])));
writeFileSync(join(EXPORT_DIR, 'dim_account.csv'), toCsv(['account_id', 'account_name', 'account_type', 'account_group', 'sort_order'], accounts.map((a) => [a.id, a.name, a.type, a.group, a.sort])));
writeFileSync(join(EXPORT_DIR, 'dim_scenario.csv'), toCsv(['scenario_id', 'scenario_name'], [['Actual', 'Actual'], ['Budget', 'Plan / Budget']]));
writeFileSync(join(EXPORT_DIR, 'fact_financials.csv'), toCsv(
  ['date_key', 'region_id', 'segment_id', 'account_id', 'scenario_id', 'amount'],
  facts.map(([mi, ri, si, ai, scen, amount]) => [monthStartKey(mi), regions[ri].id, segments[si].id, accounts[ai].id, scen === 0 ? 'Actual' : 'Budget', amount]),
));
writeFileSync(join(EXPORT_DIR, 'fact_headcount.csv'), toCsv(
  ['date_key', 'region_id', 'headcount', 'new_hires', 'exits'],
  headcountRows.map((r) => [monthStartKey(r.monthIndex), regions[r.regionIndex].id, r.headcount, r.newHires, r.exits]),
));
writeFileSync(join(EXPORT_DIR, 'kpi_target.csv'), toCsv(
  ['month_key', 'kpi_code', 'target_value', 'direction'],
  targets.map((r) => [r.monthKey, r.code, r.value, r.direction]),
));

/* ------------------------------------------------------------------ */
/* Website payload                                                     */
/* ------------------------------------------------------------------ */
const payload = {
  meta: {
    company: 'Northwind Cloud',
    currency: 'USD',
    taxRate: 0.22,
    generated: '2026-12-12',
    lastDataMonth: months[months.length - 1].label,
    months: months.map((m) => ({ key: m.key, label: m.label, short: m.short, year: m.year })),
    regions: regions.map((r) => ({ id: r.id, name: r.name })),
    segments: segments.map((s) => ({ id: s.id, name: s.name })),
    accounts: accounts.map((a) => ({ id: a.id, name: a.name, type: a.type, group: a.group })),
    targets: targets.map((r) => ({ mi: r.monthIndex, code: r.code, value: r.value, direction: r.direction })),
    headcount: headcountRows.map((r) => [r.monthIndex, r.regionIndex, r.headcount]),
  },
  facts,
};

writeFileSync(join(WEB_DIR, 'finance.json'), JSON.stringify(payload));
writeFileSync(join(WEB_DIR, 'finance.js'), `/* AUTO-GENERATED by scripts/generate_data.mjs */\nwindow.FINANCE_DATA = ${JSON.stringify(payload)};\n`);

/* ------------------------------------------------------------------ */
/* Summary                                                             */
/* ------------------------------------------------------------------ */
const monthSet = new Set([30, 31, 32, 33, 34]);
const agg = { rev: 0, cogs: 0, opex: 0 };
for (const [mi, , , ai, scen, amount] of facts) {
  if (scen !== 0 || !monthSet.has(mi)) continue;
  const type = accounts[ai].type;
  if (type === 'Revenue') agg.rev += amount;
  else if (type === 'COGS') agg.cogs += amount;
  else agg.opex += amount;
}
const op = agg.rev - agg.cogs - agg.opex;
console.log(`Generated ${facts.length.toLocaleString()} fact rows across ${N_MONTHS} months.`);
console.log(`Trailing 5 months: revenue $${(agg.rev / 1e6).toFixed(2)}M | opex ratio ${((agg.opex / agg.rev) * 100).toFixed(1)}% | operating margin ${((op / agg.rev) * 100).toFixed(1)}%`);
console.log(`Files written to sql/, data/exports/ and web/data/.`);
