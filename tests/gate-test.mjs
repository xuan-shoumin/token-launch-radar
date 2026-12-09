import assert from 'node:assert/strict';
import { readFileSync, readdirSync, lstatSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildDossier } from '../vendor/makefun-board.ts';

const out = resolve(process.argv[2] ?? 'artifacts/smoke');
const snapshotPath = resolve(process.argv[3] ?? 'official/kit/token-radar-01-kit/input/snapshot.json');
const snapshot = JSON.parse(readFileSync(snapshotPath,'utf8'));
const results = [];
function check(name, fn) {
  try { fn(); results.push({name,status:'PASS',detail:null}); }
  catch (error) { results.push({name,status:'FAIL',detail:error.message}); }
}
function walk(root) {
  const files = [];
  const stack = [''];
  while (stack.length) {
    const rel = stack.pop();
    for (const entry of readdirSync(join(root,rel),{withFileTypes:true})) {
      const path = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        assert.ok(!entry.name.startsWith('.'),`dot directory ${path}`);
        stack.push(path);
      } else {
        assert.ok(entry.isFile(),`non-regular ${path}`);
        files.push(path);
      }
    }
  }
  return files.sort();
}
function pngSize(bytes) {
  assert.ok(bytes.length >= 24 && bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])),'not a whole PNG');
  return {width:bytes.readUInt32BE(16),height:bytes.readUInt32BE(20)};
}
function jpegSize(bytes) {
  assert.ok(bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8,'not a JPEG');
  let at = 2;
  while (at < bytes.length) {
    if (bytes[at] !== 0xff) { at++; continue; }
    while (bytes[at] === 0xff) at++;
    const marker = bytes[at++];
    if (marker === 0xd9 || marker === 0xda) break;
    const length = bytes.readUInt16BE(at);
    if ([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)) {
      return {height:bytes.readUInt16BE(at+3),width:bytes.readUInt16BE(at+5)};
    }
    at += length;
  }
  throw new Error('JPEG has no size marker');
}

