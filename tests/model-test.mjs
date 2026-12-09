import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseSnapshot, estimateBenchmarks, scoreProtocol, buildRadar, boardIssue, MODEL_PARAMETERS } from '../lib/model.ts';

const snapshotPath = process.argv[2] ?? process.env.TOKEN_RADAR_SNAPSHOT ?? 'official/kit/token-radar-01-kit/input/snapshot.json';
const snapshotBytes = readFileSync(snapshotPath);
const snapshot = parseSnapshot(snapshotBytes.toString('utf8'));
const guides = readFileSync('data/farm-guides.jsonl','utf8').split(/\r?\n/).filter(Boolean).map(JSON.parse);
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
const first = buildRadar(snapshot,guides);
const second = buildRadar(snapshot,guides);
assert.deepEqual(first,second,'buildRadar is not deterministic');
assert.equal(boardIssue(first.board,snapshot),null);
assert.equal(first.radar.counts.watchlist_covered,snapshot.watchlist.length);
assert.equal(first.radar.sensitivity.cases,27);
assert.ok(first.radar.sensitivity.top_value_usd[0] <= first.radar.sensitivity.top_value_usd[1]);
assert.equal(first.radar.tokenized_comparables.length,20);
assert.ok(first.radar.tokenized_comparables.every(p => !first.board.some(r => r.slug === p.slug)));
assert.ok(first.board.length >= 100);
assert.ok(first.radar.counts.non_watchlist_rows >= 60);

const sensitivity = [];
for (const growth_weight of [0,0.25,0.5]) {
  for (const maturity_weight of [0,0.10,0.20]) {
    for (const prior_strength of [0,5,10]) {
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
  checks:['independent formula recomputation','range ordering','name independence','missing-value neutrality','growth cap','deep determinism','board gate invariants','watchlist coverage','minimum non-watchlist coverage']
};
writeFileSync('research/model-report.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({status:'PASS',checks:report.checks,counts:report.counts,top:report.top_20.slice(0,5),sensitivity_cases:sensitivity.length},null,2));
