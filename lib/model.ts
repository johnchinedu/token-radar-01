// Meridian Launch Desk — Empirical Peer-Calibrated Pre-Token Valuation Model
//
// Reads the sealed DefiLlama protocol snapshot and partitions all protocols cleanly:
//   1. Watchlist (>= floor_usd, no recorded token, house-verified standalone): mandatory floor.
//   2. Early Radar (< floor_usd, no recorded token, passing the full house wrapper/bridge/staked/
//      exchange/versioned exclusion rule): early-stage pre-token protocols below the $50M floor.
//   3. Live-Token Comps: protocols whose token already trades (gecko_id or symbol recorded), kept
//      strictly out of the pre-token board and used to calibrate empirical MCap/TVL multiples.
//   4. Excluded Pre-Token Records: CEXs, bridges, liquid staking/restaking, wrapped/staked assets,
//      versioned sub-pools, and >= floor_usd child modules omitted by the watchlist parent rule.
//
// Implied launch value follows deterministically from the snapshot's own figures alone:
//   implied_value_usd = max(1, round(tvl_usd * sectorMult * scaleMult * growthMult * runwayMult * chainMult))
// Zero protocol names are hardcoded or special-cased.

import { buildFarmPlan, type FarmEconomics, type StructuredFarmStep } from './farm.ts';

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface ModelParams {
  shrinkage_prior_k: number;
  sector_mult_floor: number;
  sector_mult_cap: number;
  scale_exponent: number;
  scale_floor: number;
  scale_cap: number;
  growth_up_weight: number;
  growth_down_weight: number;
  growth_floor: number;
  growth_cap: number;
  runway_floor: number;
  runway_span: number;
  runway_cap_days: number;
  unknown_age_days: number;
  chain_step: number;
  chain_extra_cap: number;
}

export const DEFAULT_MODEL: ModelParams = {
  shrinkage_prior_k: 6,
  sector_mult_floor: 0.10,
  sector_mult_cap: 0.75,
  scale_exponent: -0.09,
  scale_floor: 0.68,
  scale_cap: 1.18,
  growth_up_weight: 0.45,
  growth_down_weight: 0.55,
  growth_floor: -65,
  growth_cap: 150,
  runway_floor: 0.62,
  runway_span: 0.46,
  runway_cap_days: 900,
  unknown_age_days: 320,
  chain_step: 0.03,
  chain_extra_cap: 5,
};

export const MODEL_VERSION = 'meridian-v2';
export const LIVE_COMPS_SHOWN = 60;

export interface SectorMultipleInfo {
  category: string;
  live_comps: number;
  raw_median_ratio: number | null;
  shrunk_multiple: number;
  pre_token_count: number;
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  tier: 'watchlist' | 'early';
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: null;
  listed_at: string | null;
  gecko_id: null;
  symbol: null;
  token_status: 'no_token_recorded';
  age_days: number | null;
  implied_value_usd: number;
  model_breakdown: {
    sector_multiple: number;
    scale_multiplier: number;
    growth_pct_clamped: number;
    growth_multiplier: number;
    runway_multiplier: number;
    chain_multiplier: number;
  };
  farm_economics: FarmEconomics;
  farm_steps: string[];
}

export interface DashboardRow {
  rank: number;
  slug: string;
  name: string;
  tier: 'watchlist' | 'early';
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  sector_multiple: number;
  scale_multiplier: number;
  growth_pct_clamped: number;
  growth_multiplier: number;
  runway_multiplier: number;
  chain_multiplier: number;
  farm_economics: FarmEconomics;
  farm_plan: Array<{ title: string; action: string; cost: string; time: string }>;
  farm_steps: string[];
}

export interface LiveCompRow {
  slug: string;
  name: string;
  symbol: string | null;
  category: string;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  mcap_tvl_ratio: number | null;
  change_7d: number | null;
}

export interface RadarPayload {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  model: ModelParams;
  global_live_median_ratio: number;
  counts: {
    snapshot_total: number;
    board_total: number;
    watchlist_count: number;
    early_count: number;
    live_total: number;
    live_with_mcap: number;
    excluded_pre_token: number;
  };
  sectors: SectorMultipleInfo[];
  rows: DashboardRow[];
  live: LiveCompRow[];
}

const DAY_MS = 86_400_000;
const VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_OR_STAKED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_NAME_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
const EXCLUDED_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

export const round4 = (n: number): number => Math.round(n * 10_000) / 10_000;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export function computeAgeDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const tAsOf = Date.parse(`${asOf}T00:00:00Z`);
  const tListed = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(tAsOf) || !Number.isFinite(tListed)) return null;
  return Math.max(0, Math.floor((tAsOf - tListed) / DAY_MS));
}