let dashboardFiles = [];
let board;
let dossier;
check('dashboard_files', () => {
  dashboardFiles = walk(join(out,'dashboard'));
  assert.ok(dashboardFiles.includes('index.html'),'missing index.html');
  assert.ok(dashboardFiles.some(f => f.endsWith('.css')),'missing CSS');
  assert.ok(dashboardFiles.some(f => f.endsWith('.js')),'missing JS');
  assert.ok(dashboardFiles.length <= 400,'too many files');
  const total = dashboardFiles.reduce((sum,f) => sum + lstatSync(join(out,'dashboard',f)).size,0);
  assert.ok(total <= 4_194_304,`dashboard ${total} bytes`);
  for (const file of dashboardFiles) {
    assert.ok(/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(file.split('/').pop()),`invalid name ${file}`);
    const text = readFileSync(join(out,'dashboard',file),'utf8');
    if (file.endsWith('.html')) {
      for (const match of text.matchAll(/<[^>]+>/g)) assert.ok(!/https?:\/\//i.test(match[0]),`network address in HTML tag ${file}`);
      for (const match of text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) assert.ok(!/https?:\/\//i.test(match[1]),`network address in style ${file}`);
    }
    if (file.endsWith('.css')) assert.ok(!/https?:\/\//i.test(text),`network address in CSS ${file}`);
    if (file.endsWith('.js')) {
      for (const match of text.matchAll(/(?:\bfrom\s*|\brequire\s*\(\s*|\bimport\s*\(\s*)['"]([^'"]+)['"]/g)) assert.ok(!/^https?:\/\//i.test(match[1]),`network import in ${file}`);
    }
  }
});
check('board_file', () => {
  const bytes = readFileSync(join(out,'board.json'));
  assert.ok(bytes.length <= 8*1024*1024,'board over 8 MiB');
  board = JSON.parse(bytes.toString('utf8'));
  assert.ok(Array.isArray(board.rows),'rows not array');
  const minimumRows = Number(process.env.TOKEN_RADAR_MIN_ROWS ?? 100);
  assert.ok(board.rows.length >= minimumRows && board.rows.length <= 4000,'row count');
  const slugs = new Set(snapshot.protocols.map(p => p.slug));
  const seen = new Set();
  for (const row of board.rows) {
    assert.ok(slugs.has(row.slug),`invented slug ${row.slug}`);
    assert.ok(!seen.has(row.slug),`duplicate ${row.slug}`);
    seen.add(row.slug);
    assert.ok(typeof row.name === 'string' && row.name.trim(),`name ${row.slug}`);
    assert.ok(Number.isSafeInteger(row.implied_value_usd) && row.implied_value_usd > 0 && row.implied_value_usd <= 100_000_000_000_000,`value ${row.slug}`);
  }
  assert.ok(new Set(board.rows.map(r => r.implied_value_usd)).size > 1,'all values identical');
  const dataText = readFileSync(join(out,'data.js'),'utf8');
  const prefix = 'window.TOKEN_RADAR=';
  assert.ok(dataText.startsWith(prefix) && dataText.endsWith(';\n'),'data.js envelope');
  const radar = JSON.parse(dataText.slice(prefix.length,-2));
  assert.deepEqual(radar.rows,board.rows,'data.js rows differ from board.json');
  assert.ok(Array.isArray(radar.reference_protocols),'reference_protocols missing');
  assert.ok(radar.reference_protocols.every(r => !board.rows.some(row => row.slug === r.slug)),'reference protocol leaked into launch board');
  assert.equal(radar.counts.total_supported,board.rows.length+radar.reference_protocols.length);
});
check('sorted_by_value', () => {
  const sorted = [...board.rows].sort((a,b) => a.rank-b.rank);
  assert.deepEqual(sorted.map(r => r.rank),Array.from({length:board.rows.length},(_,i) => i+1));
  for (let i=1;i<sorted.length;i++) assert.ok(sorted[i-1].implied_value_usd >= sorted[i].implied_value_usd,`value rises at ${sorted[i].slug}`);
});
check('coverage', () => {
  const slugs = new Set(board.rows.map(r => r.slug));
  for (const slug of snapshot.watchlist) assert.ok(slugs.has(slug),`missing watchlist ${slug}`);
  const nonWatch = board.rows.filter(r => !snapshot.watchlist.includes(r.slug));
  assert.ok(nonWatch.length >= 60,`only ${nonWatch.length} non-watchlist`);
  const bySlug = new Map(snapshot.protocols.map(p => [p.slug,p]));
  for (const row of board.rows) {
    const p = bySlug.get(row.slug);
    assert.ok(p.gecko_id === null && p.symbol === null,`token-recorded protocol included ${row.slug}`);
  }
});
check('farm_steps', () => {
  for (const row of board.rows) {
    assert.ok(Array.isArray(row.farm_steps) && row.farm_steps.length >= 3 && row.farm_steps.length <= 12,`step count ${row.slug}`);
    for (const step of row.farm_steps) assert.ok(typeof step === 'string' && step.trim().length >= 20 && step.trim().length <= 600,`step length ${row.slug}`);
  }
});
let screenshotStats = [];
check('screenshots', () => {
  const files = readdirSync(join(out,'screenshots')).filter(f => !f.startsWith('.')).sort();
  assert.ok(files.length >= 3 && files.length <= 4,'screenshot count');
  screenshotStats = files.map(name => {
    const bytes = readFileSync(join(out,'screenshots',name));
    assert.ok(bytes.equals(readFileSync(join('screenshots',name))),`${name} differs from committed screenshot source`);
    assert.ok(bytes.length <= 524_288,`${name} over 512 KiB`);
    const size = bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ? pngSize(bytes) : jpegSize(bytes);
    const long = Math.max(size.width,size.height), short = Math.min(size.width,size.height);
    assert.ok(long <= 1440 && short >= 800,`${name} dimensions ${size.width}x${size.height}`);
    return {name,bytes:bytes.length,width:size.width,height:size.height};
  });
});
check('dossier_matches', () => {
  const actual = readFileSync(join(out,'dossier.json'));
  assert.ok(actual.length <= 1_572_864,`dossier ${actual.length} bytes`);
  dossier = JSON.parse(actual.toString('utf8'));
  assert.ok(Buffer.byteLength(dossier.text,'utf8') <= 65_536,'dossier text over cap');
  assert.ok(!dossier.text.includes('[Cut at'),'dashboard source was cut');
  const rebuilt = buildDossier(out,{text_max_bytes:65_536});
  assert.ok(actual.equals(Buffer.from(rebuilt)),'dossier differs from buildDossier bytes');
});
const report = {out,checked_at:new Date().toISOString(),results,dashboard_files:dashboardFiles.length,dashboard_bytes:dashboardFiles.reduce((sum,f) => sum + lstatSync(join(out,'dashboard',f)).size,0),board_rows:board?.rows.length,dossier_bytes:dossier ? readFileSync(join(out,'dossier.json')).length : null,dossier_text_bytes:dossier ? Buffer.byteLength(dossier.text,'utf8') : null,screenshots:screenshotStats};
mkdirSync('artifacts',{recursive:true});
writeFileSync('artifacts/gate-test.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report,null,2));
if (results.some(r => r.status === 'FAIL')) process.exitCode = 1;
