import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, lstatSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const input = resolve(process.argv[2] ?? process.env.TOKEN_RADAR_SNAPSHOT ?? 'official/kit/token-radar-01-kit/input/snapshot.json');
const inputHash = createHash('sha256').update(readFileSync(input)).digest('hex');
const node = process.env.TOKEN_RADAR_NODE ?? process.execPath;
const runs = [];
for (const name of ['e2e-a','e2e-b']) {
  const out = resolve('artifacts',name);
  const start = Date.now();
  const result = spawnSync(node,['main.ts','--input',input,'--output',out],{encoding:'utf8'});
  const elapsed = Date.now() - start;
  assert.equal(result.status,0,`${name} failed: ${result.stderr}\n${result.stdout}`);
  const rss = Number(result.stdout.match(/max RSS (\d+) KiB/)?.[1] ?? 0);
  runs.push({name,out,elapsed_ms:elapsed,max_rss_kib:rss,stdout:result.stdout});
}
function tree(root) {
  const files = {};
  const stack = [''];
  while (stack.length) {
    const rel = stack.pop();
    for (const entry of readdirSync(join(root,rel),{withFileTypes:true})) {
      const path = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) stack.push(path);
      else {
        const bytes = readFileSync(join(root,path));
        files[path] = {bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
      }
    }
  }
  return files;
}
const a = tree(runs[0].out), b = tree(runs[1].out);
assert.deepEqual(a,b,'output trees differ between runs');
assert.equal(createHash('sha256').update(readFileSync(input)).digest('hex'),inputHash,'sealed input changed');
const totalBytes = Object.values(a).reduce((sum,f) => sum + f.bytes,0);
const report = {checked_at:new Date().toISOString(),node,input_sha256:inputHash,runs,deterministic:true,file_count:Object.keys(a).length,total_output_bytes:totalBytes,files:a};
mkdirSync('artifacts',{recursive:true});
writeFileSync('artifacts/e2e-report.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({status:'PASS',deterministic:true,file_count:report.file_count,total_output_bytes:totalBytes,runs:runs.map(r => ({name:r.name,elapsed_ms:r.elapsed_ms,max_rss_kib:r.max_rss_kib}))},null,2));
