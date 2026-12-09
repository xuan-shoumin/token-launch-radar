// Token Launch Radar: deterministic, snapshot-derived valuation and board construction.
// No protocol name is used as a valuation input. Research files supply only reviewed farm actions
// and eligibility decisions; every monetary score is computed here from the sealed snapshot.

export interface Protocol {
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
  protocols: Protocol[];
  watchlist: string[];
}

export interface Guide {
  slug: string;
  name: string;
  purpose: string;
  products: string[];
  chains_verified: string[];
  farm_steps: string[];
  cost_time: string;
  incentive_status: 'confirmed_points' | 'confirmed_rewards' | 'no_public_incentive_found' | 'unclear';
  incentive_note: string;
  risks: string[];
  eligibility: 'eligible' | 'review' | 'exclude_non_watchlist' | 'reference_only';
  eligibility_note: string;
  farm_action_verified: boolean;
  boundary_derivative_review?: boolean;
  reference_kind?: 'cex_reference' | 'bridge_reference' | 'staking_boundary';
  sources: Array<{ title: string; url: string; kind: 'official' | 'reliable_secondary'; supports: string; retrieved_at?: string; retrieval_status?: string }>;
  confidence: 'high' | 'medium' | 'low';
  verified_at: string;
}

export interface Benchmark {
  category: string;
  n: number;
  median_multiple: number;
  p25_multiple: number;
  p75_multiple: number;
}

export interface ModelParameters {
  growth_weight: number;
  growth_cap_pct: number;
  maturity_weight: number;
  maturity_cap: number;
  prior_strength: number;
}

export const MODEL_PARAMETERS: ModelParameters = {
  growth_weight: 0.25,
  growth_cap_pct: 25,
  maturity_weight: 0.10,
  maturity_cap: 1.20,
  prior_strength: 10,
};

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  token_status: 'no_token_recorded';
  watchlist: boolean;
  model: {
    benchmark_category: string;
    benchmark_n: number;
    benchmark_multiple: number;
    growth_factor: number;
    maturity_factor: number;
    age_days: number | null;
    low_value_usd: number;
    high_value_usd: number;
    tvl_component_usd: number;
    growth_delta_usd: number;
    maturity_delta_usd: number;
    confidence: 'high' | 'medium' | 'low';
    rationale: string;
  };
  research: {
    purpose: string;
    products: string[];
    chains_verified: string[];
    cost_time: string;
    incentive_status: Guide['incentive_status'];
    incentive_note: string;
    risks: string[];
    eligibility: Guide['eligibility'];
    eligibility_note: string;
    farm_action_verified: boolean;
    boundary_derivative_review?: boolean;
    sources: Guide['sources'];
    confidence: Guide['confidence'];
    verified_at: string;
  };
}

export interface ReferenceProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  reference_kind: 'cex_reference' | 'bridge_reference' | 'staking_boundary';
  eligibility: 'reference_only';
  purpose: string;
  products: string[];
  interaction_steps: string[];
  cost_time: string;
  risks: string[];
  sources: Guide['sources'];
  confidence: Guide['confidence'];
  verified_at: string;
}

export interface RadarData {
  schema: 'token-radar/v1';
  as_of: string;
  source: string;
  floor_usd: number;
  generated_by: string;
  counts: {
    snapshot_protocols: number;
    watchlist: number;
    token_recorded: number;
    no_token_recorded: number;
    board_rows: number;
    watchlist_covered: number;
    non_watchlist_rows: number;
    reference_protocols: number;
    total_supported: number;
  };
  methodology: {
    summary: string;
    formula: string;
    parameters: ModelParameters;
    assumptions: string[];
    limitations: string[];
    tie_break: string;
  };
  benchmarks: Benchmark[];
  global_benchmark: Benchmark;
  sensitivity: {
    cases: number;
    top_value_usd: [number,number];
    median_value_usd: [number,number];
    max_mean_absolute_rank_movement: number;
  };
  tokenized_comparables: Array<{slug:string;name:string;category:string|null;tvl_usd:number;mcap_usd:number;change_7d:number|null}>;
  reference_protocols: ReferenceProtocol[];
  rows: BoardRow[];
}

const FIELDS = ['slug','name','category','chains','tvl_usd','change_7d','mcap_usd','listed_at','gecko_id','symbol'].sort();
const BLOCKED_CATEGORIES = new Set(['Bridge','Canonical Bridge','Liquid Staking','Liquid Restaking','Restaked BTC','CEX']);
const VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const DERIVATIVE_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;

