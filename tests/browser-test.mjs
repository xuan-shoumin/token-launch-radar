import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const chrome = process.argv[2] ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const pagePath = resolve(process.argv[3] ?? 'artifacts/smoke/dashboard/index.html');
const shotDir = resolve(process.argv[4] ?? 'artifacts/smoke-shots');
mkdirSync(shotDir, { recursive: true });
const profile = mkdtempSync(resolve('artifacts/chrome-profile-'));
const sleep = ms => new Promise(r => setTimeout(r, ms));

const child = spawn(chrome, [
  '--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check',
  '--allow-file-access-from-files','--remote-debugging-port=0',`--user-data-dir=${profile}`,
  '--window-size=1440,900','about:blank'
], { stdio: 'ignore' });

let ws;
let nextId = 1;
const pending = new Map();
const events = [];
function send(method, params = {}) {
  return new Promise((resolvePromise, reject) => {
    const id = nextId++;
    pending.set(id, { resolve:resolvePromise, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const response = await send('Runtime.evaluate', { expression, returnByValue:true, awaitPromise:true });
  if (response.exceptionDetails) throw new Error(JSON.stringify(response.exceptionDetails));
  return response.result.value;
}
async function waitFor(expression, timeout = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try { if (await evaluate(expression)) return; } catch {}
    await sleep(100);
  }
  throw new Error(`timeout waiting for ${expression}`);
}
async function screenshot(name, format = 'png', quality) {
  const result = await send('Page.captureScreenshot', { format, ...(quality === undefined ? {} : {quality}), fromSurface:true, captureBeyondViewport:false });
  const bytes = Buffer.from(result.data,'base64');
  writeFileSync(join(shotDir,name),bytes);
  return bytes.length;
}

try {
  const portFile = join(profile,'DevToolsActivePort');
  for (let i=0;i<100 && !existsSync(portFile);i++) await sleep(100);
  if (!existsSync(portFile)) throw new Error('Chrome did not create DevToolsActivePort');
  const [port] = readFileSync(portFile,'utf8').split(/\r?\n/);
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const target = targets.find(t => t.type === 'page');
  if (!target) throw new Error('No Chrome page target');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolvePromise,reject) => { ws.addEventListener('open',resolvePromise,{once:true}); ws.addEventListener('error',reject,{once:true}); });
  ws.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.id) {
      const item = pending.get(message.id);
      if (!item) return;
      pending.delete(message.id);
      if (message.error) item.reject(new Error(JSON.stringify(message.error))); else item.resolve(message.result);
    } else events.push(message);
  });
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await send('Page.navigate',{url:pathToFileURL(pagePath).href});
  await waitFor(`document.readyState === 'complete' && window.TOKEN_RADAR && document.querySelectorAll('#board-body tr').length > 0`);
  await sleep(300);

  const initial = await evaluate(`({rows:document.querySelectorAll('#board-body tr').length,visibleRows:[...document.querySelectorAll('#board-body tr')].filter(tr=>{const r=tr.getBoundingClientRect();return r.top<window.innerHeight&&r.bottom>0}).length,title:document.title,stats:document.querySelectorAll('.stat').length,first:document.querySelector('#board-body tr .protocol-name')?.textContent})`);
  const minimumRows = Number(process.env.TOKEN_RADAR_MIN_ROWS ?? 100);
  if (initial.rows < minimumRows || initial.stats !== 4 || initial.visibleRows < 3) throw new Error(`initial render failed ${JSON.stringify(initial)}`);

  await evaluate(`document.querySelector('#search').value='onre';document.querySelector('#search').dispatchEvent(new Event('input',{bubbles:true}))`);
  await waitFor(`document.querySelectorAll('#board-body tr').length > 0`);
  const searchOk = await evaluate(`[...document.querySelectorAll('#board-body .protocol-name')].some(el => el.textContent === 'OnRe') && document.querySelectorAll('#board-body tr').length >= 1`);
  await evaluate(`document.querySelector('#reset').click()`);

  await evaluate(`document.querySelector('#category-filter').value='Risk Curators';document.querySelector('#category-filter').dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('#coverage-filter').value='early';document.querySelector('#coverage-filter').dispatchEvent(new Event('change',{bubbles:true}))`);
  await waitFor(`document.querySelectorAll('#board-body tr').length > 0`);
  const filterOk = await evaluate(`[...document.querySelectorAll('#board-body tr')].every(tr => tr.textContent.includes('Risk Curators') && !tr.textContent.includes('WATCHLIST'))`);
  if (!filterOk) throw new Error('category/early-find filter failed');
  const filteredShot = await screenshot('3-filtered.png');

  await evaluate(`document.querySelector('#reset').click();document.querySelector('#coverage-filter').value='eligible';document.querySelector('#coverage-filter').dispatchEvent(new Event('change',{bubbles:true}))`);
  await waitFor(`document.querySelectorAll('#board-body tr').length > 0`);
  const eligibleOk = await evaluate(`[...document.querySelectorAll('#board-body tr')].every(tr => !tr.textContent.includes('REVIEW'))`);
  if (!eligibleOk) throw new Error('eligible-only filter failed');

  await evaluate(`document.querySelector('#reset').click();document.querySelector('#sort').value='tvl';document.querySelector('#sort').dispatchEvent(new Event('change',{bubbles:true}))`);
  const sortOk = await evaluate(`document.querySelector('#board-body tr .protocol-name')?.textContent === 'Sentora Curator'`);
  if (!sortOk) throw new Error('TVL sort failed');
  await evaluate(`document.querySelector('#sort').value='rank';document.querySelector('#sort').dispatchEvent(new Event('change',{bubbles:true}));window.scrollTo(0,0)`);
  await sleep(150);
  const boardShot = await screenshot('1-board.png');

  await evaluate(`document.querySelector('#board-body tr [data-action="detail"]').click()`);
  await waitFor(`!document.querySelector('#detail-backdrop').hidden && document.querySelector('#detail-title')`);
  const detailOk = await evaluate(`document.querySelectorAll('.step-list li').length >= 3 && document.querySelector('.detail-value strong')?.textContent.startsWith('$')`);
  if (!detailOk) throw new Error('detail farm plan failed');
  await sleep(150);
  const detailShot = await screenshot('2-detail.jpg','jpeg',100);
  await evaluate(`document.querySelector('[data-tab="value"]').click()`);
  const valueOk = await evaluate(`document.querySelector('.tab-panel').textContent.includes('Implied value decomposition') && document.querySelector('.tab-panel').textContent.includes('Client recomputation matches board.json')`);
  if (!valueOk) throw new Error('detail valuation tab failed');
  await evaluate(`document.querySelector('[data-action="close-detail"]').click()`);

  const noFarmSlug = await evaluate(`window.TOKEN_RADAR.rows.find(r => r.research.farm_action_verified === false)?.slug`);
  const noFarmFlagsOk = await evaluate(`['lightning-network','noble'].every(slug => window.TOKEN_RADAR.rows.find(r => r.slug === slug)?.research.farm_action_verified === false)`);
  let noFarmOk = noFarmFlagsOk;
  if (noFarmSlug) {
    await evaluate(`document.querySelector('#search').value=${JSON.stringify(noFarmSlug)};document.querySelector('#search').dispatchEvent(new Event('input',{bubbles:true}))`);
    await waitFor(`document.querySelectorAll('#board-body tr').length > 0`);
    await evaluate(`document.querySelector('#board-body tr [data-action="detail"]').click()`);
    await waitFor(`!document.querySelector('#detail-backdrop').hidden`);
    noFarmOk = await evaluate(`document.querySelector('.tab-panel').textContent.includes('No verified public farm') && document.querySelector('.tab-panel').textContent.includes('Do not fund from this record alone')`);
    await evaluate(`document.querySelector('[data-action="close-detail"]').click();document.querySelector('#reset').click()`);
  }
  if (!noFarmOk) throw new Error('no-verified-farm warning missing');

  const boundarySlug = await evaluate(`window.TOKEN_RADAR.rows.find(r => r.research.boundary_derivative_review === true)?.slug`);
  let boundaryOk = true;
  if (boundarySlug) {
    await evaluate(`document.querySelector('#search').value=${JSON.stringify(boundarySlug)};document.querySelector('#search').dispatchEvent(new Event('input',{bubbles:true}))`);
    await waitFor(`document.querySelectorAll('#board-body tr').length > 0`);
    await evaluate(`document.querySelector('#board-body tr [data-action="detail"]').click()`);
    await waitFor(`!document.querySelector('#detail-backdrop').hidden`);
    boundaryOk = await evaluate(`document.querySelector('.tab-panel').textContent.includes('Derivative category boundary') && document.querySelector('.tab-panel').textContent.includes('not a pre-token candidate')`);
    await evaluate(`document.querySelector('[data-action="close-detail"]').click();document.querySelector('#coverage-filter').value='derivative';document.querySelector('#coverage-filter').dispatchEvent(new Event('change',{bubbles:true}))`);
    await waitFor(`document.querySelectorAll('#board-body tr').length > 0`);
    boundaryOk = boundaryOk && await evaluate(`[...document.querySelectorAll('#board-body tr')].every(tr => tr.textContent.includes('DERIVATIVE'))`);
    await evaluate(`document.querySelector('#reset').click();document.querySelector('#coverage-filter').value='no-derivative';document.querySelector('#coverage-filter').dispatchEvent(new Event('change',{bubbles:true}))`);
    await waitFor(`document.querySelectorAll('#board-body tr').length > 0`);
    boundaryOk = boundaryOk && await evaluate(`[...document.querySelectorAll('#board-body tr')].every(tr => !tr.textContent.includes('DERIVATIVE'))`);
    await evaluate(`document.querySelector('#reset').click()`);
  }
  if (!boundaryOk) throw new Error('derivative-boundary warning missing');

  const accessSlug = await evaluate(`window.TOKEN_RADAR.rows.find(r => /restricted|geoblock|whitelist|allowlist|permissioned|institutional|professional|KYC|AML|jurisdiction|retail/i.test(r.research.eligibility_note + ' ' + r.research.cost_time + ' ' + r.research.risks.join(' ')))?.slug`);
  let accessOk = true;
  if (accessSlug) {
    await evaluate(`document.querySelector('#search').value=${JSON.stringify(accessSlug)};document.querySelector('#search').dispatchEvent(new Event('input',{bubbles:true}))`);
    await waitFor(`document.querySelectorAll('#board-body tr').length > 0`);
    await evaluate(`document.querySelector('#board-body tr [data-action="detail"]').click()`);
    await waitFor(`!document.querySelector('#detail-backdrop').hidden`);
    accessOk = await evaluate(`document.querySelector('.tab-panel').textContent.includes('Access may be restricted')`);
    await evaluate(`document.querySelector('[data-action="close-detail"]').click();document.querySelector('#reset').click()`);
  }
  if (!accessOk) throw new Error('access-limited warning missing');

  const relatedSlug = await evaluate(`window.TOKEN_RADAR.rows.find(r => r.research.boundary_derivative_review !== true && /derivative|wrapped|staked|staking/i.test(r.research.purpose + ' ' + r.research.eligibility_note + ' ' + r.research.products.join(' ')))?.slug`);
  let relatedOk = true;
  if (relatedSlug) {
    await evaluate(`document.querySelector('#search').value=${JSON.stringify(relatedSlug)};document.querySelector('#search').dispatchEvent(new Event('input',{bubbles:true}))`);
    await waitFor(`document.querySelectorAll('#board-body tr').length > 0`);
    await evaluate(`document.querySelector('#board-body tr [data-action="detail"]').click()`);
    await waitFor(`!document.querySelector('#detail-backdrop').hidden`);
    relatedOk = await evaluate(`document.querySelector('.tab-panel').textContent.includes('Derivative-related product')`);
    await evaluate(`document.querySelector('[data-action="close-detail"]').click();document.querySelector('#reset').click()`);
  }
  if (!relatedOk) throw new Error('derivative-related warning missing');

  await evaluate(`document.querySelectorAll('#board-body tr [data-action="compare"]')[0].click();document.querySelectorAll('#board-body tr [data-action="compare"]')[1].click();document.querySelector('#compare-run').click()`);
  await waitFor(`!document.querySelector('#compare-backdrop').hidden && document.querySelectorAll('.compare-card').length === 2`);
  const compareOk = await evaluate(`document.querySelectorAll('.compare-card').length === 2`);
  await evaluate(`document.querySelector('[data-action="close-compare"]').click()`);

  await evaluate(`document.querySelector('[data-view="method"]').click()`);
  const methodOk = await evaluate(`!document.querySelector('#method-view').hidden && document.querySelector('#method-content').textContent.includes('Token-bearing comparables')`);
  if (!methodOk) throw new Error('method view failed');

  const hasReferences = await evaluate(`(window.TOKEN_RADAR.reference_protocols?.length ?? 0) > 0`);
  let referenceOk = true;
  if (hasReferences) {
    await evaluate(`document.querySelector('[data-view="reference"]').click()`);
    await waitFor(`document.querySelectorAll('.reference-card').length > 0`);
    referenceOk = await evaluate(`document.querySelector('#reference-stats').textContent.includes('Total supported') && document.querySelectorAll('.reference-card').length > 0`);
    await evaluate(`document.querySelector('#reference-kind').value='cex_reference';document.querySelector('#reference-kind').dispatchEvent(new Event('change',{bubbles:true}))`);
    await waitFor(`document.querySelectorAll('.reference-card').length > 0`);
    referenceOk = referenceOk && await evaluate(`[...document.querySelectorAll('.reference-card')].every(card => card.textContent.includes('CENTRALIZED EXCHANGE'))`);
    await evaluate(`document.querySelector('#reference-reset').click();document.querySelector('#reference-search').value='Poloniex';document.querySelector('#reference-search').dispatchEvent(new Event('input',{bubbles:true}))`);
    await waitFor(`document.querySelectorAll('.reference-card').length > 0`);
    referenceOk = referenceOk && await evaluate(`[...document.querySelectorAll('.reference-card')].every(card => card.textContent.includes('Poloniex'))`);
    await evaluate(`document.querySelector('#reference-reset').click();const sel=document.querySelector('#reference-category');sel.value=[...sel.options].find(o=>o.value!=='all').value;sel.dispatchEvent(new Event('change',{bubbles:true}))`);
    await waitFor(`document.querySelectorAll('.reference-card').length > 0`);
    referenceOk = referenceOk && await evaluate(`[...document.querySelectorAll('.reference-card')].every(card => card.textContent.includes(document.querySelector('#reference-category').value))`);
    await evaluate(`document.querySelector('#reference-reset').click();document.querySelector('#reference-sort').value='name';document.querySelector('#reference-sort').dispatchEvent(new Event('change',{bubbles:true}))`);
    referenceOk = referenceOk && await evaluate(`(() => { const names=[...document.querySelectorAll('.reference-card h3')].map(el=>el.textContent); return names.every((n,i)=>i===0||names[i-1].localeCompare(n)<=0); })()`);
    await evaluate(`document.querySelector('#reference-reset').click();document.querySelector('.reference-card').open=true`);
    referenceOk = referenceOk && await evaluate(`document.querySelector('.reference-card .reference-body').textContent.includes('Research interaction steps') && document.querySelector('.reference-card .reference-body').textContent.includes('Sources')`);
    await evaluate(`document.querySelector('#reference-reset').click()`);
  }
  if (!referenceOk) throw new Error('infrastructure reference view failed');

  await evaluate(`document.querySelector('[data-view="board"]').click();document.querySelector('#board-body tr [data-action="detail"]').click()`);
  await waitFor(`!document.querySelector('#detail-backdrop').hidden`);
  await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);
  const escapeOk = await evaluate(`document.querySelector('#detail-backdrop').hidden`);
  if (!escapeOk) throw new Error('Escape did not close detail');

  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await sleep(150);
  const mobileOk = await evaluate(`document.documentElement.scrollWidth <= window.innerWidth + 1`);
  if (!mobileOk) throw new Error('mobile layout overflows viewport');
  await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});

  const exceptions = events.filter(e => e.method === 'Runtime.exceptionThrown');
  const consoleErrors = events.filter(e => e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error');
  const network = events.filter(e => e.method === 'Network.requestWillBeSent' && /^https?:/i.test(e.params.request.url));
  const result = { initial, searchOk, filterOk, eligibleOk, sortOk, detailOk, valueOk, noFarmOk, boundaryOk, accessOk, relatedOk, compareOk, methodOk, referenceOk, escapeOk, mobileOk, exceptions, consoleErrors, networkRequests:network.map(e => e.params.request.url), screenshots:{board:boardShot,detail:detailShot,filtered:filteredShot} };
  mkdirSync('artifacts',{recursive:true});
  writeFileSync('artifacts/browser-test.json',JSON.stringify(result,null,2)+'\n');
  console.log(JSON.stringify(result,null,2));
  if (exceptions.length || consoleErrors.length || network.length) process.exitCode = 1;
} finally {
  if (ws) ws.close();
  child.kill();
  await sleep(300);
  rmSync(profile,{recursive:true,force:true});
}