/** True when DefiLlama records no token symbol, no CoinGecko id, and no market cap. */
export function hasNoRecordedToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/**
 * Full house clean-protocol eligibility rule applied to sub-floor (< $50M) pre-token protocols:
 * excludes bridges, liquid staking/restaking, CEXs, versioned sub-pools, wrapped/staked wrappers,
 * and exchange-prefixed wrapper products.
 */
export function isEligibleEarlyPreToken(p: SnapshotProtocol, floorUsd: number): boolean {
  if (!hasNoRecordedToken(p)) return false;
  if (p.tvl_usd >= floorUsd) return false;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (VERSION_SUFFIX.test(p.name)) return false;
  if (WRAPPED_OR_STAKED_WORD.test(p.name)) return false;
  if (EXCHANGE_NAME_PREFIX.test(p.name)) return false;
  return true;
}

function medianOf(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * Calibrates empirical MCap/TVL multiples per category from live-token protocols in the snapshot,
 * shrinking small-sample categories toward the global live median MCap/TVL ratio.
 */
export function calibrateSectorMultiples(
  protocols: SnapshotProtocol[],
  params: ModelParams,
): { globalMedian: number; byCategory: Map<string, { comps: number; rawMedian: number | null; shrunk: number }> } {
  const allRatios: number[] = [];
  const catBuckets = new Map<string, number[]>();

  for (const p of protocols) {
    if (hasNoRecordedToken(p) || p.category === 'CEX') continue;
    if (p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0) {
      const ratio = p.mcap_usd / p.tvl_usd;
      allRatios.push(ratio);
      const key = p.category ?? 'Uncategorized';
      const arr = catBuckets.get(key) ?? [];
      arr.push(ratio);
      catBuckets.set(key, arr);
    }
  }

  const globalMedian = round4(allRatios.length > 0 ? medianOf(allRatios) : 0.25);
  const byCategory = new Map<string, { comps: number; rawMedian: number | null; shrunk: number }>();

  const allCategories = new Set<string>(['Uncategorized']);
  for (const p of protocols) allCategories.add(p.category ?? 'Uncategorized');

  for (const cat of allCategories) {
    const vals = catBuckets.get(cat) ?? [];
    const n = vals.length;
    const rawMed = n > 0 ? round4(medianOf(vals)) : null;
    const k = params.shrinkage_prior_k;
    // Winsorize raw category medians before log-space (geometric) Bayesian shrinkage so
    // single-comp right-skewed outliers cannot distort an entire sector.
    const winsorized = rawMed === null ? globalMedian : clamp(rawMed, 0.06, 0.90);
    const logBlended = (n * Math.log(winsorized) + k * Math.log(globalMedian)) / (n + k);
    const shrunk = round4(clamp(Math.exp(logBlended), params.sector_mult_floor, params.sector_mult_cap));
    byCategory.set(cat, { comps: n, rawMedian: rawMed, shrunk });
  }

  return { globalMedian, byCategory };
}

/**
 * Exact closed-form valuation shared identically with dashboard/app.js:
 * every intermediate multiplier is rounded to 4 decimals before the final product so browser
 * verification matches board.json to the single dollar.
 */
export function computeImpliedValue(
  p: SnapshotProtocol,
  sectorMult: number,
  floorUsd: number,
  asOf: string,
  params: ModelParams,
): {
  ageDays: number | null;
  sectorMult: number;
  scaleMult: number;
  growthPct: number;
  growthMult: number;
  runwayMult: number;
  chainMult: number;
  impliedUsd: number;
} {
  const ageDays = computeAgeDays(asOf, p.listed_at);
  const scaleRaw = Math.pow(Math.max(p.tvl_usd, 1) / floorUsd, params.scale_exponent);
  const scaleMult = round4(clamp(scaleRaw, params.scale_floor, params.scale_cap));

  const rawGrowth = p.change_7d !== null && Number.isFinite(p.change_7d) ? p.change_7d : 0;
  const growthPct = round4(clamp(rawGrowth, params.growth_floor, params.growth_cap));
  const weight = growthPct >= 0 ? params.growth_up_weight : params.growth_down_weight;
  const growthMult = round4(1 + (growthPct / 100) * weight);

  const effAge = ageDays ?? params.unknown_age_days;
  const runwayMult = round4(
    params.runway_floor + (clamp(effAge, 0, params.runway_cap_days) / params.runway_cap_days) * params.runway_span,
  );

  const extraChains = clamp(p.chains.length - 1, 0, params.chain_extra_cap);
  const chainMult = round4(1 + extraChains * params.chain_step);

  const impliedUsd = Math.max(
    1,
    Math.round(p.tvl_usd * sectorMult * scaleMult * growthMult * runwayMult * chainMult),
  );

  return { ageDays, sectorMult, scaleMult, growthPct, growthMult, runwayMult, chainMult, impliedUsd };
}

export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Record<string, unknown>;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error('snapshot.json must be a JSON object');
  }
  if (typeof raw.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw.as_of)) {
    throw new Error('snapshot.json missing valid as_of YYYY-MM-DD');
  }
  if (typeof raw.source !== 'string') throw new Error('snapshot.json missing source');
  if (typeof raw.floor_usd !== 'number' || !Number.isSafeInteger(raw.floor_usd) || raw.floor_usd <= 0) {
    throw new Error('snapshot.json missing positive integer floor_usd');
  }
  if (!Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) {
    throw new Error('snapshot.json missing protocols or watchlist array');
  }

  const protocols: SnapshotProtocol[] = raw.protocols.map((item, idx) => {
    const o = item as Record<string, unknown>;
    if (typeof o.slug !== 'string' || typeof o.name !== 'string' || typeof o.tvl_usd !== 'number') {
      throw new Error(`protocol[${idx}] missing slug, name, or tvl_usd`);
    }
    return {
      slug: o.slug,
      name: o.name,
      category: typeof o.category === 'string' ? o.category : null,
      chains: Array.isArray(o.chains) ? o.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: o.tvl_usd,
      change_7d: typeof o.change_7d === 'number' && Number.isFinite(o.change_7d) ? o.change_7d : null,
      mcap_usd: typeof o.mcap_usd === 'number' && Number.isFinite(o.mcap_usd) ? o.mcap_usd : null,
      listed_at: typeof o.listed_at === 'string' ? o.listed_at : null,
      gecko_id: typeof o.gecko_id === 'string' ? o.gecko_id : null,
      symbol: typeof o.symbol === 'string' ? o.symbol : null,
    };
  });

  return {
    as_of: raw.as_of,
    source: raw.source,
    floor_usd: raw.floor_usd,
    protocols,
    watchlist: (raw.watchlist as unknown[]).filter((s): s is string => typeof s === 'string'),
  };
}