export function parseSnapshot(text: string): Snapshot {
  const value = JSON.parse(text) as Snapshot;
  if (!value || !Array.isArray(value.protocols) || !Array.isArray(value.watchlist)) throw new Error('snapshot: protocols/watchlist must be arrays');
  if (!Number.isSafeInteger(value.floor_usd) || value.floor_usd <= 0) throw new Error('snapshot: invalid floor_usd');
  const seen = new Set<string>();
  for (const p of value.protocols) {
    if (JSON.stringify(Object.keys(p).sort()) !== JSON.stringify(FIELDS)) throw new Error(`snapshot: ${p.slug ?? '?'} does not carry the ten official fields`);
    if (typeof p.slug !== 'string' || !p.slug || /\s/.test(p.slug) || p.slug.length > 128) throw new Error('snapshot: invalid slug');
    if (seen.has(p.slug)) throw new Error(`snapshot: duplicate slug ${p.slug}`);
    seen.add(p.slug);
    if (typeof p.name !== 'string' || !p.name.trim()) throw new Error(`snapshot: ${p.slug} invalid name`);
    if (!(p.category === null || typeof p.category === 'string')) throw new Error(`snapshot: ${p.slug} invalid category`);
    if (!Array.isArray(p.chains) || p.chains.some(c => typeof c !== 'string')) throw new Error(`snapshot: ${p.slug} invalid chains`);
    if (!Number.isSafeInteger(p.tvl_usd) || p.tvl_usd < 0) throw new Error(`snapshot: ${p.slug} invalid TVL`);
    if (!(p.change_7d === null || Number.isFinite(p.change_7d))) throw new Error(`snapshot: ${p.slug} invalid change_7d`);
    if (!(p.mcap_usd === null || p.mcap_usd === -1 || (Number.isSafeInteger(p.mcap_usd) && p.mcap_usd >= 0))) throw new Error(`snapshot: ${p.slug} invalid market cap`);
    if (!(p.listed_at === null || (/^\d{4}-\d{2}-\d{2}$/.test(p.listed_at) && Number.isFinite(Date.parse(p.listed_at))))) throw new Error(`snapshot: ${p.slug} invalid listed_at`);
  }
  for (const slug of value.watchlist) if (!seen.has(slug)) throw new Error(`snapshot: watchlist names unknown slug ${slug}`);
  return value;
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 1;
  const at = (sorted.length - 1) * q;
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (at - lo);
}

function benchmarkFromLogs(category: string, logs: number[]): Benchmark {
  if (logs.length === 0) return { category, n: 0, median_multiple: 1, p25_multiple: 1, p75_multiple: 1 };
  const sorted = [...logs].sort((a,b) => a-b);
  return {
    category,
    n: sorted.length,
    median_multiple: Math.exp(quantile(sorted, 0.5)),
    p25_multiple: Math.exp(quantile(sorted, 0.25)),
    p75_multiple: Math.exp(quantile(sorted, 0.75)),
  };
}

function benchmarkUniverseEligible(p: Protocol): boolean {
  return !BLOCKED_CATEGORIES.has(p.category ?? '') && !VERSION_SUFFIX.test(p.name) && !DERIVATIVE_WORD.test(p.name) && !EXCHANGE_PREFIX.test(p.name);
}

export function estimateBenchmarks(protocols: Protocol[]): { global: Benchmark; categories: Map<string,Benchmark> } {
  const globalLogs: number[] = [];
  const categoryLogs = new Map<string,number[]>();
  for (const p of protocols) {
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const logRatio = Math.log(p.mcap_usd / p.tvl_usd);
    if (benchmarkUniverseEligible(p)) globalLogs.push(logRatio);
    const key = p.category ?? 'Uncategorized';
    const group = categoryLogs.get(key) ?? [];
    group.push(logRatio);
    categoryLogs.set(key, group);
  }
  return {
    global: benchmarkFromLogs('Standalone token-bearing protocols', globalLogs),
    categories: new Map([...categoryLogs.entries()].map(([category,logs]) => [category,benchmarkFromLogs(category,logs)])),
  };
}

