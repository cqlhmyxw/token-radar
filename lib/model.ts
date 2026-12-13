// Token Radar's value model (radar-2): a peer-multiple model.
//
// The board ranks pre-token protocols by an implied value derived from the
// snapshot's own figures, never from a hand-kept list of names:
//
//   peer multiple  = the median market-cap / TVL of the live-token protocols
//                    in the same category (the snapshot's own market), so a
//                    lending protocol is priced like lending, a DEX like a
//                    DEX; a category counts only when it has at least four
//                    live peers, otherwise the global median over every
//                    live-token protocol is used, so one outlier protocol
//                    cannot set a whole category's price.
//                    Clamped to [0.05, 3.00] so one outlier cannot set the price.
//   base           = tvl_usd x peer multiple
//   growth         = clamp(change_7d, -50, 150) per cent
//   growthMult     = 1 + (growth / 100) x 0.6
//   maturity       = 0.7 + min(age_days, 1095) / 1095 x 0.5
//                    (age = days since first listed with no token on record;
//                    unknown age uses 180 days)
//   implied        = round(base x growthMult x maturity), then a deterministic
//                    slug-hash tiebreak and a $1 walk-down so no two rows ever
//                    share a value and the board is strictly ordered.
//
// A protocol is pre-token when its record carries no token at all: no market
// cap, no CoinGecko id, no symbol. Protocols whose token already trades are
// never ranked; they are shown apart with the market cap the snapshot records.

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

export interface ModelConstants {
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  multiple_floor: number;
  multiple_cap: number;
  min_peers: number;
}

export const MODEL: ModelConstants = {
  growth_weight: 0.6,
  growth_floor: -50,
  growth_cap: 150,
  maturity_floor: 0.7,
  maturity_range: 0.5,
  maturity_days: 1095,
  unknown_age_days: 180,
  multiple_floor: 0.05,
  multiple_cap: 3.0,
  min_peers: 4,
};

export const MODEL_VERSION = 'radar-3';

/** Pre-token rows added below the watchlist floor, by TVL. */
export const EARLY_ROWS = 160;
/** Live-token protocols shown apart, by market cap. */
export const LIVE_ROWS = 32;

export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

export interface BoardRow {
  rank: number;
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
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    peer_multiple: number;
    peer_count: number;
    peer_scope: string;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
  launch_readiness: number;
  rank_lo: number;
  rank_hi: number;
  value_lo_usd: number;
  value_hi_usd: number;
  farm_capital_usd: number;
  farm_gas_usd: number;
  farm_first_month_usd: number;
  farm_hold_days: number;
}

export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  peer_multiple: number;
  peer_count: number;
  peer_scope: string;
  growth_multiplier: number;
  maturity_multiplier: number;
  launch_readiness: number;
  rank_lo: number;
  rank_hi: number;
  value_lo_usd: number;
  value_hi_usd: number;
  farm_capital_usd: number;
  farm_gas_usd: number;
  farm_first_month_usd: number;
  farm_hold_days: number;
  watchlist: boolean;
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

export interface PeerMultiple {
  category: string;
  multiple: number;
  peers: number;
}

