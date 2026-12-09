import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { parseSnapshot, estimateBenchmarks, scoreProtocol, buildRadar, boardIssue, MODEL_PARAMETERS } from '../lib/model.ts';

const snapshotPath = process.argv[2] ?? process.env.TOKEN_RADAR_SNAPSHOT ?? 'official/kit/token-radar-01-kit/input/snapshot.json';
const snapshotBytes = readFileSync(snapshotPath);
const snapshot = parseSnapshot(snapshotBytes.toString('utf8'));
const guides = readFileSync('data/farm-guides.jsonl','utf8').split(/\r?\n/).filter(Boolean).map(JSON.parse);
const references = existsSync('data/reference-protocols.jsonl') ? readFileSync('data/reference-protocols.jsonl','utf8').split(/\r?\n/).filter(Boolean).map(JSON.parse) : [];
const benchmarks = estimateBenchmarks(snapshot.protocols);
const bySlug = new Map(snapshot.protocols.map(p => [p.slug,p]));
const selected = snapshot.protocols.filter(p => guides.some(g => g.slug === p.slug));
for (const p of selected) {
  const score = scoreProtocol(p,snapshot.as_of,benchmarks);
  const independent = Math.max(1,Math.round(p.tvl_usd * score.model.benchmark_multiple * score.model.growth_factor * score.model.maturity_factor));
  assert.equal(score.implied_value_usd,independent,`formula mismatch ${p.slug}`);
  assert.ok(score.model.low_value_usd <= score.implied_value_usd);
  assert.ok(score.model.high_value_usd >= score.implied_value_usd);
}
const renamed = { ...selected[0], name:'A Completely Different Name', slug:'renamed-test-slug' };
assert.equal(scoreProtocol(renamed,snapshot.as_of,benchmarks).implied_value_usd,scoreProtocol(selected[0],snapshot.as_of,benchmarks).implied_value_usd,'name affected value');
const missing = { ...selected[0], change_7d:null, listed_at:null };
const missingScore = scoreProtocol(missing,snapshot.as_of,benchmarks);
assert.equal(missingScore.model.growth_factor,1);
assert.equal(missingScore.model.maturity_factor,1);
const extreme = scoreProtocol({ ...selected[0], change_7d:9999 },snapshot.as_of,benchmarks);
assert.ok(Math.abs(extreme.model.growth_factor - Math.exp(MODEL_PARAMETERS.growth_weight * MODEL_PARAMETERS.growth_cap_pct / 100)) < 1e-12);
const first = buildRadar(snapshot,guides,references);
const second = buildRadar(snapshot,guides,references);
assert.deepEqual(first,second,'buildRadar is not deterministic');
assert.equal(boardIssue(first.board,snapshot),null);
assert.equal(first.radar.counts.watchlist_covered,snapshot.watchlist.length);
assert.equal(first.radar.sensitivity.cases,27);
assert.ok(first.radar.sensitivity.top_value_usd[0] <= first.radar.sensitivity.top_value_usd[1]);
assert.equal(first.radar.tokenized_comparables.length,20);
assert.ok(first.radar.tokenized_comparables.every(p => !first.board.some(r => r.slug === p.slug)));
assert.equal(first.radar.counts.reference_protocols,references.length);
assert.equal(first.radar.counts.total_supported,first.board.length+references.length);
assert.ok(references.every(r => r.eligibility === 'reference_only' && !first.board.some(row => row.slug === r.slug)));
assert.ok(first.radar.reference_protocols.every(r => r.eligibility === 'reference_only' && !('rank' in r) && !('implied_value_usd' in r) && !('model' in r) && !('farm_steps' in r)));
const minimumRows = Number(process.env.TOKEN_RADAR_MIN_ROWS ?? 100);
assert.ok(first.board.length >= minimumRows);
assert.ok(first.radar.counts.non_watchlist_rows >= 60);
assert.ok(first.board.every(r => r.research.boundary_derivative_review !== true || r.research.eligibility === 'review'));
const blockedCategories = new Set(['Bridge','Canonical Bridge','CEX','Liquid Staking','Liquid Restaking','Restaked BTC']);
assert.ok(first.board.every(r => !blockedCategories.has(r.category ?? '') || (r.research.boundary_derivative_review === true && r.research.eligibility === 'review')));
const versionSuffix = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
assert.ok(first.board.every(r => !versionSuffix.test(r.name) || r.research.eligibility === 'review'));
const compact = value => {
  const n = Number(value);
  if (n >= 1e12) return '$' + (n/1e12).toFixed(2) + 'T';
  if (n >= 1e9) return '$' + (n/1e9).toFixed(2) + 'B';
  if (n >= 1e6) return '$' + (n/1e6).toFixed(1) + 'M';
  if (n >= 1e3) return '$' + (n/1e3).toFixed(0) + 'K';
  return '$' + n.toFixed(0);
};
const staticCard = readFileSync('dashboard/index.html','utf8');
assert.ok(staticCard.includes(`Standalone token-bearing calibration set: ${first.radar.global_benchmark.n} protocols; median market-cap/TVL ${first.radar.global_benchmark.median_multiple.toFixed(3)}×; interquartile range ${first.radar.global_benchmark.p25_multiple.toFixed(3)}×–${first.radar.global_benchmark.p75_multiple.toFixed(3)}×.`));
assert.ok(staticCard.includes(`shrunk to this prior with strength ${first.radar.methodology.parameters.prior_strength}.`));
assert.ok(staticCard.includes(`${compact(first.radar.sensitivity.top_value_usd[0])} – ${compact(first.radar.sensitivity.top_value_usd[1])}`));
assert.ok(staticCard.includes(`${compact(first.radar.sensitivity.median_value_usd[0])} – ${compact(first.radar.sensitivity.median_value_usd[1])}`));
assert.ok(staticCard.includes(`${first.radar.sensitivity.max_mean_absolute_rank_movement.toFixed(1)} places`));
const top = first.board[0];
assert.ok(staticCard.includes(`${top.model.benchmark_category} n=${top.model.benchmark_n} · ${top.model.benchmark_multiple.toFixed(3)}× · ${top.model.confidence} confidence`));

