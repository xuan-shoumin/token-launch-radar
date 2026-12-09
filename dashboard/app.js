(() => {
  'use strict';
  const data = window.TOKEN_RADAR;
  if (!data || !Array.isArray(data.rows)) {
    document.body.innerHTML = '<main style="padding:40px;font-family:system-ui;color:#edf3f5;background:#080b0f;min-height:100vh"><h1>Token Launch Radar</h1><p>Data bundle missing. Run <code>node main.ts</code> to generate <code>data.js</code>.</p></main>';
    return;
  }
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const usd = value => '$' + Math.round(value).toLocaleString('en-US');
  const compact = value => {
    const n = Number(value);
    if (n >= 1e12) return '$' + (n / 1e12).toFixed(2) + 'T';
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K';
    return '$' + n.toFixed(0);
  };
  const pct = value => value === null || value === undefined ? '—' : `${value > 0 ? '+' : ''}${Number(value).toFixed(1)}%`;
  const age = days => days === null || days === undefined ? 'Unknown' : days >= 365 ? (days / 365).toFixed(1) + 'y' : Math.round(days) + 'd';
  const initials = name => String(name).split(/\s+/).slice(0,2).map(s => s[0] || '').join('').toUpperCase();
  function impliedOf(row) {
    const p = data.methodology.parameters;
    const category = data.benchmarks.find(b => b.category === (row.category ?? 'Uncategorized'));
    const global = data.global_benchmark;
    const weight = category && category.n > 0 ? category.n / (category.n + p.prior_strength) : 0;
    const multiple = category && category.n > 0 ? Math.exp(weight * Math.log(category.median_multiple) + (1-weight) * Math.log(global.median_multiple)) : global.median_multiple;
    const growth = Math.max(-p.growth_cap_pct,Math.min(p.growth_cap_pct,row.change_7d ?? 0));
    const growthFactor = Math.exp(p.growth_weight * growth / 100);
    const age = row.listed_at ? Math.floor((Date.parse(data.as_of + 'T00:00:00Z') - Date.parse(row.listed_at + 'T00:00:00Z')) / 86400000) : null;
    const maturity = age === null || age < 0 ? 1 : Math.min(p.maturity_cap,Math.exp(p.maturity_weight * Math.log1p(age / 365)));
    return Math.max(1,Math.min(100000000000000,Math.round(row.tvl_usd * multiple * growthFactor * maturity)));
  }
  const params = new URLSearchParams(location.search);
  const state = {
    search: '', category: params.get('category') || 'all', chain: params.get('chain') || 'all',
    coverage: params.get('coverage') || 'all', sort: params.get('sort') || 'rank',
    referenceSearch:'', referenceKind:'all', referenceCategory:'all', referenceSort:'tvl',
    compare: new Set(), detail: null, tab: 'farm'
  };

  $('#snapshot-date').textContent = data.as_of;
  const categories = [...new Set(data.rows.map(r => r.category).filter(Boolean))].sort();
  const chains = [...new Set(data.rows.flatMap(r => r.chains))].sort();
  $('#category-filter').innerHTML = '<option value="all">All categories</option>' + categories.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
  $('#chain-filter').innerHTML = '<option value="all">All chains</option>' + chains.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
  $('#category-filter').value = categories.includes(state.category) ? state.category : 'all';
  $('#chain-filter').value = chains.includes(state.chain) ? state.chain : 'all';
  $('#coverage-filter').value = state.coverage;
  $('#sort').value = state.sort;
  const referenceCategories = [...new Set((data.reference_protocols ?? []).map(r => r.category).filter(Boolean))].sort();
  $('#reference-category').innerHTML = '<option value="all">All categories</option>' + referenceCategories.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');

  function renderStats() {
    const c = data.counts;
    const review = data.rows.filter(r => r.research.eligibility === 'review').length;
    const cards = [
      ['Protocols scanned', c.snapshot_protocols, 'full sealed universe'],
      ['No token recorded', c.no_token_recorded, `${c.token_recorded} token-bearing set aside`],
      ['Watchlist covered', `${c.watchlist_covered}/${c.watchlist}`, 'mandatory coverage'],
      ['Ranked protocols', c.board_rows, `${c.non_watchlist_rows} early · ${review} review`]
    ];
    $('#stats').innerHTML = cards.map(([label,value,note]) => `<div class="stat"><label>${esc(label)}</label><strong>${esc(value)}</strong><small>${esc(note)}</small></div>`).join('');
  }

  function matches(row) {
    const q = state.search.trim().toLowerCase();
    if (q && !`${row.name} ${row.slug} ${row.category} ${row.chains.join(' ')} ${row.research.products.join(' ')}`.toLowerCase().includes(q)) return false;
    if (state.category !== 'all' && row.category !== state.category) return false;
    if (state.chain !== 'all' && !row.chains.includes(state.chain)) return false;
    if (state.coverage === 'eligible' && row.research.eligibility !== 'eligible') return false;
    if (state.coverage === 'watchlist' && !row.watchlist) return false;
    if (state.coverage === 'early' && row.watchlist) return false;
    if (state.coverage === 'review' && row.research.eligibility !== 'review') return false;
    if (state.coverage === 'derivative' && row.research.boundary_derivative_review !== true) return false;
    if (state.coverage === 'no-derivative' && row.research.boundary_derivative_review === true) return false;
    return true;
  }

  function visibleRows() {
    const rows = data.rows.filter(matches);
    const sorters = {
      rank: (a,b) => a.rank - b.rank,
      tvl: (a,b) => b.tvl_usd - a.tvl_usd,
      growth: (a,b) => (b.change_7d ?? -Infinity) - (a.change_7d ?? -Infinity),
      age: (a,b) => (b.model.age_days ?? -1) - (a.model.age_days ?? -1),
      name: (a,b) => a.name.localeCompare(b.name)
    };
    return rows.sort(sorters[state.sort] || sorters.rank);
  }

  function signalBadge(row) {
    if (row.research.boundary_derivative_review) return '<span class="badge review">DERIVATIVE</span>';
    if (row.research.farm_action_verified === false) return '<span class="badge review">NO FARM</span>';
    if (row.research.eligibility === 'review') return '<span class="badge review">REVIEW</span>';
    return row.watchlist ? '<span class="badge watch">WATCHLIST</span>' : '<span class="badge early">EARLY FIND</span>';
  }

  function renderBoard() {
    const rows = visibleRows();
    $('#result-count').textContent = `${rows.length} / ${data.rows.length}`;
    $('#board-body').innerHTML = rows.map(row => {
      const changeClass = row.change_7d === null ? 'flat' : row.change_7d > 0 ? 'up' : row.change_7d < 0 ? 'down' : 'flat';
      const selected = state.compare.has(row.slug);
      return `<tr data-slug="${esc(row.slug)}">
        <td class="rank ${row.rank <= 3 ? 'top' : ''}">${String(row.rank).padStart(2,'0')}</td>
        <td><div class="protocol-cell"><span class="protocol-icon">${esc(initials(row.name))}</span><div><div class="protocol-name">${esc(row.name)}</div><div class="protocol-meta">${esc(row.category || 'Uncategorized')} · ${esc(row.chains.slice(0,3).join(', '))}${row.chains.length > 3 ? ' +' + (row.chains.length - 3) : ''}</div></div></div></td>
        <td class="num tvl">${compact(row.tvl_usd)}</td>
        <td class="num change ${changeClass}">${pct(row.change_7d)}</td>
        <td class="num change flat">${age(row.model.age_days)}</td>
        <td class="num value-col"><span class="value">${compact(row.implied_value_usd)}</span><span class="range">${compact(row.model.low_value_usd)} – ${compact(row.model.high_value_usd)}</span></td>
        <td>${signalBadge(row)} <span class="badge">${esc(row.model.confidence.toUpperCase())}</span></td>
        <td><div class="row-actions"><button class="icon-button ${selected ? 'selected' : ''}" data-action="compare" data-slug="${esc(row.slug)}" title="Add to comparison">${selected ? '✓' : '+'}</button><button class="icon-button" data-action="detail" data-slug="${esc(row.slug)}">Farm plan →</button></div></td>
      </tr>`;
    }).join('');
    $('#empty').hidden = rows.length !== 0;
    const active = [];
    if (state.search) active.push(`search “${state.search}”`);
    if (state.category !== 'all') active.push(state.category);
    if (state.chain !== 'all') active.push(state.chain);
    if (state.coverage !== 'all') active.push(state.coverage.replace('eligible','eligible only').replace('watchlist','watchlist only').replace('early','early finds only').replace('review','review flags').replace('no-derivative','hide derivative boundary').replace('derivative','derivative boundary'));
    $('#filter-summary').textContent = active.length ? 'ACTIVE / ' + active.join(' · ') : 'ACTIVE / full researched board';
    renderCompareTray();
  }

  function renderCompareTray() {
    const tray = $('#compare-tray');
    const selected = data.rows.filter(r => state.compare.has(r.slug));
    tray.hidden = selected.length === 0;
    $('#compare-label').textContent = selected.map(r => r.name).join(' · ');
    $('#compare-open').disabled = selected.length === 0;
    $('#compare-open b').textContent = selected.length;
  }

  function toggleCompare(slug) {
    if (state.compare.has(slug)) state.compare.delete(slug);
    else {
      if (state.compare.size >= 3) { toast('Compare up to three protocols at a time.'); return; }
      state.compare.add(slug);
    }
    renderBoard();
  }

  function openDetail(slug) {
    const row = data.rows.find(r => r.slug === slug);
    if (!row) return;
    state.detail = row;
    state.tab = 'farm';
    renderDetail();
    $('#detail-backdrop').hidden = false;
    document.body.style.overflow = 'hidden';
    $('#detail-panel').focus();
  }

  function closeDetail() {
    $('#detail-backdrop').hidden = true;
    document.body.style.overflow = '';
    state.detail = null;
  }

  function detailTabs() {
    return [['farm','Farm plan'],['value','Valuation'],['evidence','Evidence & risks']].map(([id,label]) => `<button class="tab ${state.tab === id ? 'active' : ''}" data-tab="${id}">${label}</button>`).join('');
  }

  function renderDetail() {
    const row = state.detail;
    if (!row) return;
    const m = row.model;
    const recomputed = impliedOf(row);
    const recomputeNote = recomputed === row.implied_value_usd ? 'Client recomputation matches board.json.' : `Client recomputation differs (${usd(recomputed)}); data would be stale.`;
    const incentive = ({confirmed_points:'Confirmed points',confirmed_rewards:'Confirmed rewards or yield',no_public_incentive_found:'No public incentive found',unclear:'Unclear'})[row.research.incentive_status] ?? row.research.incentive_status;
    const noVerifiedFarm = row.research.farm_action_verified === false;
    const derivativeReview = row.research.boundary_derivative_review === true;
    const derivativeRelated = derivativeReview || /derivative|wrapped|staked|staking/i.test(`${row.research.purpose} ${row.research.eligibility_note} ${row.research.products.join(' ')}`);
    const accessLimited = /restricted|geoblock|whitelist|allowlist|permissioned|institutional|professional|KYC|AML|jurisdiction|retail/i.test(`${row.research.eligibility_note} ${row.research.cost_time} ${row.research.risks.join(' ')}`);
    let panel = '';
    if (state.tab === 'farm') {
      const heading = derivativeReview ? 'Derivative review — not a pre-token candidate' : noVerifiedFarm ? 'No verified public farm — review required' : derivativeRelated ? 'Derivative-related review' : `How to farm ${esc(row.name)}`;
      const warnings = [];
      if (derivativeReview) warnings.push('<div class="callout warn"><strong>Derivative category boundary.</strong> This record is retained for breadth and transparency, not as a pre-token launch candidate. Any interaction is with an existing staking/derivative product.</div>');
      else if (derivativeRelated) warnings.push('<div class="callout warn"><strong>Derivative-related product.</strong> This record involves an existing staking, wrapped or otherwise derivative product; review the eligibility note before treating it as a launch candidate.</div>');
      if (noVerifiedFarm) warnings.push('<div class="callout warn"><strong>Do not fund from this record alone.</strong> Official sources confirm the entity or product, but no generally accessible public farm route was verified. The steps below are a verification checklist, not a confirmed deposit route.</div>');
      const warning = warnings.join('');
      const accessWarning = accessLimited ? '<div class="callout warn"><strong>Access may be restricted.</strong> Official materials mention jurisdictional, professional-investor, KYC/AML, whitelist or regional limitations. Confirm eligibility before funding.</div>' : '';
      panel = `<h3>${heading}</h3>${warning}${accessWarning}<p>${esc(row.research.purpose)}</p><p>Evidence: ${row.research.sources.length} sources · ${esc(row.research.confidence)} confidence · verified ${esc(row.research.verified_at)}</p><ol class="step-list">${row.farm_steps.map(step => `<li>${esc(step)}</li>`).join('')}</ol><div class="callout"><strong>Cost & time:</strong> ${esc(row.research.cost_time)}</div><div class="callout warn"><strong>Incentive status:</strong> ${esc(incentive)}. ${esc(row.research.incentive_note)}</div>`;
    } else if (state.tab === 'value') {
      panel = `<h3>Implied value decomposition</h3><div class="formula">TVL × benchmark multiple × momentum × maturity<br>= ${usd(m.tvl_component_usd)} × ${m.growth_factor.toFixed(3)} × ${m.maturity_factor.toFixed(3)}<br><b>≈ ${usd(row.implied_value_usd)}</b></div><div class="driver"><span>Benchmark category</span><b>${esc(m.benchmark_category)}</b></div><div class="driver"><span>Comparable protocols</span><b>${m.benchmark_n}</b></div><div class="driver"><span>Shrunk median multiple</span><b>${m.benchmark_multiple.toFixed(3)}×</b></div><div class="driver"><span>TVL component</span><b>${usd(m.tvl_component_usd)}</b></div><div class="driver"><span>7-day momentum adjustment</span><b>${m.growth_delta_usd >= 0 ? '+' : ''}${usd(m.growth_delta_usd)}</b></div><div class="driver"><span>Maturity adjustment</span><b>${m.maturity_delta_usd >= 0 ? '+' : ''}${usd(m.maturity_delta_usd)}</b></div><div class="driver"><span>Model range</span><b>${usd(m.low_value_usd)} – ${usd(m.high_value_usd)}</b></div><div class="callout"><strong>Why this rank:</strong> ${esc(m.rationale)}</div><div class="callout"><strong>Code/data check:</strong> ${esc(recomputeNote)}</div><div class="callout warn">This is an implied token market value if the sealed record persisted. It is not a prediction that a token will launch, a token price, an airdrop probability, or an expected return.</div>`;
    } else {
      panel = `<h3>Research record</h3><p>Verified ${esc(row.research.verified_at)} · confidence ${esc(row.research.confidence)} · eligibility ${esc(row.research.eligibility)}</p><div class="callout ${row.research.eligibility === 'review' ? 'warn' : ''}"><strong>Eligibility note:</strong> ${esc(row.research.eligibility_note)}</div><h3>Products</h3><p>${esc(row.research.products.join(' · ') || 'See official sources below.')}</p><h3>Sources</h3>${row.research.sources.map(s => `<div class="source"><b>${esc(s.title)}</b><code>${esc(s.url)}</code><p>${esc(s.kind)} · ${esc(s.supports)}${s.retrieved_at ? ` · retrieved ${esc(s.retrieved_at)} (${esc(s.retrieval_status)})` : ''}</p></div>`).join('')}<h3>Risks</h3><ul class="risk-list">${row.research.risks.map(r => `<li>${esc(r)}</li>`).join('')}</ul>`;
    }
    $('#detail-panel').innerHTML = `<div class="detail-head"><p class="eyebrow">PROTOCOL DOSSIER / RANK ${String(row.rank).padStart(2,'0')}</p><button class="close-button" data-action="close-detail" aria-label="Close detail">×</button></div><div class="detail-body"><div class="detail-title-row"><span class="protocol-icon">${esc(initials(row.name))}</span><div><h2 id="detail-title">${esc(row.name)}</h2><div class="detail-sub">${esc(row.category || 'Uncategorized')} · ${esc(row.chains.join(', '))} · ${row.watchlist ? 'Official watchlist' : 'Non-watchlist early find'}</div></div></div><div class="detail-value"><label>Implied token market value</label><strong>${usd(row.implied_value_usd)}</strong><p>Model range ${usd(m.low_value_usd)} – ${usd(m.high_value_usd)} · ${esc(m.confidence)} model confidence · no token recorded in the ${esc(data.as_of)} snapshot</p></div><div class="metric-grid"><div class="metric"><label>TVL</label><b>${compact(row.tvl_usd)}</b></div><div class="metric"><label>7D change</label><b>${pct(row.change_7d)}</b></div><div class="metric"><label>Tracking age</label><b>${age(m.age_days)}</b></div><div class="metric"><label>Status</label><b>NO TOKEN REC.</b></div></div><div class="tabs">${detailTabs()}</div><div class="tab-panel">${panel}</div></div>`;
  }

  function renderReference() {
    const refs = data.reference_protocols ?? [];
    const cex = refs.filter(r => r.reference_kind === 'cex_reference').length;
    const bridges = refs.filter(r => r.reference_kind === 'bridge_reference').length;
    const staking = refs.filter(r => r.reference_kind === 'staking_boundary').length;
    $('#reference-stats').innerHTML = [
      ['Centralized exchanges', cex, 'reference only'],
      ['Bridges', bridges, 'reference only'],
      ['Staking boundary', staking, 'reference only'],
      ['Total supported', data.counts.total_supported, `${data.counts.board_rows} launch board`]
    ].map(([label,value,note]) => `<div class="stat"><label>${esc(label)}</label><strong>${esc(value)}</strong><small>${esc(note)}</small></div>`).join('');
    const q = state.referenceSearch.trim().toLowerCase();
    const rows = refs.filter(r => {
      if (q && !`${r.name} ${r.slug} ${r.category} ${r.chains.join(' ')} ${r.products.join(' ')}`.toLowerCase().includes(q)) return false;
      if (state.referenceKind !== 'all' && r.reference_kind !== state.referenceKind) return false;
      if (state.referenceCategory !== 'all' && r.category !== state.referenceCategory) return false;
      return true;
    }).sort((a,b) => state.referenceSort === 'name' ? a.name.localeCompare(b.name) : b.tvl_usd-a.tvl_usd || a.name.localeCompare(b.name));
    $('#reference-count').textContent = `${rows.length} / ${refs.length}`;
    $('#reference-grid').innerHTML = rows.map(r => `<details class="reference-card" data-reference="${esc(r.slug)}"><summary><span class="reference-kind">${r.reference_kind === 'cex_reference' ? 'CENTRALIZED EXCHANGE' : r.reference_kind === 'staking_boundary' ? 'STAKING / RESTAKING BOUNDARY' : 'BRIDGE INFRASTRUCTURE'}</span><h3>${esc(r.name)}</h3><div class="reference-meta">${esc(r.category || 'Uncategorized')} · ${esc(r.chains.slice(0,4).join(', '))}${r.chains.length > 4 ? ' +' + (r.chains.length-4) : ''}</div><div class="reference-tvl">${compact(r.tvl_usd)}</div><p class="reference-purpose">${esc(r.purpose)}</p></summary><div class="reference-body"><h4>Products</h4><p>${esc(r.products.join(' · ') || 'See official sources below.')}</p><h4>Research interaction steps</h4><ol>${r.interaction_steps.map(step => `<li>${esc(step)}</li>`).join('')}</ol><h4>Cost & time</h4><p>${esc(r.cost_time)}</p><h4>Risks</h4><ul>${r.risks.map(risk => `<li>${esc(risk)}</li>`).join('')}</ul><h4>Sources</h4>${r.sources.map(s => `<div class="source"><b>${esc(s.title)}</b><code>${esc(s.url)}</code><p>${esc(s.kind)} · ${esc(s.supports)}</p></div>`).join('')}</div></details>`).join('');
    $('#reference-empty').hidden = rows.length !== 0;
  }

  function renderMethod() {
    const method = data.methodology;
    $('#method-content').innerHTML = `<section class="method-card"><h2>Snapshot-derived by design</h2><p>${esc(method.summary)}</p><div class="formula">${esc(method.formula)}</div><h3>Parameters</h3><div class="driver"><span>Growth weight / cap</span><b>${method.parameters.growth_weight} / ±${method.parameters.growth_cap_pct}%</b></div><div class="driver"><span>Maturity weight / cap</span><b>${method.parameters.maturity_weight} / ${method.parameters.maturity_cap}×</b></div><div class="driver"><span>Category shrinkage prior</span><b>${method.parameters.prior_strength}</b></div><div class="callout"><strong>Sensitivity:</strong> ${data.sensitivity.cases} parameter variants put the top value at ${compact(data.sensitivity.top_value_usd[0])}–${compact(data.sensitivity.top_value_usd[1])} and the median at ${compact(data.sensitivity.median_value_usd[0])}–${compact(data.sensitivity.median_value_usd[1])}. Maximum mean absolute rank movement: ${data.sensitivity.max_mean_absolute_rank_movement.toFixed(1)} places.</div><h3>Tie policy</h3><p>${esc(method.tie_break)}. No artificial dollar perturbation is used.</p></section><section class="method-card"><h2>What the model assumes</h2><ul>${method.assumptions.map(a => `<li>${esc(a)}</li>`).join('')}</ul><h3>What it cannot know</h3><ul>${method.limitations.map(a => `<li>${esc(a)}</li>`).join('')}</ul></section><section class="method-card wide"><h2>Token-bearing comparables</h2><p>The board excludes ${data.counts.token_recorded} protocols with a token recorded in the snapshot. Their market-cap/TVL ratios calibrate the model; they are not launch candidates.</p><table class="benchmark-table"><thead><tr><th>Tokenized comparable</th><th>Category</th><th>TVL</th><th>Market cap</th></tr></thead><tbody>${data.tokenized_comparables.slice(0,12).map(p => `<tr><td>${esc(p.name)}</td><td>${esc(p.category ?? 'Uncategorized')}</td><td>${compact(p.tvl_usd)}</td><td>${compact(p.mcap_usd)}</td></tr>`).join('')}</tbody></table><div class="driver"><span>Standalone global median market cap / TVL</span><b>${data.global_benchmark.median_multiple.toFixed(3)}×</b></div><div class="driver"><span>Global interquartile range</span><b>${data.global_benchmark.p25_multiple.toFixed(3)}× – ${data.global_benchmark.p75_multiple.toFixed(3)}×</b></div><table class="benchmark-table"><thead><tr><th>Category</th><th>N</th><th>Median</th><th>P25</th><th>P75</th></tr></thead><tbody>${data.benchmarks.slice(0,18).map(b => `<tr><td>${esc(b.category)}</td><td>${b.n}</td><td>${b.median_multiple.toFixed(3)}×</td><td>${b.p25_multiple.toFixed(3)}×</td><td>${b.p75_multiple.toFixed(3)}×</td></tr>`).join('')}</tbody></table></section>`;
  }

  function openCompare() {
    const rows = data.rows.filter(r => state.compare.has(r.slug)).sort((a,b) => a.rank-b.rank);
    if (rows.length < 2) { toast('Select at least two protocols to compare.'); return; }
    $('#compare-panel').innerHTML = `<div class="compare-head"><div><p class="eyebrow">SIDE BY SIDE</p><h2 id="compare-title">Protocol comparison</h2></div><button class="close-button" data-action="close-compare" aria-label="Close comparison">×</button></div><div class="compare-grid">${rows.map(r => `<article class="compare-card"><span class="rank">RANK ${String(r.rank).padStart(2,'0')} · ${r.watchlist ? 'WATCHLIST' : 'EARLY FIND'}</span><h3>${esc(r.name)}</h3><div class="detail-sub">${esc(r.category)}</div><div class="value">${compact(r.implied_value_usd)}</div><dl><dt>TVL</dt><dd>${compact(r.tvl_usd)}</dd><dt>7D momentum</dt><dd>${pct(r.change_7d)}</dd><dt>Model range</dt><dd>${compact(r.model.low_value_usd)} – ${compact(r.model.high_value_usd)}</dd><dt>Benchmark</dt><dd>${r.model.benchmark_multiple.toFixed(3)}× · n=${r.model.benchmark_n}</dd><dt>Chains</dt><dd>${esc(r.chains.slice(0,4).join(', '))}</dd><dt>Research</dt><dd>${esc(r.research.confidence)} · ${esc(r.research.eligibility)}</dd></dl></article>`).join('')}</div>`;
    $('#compare-backdrop').hidden = false;
    document.body.style.overflow = 'hidden';
    $('#compare-panel').focus();
  }

  function closeCompare() {
    $('#compare-backdrop').hidden = true;
    document.body.style.overflow = '';
  }

  let toastTimer;
  function toast(message) {
    $('#toast').textContent = message;
    $('#toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('#toast').hidden = true; }, 2600);
  }

  function switchView(view) {
    $('#board-view').hidden = view !== 'board';
    $('#method-view').hidden = view !== 'method';
    $('#reference-view').hidden = view !== 'reference';
    $$('.nav-button').forEach(button => button.classList.toggle('active', button.dataset.view === view));
    if (view === 'method') renderMethod();
    if (view === 'reference') renderReference();
  }

  $('#search').addEventListener('input', event => { state.search = event.target.value; renderBoard(); });
  $('#category-filter').addEventListener('change', event => { state.category = event.target.value; renderBoard(); });
  $('#chain-filter').addEventListener('change', event => { state.chain = event.target.value; renderBoard(); });
  $('#coverage-filter').addEventListener('change', event => { state.coverage = event.target.value; renderBoard(); });
  $('#sort').addEventListener('change', event => { state.sort = event.target.value; renderBoard(); });
  $('#reset').addEventListener('click', () => {
    Object.assign(state,{search:'',category:'all',chain:'all',coverage:'all',sort:'rank'});
    $('#search').value = ''; $('#category-filter').value = 'all'; $('#chain-filter').value = 'all'; $('#coverage-filter').value = 'all'; $('#sort').value = 'rank';
    renderBoard();
  });
  $('#board-body').addEventListener('click', event => {
    const button = event.target.closest('button[data-action]');
    if (button) {
      event.stopPropagation();
      if (button.dataset.action === 'compare') toggleCompare(button.dataset.slug);
      if (button.dataset.action === 'detail') openDetail(button.dataset.slug);
      return;
    }
    const row = event.target.closest('tr[data-slug]');
    if (row) openDetail(row.dataset.slug);
  });
  $('#detail-panel').addEventListener('click', event => {
    const tab = event.target.closest('[data-tab]');
    if (tab) { state.tab = tab.dataset.tab; renderDetail(); return; }
    const action = event.target.closest('[data-action]');
    if (action?.dataset.action === 'close-detail') closeDetail();
  });
  $('#detail-backdrop').addEventListener('click', event => { if (event.target === event.currentTarget) closeDetail(); });
  $('#compare-tray').addEventListener('click', event => {
    if (event.target.closest('#compare-clear')) { state.compare.clear(); renderBoard(); }
    if (event.target.closest('#compare-run')) openCompare();
  });
  $('#compare-open').addEventListener('click', openCompare);
  $('#compare-panel').addEventListener('click', event => { if (event.target.closest('[data-action="close-compare"]')) closeCompare(); });
  $('#compare-backdrop').addEventListener('click', event => { if (event.target === event.currentTarget) closeCompare(); });
  $('#reference-search').addEventListener('input', event => { state.referenceSearch = event.target.value; renderReference(); });
  $('#reference-kind').addEventListener('change', event => { state.referenceKind = event.target.value; renderReference(); });
  $('#reference-category').addEventListener('change', event => { state.referenceCategory = event.target.value; renderReference(); });
  $('#reference-sort').addEventListener('change', event => { state.referenceSort = event.target.value; renderReference(); });
  $('#reference-reset').addEventListener('click', () => {
    Object.assign(state,{referenceSearch:'',referenceKind:'all',referenceCategory:'all',referenceSort:'tvl'});
    $('#reference-search').value = ''; $('#reference-kind').value = 'all'; $('#reference-category').value = 'all'; $('#reference-sort').value = 'tvl';
    renderReference();
  });
  $$('.nav-button').forEach(button => button.addEventListener('click', () => switchView(button.dataset.view)));
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    if (!$('#compare-backdrop').hidden) closeCompare();
    else if (!$('#detail-backdrop').hidden) closeDetail();
  });

  renderStats();
  renderBoard();
  const initialProtocol = params.get('protocol');
  if (initialProtocol) openDetail(initialProtocol);
})();