function shrink(category: Benchmark | undefined, global: Benchmark, field: 'median_multiple'|'p25_multiple'|'p75_multiple', priorStrength: number): { value:number; n:number; category:string } {
  if (!category || category.n === 0) return { value: global[field], n: 0, category: global.category };
  const weight = category.n / (category.n + priorStrength);
  const value = Math.exp(weight * Math.log(category[field]) + (1-weight) * Math.log(global[field]));
  return { value, n: category.n, category: category.category };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function ageInDays(listedAt: string | null, asOf: string): number | null {
  if (!listedAt) return null;
  const days = Math.floor((Date.parse(`${asOf}T00:00:00Z`) - Date.parse(`${listedAt}T00:00:00Z`)) / 86_400_000);
  return Number.isFinite(days) && days >= 0 ? days : null;
}

export function scoreProtocol(p: Protocol, asOf: string, benchmarks: { global:Benchmark; categories:Map<string,Benchmark> }, params: ModelParameters = MODEL_PARAMETERS): Omit<BoardRow,'rank'|'farm_steps'|'research'> {
  const category = benchmarks.categories.get(p.category ?? 'Uncategorized');
  const median = shrink(category, benchmarks.global, 'median_multiple', params.prior_strength);
  const p25 = shrink(category, benchmarks.global, 'p25_multiple', params.prior_strength);
  const p75 = shrink(category, benchmarks.global, 'p75_multiple', params.prior_strength);
  const observedGrowth = p.change_7d ?? 0;
  const cappedGrowth = clamp(observedGrowth, -params.growth_cap_pct, params.growth_cap_pct);
  const growthFactor = Math.exp(params.growth_weight * cappedGrowth / 100);
  const ageDays = ageInDays(p.listed_at, asOf);
  const maturityFactor = ageDays === null ? 1 : Math.min(params.maturity_cap, Math.exp(params.maturity_weight * Math.log1p(ageDays / 365)));
  const tvlComponent = p.tvl_usd * median.value;
  const afterGrowth = tvlComponent * growthFactor;
  const rawValue = afterGrowth * maturityFactor;
  const lowRaw = p.tvl_usd * p25.value * Math.min(1,growthFactor) * maturityFactor;
  const highRaw = p.tvl_usd * p75.value * Math.max(1,growthFactor) * maturityFactor;
  const implied = Math.max(1, Math.min(100_000_000_000_000, Math.round(rawValue)));
  const confidence = median.n >= 8 ? 'high' : median.n >= 3 ? 'medium' : 'low';
  const growthNote = p.change_7d === null ? '7-day change missing, so momentum is neutral' : `7-day TVL change ${p.change_7d > 0 ? '+' : ''}${p.change_7d}% is capped at ±${params.growth_cap_pct}%`;
  const ageNote = ageDays === null ? 'listing date missing, so maturity is neutral' : `${ageDays} days since DefiLlama began tracking the protocol`;
  return {
    slug:p.slug,
    name:p.name,
    implied_value_usd:implied,
    category:p.category,
    chains:p.chains,
    tvl_usd:p.tvl_usd,
    change_7d:p.change_7d,
    listed_at:p.listed_at,
    token_status:'no_token_recorded',
    watchlist:false,
    model:{
      benchmark_category:median.category,
      benchmark_n:median.n,
      benchmark_multiple:median.value,
      growth_factor:growthFactor,
      maturity_factor:maturityFactor,
      age_days:ageDays,
      low_value_usd:Math.max(1,Math.round(lowRaw)),
      high_value_usd:Math.max(implied,Math.round(highRaw)),
      tvl_component_usd:Math.round(tvlComponent),
      growth_delta_usd:Math.round(afterGrowth-tvlComponent),
      maturity_delta_usd:Math.round(rawValue-afterGrowth),
      confidence,
      rationale:`TVL $${p.tvl_usd.toLocaleString('en-US')} × ${median.value.toFixed(3)} category/global multiple; ${growthNote}; ${ageNote}.`,
    },
  };
}

export function buildRadar(snapshot: Snapshot, guides: Guide[], references: Guide[] = []): { board:BoardRow[]; radar:RadarData } {
  const guideBySlug = new Map(guides.map(g => [g.slug,g]));
  if (guideBySlug.size !== guides.length) throw new Error('research: duplicate guide slug');
  for (const slug of snapshot.watchlist) if (!guideBySlug.has(slug)) throw new Error(`research: watchlist protocol ${slug} has no reviewed guide`);
  const benchmarks = estimateBenchmarks(snapshot.protocols);
  const selected: Protocol[] = [];
  for (const p of snapshot.protocols) {
    const guide = guideBySlug.get(p.slug);
    if (!guide) continue;
    if (snapshot.watchlist.includes(p.slug)) {
      selected.push(p);
      continue;
    }
    if (p.gecko_id !== null || p.symbol !== null) continue;
    if (guide.eligibility === 'exclude_non_watchlist') continue;
    if (EXCHANGE_PREFIX.test(p.name) && guide.boundary_derivative_review !== true) continue;
    if (BLOCKED_CATEGORIES.has(p.category ?? '') && guide.boundary_derivative_review !== true) continue;
    if (VERSION_SUFFIX.test(p.name) && guide.eligibility !== 'review') continue;
    if (DERIVATIVE_WORD.test(p.name) && guide.eligibility !== 'review') continue;
    // Reviewed parent/version/derivative-boundary cases remain visible, but hard category and
    // exchange guards still apply unless the research layer explicitly flags a boundary review.
    selected.push(p);
  }
  const scored = selected.map(p => {
    const guide = guideBySlug.get(p.slug)!;
    const base = scoreProtocol(p,snapshot.as_of,benchmarks);
    const row:BoardRow = {
      ...base,
      rank:0,
      farm_steps:guide.farm_steps,
      watchlist:snapshot.watchlist.includes(p.slug),
      research:{
        purpose:guide.purpose,
        products:guide.products,
        chains_verified:guide.chains_verified,
        cost_time:guide.cost_time,
        incentive_status:guide.incentive_status,
        incentive_note:guide.incentive_note,
        risks:guide.risks,
        eligibility:guide.eligibility,
        eligibility_note:guide.eligibility_note,
        farm_action_verified:guide.farm_action_verified,
        boundary_derivative_review:guide.boundary_derivative_review,
        sources:guide.sources,
        confidence:guide.confidence,
        verified_at:guide.verified_at,
      },
    };
    return row;
  });
  scored.sort((a,b) => b.implied_value_usd-a.implied_value_usd || b.tvl_usd-a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  scored.forEach((row,i) => { row.rank = i+1; });
  const board = scored;
  const watchlistCovered = board.filter(r => r.watchlist).length;
  const baseRanks = new Map(board.map(row => [row.slug,row.rank]));
  const topValues: number[] = [];
  const medianValues: number[] = [];
  const rankMovements: number[] = [];
  for (const growth_weight of [0,0.25,0.5]) {
    for (const maturity_weight of [0,0.10,0.20]) {
      for (const prior_strength of [5,10,20]) {
        const params = { ...MODEL_PARAMETERS, growth_weight, maturity_weight, prior_strength };
        const variant = selected.map(p => ({ p, value:scoreProtocol(p,snapshot.as_of,benchmarks,params).implied_value_usd }))
          .sort((a,b) => b.value-a.value || b.p.tvl_usd-a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
        const values = variant.map(v => v.value).sort((a,b) => a-b);
        topValues.push(values[values.length-1]!);
        medianValues.push(values[Math.floor(values.length/2)]!);
        rankMovements.push(variant.reduce((sum,row,i) => sum + Math.abs((i+1) - (baseRanks.get(row.p.slug) ?? i+1)),0) / variant.length);
      }
    }
  }
  const tokenizedComparables = snapshot.protocols
    .filter(p => (p.gecko_id !== null || p.symbol !== null) && p.mcap_usd !== null && p.mcap_usd > 0 && p.category !== 'CEX')
    .sort((a,b) => b.mcap_usd!-a.mcap_usd! || b.tvl_usd-a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0,20)
    .map(p => ({slug:p.slug,name:p.name,category:p.category,tvl_usd:p.tvl_usd,mcap_usd:p.mcap_usd!,change_7d:p.change_7d}));
  const radar:RadarData = {
    schema:'token-radar/v1',
    as_of:snapshot.as_of,
    source:snapshot.source,
    floor_usd:snapshot.floor_usd,
    generated_by:'Token Launch Radar — robust category multiples with growth and maturity adjustments',
    counts:{
      snapshot_protocols:snapshot.protocols.length,
      watchlist:snapshot.watchlist.length,
      token_recorded:snapshot.protocols.filter(p => p.gecko_id !== null || p.symbol !== null).length,
      no_token_recorded:snapshot.protocols.filter(p => p.gecko_id === null && p.symbol === null).length,
      board_rows:board.length,
      watchlist_covered:watchlistCovered,
      non_watchlist_rows:board.length-watchlistCovered,
      reference_protocols:references.length,
      total_supported:board.length+references.length,
    },
    methodology:{
      summary:'Implied token market value if the sealed protocol record persisted. It is not a token-price forecast, airdrop probability, or expected user return.',
      formula:'round(TVL × shrunk category median(market cap / TVL) × exp(0.25 × capped 7-day growth) × maturity factor)',
      parameters:MODEL_PARAMETERS,
      assumptions:[
        'Token-bearing snapshot protocols provide the market-cap-to-TVL benchmarks; the global prior excludes CEX, bridge, liquid-staking/restaking, versioned and derivative-named products, and category medians are geometrically shrunk to it with prior strength 10. Sensitivity tests prior strengths 5, 10 and 20.',
        'Seven-day growth is a modest momentum adjustment, capped at ±25% to prevent one week from dominating a structural valuation.',
        'Time since DefiLlama began tracking is a proxy for operating maturity, not proof of token-free duration; missing dates are neutral.',
        'Whole-dollar outputs are rounded only after all calculations; equal values are ordered by TVL then slug, with no artificial value perturbation.',
      ],
      limitations:[
        'The snapshot has no revenue, fees, circulating supply, FDV, user counts or confirmed airdrop flag.',
        'Market cap is not fully diluted valuation; category samples are uneven and some are very small.',
        'A protocol recording no token may still have issued one that DefiLlama does not carry.',
        'The range reflects benchmark dispersion and one-sided momentum, not a statistical confidence interval.',
      ],
      tie_break:'implied value descending, then TVL descending, then slug ascending',
    },
    benchmarks:[...benchmarks.categories.values()].sort((a,b)=>b.n-a.n || a.category.localeCompare(b.category,'en')),
    global_benchmark:benchmarks.global,
    sensitivity:{
      cases:topValues.length,
      top_value_usd:[Math.min(...topValues),Math.max(...topValues)],
      median_value_usd:[Math.min(...medianValues),Math.max(...medianValues)],
      max_mean_absolute_rank_movement:Math.max(...rankMovements),
    },
    tokenized_comparables:tokenizedComparables,
    reference_protocols:references.map(guide => {
      const p = snapshot.protocols.find(item => item.slug === guide.slug)!;
      return {
        slug:guide.slug,name:guide.name,category:p.category,chains:p.chains,tvl_usd:p.tvl_usd,
        change_7d:p.change_7d,listed_at:p.listed_at,reference_kind:guide.reference_kind ?? 'bridge_reference',eligibility:'reference_only',
        purpose:guide.purpose,products:guide.products,interaction_steps:guide.farm_steps,cost_time:guide.cost_time,
        risks:guide.risks,sources:guide.sources,confidence:guide.confidence,verified_at:guide.verified_at
      };
    }),
    rows:board,
  };
  return { board,radar };
}

export function dataScript(radar:RadarData): string {
  return `window.TOKEN_RADAR=${JSON.stringify(radar)};\n`;
}

export function boardIssue(board:BoardRow[],snapshot:Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board has ${board.length} rows, outside 100..4000`;
  const validSlugs = new Set(snapshot.protocols.map(p => p.slug));
  const seen = new Set<string>();
  const values = new Set<number>();
  let previous = Infinity;
  for (let i=0;i<board.length;i++) {
    const row = board[i];
    if (!validSlugs.has(row.slug)) return `unknown slug ${row.slug}`;
    if (seen.has(row.slug)) return `duplicate slug ${row.slug}`;
    seen.add(row.slug);
    if (row.rank !== i+1) return `rank ${row.rank} at position ${i+1}`;
    if (!Number.isSafeInteger(row.implied_value_usd) || row.implied_value_usd <= 0 || row.implied_value_usd > 100_000_000_000_000) return `invalid implied value for ${row.slug}`;
    if (row.implied_value_usd > previous) return `value rises at ${row.slug}`;
    previous = row.implied_value_usd;
    values.add(row.implied_value_usd);
    if (!Array.isArray(row.farm_steps) || row.farm_steps.length < 3 || row.farm_steps.length > 12) return `farm step count for ${row.slug}`;
    for (const step of row.farm_steps) if (typeof step !== 'string' || step.trim().length < 20 || step.trim().length > 600) return `farm step length for ${row.slug}`;
  }
  if (values.size === 1) return 'all implied values are identical';
  for (const slug of snapshot.watchlist) if (!seen.has(slug)) return `watchlist slug missing: ${slug}`;
  return null;
}