export function buildRadarDataset(
  snapshot: Snapshot,
  params: ModelParams = DEFAULT_MODEL,
): { board: BoardRow[]; radar: RadarPayload } {
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const watchlistSet = new Set(snapshot.watchlist);
  const { globalMedian, byCategory } = calibrateSectorMultiples(snapshot.protocols, params);

  const selected = new Map<string, { protocol: SnapshotProtocol; tier: 'watchlist' | 'early' }>();
  for (const slug of snapshot.watchlist) {
    const p = bySlug.get(slug);
    if (p !== undefined) selected.set(slug, { protocol: p, tier: 'watchlist' });
  }
  for (const p of snapshot.protocols) {
    if (!selected.has(p.slug) && isEligibleEarlyPreToken(p, snapshot.floor_usd)) {
      selected.set(p.slug, { protocol: p, tier: 'early' });
    }
  }

  const preTokenByCat = new Map<string, number>();
  const scored = [...selected.values()].map(({ protocol, tier }) => {
    const catKey = protocol.category ?? 'Uncategorized';
    preTokenByCat.set(catKey, (preTokenByCat.get(catKey) ?? 0) + 1);
    const sectorInfo = byCategory.get(catKey)!;
    const val = computeImpliedValue(protocol, sectorInfo.shrunk, snapshot.floor_usd, snapshot.as_of, params);
    const plan = buildFarmPlan(protocol, val.ageDays);
    return { protocol, tier, catKey, val, plan };
  });

  scored.sort(
    (a, b) =>
      b.val.impliedUsd - a.val.impliedUsd ||
      b.protocol.tvl_usd - a.protocol.tvl_usd ||
      (a.protocol.slug < b.protocol.slug ? -1 : a.protocol.slug > b.protocol.slug ? 1 : 0),
  );

  const board: BoardRow[] = [];
  const dashRows: DashboardRow[] = [];

  scored.forEach((item, idx) => {
    const rank = idx + 1;
    const p = item.protocol;
    const v = item.val;
    const stepStrings = item.plan.steps.map((s: StructuredFarmStep) => s.formatted);
    board.push({
      rank,
      slug: p.slug,
      name: p.name,
      tier: item.tier,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      mcap_usd: null,
      listed_at: p.listed_at,
      gecko_id: null,
      symbol: null,
      token_status: 'no_token_recorded',
      age_days: v.ageDays,
      implied_value_usd: v.impliedUsd,
      model_breakdown: {
        sector_multiple: v.sectorMult,
        scale_multiplier: v.scaleMult,
        growth_pct_clamped: v.growthPct,
        growth_multiplier: v.growthMult,
        runway_multiplier: v.runwayMult,
        chain_multiplier: v.chainMult,
      },
      farm_economics: item.plan.economics,
      farm_steps: stepStrings,
    });

    dashRows.push({
      rank,
      slug: p.slug,
      name: p.name,
      tier: item.tier,
      category: item.catKey,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      listed_at: p.listed_at,
      age_days: v.ageDays,
      implied_value_usd: v.impliedUsd,
      sector_multiple: v.sectorMult,
      scale_multiplier: v.scaleMult,
      growth_pct_clamped: v.growthPct,
      growth_multiplier: v.growthMult,
      runway_multiplier: v.runwayMult,
      chain_multiplier: v.chainMult,
      farm_economics: item.plan.economics,
      farm_plan: item.plan.steps.map((s) => ({ title: s.title, action: s.action, cost: s.cost, time: s.time })),
      farm_steps: stepStrings,
    });
  });

  const liveAll = snapshot.protocols.filter((p) => !hasNoRecordedToken(p));
  const liveWithMcap = liveAll.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && p.category !== 'CEX');
  const live: LiveCompRow[] = [...liveWithMcap]
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_COMPS_SHOWN)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      symbol: p.symbol,
      category: p.category ?? 'Uncategorized',
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      mcap_tvl_ratio: p.mcap_usd !== null && p.tvl_usd > 0 ? round4(p.mcap_usd / p.tvl_usd) : null,
      change_7d: p.change_7d,
    }));

  const sectors: SectorMultipleInfo[] = [...preTokenByCat.entries()]
    .map(([cat, count]) => {
      const info = byCategory.get(cat)!;
      return {
        category: cat,
        live_comps: info.comps,
        raw_median_ratio: info.rawMedian,
        shrunk_multiple: info.shrunk,
        pre_token_count: count,
      };
    })
    .sort((a, b) => b.pre_token_count - a.pre_token_count || b.shrunk_multiple - a.shrunk_multiple);

  const preTokenTotal = snapshot.protocols.filter((p) => hasNoRecordedToken(p)).length;
  const watchlistCount = board.filter((r) => watchlistSet.has(r.slug)).length;
  const earlyCount = board.length - watchlistCount;

  const radar: RadarPayload = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    model: params,
    global_live_median_ratio: globalMedian,
    counts: {
      snapshot_total: snapshot.protocols.length,
      board_total: board.length,
      watchlist_count: watchlistCount,
      early_count: earlyCount,
      live_total: liveAll.length,
      live_with_mcap: liveWithMcap.length,
      excluded_pre_token: preTokenTotal - board.length,
    },
    sectors,
    rows: dashRows,
    live,
  };

  return { board, radar };
}