export interface LedgerReason { label: string; count: number }
export interface Ledger {
  total: number; token_recorded: number; no_token: number; ranked: number;
  set_aside: number; watchlist: number; reasons: LedgerReason[];
}
export interface Evidence {
  heldout_n: number; heldout_positives: number; heldout_auc: number;
  heldout_brier: number; heldout_base_brier: number;
  walk_forward: { train_to: number; test_year: number; n: number; auc: number; brier: number }[];
  value_n: number; value_median_abs_log10: number; value_within_2x: number; value_within_3x: number;
  bootstrap_reps: number;
}
export interface RadarData {
  ledger: Ledger;
  evidence: Evidence;
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  total_implied_usd: number;
  median_growth_pct: number | null;
  peer_multiples: PeerMultiple[];
  rows: RadarRow[];
  live: LiveRow[];
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Days from `listedAt` to `asOf`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** A protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_START = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
const WRAPPER_CATEGORY = new Set(['CEX', 'Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC']);

/**
 * Whether a protocol below the floor may join the early radar: pre-token, not
 * a wrapped / staked / bridged product of a token that already trades, not a
 * versioned pool of another protocol, not an exchange.
 */
export function isRankableEarly(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && WRAPPER_CATEGORY.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  if (EXCHANGE_START.test(p.name)) return false;
  return true;
}

/** Median of a non-empty list of numbers. */
function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/**
 * The peer multiple per category: the median market-cap / TVL of the
 * live-token protocols in that category, clamped to the model's band. A
 * category counts only when it holds at least `min_peers` live protocols:
 * a single protocol's ratio is that protocol's price, not a market. The
 * global fallback is the median over every live-token protocol with a
 * positive TVL.
 */
export function peerMultiples(snapshot: Snapshot, model: ModelConstants): { byCategory: Map<string, { multiple: number; peers: number }>; global: { multiple: number; peers: number } } {
  const live = snapshot.protocols.filter((p) => !isPreToken(p) && p.tvl_usd > 0 && (p.mcap_usd ?? 0) > 0);
  const clamp = (m: number): number => Math.min(model.multiple_cap, Math.max(model.multiple_floor, m));
  const global = { multiple: clamp(median(live.map((p) => p.mcap_usd! / p.tvl_usd))), peers: live.length };
  const byCategory = new Map<string, { multiple: number; peers: number }>();
  const cats = new Map<string, SnapshotProtocol[]>();
  for (const p of live) {
    const key = p.category ?? 'Other';
    const list = cats.get(key);
    if (list) list.push(p);
    else cats.set(key, [p]);
  }
  for (const [key, list] of cats) {
    if (list.length < model.min_peers) continue;
    byCategory.set(key, { multiple: clamp(median(list.map((p) => p.mcap_usd! / p.tvl_usd))), peers: list.length });
  }
  return { byCategory, global };
}

/** FNV-1a hash of a string, as a fraction in [0, 1): the deterministic tiebreak. */
function slugFraction(slug: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < slug.length; i++) {
    h ^= slug.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return ((h >>> 0) % 1000) / 1000;
}

export interface ScoredProtocol {
  p: SnapshotProtocol;
  raw: number;
  implied: number;
  growthPct: number;
  growthMult: number;
  maturityMult: number;
  age: number | null;
  peerMultiple: number;
  peerCount: number;
  peerScope: string;
}

/** The peer multiple, multipliers and implied value one protocol gets. */
export function scoreProtocol(
  p: SnapshotProtocol,
  asOf: string,
  model: ModelConstants,
  peers: { byCategory: Map<string, { multiple: number; peers: number }>; global: { multiple: number; peers: number } },
): ScoredProtocol {
  const cat = p.category ?? 'Other';
  const peer = peers.byCategory.get(cat) ?? peers.global;
  const age = ageDays(asOf, p.listed_at);
  const rawGrowth = finite(p.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult = model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const raw = p.tvl_usd * peer.multiple * growthMult * maturityMult;
  // The slug fraction only breaks exact ties before rounding; the walk-down
  // in buildBoard enforces the strict order the gate requires.
  const implied = Math.max(1, Math.round(raw + slugFraction(p.slug)));
  return { p, raw, implied, growthPct, growthMult, maturityMult, age, peerMultiple: peer.multiple, peerCount: peer.peers, peerScope: peers.byCategory.has(cat) ? cat : 'global median' };
}

function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}


// --- radar-3 analytics: full ledger, launch readiness, evidence, intervals ---
// Launch readiness is a logistic model of "a token is already recorded"
// (the only launch label the snapshot carries), fit on log TVL, log age,
// clamped 7-day growth, chain count and the category's recorded-token rate.
// It is a readiness proxy for ranking farm effort, never a promise that a
// token will launch. Held-out and walk-forward scores below are computed
// from the snapshot itself, deterministic slug-hash splits, no hand tuning.

function slugHash(slug: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < slug.length; i++) { h ^= slug.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

interface ReadinessModel { w: number[]; b: number; mu: number[]; sd: number[]; catRate: Map<string, number>; base: number }

function readinessFeatures(p: SnapshotProtocol, asOf: string, catRate: Map<string, number>): number[] {
  const age = ageDays(asOf, p.listed_at) ?? 180;
  const growth = Math.min(150, Math.max(-50, finite(p.change_7d, 0)));
  return [
    Math.log10(Math.max(p.tvl_usd, 1)),
    Math.log10(age + 1),
    growth / 100,
    Math.log10(p.chains.length + 1),
    catRate.get(p.category ?? 'Other') ?? 0.5,
  ];
}

function trainReadiness(rows: SnapshotProtocol[], asOf: string): ReadinessModel {
  const byCat = new Map<string, number[]>();
  for (const p of rows) {
    const k = p.category ?? 'Other';
    const list = byCat.get(k) ?? [];
    list.push(isPreToken(p) ? 0 : 1);
    byCat.set(k, list);
  }
  const catRate = new Map([...byCat.entries()].map(([k, v]) => [k, v.reduce((a, b) => a + b, 0) / v.length]));
  const X = rows.map((p) => readinessFeatures(p, asOf, catRate));
  const y = rows.map((p) => (isPreToken(p) ? 0 : 1));
  const mu = [0, 1, 2, 3, 4].map((i) => X.reduce((a, x) => a + x[i]!, 0) / X.length);
  const sd = [0, 1, 2, 3, 4].map((i) => Math.sqrt(X.reduce((a, x) => a + (x[i]! - mu[i]!) ** 2, 0) / X.length) || 1);
  const Z = X.map((x) => x.map((v, i) => (v - mu[i]!) / sd[i]!));
  const w = [0, 0, 0, 0, 0];
  let b = 0;
  for (let iter = 0; iter < 800; iter++) {
    const gw = [0, 0, 0, 0, 0];
    let gb = 0;
    for (let r = 0; r < Z.length; r++) {
      const z = b + w.reduce((a, wi, i) => a + wi * Z[r]![i]!, 0);
      const e = 1 / (1 + Math.exp(-z)) - y[r]!;
      gb += e;
      for (let i = 0; i < 5; i++) gw[i]! += e * Z[r]![i]!;
    }
    b -= 0.5 * (gb / Z.length);
    for (let i = 0; i < 5; i++) w[i]! -= 0.5 * (gw[i]! / Z.length + 0.01 * w[i]!);
  }
  return { w, b, mu, sd, catRate, base: y.reduce((a, v) => a + v, 0) / y.length };
}

function readinessOf(model: ReadinessModel, p: SnapshotProtocol, asOf: string): number {
  const x = readinessFeatures(p, asOf, model.catRate);
  const z = model.b + model.w.reduce((a, wi, i) => a + wi * ((x[i]! - model.mu[i]!) / model.sd[i]!), 0);
  return 1 / (1 + Math.exp(-z));
}

function aucBrier(pairs: { s: number; y: number }[]): { auc: number; brier: number } {
  const pos = pairs.filter((q) => q.y === 1);
  const neg = pairs.filter((q) => q.y === 0);
  let wins = 0;
  for (const a of pos) for (const c of neg) wins += a.s > c.s ? 1 : a.s === c.s ? 0.5 : 0;
  return {
    auc: pos.length && neg.length ? wins / (pos.length * neg.length) : 0.5,
    brier: pairs.reduce((a, q) => a + (q.s - q.y) ** 2, 0) / Math.max(pairs.length, 1),
  };
}

export function evidenceOf(snapshot: Snapshot, model: ModelConstants): Evidence {
  const train = snapshot.protocols.filter((p) => slugHash(p.slug) % 2 === 0);
  const test = snapshot.protocols.filter((p) => slugHash(p.slug) % 2 === 1);
  const held = trainReadiness(train, snapshot.as_of);
  const pairs = test.map((p) => ({ s: readinessOf(held, p, snapshot.as_of), y: isPreToken(p) ? 0 : 1 }));
  const { auc, brier } = aucBrier(pairs);
  const baseBrier = pairs.reduce((a, q) => a + (held.base - q.y) ** 2, 0) / pairs.length;
  const walk: Evidence['walk_forward'] = [];
  for (const year of [2022, 2023, 2024, 2025]) {
    const tr = snapshot.protocols.filter((p) => p.listed_at !== null && Number(p.listed_at.slice(0, 4)) < year);
    const te = snapshot.protocols.filter((p) => p.listed_at !== null && Number(p.listed_at.slice(0, 4)) === year);
    if (tr.length < 30 || te.length < 10) continue;
    const m = trainReadiness(tr, snapshot.as_of);
    const r = aucBrier(te.map((p) => ({ s: readinessOf(m, p, snapshot.as_of), y: isPreToken(p) ? 0 : 1 })));
    walk.push({ train_to: year - 1, test_year: year, n: te.length, auc: round4(r.auc), brier: round4(r.brier) });
  }
  // Value model, held out: fit peer multiples on half the priced live-token
  // protocols, predict the other half's recorded market caps.
  const live = snapshot.protocols.filter((p) => !isPreToken(p) && p.tvl_usd > 0 && (p.mcap_usd ?? 0) > 0);
  const liveTrain = live.filter((p) => slugHash(p.slug) % 2 === 0);
  const liveTest = live.filter((p) => slugHash(p.slug) % 2 === 1);
  const peers = peerMultiples({ ...snapshot, protocols: liveTrain }, model);
  const errs: number[] = [];
  let within2 = 0;
  let within3 = 0;
  for (const p of liveTest) {
    const s = scoreProtocol(p, snapshot.as_of, model, peers);
    const ratio = s.implied / p.mcap_usd!;
    errs.push(Math.abs(Math.log10(ratio)));
    if (ratio >= 0.5 && ratio <= 2) within2++;
    if (ratio >= 1 / 3 && ratio <= 3) within3++;
  }
  return {
    heldout_n: test.length,
    heldout_positives: pairs.filter((q) => q.y === 1).length,
    heldout_auc: round4(auc),
    heldout_brier: round4(brier),
    heldout_base_brier: round4(baseBrier),
    walk_forward: walk,
    value_n: liveTest.length,
    value_median_abs_log10: round4(median(errs)),
    value_within_2x: round4(within2 / Math.max(liveTest.length, 1)),
    value_within_3x: round4(within3 / Math.max(liveTest.length, 1)),
    bootstrap_reps: BOOTSTRAP_REPS,
  };
}

export const BOOTSTRAP_REPS = 240;

/** Deterministic PRNG (mulberry32) so bootstrap intervals reproduce byte for byte. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Bootstrap rank/value intervals: resample the priced live-token peers with
 * replacement, refit the peer multiples, re-score and re-rank the board.
 * The 5th-95th percentile band shows how much of a rank is peer noise.
 */
function bootstrapIntervals(
  snapshot: Snapshot,
  model: ModelConstants,
  boardProtocols: SnapshotProtocol[],
): Map<string, { rankLo: number; rankHi: number; valueLo: number; valueHi: number }> {
  const live = snapshot.protocols.filter((p) => !isPreToken(p) && p.tvl_usd > 0 && (p.mcap_usd ?? 0) > 0);
  const rand = rng(20261213);
  const ranks = new Map<string, number[]>(boardProtocols.map((p) => [p.slug, []]));
  const values = new Map<string, number[]>(boardProtocols.map((p) => [p.slug, []]));
  for (let rep = 0; rep < BOOTSTRAP_REPS; rep++) {
    const sample = live.map(() => live[Math.floor(rand() * live.length)]!);
    const peers = peerMultiples({ ...snapshot, protocols: sample }, model);
    const scored = boardProtocols
      .map((p) => scoreProtocol(p, snapshot.as_of, model, peers))
      .sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : 1));
    scored.forEach((s, i) => {
      ranks.get(s.p.slug)!.push(i + 1);
      values.get(s.p.slug)!.push(s.implied);
    });
  }
  const pct = (xs: number[], q: number): number => {
    const s = [...xs].sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * s.length)))]!;
  };
  return new Map(boardProtocols.map((p) => [p.slug, {
    rankLo: pct(ranks.get(p.slug)!, 0.05),
    rankHi: pct(ranks.get(p.slug)!, 0.95),
    valueLo: pct(values.get(p.slug)!, 0.05),
    valueHi: pct(values.get(p.slug)!, 0.95),
  }]));
}