const sensitivity = [];
for (const growth_weight of [0,0.25,0.5]) {
  for (const maturity_weight of [0,0.10,0.20]) {
    for (const prior_strength of [5,10,20]) {
      const params = { ...MODEL_PARAMETERS, growth_weight, maturity_weight, prior_strength };
      const scored = selected.map(p => ({ slug:p.slug, value:scoreProtocol(p,snapshot.as_of,benchmarks,params).implied_value_usd })).sort((a,b)=>b.value-a.value || a.slug.localeCompare(b.slug));
      const baseRank = new Map(first.board.map(r => [r.slug,r.rank]));
      const rankMovement = scored.reduce((sum,row,i) => sum + Math.abs((i+1) - (baseRank.get(row.slug) ?? i+1)),0) / scored.length;
      sensitivity.push({ growth_weight,maturity_weight,prior_strength,top_value:scored[0].value,median_value:scored[Math.floor(scored.length/2)].value,mean_absolute_rank_movement:rankMovement,top_slug:scored[0].slug });
    }
  }
}
const report = {
  verified_at:'2026-12-09',
  input_sha256:createHash('sha256').update(snapshotBytes).digest('hex'),
  counts:first.radar.counts,
  global_benchmark:benchmarks.global,
  category_benchmark_count:benchmarks.categories.size,
  top_20:first.board.slice(0,20).map(r => ({rank:r.rank,slug:r.slug,implied_value_usd:r.implied_value_usd,tvl_usd:r.tvl_usd,benchmark_n:r.model.benchmark_n,confidence:r.model.confidence})),
  sensitivity,
  checks:['independent formula recomputation','range ordering','name independence','missing-value neutrality','growth cap','deep determinism','board gate invariants','watchlist coverage','minimum non-watchlist coverage','blocked-category boundary invariant','version review invariant','static model card freshness']
};
writeFileSync('research/model-report.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({status:'PASS',checks:report.checks,counts:report.counts,top:report.top_20.slice(0,5),sensitivity_cases:sensitivity.length},null,2));
