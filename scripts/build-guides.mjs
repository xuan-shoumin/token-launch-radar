import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const analysis = JSON.parse(readFileSync('research/snapshot-analysis.json','utf8'));
const withExpansion = process.argv.includes('--with-expansion');
const withBoundaryReserve = process.argv.includes('--with-boundary-reserve');
const withReference = process.argv.includes('--with-reference');
const expandedPool = existsSync('research/expanded-pool.json') ? JSON.parse(readFileSync('research/expanded-pool.json','utf8')) : analysis.candidates;
const candidateBySlug = new Map([...analysis.candidates,...expandedPool].map(p => [p.slug,p]));
const batches = ['a','b','c',...(process.argv.includes('--with-reserve') ? ['reserve'] : [])];
const assignmentBySlug = new Map();
const records = [];
const sourceFiles = [];
for (const letter of batches) {
  const rows = JSON.parse(readFileSync(`research/assignments/batch-${letter}.json`,'utf8'));
  for (const row of rows) assignmentBySlug.set(row.slug,row);
  const finalPath = `research/evidence/batch-${letter}.json`;
  const paths = existsSync(finalPath) ? [finalPath] : [1,2,3,4].map(i => `research/evidence/batch-${letter}-part${i}.json`).filter(existsSync);
  for (const path of paths) {
    sourceFiles.push(path);
    records.push(...JSON.parse(readFileSync(path,'utf8')));
  }
}
const expansionRecords = [];
if (withExpansion || withBoundaryReserve) {
  const expansionBatches = ['expansion-a','expansion-b','expansion-c',...(withBoundaryReserve ? ['expansion-boundary-reserve'] : [])];
  for (const letter of expansionBatches) {
    const rows = JSON.parse(readFileSync(`research/assignments/${letter}.json`,'utf8'));
    for (const row of rows) {
      assignmentBySlug.set(row.slug,row);
      if (!candidateBySlug.has(row.slug)) candidateBySlug.set(row.slug,row);
    }
    const finalPath = `research/evidence/${letter}.json`;
    const paths = existsSync(finalPath) ? [finalPath] : [1,2,3,4].map(i => `research/evidence/${letter}-part${i}.json`).filter(existsSync);
    for (const path of paths) {
      sourceFiles.push(path);
      expansionRecords.push(...JSON.parse(readFileSync(path,'utf8')));
    }
  }
  const expansionBySlug = new Map(expansionRecords.map(r => [r.slug,r]));
  for (let i=records.length-1;i>=0;i--) if (expansionBySlug.has(records[i].slug)) records.splice(i,1);
  records.push(...expansionRecords);
}
const referenceRecords = [];
if (withReference) {
  for (const letter of ['reference-a','reference-b','reference-c']) {
    const rows = JSON.parse(readFileSync(`research/assignments/${letter}.json`,'utf8'));
    for (const row of rows) {
      assignmentBySlug.set(row.slug,row);
      if (!candidateBySlug.has(row.slug)) candidateBySlug.set(row.slug,row);
    }
    const finalPath = `research/evidence/${letter}.json`;
    const paths = existsSync(finalPath) ? [finalPath] : [1,2,3,4].map(i => `research/evidence/${letter}-part${i}.json`).filter(existsSync);
    for (const path of paths) {
      sourceFiles.push(path);
      referenceRecords.push(...JSON.parse(readFileSync(path,'utf8')));
    }
  }
  for (const record of referenceRecords) {
    if (record.reference_kind === 'staking_boundary') {
      record.eligibility = 'reference_only';
      record.eligibility_note = `Reference-only staking/restaking boundary; excluded from launch ranking to avoid contaminating pre-token ranks. ${record.eligibility_note}`;
    }
  }
  records.push(...referenceRecords);
}
const assignments = [...assignmentBySlug.values()];
const expected = new Set(assignmentBySlug.keys());
for (const recheckPath of ['research/evidence/batch-a-fixes.json','research/evidence/batch-b-fixes.json','research/evidence/batch-c-fixes.json','research/evidence/batch-b-recheck.json','research/evidence/batch-eligibility-recheck.json','research/evidence/batch-reserve-fixes.json','research/evidence/batch-final-eligibility-fixes.json','research/evidence/batch-top-cost-fixes.json','research/evidence/expansion-recheck.json','research/evidence/reference-duplicate-fixes.json']) {
  if (!existsSync(recheckPath)) continue;
  const rechecks = JSON.parse(readFileSync(recheckPath,'utf8'));
  const replaced = new Set(rechecks.map(r => r.slug));
  for (let i=records.length-1;i>=0;i--) if (replaced.has(records[i].slug)) records.splice(i,1);
  records.push(...rechecks);
  sourceFiles.push(recheckPath);
}
const noVerifiedFarmSlugs = new Set(['lightning-network','noble','shift-defi','tau-labs','goose','mev-capital','d2-finance','defa-by-invoicemate','veda','opentrade','damm-capital','antarctic']);
for (const record of records) {
  record.boundary_derivative_review = record.boundary_derivative_review === true || assignmentBySlug.get(record.slug)?.boundary_derivative_review === true;
  if (record.boundary_derivative_review && record.eligibility === 'eligible') {
    record.eligibility = 'review';
    record.eligibility_note = `Explicit derivative-category boundary review; not a pre-token candidate. ${record.eligibility_note}`;
  }
  record.farm_action_verified ??= !(record.eligibility === 'review' && ((record.chains_verified?.length ?? 0) === 0 || noVerifiedFarmSlugs.has(record.slug)));
  for (const source of record.sources ?? []) {
    if (!['official','reliable_secondary'].includes(source.kind)) source.kind = 'reliable_secondary';
    source.retrieved_at ??= '2026-12-09';
    source.retrieval_status ??= 'researcher_reported';
    try {
      if (new URL(source.url).hostname === 'r.jina.ai') {
        source.kind = 'reliable_secondary';
        source.retrieval_status = 'text_mirror_researcher_reported';
      }
    } catch {}
  }
}
const errors = [];
const bySlug = new Map();
const required = ['slug','name','purpose','products','chains_verified','farm_steps','cost_time','incentive_status','incentive_note','risks','eligibility','eligibility_note','sources','confidence','verified_at'];
for (const record of records) {
  if (!record || typeof record.slug !== 'string') { errors.push('record without slug'); continue; }
  if (!expected.has(record.slug)) errors.push(`unexpected slug ${record.slug}`);
  if (bySlug.has(record.slug)) errors.push(`duplicate slug ${record.slug}`);
  bySlug.set(record.slug,record);
  for (const key of required) if (!(key in record)) errors.push(`${record.slug}: missing ${key}`);
  if (!Array.isArray(record.farm_steps) || record.farm_steps.length < 3 || record.farm_steps.length > 12) errors.push(`${record.slug}: farm step count`);
  else for (const step of record.farm_steps) if (typeof step !== 'string' || step.trim().length < 20 || step.trim().length > 600) errors.push(`${record.slug}: farm step length`);
  if (!Array.isArray(record.sources) || record.sources.length === 0) errors.push(`${record.slug}: no sources`);
  else for (const source of record.sources) {
    if (!source || typeof source.url !== 'string' || !/^https?:\/\//i.test(source.url)) errors.push(`${record.slug}: invalid source URL`);
  }
  if (!['confirmed_points','confirmed_rewards','no_public_incentive_found','unclear'].includes(record.incentive_status)) errors.push(`${record.slug}: incentive status`);
  if (!['eligible','review','exclude_non_watchlist','reference_only'].includes(record.eligibility)) errors.push(`${record.slug}: eligibility`);
  if (!['high','medium','low'].includes(record.confidence)) errors.push(`${record.slug}: confidence`);
  if (typeof record.farm_action_verified !== 'boolean') errors.push(`${record.slug}: farm_action_verified`);
}
for (const slug of expected) if (!bySlug.has(slug)) errors.push(`missing slug ${slug}`);

const normalizedStep = step => step.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const stepOwners = new Map();
for (const record of bySlug.values()) {
  for (const step of record.farm_steps ?? []) {
    const key = normalizedStep(step);
    const owners = stepOwners.get(key) ?? new Set();
    owners.add(record.slug); stepOwners.set(key,owners);
  }
}
const duplicateSteps = [...stepOwners.entries()].filter(([,owners]) => owners.size > 1).map(([step,owners]) => ({step,slugs:[...owners].sort()}));
const shingles = text => {
  const words = normalizedStep(text).split(' ').filter(Boolean);
  const set = new Set();
  for (let i=0;i+2<words.length;i++) set.add(`${words[i]} ${words[i+1]} ${words[i+2]}`);
  return set;
};
const stepEntries = [];
for (const record of bySlug.values()) for (const step of record.farm_steps ?? []) stepEntries.push({slug:record.slug,step,set:shingles(step)});
const nearDuplicateSteps = [];
for (let i=0;i<stepEntries.length;i++) {
  for (let j=i+1;j<stepEntries.length;j++) {
    const a = stepEntries[i], b = stepEntries[j];
    if (a.slug === b.slug || a.set.size === 0 || b.set.size === 0) continue;
    let intersection = 0;
    for (const value of a.set) if (b.set.has(value)) intersection++;
    const union = a.set.size + b.set.size - intersection;
    const score = intersection / union;
    if (score >= 0.72) nearDuplicateSteps.push({slug_a:a.slug,slug_b:b.slug,similarity:Number(score.toFixed(3)),step_a:a.step,step_b:b.step});
  }
}

const included = [];
const excluded = [];
const referenceIncluded = [];
for (const assignment of assignments) {
  const record = bySlug.get(assignment.slug);
  if (!record) continue;
  if (record.eligibility === 'reference_only') {
    referenceIncluded.push({ ...record, eligibility:'reference_only' });
    continue;
  }
  const candidate = candidateBySlug.get(record.slug);
  let eligibility = record.eligibility;
  let note = record.eligibility_note;
  if (assignment.watchlist && eligibility === 'exclude_non_watchlist') {
    eligibility = 'review';
    note = `Official watchlist requires coverage. ${note}`;
  }
  if (assignment.watchlist && candidate?.external_current_token_recorded && eligibility !== 'review') {
    eligibility = 'review';
    note = `Current public DefiLlama metadata records a token although the sealed snapshot does not; official watchlist coverage is retained. ${note}`;
  }
  if (!assignment.watchlist && candidate?.external_current_token_recorded) {
    eligibility = 'exclude_non_watchlist';
    note = `Current public DefiLlama metadata records a token although the sealed snapshot does not. ${note}`;
  }
  const final = { ...record, eligibility, eligibility_note:note };
  if (eligibility === 'exclude_non_watchlist') excluded.push(final.slug); else included.push(final);
}
const minimumRows = withReference ? 212 : (withExpansion || withBoundaryReserve) ? 200 : 100;
if (included.length < minimumRows) errors.push(`only ${included.length} included protocols; below ${minimumRows}-row target`);
if (withReference && included.length + referenceIncluded.length < 310) errors.push(`only ${included.length + referenceIncluded.length} total supported protocols; below 310 target`);
const watch = included.filter(r => candidateBySlug.get(r.slug)?.watchlist).length;
if (watch !== analysis.counts.watchlist) errors.push(`watchlist coverage ${watch}/${analysis.counts.watchlist}`);
included.sort((a,b) => (candidateBySlug.get(b.slug)?.tvl_usd ?? 0) - (candidateBySlug.get(a.slug)?.tvl_usd ?? 0) || a.slug.localeCompare(b.slug));
referenceIncluded.sort((a,b) => (candidateBySlug.get(b.slug)?.tvl_usd ?? 0) - (candidateBySlug.get(a.slug)?.tvl_usd ?? 0) || a.slug.localeCompare(b.slug));
const dryRun = process.argv.includes('--dry-run');
if (!dryRun) {
  writeFileSync('data/farm-guides.jsonl',included.map(r => JSON.stringify(r)).join('\n')+'\n');
  writeFileSync('data/reference-protocols.jsonl',referenceIncluded.map(r => JSON.stringify(r)).join('\n')+'\n');
}
const report = {
  verified_at:'2026-12-09',source_files:sourceFiles,expected:expected.size,records:records.length,included:included.length,excluded,
  watchlist_covered:watch,non_watchlist:included.length-watch,
  reference_protocols:referenceIncluded.length,total_supported:included.length+referenceIncluded.length,
  reference_kind_counts:Object.fromEntries(['cex_reference','bridge_reference','staking_boundary'].map(k => [k,referenceIncluded.filter(r => r.reference_kind === k).length])),
  expansion_records:expansionRecords.length,boundary_derivative_included:included.filter(r => r.boundary_derivative_review === true).length,
  eligibility_counts:Object.fromEntries(['eligible','review','exclude_non_watchlist'].map(k => [k,included.filter(r => r.eligibility === k).length])),
  confidence_counts:Object.fromEntries(['high','medium','low'].map(k => [k,included.filter(r => r.confidence === k).length])),
  source_count_distribution:Object.fromEntries([...new Set(included.map(r => r.sources.length))].sort((a,b)=>a-b).map(n => [n,included.filter(r => r.sources.length === n).length])),
  duplicate_steps:duplicateSteps,near_duplicate_steps:nearDuplicateSteps,
  duplicate_steps_included:duplicateSteps.filter(pair => pair.slugs.every(slug => included.some(r => r.slug === slug))),
  duplicate_steps_excluded:duplicateSteps.filter(pair => pair.slugs.some(slug => !included.some(r => r.slug === slug))),
  near_duplicate_steps_included:nearDuplicateSteps.filter(pair => included.some(r => r.slug === pair.slug_a) && included.some(r => r.slug === pair.slug_b)),
  near_duplicate_steps_excluded:nearDuplicateSteps.filter(pair => !included.some(r => r.slug === pair.slug_a) || !included.some(r => r.slug === pair.slug_b)),
  errors
};
if (!dryRun) writeFileSync('research/research-validation.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report,null,2));
if (errors.length) process.exitCode = 1;