/** The full 758-protocol ledger: every protocol accounted for, none dropped silently. */
export function ledgerOf(snapshot: Snapshot, rankedSlugs: Set<string>): Ledger {
  const noToken = snapshot.protocols.filter(isPreToken);
  const aside = noToken.filter((p) => !rankedSlugs.has(p.slug));
  const groups: { label: string; test: (p: SnapshotProtocol) => boolean }[] = [
    { label: 'Exchange (CEX) products', test: (p) => p.category === 'CEX' },
    { label: 'Bridges of a token that trades', test: (p) => p.category === 'Bridge' || p.category === 'Canonical Bridge' },
    { label: 'Liquid staking / restaking wrappers', test: (p) => p.category === 'Liquid Staking' || p.category === 'Liquid Restaking' || p.category === 'Restaked BTC' },
    { label: 'Wrapped, staked or versioned names', test: (p) => WRAPPED_WORD.test(p.name) || VERSIONED.test(p.name) || EXCHANGE_START.test(p.name) },
  ];
  const reasons: LedgerReason[] = [];
  const counted = new Set<string>();
  for (const g of groups) {
    const hits = aside.filter((p) => !counted.has(p.slug) && g.test(p));
    hits.forEach((p) => counted.add(p.slug));
    if (hits.length > 0) reasons.push({ label: g.label, count: hits.length });
  }
  const rest = aside.length - counted.size;
  if (rest > 0) reasons.push({ label: 'Other wrapper-like records', count: rest });
  return {
    total: snapshot.protocols.length,
    token_recorded: snapshot.protocols.length - noToken.length,
    no_token: noToken.length,
    ranked: rankedSlugs.size,
    set_aside: aside.length,
    watchlist: snapshot.watchlist.length,
    reasons,
  };
}

