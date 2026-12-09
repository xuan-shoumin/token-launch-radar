import { readFileSync, writeFileSync } from 'node:fs';
const [owner,repo,referral] = process.argv.slice(2);
if (!owner || !repo || !referral) {
  console.error('usage: node scripts/finalize-readme.mjs <github-owner> <repo> <makefun-referral-code>');
  process.exit(2);
}
const path = 'README.md';
let text = readFileSync(path,'utf8');
for (const [token,value] of [['{owner}',owner],['{repo}',repo],['{referral_code}',referral]]) {
  if (!text.includes(token)) throw new Error(`placeholder missing: ${token}`);
  text = text.replaceAll(token,value);
}
writeFileSync(path,text);
console.log(`README finalized for ${owner}/${repo}`);
