import { readFileSync, writeFileSync } from 'node:fs';

const text = readFileSync('out/data.js','utf8');
const prefix = 'window.TOKEN_RADAR=';
if (!text.startsWith(prefix) || !text.endsWith(';\n')) throw new Error('out/data.js envelope missing');
const data = JSON.parse(text.slice(prefix.length,-2));
const compact = value => {
  const n = Number(value);
  if (n >= 1e12) return '$' + (n/1e12).toFixed(2) + 'T';
  if (n >= 1e9) return '$' + (n/1e9).toFixed(2) + 'B';
  if (n >= 1e6) return '$' + (n/1e6).toFixed(1) + 'M';
  if (n >= 1e3) return '$' + (n/1e3).toFixed(0) + 'K';
  return '$' + n.toFixed(0);
};
let html = readFileSync('dashboard/index.html','utf8');
const replacements = [
  [/Standalone token-bearing calibration set: \d+ protocols; median market-cap\/TVL [0-9.]+×; interquartile range [0-9.]+×–[0-9.]+×\./,
    `Standalone token-bearing calibration set: ${data.global_benchmark.n} protocols; median market-cap/TVL ${data.global_benchmark.median_multiple.toFixed(3)}×; interquartile range ${data.global_benchmark.p25_multiple.toFixed(3)}×–${data.global_benchmark.p75_multiple.toFixed(3)}×.`],
  [/shrunk to this prior with strength \d+\./, `shrunk to this prior with strength ${data.methodology.parameters.prior_strength}.`],
  [/27-case sensitivity: top value<\/span><b>[^<]+<\/b>/, `27-case sensitivity: top value</span><b>${compact(data.sensitivity.top_value_usd[0])} – ${compact(data.sensitivity.top_value_usd[1])}</b>`],
  [/27-case sensitivity: median value<\/span><b>[^<]+<\/b>/, `27-case sensitivity: median value</span><b>${compact(data.sensitivity.median_value_usd[0])} – ${compact(data.sensitivity.median_value_usd[1])}</b>`],
  [/Maximum mean absolute rank movement<\/span><b>[^<]+<\/b>/, `Maximum mean absolute rank movement</span><b>${data.sensitivity.max_mean_absolute_rank_movement.toFixed(1)} places</b>`],
];
for (const [pattern,replacement] of replacements) {
  if (!pattern.test(html)) throw new Error(`static model card pattern missing: ${pattern}`);
  html = html.replace(pattern,replacement);
}
const top = data.rows[0];
const rankPattern = /Rank 1 dependency<\/span><b>[^<]+<\/b>/;
if (!rankPattern.test(html)) throw new Error('rank 1 dependency line missing');
html = html.replace(rankPattern,`Rank 1 dependency</span><b>${top.model.benchmark_category} n=${top.model.benchmark_n} · ${top.model.benchmark_multiple.toFixed(3)}× · ${top.model.confidence} confidence</b>`);
const rangePattern = /Rank 1 rests on (?:one|\d+) category comparables? and a \$[^<]+ benchmark range\./;
if (!rangePattern.test(html)) throw new Error('rank 1 range sentence missing');
html = html.replace(rangePattern,`Rank 1 rests on ${top.model.benchmark_n} category comparable${top.model.benchmark_n === 1 ? '' : 's'} and a ${compact(top.model.low_value_usd)}–${compact(top.model.high_value_usd)} benchmark range.`);
writeFileSync('dashboard/index.html',html);
console.log(JSON.stringify({global:data.global_benchmark,sensitivity:data.sensitivity,top:{slug:top.slug,rank:top.rank,benchmark_n:top.model.benchmark_n,multiple:top.model.benchmark_multiple,range:[top.model.low_value_usd,top.model.high_value_usd]}},null,2));
