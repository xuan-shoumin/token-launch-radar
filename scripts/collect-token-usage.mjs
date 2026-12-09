import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

if (!process.env.DSH_HOME) throw new Error('DSH_HOME is required; no home path is hardcoded');
const store = join(process.env.DSH_HOME,'storages','session_projcache','sessions');
const requested = process.argv.slice(2);
const files = requested.length ? requested.map(id => `${id}.json`) : readdirSync(store).filter(name => name.endsWith('.json'));
const sessions = [];
for (const file of files) {
  let doc;
  try { doc = JSON.parse(readFileSync(join(store,file),'utf8')); } catch { continue; }
  const rows = doc.record?.rows ?? {};
  const usage = rows.tokenUsage?.val?.totals ?? null;
  const stats = rows.sessionStats?.val ?? null;
  const model = rows.modelSelection?.val?.lastUsed ?? null;
  const identity = doc.record?.identity ?? {};
  if (!usage && !stats) continue;
  sessions.push({
    session_id:file.replace(/\.json$/,''),created_at:identity.createdAt ? new Date(identity.createdAt).toISOString() : null,
    cwd:identity.cwd ?? null,model,usage,stats
  });
}
const totals = sessions.reduce((sum,s) => ({
  uncached_input_tokens:sum.uncached_input_tokens+(s.usage?.uncachedInputTokens ?? 0),
  output_tokens:sum.output_tokens+(s.usage?.outputTokens ?? 0),
  cache_read_tokens:sum.cache_read_tokens+(s.usage?.cacheReadTokens ?? 0),
  cache_write_tokens:sum.cache_write_tokens+(s.usage?.cacheWriteTokens ?? 0),
  assistant_steps:sum.assistant_steps+(s.stats?.steps ?? 0),
  turns:sum.turns+(s.stats?.turns ?? 0),
  llm_ms:sum.llm_ms+(s.stats?.llmMs ?? 0),
  tool_ms:sum.tool_ms+(s.stats?.toolMs ?? 0)
}),{uncached_input_tokens:0,output_tokens:0,cache_read_tokens:0,cache_write_tokens:0,assistant_steps:0,turns:0,llm_ms:0,tool_ms:0});
const report = {collected_at:new Date().toISOString(),source:'DSH session_projcache recorded values; no estimates',sessions,totals};
writeFileSync('research/token-usage.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report,null,2));
