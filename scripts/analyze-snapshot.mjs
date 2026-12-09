import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const input = resolve(process.argv[2] ?? 'official/kit/token-radar-01-kit/input/snapshot.json');
const outDir = resolve('research');
mkdirSync(outDir, { recursive: true });
const bytes = readFileSync(input);
const snap = JSON.parse(bytes.toString('utf8'));
const errors = [];
const expected = ['category','chains','change_7d','gecko_id','listed_at','mcap_usd','name','slug','symbol','tvl_usd'].sort();
const slugPattern = /^\S+$/;
const seen = new Set();
let previous = '';
for (const [i,p] of snap.protocols.entries()) {
  const where = `protocols[${i}](${p.slug ?? '?'})`;
  const keys = Object.keys(p).sort();
  if (JSON.stringify(keys) !== JSON.stringify(expected)) errors.push(`${where}: fields ${keys.join(',')}`);
  if (typeof p.slug !== 'string' || !slugPattern.test(p.slug) || p.slug.length > 128) errors.push(`${where}: invalid slug`);
  if (seen.has(p.slug)) errors.push(`${where}: duplicate slug`);
  seen.add(p.slug);
  if (p.slug < previous) errors.push(`${where}: not sorted`);
  previous = p.slug;
  if (typeof p.name !== 'string' || !p.name.trim()) errors.push(`${where}: invalid name`);
  if (!(p.category === null || typeof p.category === 'string')) errors.push(`${where}: invalid category`);
  if (!Array.isArray(p.chains) || p.chains.some(c => typeof c !== 'string')) errors.push(`${where}: invalid chains`);
  if (!Number.isSafeInteger(p.tvl_usd) || p.tvl_usd < 0) errors.push(`${where}: invalid tvl_usd`);
  if (!(p.change_7d === null || (Number.isFinite(p.change_7d) && Math.abs(p.change_7d) <= 10000))) errors.push(`${where}: invalid change_7d`);
  if (!(p.mcap_usd === null || p.mcap_usd === -1 || (Number.isSafeInteger(p.mcap_usd) && p.mcap_usd >= 0))) errors.push(`${where}: invalid mcap_usd`);
  if (!(p.listed_at === null || (/^\d{4}-\d{2}-\d{2}$/.test(p.listed_at) && Number.isFinite(Date.parse(p.listed_at))))) errors.push(`${where}: invalid listed_at`);
  if (!(p.gecko_id === null || typeof p.gecko_id === 'string')) errors.push(`${where}: invalid gecko_id`);
  if (!(p.symbol === null || typeof p.symbol === 'string')) errors.push(`${where}: invalid symbol`);
}
if (!Array.isArray(snap.watchlist) || new Set(snap.watchlist).size !== snap.watchlist.length) errors.push('watchlist: invalid or duplicate');
for (const slug of snap.watchlist) if (!seen.has(slug)) errors.push(`watchlist: unknown ${slug}`);