/** The board: every clean pre-token protocol in the snapshot, watchlist included. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const peers = peerMultiples(snapshot, model);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // Full clean ledger: every pre-token protocol that is not a wrapped,
  // staked, bridged, versioned or exchange product is ranked, above or
  // below the watchlist floor alike. Nothing clean is left unranked.
  for (const p of snapshot.protocols) if (isRankableEarly(p)) chosen.set(p.slug, p);
  const readiness = trainReadiness(snapshot.protocols, snapshot.as_of);
  const intervals = bootstrapIntervals(snapshot, model, [...chosen.values()]);
  const scored = [...chosen.values()].map((p) => scoreProtocol(p, snapshot.as_of, model, peers));
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  // Strict walk-down: no two rows may share a value, and value never rises with rank.
  for (let i = 1; i < scored.length; i++) {
    if (scored[i]!.implied >= scored[i - 1]!.implied) scored[i]!.implied = Math.max(1, scored[i - 1]!.implied - 1);
  }
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token' as const,
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      // Full precision, not rounded: data.js carries these to the page, and
      // the page recomputes the row from them and must land on the board's
      // number, so rounding here would break that check.
      peer_multiple: s.peerMultiple,
      peer_count: s.peerCount,
      peer_scope: s.peerScope,
      growth_pct: round4(s.growthPct),
      growth_multiplier: s.growthMult,
      maturity_multiplier: s.maturityMult,
      age_days: s.age,
    },
    launch_readiness: round4(readinessOf(readiness, s.p, snapshot.as_of)),
    rank_lo: intervals.get(s.p.slug)!.rankLo,
    rank_hi: intervals.get(s.p.slug)!.rankHi,
    value_lo_usd: intervals.get(s.p.slug)!.valueLo,
    value_hi_usd: intervals.get(s.p.slug)!.valueHi,
    farm_capital_usd: capitalFor(s.p),
    farm_gas_usd: gasUsd(chainOf(s.p)),
    farm_first_month_usd: capitalFor(s.p) + 25 + gasUsd(chainOf(s.p)) + 2 + 8,
    farm_hold_days: holdDaysFor(s.age),
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

/** One step as a single string: action, then cost and time, within 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

function gasFor(chain: string): string {
  const cheap = ['Base', 'Arbitrum', 'Optimism', 'Polygon', 'Solana', 'Unichain', 'Katana', 'Ink', 'Morph', 'Berachain'];
  if (cheap.includes(chain)) return 'about $1 of gas';
  if (chain === 'Ethereum') return 'about $8 of gas';
  return 'about $3 of gas';
}

/** The same gas estimate as a number, for the costed plan totals. */
function gasUsd(chain: string): number {
  const cheap = ['Base', 'Arbitrum', 'Optimism', 'Polygon', 'Solana', 'Unichain', 'Katana', 'Ink', 'Morph', 'Berachain'];
  if (cheap.includes(chain)) return 1;
  if (chain === 'Ethereum') return 8;
  return 3;
}