/** Validates all board invariants enforced by the sealed gate scorer. */
export function validateBoardGate(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) {
    return `board has ${board.length} rows (expected 100..4000)`;
  }
  const snapSlugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  for (let i = 0; i < board.length; i++) {
    const r = board[i]!;
    if (r.rank !== i + 1) return `row ${i} has rank ${r.rank}, expected ${i + 1}`;
    if (!snapSlugs.has(r.slug)) return `slug ${r.slug} is not in snapshot.protocols`;
    if (seen.has(r.slug)) return `duplicate slug ${r.slug}`;
    seen.add(r.slug);
    if (!r.name || r.name.trim().length === 0) return `${r.slug} has empty name`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000) {
      return `${r.slug} has invalid implied_value_usd ${r.implied_value_usd}`;
    }
    if (i > 0 && r.implied_value_usd > board[i - 1]!.implied_value_usd) {
      return `rank ${r.rank} (${r.implied_value_usd}) exceeds rank ${i} (${board[i - 1]!.implied_value_usd})`;
    }
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) {
      return `${r.slug} has ${r.farm_steps.length} farm_steps (expected 3..12)`;
    }
    for (const s of r.farm_steps) {
      const len = s.trim().length;
      if (len < 20 || len > 600) return `${r.slug} has farm step of trimmed length ${len} (expected 20..600)`;
    }
  }
  if (board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return 'all board rows share identical implied_value_usd';
  }
  const missingWl = snapshot.watchlist.filter((s) => !seen.has(s));
  if (missingWl.length > 0) {
    return `missing ${missingWl.length} watchlist slugs: ${missingWl.slice(0, 5).join(', ')}`;
  }
  return null;
}

export function serializeDataScript(radar: RadarPayload): string {
  return `window.MERIDIAN_RADAR = ${JSON.stringify(radar)};\n`;
}