const externalPath = resolve('research/external-llama-protocols.json');
let externalBySlug = new Map();
if (existsSync(externalPath)) {
  const externalRows = JSON.parse(readFileSync(externalPath,'utf8'));
  externalBySlug = new Map(externalRows.map(p => [p.slug,p]));
}
const blockedCategories = new Set(['Bridge','Canonical Bridge','Liquid Staking','Liquid Restaking','Restaked BTC','CEX']);
const exchangePrefix = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
const versionSuffix = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const derivativeWord = /\b(wrapped|staked|staking)\b/i;
const pretoken = p => p.gecko_id === null && p.symbol === null;
const watch = new Set(snap.watchlist);
const normalizeName = s => s.toLowerCase().replace(versionSuffix,'').replace(/[^a-z0-9]+/g,'');
const ledger = snap.protocols.map(p => {
  const reasons = [];
  const ext = externalBySlug.get(p.slug) ?? null;
  const externalParent = ext?.parentProtocol ?? null;
  if (!pretoken(p)) reasons.push('token_recorded');
  if (watch.has(p.slug)) reasons.push('official_watchlist');
  else {
    if (p.tvl_usd < snap.floor_usd) reasons.push('below_watchlist_floor');
    if (blockedCategories.has(p.category ?? '')) reasons.push('derivative_category');
    if (versionSuffix.test(p.name)) reasons.push('version_suffix');
    if (derivativeWord.test(p.name)) reasons.push('derivative_name');
    if (exchangePrefix.test(p.name)) reasons.push('exchange_prefix');
    if (externalParent) reasons.push('parent_protocol_recorded');
  }
  const eligible = watch.has(p.slug) || (pretoken(p) && !blockedCategories.has(p.category ?? '') && !versionSuffix.test(p.name) && !derivativeWord.test(p.name) && !exchangePrefix.test(p.name) && !externalParent);
  return {
    slug:p.slug,name:p.name,name_standard:p.name.trim().replace(/\s+/g,' '),category:p.category,category_standard:p.category ?? 'Uncategorized',chains:p.chains,chains_standard:[...new Set(p.chains)].sort(),tvl_usd:p.tvl_usd,
    change_7d:p.change_7d,mcap_usd:p.mcap_usd,listed_at:p.listed_at,
    token_recorded:!pretoken(p),watchlist:watch.has(p.slug),eligible,
    exclusion_reasons:reasons,
    normalized_name:normalizeName(p.name),
    external_parent_protocol:externalParent,
    external_url:ext?.url ?? null,
    external_description:ext?.description ?? null,
    external_current_token_recorded:Boolean(ext && ((ext.gecko_id && ext.gecko_id !== '-') || (ext.symbol && ext.symbol !== '-')))
  };
});
const eligible = ledger.filter(p => p.eligible);
const nameGroups = new Map();
for (const p of eligible) {
  const g = nameGroups.get(p.normalized_name) ?? [];
  g.push(p.slug); nameGroups.set(p.normalized_name,g);
}
const duplicateGroups = [...nameGroups.entries()].filter(([,v]) => v.length > 1).map(([name,slugs]) => ({name,slugs}));
const duplicateSlugs = new Set(duplicateGroups.flatMap(g => g.slugs));
const candidates = eligible.filter(p => !duplicateSlugs.has(p.slug)).sort((a,b) => b.tvl_usd-a.tvl_usd || a.slug.localeCompare(b.slug,'en'));
const duplicatesForReview = eligible.filter(p => duplicateSlugs.has(p.slug));
const tokenRows = ledger.filter(p => p.token_recorded && p.mcap_usd > 0 && p.tvl_usd > 0);
const byCategory = new Map();
for (const p of tokenRows) {
  const key = p.category ?? 'Uncategorized';
  const g = byCategory.get(key) ?? [];
  g.push(Math.log(p.mcap_usd/p.tvl_usd)); byCategory.set(key,g);
}
const quantile = (sorted,q) => sorted.length === 0 ? null : sorted[Math.min(sorted.length-1,Math.max(0,Math.round((sorted.length-1)*q)))];
const categoryBenchmarks = [...byCategory.entries()].map(([category,logs]) => {
  logs.sort((a,b)=>a-b);
  const q05=quantile(logs,.05), q25=quantile(logs,.25), q50=quantile(logs,.5), q75=quantile(logs,.75), q95=quantile(logs,.95);
  return {category,n:logs.length,median_multiple:Math.exp(q50),p25_multiple:Math.exp(q25),p75_multiple:Math.exp(q75),trimmed_p05_p95_median_multiple:Math.exp(quantile(logs.filter(x=>x>=q05&&x<=q95),.5))};
}).sort((a,b)=>b.n-a.n || a.category.localeCompare(b.category,'en'));
const countBy = (keyFn) => {
  const m=new Map(); for(const p of ledger){const k=String(keyFn(p));m.set(k,(m.get(k)??0)+1);} return [...m.entries()].sort((a,b)=>b[1]-a[1]).map(([value,count])=>({value,count}));
};
const asOfMs = Date.parse(`${snap.as_of}T00:00:00Z`);
const analysis = {
  input_path:input,input_sha256:createHash('sha256').update(bytes).digest('hex'),input_bytes:bytes.length,
  as_of:snap.as_of,source:snap.source,floor_usd:snap.floor_usd,
  counts:{protocols:ledger.length,watchlist:snap.watchlist.length,token_recorded:ledger.filter(p=>p.token_recorded).length,no_token_recorded:ledger.filter(p=>!p.token_recorded).length,eligible_after_observable_rules:eligible.length,unique_candidates:candidates.length,duplicate_candidates_for_review:duplicatesForReview.length},
  schema_errors:errors,
  missing:{category:ledger.filter(p=>p.category===null).length,change_7d:ledger.filter(p=>p.change_7d===null).length,listed_at:ledger.filter(p=>p.listed_at===null).length,mcap_usd:ledger.filter(p=>p.mcap_usd===null).length,chains_empty:ledger.filter(p=>p.chains.length===0).length},
  categories:countBy(p=>p.category),chains:countBy(p=>p.chains.join(', ')||'(none)'),
  exclusion_reason_counts:countBy(p=>p.exclusion_reasons.join('+')||'eligible'),
  watchlist:snap.watchlist.map(slug=>ledger.find(p=>p.slug===slug)),
  candidates,candidates_below_floor:candidates.filter(p=>p.tvl_usd<snap.floor_usd),candidates_above_floor_not_watchlist:candidates.filter(p=>p.tvl_usd>=snap.floor_usd),
  duplicate_groups:duplicateGroups,duplicates_for_review:duplicatesForReview,
  token_benchmark_rows:tokenRows.length,category_benchmarks:categoryBenchmarks,
  age_days:{min:Math.min(...ledger.filter(p=>p.listed_at).map(p=>(asOfMs-Date.parse(`${p.listed_at}T00:00:00Z`))/86400000)),max:Math.max(...ledger.filter(p=>p.listed_at).map(p=>(asOfMs-Date.parse(`${p.listed_at}T00:00:00Z`))/86400000))},
  limitations:['parentProtocol is absent from the ten-field snapshot, so the official watchlist is authoritative for parent exclusions.','No-token means DefiLlama records neither gecko_id nor symbol; it is not proof that no token exists.','Duplicate grouping uses normalized names only and is flagged for review, not silently treated as a parent relationship.']
};
writeFileSync(`${outDir}/snapshot-analysis.json`,JSON.stringify(analysis,null,2)+'\n');
writeFileSync(`${outDir}/protocol-ledger.json`,JSON.stringify(ledger,null,2)+'\n');
console.log(JSON.stringify({counts:analysis.counts,missing:analysis.missing,schema_errors:errors.length,duplicate_groups:duplicateGroups,category_benchmarks:categoryBenchmarks.slice(0,20),top_candidates:candidates.slice(0,20).map(p=>({slug:p.slug,name:p.name,tvl_usd:p.tvl_usd,category:p.category})),watchlist:analysis.watchlist.map(p=>({slug:p.slug,name:p.name,tvl_usd:p.tvl_usd,category:p.category}))},null,2));
if (errors.length) process.exitCode=1;