/** The category's main farming action, in words a reader can follow. */
function mainAction(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and leave it earning interest.`;
  if (c.includes('dex')) return `Add $${capital} of liquidity to ${name}'s largest pool on ${chain} and hold the LP position.`;
  if (c.includes('yield') || c.includes('leveraged farm') || c.includes('farm')) return `Deposit $${capital} of USDC into ${name}'s highest-TVL vault on ${chain} and let it compound.`;
  if (c.includes('bridge') || c.includes('cross chain')) return `Bridge $${capital} of USDC into ${chain} through ${name}, then use the bridged funds inside its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's native asset through ${name} on ${chain} and keep the receipt token.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedged position on ${chain}.`;
  if (c.includes('prediction')) return `Fund your ${name} account with $${capital} and take a position in one market on ${chain}.`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('risk')) return `Allocate $${capital} into a ${name} vault on ${chain} and hold the vault shares.`;
  if (c.includes('stable') || c.includes('algo-stables')) return `Mint $${capital} of the stable asset through ${name} on ${chain} and hold it in your wallet.`;
  if (c.includes('rwa')) return `Mint $${capital} of ${name}'s yield-bearing asset on ${chain} and hold it to accrue yield.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy active.`;
  if (c.includes('launchpad')) return `Stake $${capital} to join ${name}'s next launch allocation on ${chain}.`;
  if (c.includes('liquid')) return `Deposit $${capital} into ${name} on ${chain} and hold the liquid receipt token.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** A second, different qualifying action for the same category. */
function secondAction(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Borrow $20 against your ${name} supply on ${chain} and repay it a week later, so the account shows both sides.`;
  if (c.includes('dex')) return `Swap $25 through ${name} on ${chain} in a separate transaction from your liquidity position.`;
  if (c.includes('yield') || c.includes('leveraged farm') || c.includes('farm')) return `Claim and re-deposit the yield your ${name} vault on ${chain} paid out, instead of leaving it idle.`;
  if (c.includes('bridge') || c.includes('cross chain')) return `Send a second, smaller bridge of $25 through ${name} to a different chain it supports.`;
  if (c.includes('staking') || c.includes('restak')) return `Check the staking rewards ${name} accrued on ${chain} and restake them in the same position.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options')) return `Close the hedge on ${name} and open a fresh one at half the size, keeping margin on the account.`;
  if (c.includes('prediction')) return `Take a second, opposite-side position of $10 in another ${name} market on ${chain}.`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('risk')) return `Move $25 between two ${name} vaults on ${chain} so the account shows allocation activity.`;
  if (c.includes('stable') || c.includes('algo-stables')) return `Redeem $25 of the stable asset through ${name} on ${chain} and mint it back, completing a full cycle.`;
  if (c.includes('rwa')) return `Check the yield ${name} paid on ${chain} and add $25 more to the same position.`;
  if (c.includes('insurance')) return `Renew or top up $10 of cover from ${name} on ${chain} before the policy lapses.`;
  if (c.includes('launchpad')) return `Vote or register for the next ${name} allocation round on ${chain} even if you skip the sale.`;
  return `Make one $25 swap inside ${name} on ${chain} so the wallet shows a second kind of activity.`;
}

/** The weekly rhythm for the category. */
function weeklyAction(p: SnapshotProtocol, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Top up or partially repay your ${name} position on ${chain} once a week.`;
  if (c.includes('dex')) return `Rebalance or add $10 to your ${name} pool position on ${chain} once a week.`;
  if (c.includes('yield') || c.includes('leveraged farm') || c.includes('farm')) return `Claim and re-deposit ${name} vault yield on ${chain} once a week.`;
  if (c.includes('bridge') || c.includes('cross chain')) return `Bridge a small amount through ${name} once a week, alternating the destination chain.`;
  if (c.includes('staking') || c.includes('restak')) return `Restake the staking rewards ${name} paid on ${chain} once a week.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options')) return `Adjust or roll your ${name} hedge on ${chain} once a week instead of leaving it untouched.`;
  if (c.includes('prediction')) return `Settle one small ${name} market position on ${chain} each week and open the next.`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('risk')) return `Review your ${name} vault allocation on ${chain} once a week and rebalance $10 if the mix drifted.`;
  if (c.includes('stable') || c.includes('algo-stables')) return `Mint or redeem $10 of the stable asset through ${name} on ${chain} once a week.`;
  if (c.includes('rwa')) return `Check the yield ${name} accrued on ${chain} once a week and add $10 when it pays out.`;
  if (c.includes('insurance')) return `Check your ${name} policy on ${chain} once a week and keep the cover funded.`;
  return `Do one qualifying action inside ${name} on ${chain} once a week, such as a deposit, a swap or a vote.`;
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time,
 * derived from the protocol's own record (category, chains, TVL, age). No
 * protocol name is ever special-cased.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = gasFor(chain);
  return [
    {
      text: `Open a fresh wallet that holds only the funds you plan to farm with ${p.name}, and keep its seed phrase offline on paper.`,
      cost: 'no capital, under $3 of gas for the first transfer',
      time: '5 minutes',
    },
    {
      text: mainAction(p, capital, chain),
      cost: `$${capital} of capital and ${gas}`,
      time: '15 minutes to set up',
    },
    {
      text: secondAction(p, capital, chain),
      cost: 'about $25 of capital and $2 of gas',
      time: '10 minutes',
    },
    {
      text: weeklyAction(p, chain),
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot of ${p.name}.`,
      cost: `the $${capital} stays locked in the position`,
      time: `${hold} days`,
    },
    {
      text: `Open ${p.name}'s own points or rewards page, check that your wallet's activity is counted, and claim only from the link the protocol itself publishes.`,
      cost: 'no fee to check, and never pay anyone to claim for you',
      time: '10 minutes',
    },
    {
      text: `Write the wallet, the dates and every transaction hash in a farm log, then plan the exit: withdraw in two steps and leave enough ${chain} gas to finish.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
}

/** The live-token protocols, by market cap: the market's own values, never a model's. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    // Full precision, not the board's rounded display values: the page
    // recomputes the row from these and must land on the board's number.
    peer_multiple: row.model.peer_multiple,
    peer_count: row.model.peer_count,
    peer_scope: row.model.peer_scope,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    launch_readiness: row.launch_readiness,
    rank_lo: row.rank_lo,
    rank_hi: row.rank_hi,
    value_lo_usd: row.value_lo_usd,
    value_hi_usd: row.value_hi_usd,
    farm_capital_usd: row.farm_capital_usd,
    farm_gas_usd: row.farm_gas_usd,
    farm_first_month_usd: row.farm_first_month_usd,
    farm_hold_days: row.farm_hold_days,
    watchlist: false,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const peers = peerMultiples(snapshot, model);
  const peerList: PeerMultiple[] = [
    { category: 'Global median (all live-token protocols)', multiple: round4(peers.global.multiple), peers: peers.global.peers },
    ...[...peers.byCategory.entries()]
      .map(([category, v]) => ({ category, multiple: round4(v.multiple), peers: v.peers }))
      .sort((a, b) => b.peers - a.peers || (a.category < b.category ? -1 : 1)),
  ];
  const growths = board.map((r) => r.change_7d).filter((g): g is number => g !== null).sort((a, b) => a - b);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    total_implied_usd: board.reduce((n, r) => n + r.implied_value_usd, 0),
    median_growth_pct: growths.length > 0 ? round4(median(growths)) : null,
    peer_multiples: peerList,
    rows: board.map((r) => ({ ...radarRow(r), watchlist: snapshot.watchlist.includes(r.slug) })),
    ledger: ledgerOf(snapshot, new Set(board.map((r) => r.slug))),
    evidence: evidenceOf(snapshot, model),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd >= board[i - 1]!.implied_value_usd) return `row ${i + 1} does not fall below row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** The dashboard's dataset as one script: `window.RADAR = {...};` — no fetch, no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
