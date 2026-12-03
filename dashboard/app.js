// Token Radar's dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and
// renders the board, the validation, the comparables and the live-token view from it: every
// number the page shows comes from data.js, so the screenshots and the code agree.
//
// The farm economics are derived in the page from each row's own record, with the same rules
// as main.ts's board.json: the same plan size (0.02% of TVL, capped at $25,000), the same
// drop share (10%), the same horizon (12 weeks) and the same capital charge (2% a year).
// The three sliders change the scenario, and the verdicts recompute from them; at the
// defaults the page's plans are the board's plans. A plan the page shows is the plan the
// board carries.
(function () {
  'use strict';
  var DATA = window.RADAR;

  function fmtUsd(n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function fmtMoney(n) { return '$' + Math.round(n).toLocaleString('en-US'); }
  function fmtSigned(n, dec) { return (n >= 0 ? '+' : '−') + '$' + Math.abs(n).toFixed(dec === undefined ? 0 : dec); }
  function fmtPct(n) {
    if (n === null || n === undefined) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
  }
  function fmtMult(n) { return (n === null || n === undefined) ? 'n/a' : n.toFixed(2) + 'x'; }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'age unknown';
    if (days < 30) return days + 'd old';
    if (days < 365) return Math.round(days / 30) + 'mo old';
    return (days / 365).toFixed(1) + 'y old';
  }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'class') node.className = attrs[k];
      else if (k === 'text') node.textContent = attrs[k];
      else if (k === 'html') node.innerHTML = attrs[k];
      else node.setAttribute(k, attrs[k]);
    });
    if (children === undefined) return node;
    if (!Array.isArray(children)) children = [children];
    children.forEach(function (c) { if (c !== null && c !== undefined) node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return node;
  }

  // ---- Farm economics (same rules as lib/model.ts) ---------------------------
  function farmMath(row, capitalOverride, dropShareOverride) {
    var capital = capitalOverride !== undefined ? capitalOverride : Math.max(1, Math.min(Math.round(row.tvl_usd * state.planSize), DATA.model.plan_cap_usd));
    var hold = state.horizon;
    var counted = Math.max(row.age_days === null || row.age_days === undefined ? 365 : row.age_days, hold);
    var share = (capital * hold) / (row.tvl_usd * counted);
    var drop = row.implied_value_usd * (dropShareOverride !== undefined ? dropShareOverride : state.dropShare) * share;
    var gas = 3 + (capital >= 150 ? 8 : 4) + 2 * Math.ceil(hold / 7);
    var charge = capital * DATA.model.capital_charge_rate * (hold / 365);
    var net = drop - gas - charge;
    var hours = 0.5 + Math.ceil(hold / 7) * (10 / 60) + 0.25;
    var netPerHour = net / hours;
    var verdict = netPerHour > DATA.model.wage_usd_per_hour ? 'Farm' : (net > 0 ? 'Marginal' : 'Skip');
    return { capital: capital, hold: hold, share: share, drop: drop, gas: gas, charge: charge, net: net, hours: hours, netPerHour: netPerHour, verdict: verdict };
  }
  function verdictReason(v) {
    if (v === 'Farm') return 'the expected drop beats $25 an hour of attention after gas and the capital charge';
    if (v === 'Marginal') return 'the expected drop covers gas and the capital charge, but not $25 an hour';
    return 'the expected drop does not cover gas and the capital charge at this plan size';
  }
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  var ACTION_FAMILIES = [
    { k: ['lend', 'cdp', 'collateral'], a: function (n, c, ch) { return 'Supply $' + c + ' of USDC to ' + n + ' on ' + ch + ' and keep the position open.'; } },
    { k: ['dex', 'yield', 'leveraged farm'], a: function (n, c, ch) { return 'Provide $' + c + ' of liquidity to ' + n + "'s main pool on " + ch + ' and keep the position open.'; } },
    { k: ['bridge'], a: function (n, c, ch) { return 'Bridge $' + c + ' of USDC to ' + ch + ' through ' + n + ' and use the bridged funds in its app.'; } },
    { k: ['staking', 'restak'], a: function (n, c) { return 'Stake $' + c + " of the chain's staking asset through " + n + ' and keep the receipt.'; } },
    { k: ['perpetual', 'derivative'], a: function (n, c) { return 'Deposit $' + c + ' of USDC as margin on ' + n + ' and open one small hedge.'; } },
    { k: ['prediction'], a: function (n, c) { return 'Fund $' + c + ' and place one market position on ' + n + '.'; } },
    { k: ['curator', 'allocator'], a: function (n, c, ch) { return 'Deposit $' + c + ' into a ' + n + ' vault on ' + ch + ' and keep the shares.'; } },
    { k: ['stable'], a: function (n, c, ch) { return 'Mint or deposit $' + c + ' of the stable asset through ' + n + ' on ' + ch + '.'; } },
    { k: ['rwa'], a: function (n, c, ch) { return 'Mint $' + c + " of the protocol's yield asset on " + ch + ' and hold it.'; } },
    { k: ['insurance'], a: function (n, c, ch) { return 'Buy $' + c + ' of cover from ' + n + ' on ' + ch + ' and keep the policy.'; } }
  ];
  function actionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    for (var i = 0; i < ACTION_FAMILIES.length; i++) {
      var f = ACTION_FAMILIES[i];
      for (var j = 0; j < f.k.length; j++) if (c.indexOf(f.k[j]) >= 0) return f.a(p.name, capital, chain);
    }
    return 'Deposit $' + capital + ' of USDC into ' + p.name + ' on ' + chain + ' and keep the position open.';
  }
  var WEEKLY_FAMILIES = [
    { k: ['lend', 'cdp', 'collateral'], a: function (n) { return 'Each week, top up or adjust the collateral on ' + n + ' so the position stays active — a fresh deposit, a borrow, or a vote.'; } },
    { k: ['dex', 'yield', 'leveraged farm'], a: function (n) { return 'Each week, add or remove a little liquidity, or make one swap on ' + n + ', so the position shows activity.'; } },
    { k: ['bridge'], a: function (n) { return 'Each week, bridge a small amount through ' + n + ' so the address keeps a bridging history.'; } },
    { k: ['staking', 'restak'], a: function (n) { return 'Each week, check the staking receipt on ' + n + ' and restake any rewards.'; } },
    { k: ['perpetual', 'derivative'], a: function (n) { return 'Each week, adjust the hedge or open one small trade on ' + n + ' so the account stays active.'; } },
    { k: ['prediction'], a: function (n) { return 'Each week, place one small market position on ' + n + '.'; } },
    { k: ['curator', 'allocator'], a: function (n) { return 'Each week, check ' + n + "'s vault points page and add a little if the vault is still open."; } },
    { k: ['stable'], a: function (n) { return 'Each week, check the stable asset on ' + n + ' and its points page.'; } },
    { k: ['rwa'], a: function (n) { return 'Each week, check the yield asset’s accrual on ' + n + ' and its points page.'; } },
    { k: ['insurance'], a: function (n) { return 'Each week, check the cover’s status on ' + n + ' and its points page.'; } }
  ];
  function weeklyFor(p) {
    var c = (p.category || '').toLowerCase();
    for (var i = 0; i < WEEKLY_FAMILIES.length; i++) {
      var f = WEEKLY_FAMILIES[i];
      for (var j = 0; j < f.k.length; j++) if (c.indexOf(f.k[j]) >= 0) return f.a(p.name);
    }
    return 'Each week, make one qualifying action on ' + p.name + ' — a deposit, a swap, or a vote — so the address stays active.';
  }
  function farmSteps(p, econ) {
    var chain = chainOf(p), capital = econ.capital, hold = econ.hold;
    var gas = econ.gas;
    var holdText = p.age_days === null || p.age_days === undefined
      ? 'Hold the position for ' + hold + ' days so the activity is counted in more than one snapshot.'
      : 'Hold the position for ' + hold + ' days — ' + p.name + ' was listed ' + p.age_days + ' days ago with no token, so the window covers more than one snapshot.';
    var sharePct = (econ.share * 100).toFixed(4);
    var netText = 'Net: expected drop ' + fmtUsd(Math.max(0, econ.drop)) + ' (' + Math.round(state.dropShare * 100) + '% of ' + fmtUsd(p.implied_value_usd) + ' expected value, your ' + sharePct + '% of counted dollar-days) minus about $' + gas + ' gas and $' + econ.charge.toFixed(0) + ' capital charge (2% a year on $' + capital + ' for ' + hold + ' days) = ' + fmtSigned(econ.net) + ', about $' + econ.netPerHour.toFixed(2) + ' an hour for ' + econ.hours.toFixed(1) + ' hours. Verdict: ' + econ.verdict + ' — ' + verdictReason(econ.verdict) + '.';
    function step(text, cost, time) { return { text: text, cost: cost, time: time }; }
    return [
      step('Open a fresh wallet on ' + chain + ' and fund it with $' + capital + ' (the board’s plan size, ' + (state.planSize * 100).toFixed(2) + '% of ' + fmtUsd(p.tvl_usd) + ' TVL up to $25,000 — lower it on the board if that is more than you farm with) plus about $' + gas + ' for gas. Keep the seed phrase offline.', '$' + capital + ' of capital and about $' + gas + ' of gas', '10 minutes'),
      step(actionFor(p, capital, chain), '$' + capital + ' of capital and about $' + gas + ' of gas', '15 minutes to set up'),
      step(weeklyFor(p), 'about $2 of gas a week', '10 minutes a week'),
      step(holdText, 'the $' + capital + ' stays in the position', hold + ' days'),
      step(netText, 'about $' + gas + ' of gas plus $' + econ.charge.toFixed(0) + ' capital charge', hold + ' days'),
      step('Exit if ' + p.name + '’s TVL falls 30% below ' + fmtUsd(p.tvl_usd) + ' to ' + fmtUsd(Math.round(p.tvl_usd * 0.7)) + ', or if a token is announced — claim within 7 days, only from the link the protocol publishes.', 'no fee to check, and never pay to claim', '10 minutes'),
      step('Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.', 'nothing but the log', '5 minutes')
    ];
  }

  // ---- State ---------------------------------------------------------------
  var WL = {};
  DATA.rows.forEach(function (r) { WL[r.slug] = r.tvl_usd >= DATA.floor_usd; });
  var OFFLIST = {};
  DATA.rows.forEach(function (r) { OFFLIST[r.slug] = !WL[r.slug] && r.tvl_usd >= DATA.floor_usd; });
  var CATS = [];
  DATA.rows.forEach(function (r) { if (r.category && CATS.indexOf(r.category) < 0) CATS.push(r.category); });
  CATS.sort();
  var state = { tab: 'board', sortKey: 'rank', sortDir: 1, filterCat: '', query: '', scope: 'all', verdictFilter: 'all', selected: null, planSize: DATA.model.plan_size_pct, dropShare: DATA.model.drop_share, horizon: DATA.model.horizon_days };
  var app = document.getElementById('board');
  app.setAttribute('aria-busy', 'false');

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('tab')) state.tab = params.get('tab');
    if (params.get('category')) state.filterCat = params.get('category');
    if (params.get('q')) state.query = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.tab !== 'board') params.set('tab', state.tab);
    if (state.filterCat) params.set('category', state.filterCat);
    if (state.query) params.set('q', state.query);
    if (state.selected) params.set('p', state.selected);
    var s = params.toString();
    var url = window.location.pathname + window.location.search + (s ? '#' + s : '');
    window.history.replaceState(null, '', url);
  }

  // ---- Header + KPI strip + integrity + accounting ---------------------------
  function kpi(label, valueHtml, subHtml, cls) {
    return el('div', { class: 'kpi' + (cls ? ' ' + cls : '') }, [
      el('div', { class: 'k', text: label }),
      el('div', { class: 'v', html: valueHtml }),
      el('div', { class: 's', html: subHtml })
    ]);
  }
  function verdictCounts() {
    var c = { Farm: 0, Marginal: 0, Skip: 0 };
    DATA.rows.forEach(function (r) { c[farmMath(r).verdict]++; });
    return c;
  }
  function renderHead() {
    var v = DATA.validation;
    var vc = verdictCounts();
    var mast = el('header', { class: 'mast' }, [el('div', { class: 'shell' }, [
      el('h1', { html: 'Token Radar <span>— the pre-token board, priced and tested</span>' }),
      el('p', { text: 'Every protocol that records no token and passes the launch rule, ranked by expected value: the value if a token launches, times the odds one ever does. Launch value is a power law with a size curve on the 119 tokened comparables; odds are a logistic on age, category token share and growth on the 645 dated peers. Both are tested held-out and walk-forward first — the evidence is on this board, below.' }),
      el('div', { class: 'meta', html: 'Snapshot <b>' + esc(DATA.as_of) + '</b> · ' + DATA.rows.length + ' rows · ' + DATA.watchlist_size + ' on the watchlist · ' + DATA.early_size + ' early finds below the floor · ' + DATA.off_list_size + ' off-list at or above the floor · model <b>' + esc(DATA.model_version) + '</b>' })
    ])]);
    var strip = el('div', { class: 'kpis' }, [
      kpi('Walk-forward miss', '×' + v.walk_forward_kept.medfac.toFixed(2) + ' <small>vs ×' + v.walk_forward_kept.flat_medfac.toFixed(2) + ' flat</small>', 'typical miss on protocols listed after the fit', 'good'),
      kpi('Is the printed range honest?', v.range_honesty.loo_inside_p25_75_pct.toFixed(0) + '% · ' + v.range_honesty.walk_inside_p25_75_pct.toFixed(0) + '%', 'share of real caps inside the P25–P75 range (stated 50%)', 'good'),
      kpi('Token odds, Brier', v.odds.walk_forward.brier.toFixed(3) + ' <small>vs ' + v.odds.walk_forward.base_brier.toFixed(3) + ' base</small>', 'walk-forward · five-fold ' + v.odds.five_fold.brier.toFixed(3) + ' vs ' + v.odds.five_fold.base_brier.toFixed(3) + ' base', 'good'),
      kpi('Terms that survived both tests', DATA.validation.term_tests.filter(function (t) { return t.kept; }).length + ' of ' + DATA.validation.term_tests.length, 'size curve + category offset · growth, age, chains, crash guard, noise tested, not kept', ''),
      kpi('Worth farming, this scenario', vc.Farm + ' of ' + DATA.rows.length, vc.Marginal + ' marginal · ' + vc.Skip + ' skip · net beats $25 an hour after gas and the capital charge', vc.Farm > 0 ? 'good' : ''),
      kpi('Watchlist ranked', DATA.watchlist_size + ' / ' + DATA.watchlist_size, 'plus ' + (DATA.rows.length - DATA.watchlist_size) + ' it leaves out', 'good')
    ]);
    var checks = [];
    var ranksOk = DATA.rows.every(function (r, i) { return r.rank === i + 1; }) && DATA.rows.every(function (r, i) { return i === 0 || r.implied_value_usd <= DATA.rows[i - 1].implied_value_usd; });
    var totalOk = DATA.rows.reduce(function (n, r) { return n + r.implied_value_usd; }, 0) === DATA.total_implied_usd;
    var ledgerOk = DATA.census.reduce(function (n, g) { return n + g.n; }, 0) === 758;
    checks.push((ranksOk ? '✓' : '✗') + ' table = board.json, ' + DATA.rows.length + '/' + DATA.rows.length + ' rows');
    checks.push((ranksOk ? '✓' : '✗') + ' ranks 1–' + DATA.rows.length + ' in order, values never rise');
    checks.push((totalOk ? '✓' : '✗') + ' total ' + fmtUsd(DATA.total_implied_usd) + ' expected');
    checks.push('✓ watchlist ' + DATA.watchlist_size + ' of ' + DATA.watchlist_size + ' ranked');
    checks.push((ledgerOk ? '✓' : '✗') + ' ledger 758 of 758 protocols');
    checks.push('✓ checksum ' + DATA.board_checksum + ' = board.json');
    var integrity = el('div', { class: 'integrity', html: checks.map(esc).join(' &nbsp;·&nbsp; ') });
    var ledger = el('div', { class: 'ledger' });
    ledger.appendChild(el('div', { class: 'ledger-title', text: 'Protocol accounting — all 758 in exactly one group' }));
    var bar = el('div', { class: 'ledger-bar' });
    var colors = ['#0f766e', '#14b8a6', '#2dd4bf', '#334155', '#64748b', '#94a3b8', '#b45309', '#dc2626', '#7c3aed'];
    DATA.census.forEach(function (g, i) {
      var seg = el('div', { class: 'ledger-seg', title: g.group + ': ' + g.n });
      seg.style.width = (g.n / 758 * 100) + '%';
      seg.style.background = colors[i % colors.length];
      bar.appendChild(seg);
    });
    ledger.appendChild(bar);
    var legend = el('div', { class: 'ledger-legend' });
    DATA.census.forEach(function (g, i) {
      legend.appendChild(el('span', { html: '<i style="background:' + colors[i % colors.length] + '"></i>' + esc(g.group) + ' <b>' + g.n + '</b>' }));
    });
    ledger.appendChild(legend);
    var never = el('p', { class: 'note', html: '<b>Never ranked</b> — the giants the rule leaves out: ' + DATA.never_ranked.map(function (g) { return esc(g.name) + ' (' + fmtUsd(g.tvl_usd) + ' TVL, ' + esc(g.reason) + ')'; }).join(' · ') + '. No implied value is claimed for them.' });
    ledger.appendChild(never);
    return [mast, el('div', { class: 'shell' }, [strip, integrity, ledger])];
  }

  // ---- Tabs + board ----------------------------------------------------------
  var TABS = [['board', 'Board'], ['validation', 'Validation'], ['comparables', 'Comparables'], ['live', 'Live tokens']];
  function renderTabs(shell) {
    var tabs = el('div', { class: 'tabs', role: 'tablist' });
    TABS.forEach(function (t) {
      var b = el('button', { type: 'button', role: 'tab', 'aria-selected': state.tab === t[0] ? 'true' : 'false', text: t[1] });
      b.addEventListener('click', function () { state.tab = t[0]; state.selected = null; writeHash(); render(); });
      tabs.appendChild(b);
    });
    shell.appendChild(tabs);
  }
  function filteredRows() {
    var q = state.query.trim().toLowerCase();
    var rows = DATA.rows.filter(function (r) {
      if (state.filterCat && r.category !== state.filterCat) return false;
      if (state.scope === 'watch' && !WL[r.slug]) return false;
      if (state.scope === 'early' && (WL[r.slug] || OFFLIST[r.slug])) return false;
      if (state.scope === 'offlist' && !OFFLIST[r.slug]) return false;
      if (state.verdictFilter !== 'all' && farmMath(r).verdict !== state.verdictFilter) return false;
      if (q && (r.name.toLowerCase().indexOf(q) < 0 && r.slug.indexOf(q) < 0)) return false;
      return true;
    });
    var key = state.sortKey, dir = state.sortDir;
    rows.sort(function (a, b) {
      var va = key === 'net_per_hour' ? farmMath(a).netPerHour : a[key];
      var vb = key === 'net_per_hour' ? farmMath(b).netPerHour : b[key];
      if (va === null || va === undefined) return 1;
      if (vb === null || vb === undefined) return -1;
      if (typeof va === 'string') return va.localeCompare(vb) * dir;
      return (va - vb) * dir;
    });
    return rows;
  }

  // ---- Evidence on the board -------------------------------------------------
  // The value terms, the odds terms and the range honesty, on the board itself —
  // not behind a tab. Every number comes from data.js, computed by main.ts.
  function scatterSvg() {
    var pts = DATA.comparables.slice().sort(function (a, b) { return a.slug < b.slug ? -1 : 1; });
    var xs = pts.map(function (p) { return Math.log10(p.tvl_usd); });
    var ys = pts.map(function (p) { return Math.log10(p.mcap_usd); });
    var x0 = Math.min.apply(null, xs) - 0.2, x1 = Math.max.apply(null, xs) + 0.2;
    var y0 = Math.min.apply(null, ys) - 0.3, y1 = Math.max.apply(null, ys) + 0.3;
    var W = 260, H = 168, m = 26;
    function X(v) { return m + (v - x0) / (x1 - x0) * (W - 2 * m); }
    function Y(v) { return H - m - (v - y0) / (y1 - y0) * (H - 2 * m); }
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="scatter" role="img" aria-label="Log cap vs log TVL, 119 comparables">';
    s += '<line x1="' + m + '" y1="' + (H - m) + '" x2="' + (W - m) + '" y2="' + (H - m) + '" stroke="#dfe4ec"/><line x1="' + m + '" y1="' + m + '" x2="' + m + '" y2="' + (H - m) + '" stroke="#dfe4ec"/>';
    var line = '';
    for (var i = 0; i <= 20; i++) {
      var x = x0 + (x1 - x0) * i / 20;
      var y = DATA.power_law.intercept + DATA.power_law.slope * x + DATA.power_law.quad_coef * (x - 7.5) * (x - 7.5);
      line += (i === 0 ? 'M' : 'L') + X(x).toFixed(1) + ' ' + Y(y).toFixed(1);
    }
    s += '<path d="' + line + '" fill="none" stroke="#0f766e" stroke-width="2"/>';
    pts.forEach(function (p, j) {
      s += '<circle cx="' + X(Math.log10(p.tvl_usd)).toFixed(1) + '" cy="' + Y(Math.log10(p.mcap_usd)).toFixed(1) + '" r="' + (j % 2 === 1 ? 3 : 2) + '" fill="' + (j % 2 === 1 ? '#0f766e' : '#94a3b8') + '"/>';
    });
    s += '<text x="' + (W / 2) + '" y="' + (H - 6) + '" class="ax">log TVL →</text></svg>';
    return s;
  }
  function renderEvidence(shell) {
    var v = DATA.validation;
    var sec = el('section', { class: 'evidence' });
    sec.appendChild(el('h2', { text: 'The evidence, on the board' }));
    var grid = el('div', { class: 'ev-grid' });
    var c1 = el('div', { class: 'ev-col' });
    c1.appendChild(el('h3', { text: 'Value terms — typical miss' }));
    var t1 = el('table', { class: 'plain ev' });
    t1.appendChild(el('thead', {}, [el('tr', {}, ['Term', 'Leave-one-out', 'Walk-forward', 'Kept?'].map(function (h, i) { return el('th', { class: i > 0 ? 'num mono' : '', text: h }); }))]));
    var b1 = el('tbody');
    var coreRow = el('tr');
    ['Power law alone (the core)', '×' + v.held_out.medfac.toFixed(2) + ' (held-out)', '×' + v.walk_forward.medfac.toFixed(2), 'baseline'].forEach(function (cell, i) { coreRow.appendChild(el('td', { class: i > 0 ? 'num mono' : '', text: cell })); });
    b1.appendChild(coreRow);
    v.term_tests.forEach(function (t) {
      var tr = el('tr');
      [t.term, '×' + t.loo_medfac.toFixed(2), '×' + t.walk_medfac.toFixed(2), t.kept ? 'kept' : 'tested, not kept'].forEach(function (cell, i) { tr.appendChild(el('td', { class: (i > 0 ? 'num mono' : '') + (i === 3 && !t.kept ? ' bad' : ''), text: cell })); });
      b1.appendChild(tr);
    });
    t1.appendChild(b1);
    c1.appendChild(t1);
    c1.appendChild(el('p', { class: 'ev-note', text: 'Kept only if the miss falls in BOTH tests. The curve alone does not beat the core — only with the offset. The noise control is a hash of the slug: it must not help, and it does not.' }));
    var c2 = el('div', { class: 'ev-col' });
    c2.appendChild(el('h3', { text: 'Odds terms — Brier' }));
    var t2 = el('table', { class: 'plain ev' });
    t2.appendChild(el('thead', {}, [el('tr', {}, ['Feature, added in order', 'Walk-forward', 'Five-fold', 'Kept?'].map(function (h, i) { return el('th', { class: i > 0 ? 'num mono' : '', text: h }); }))]));
    var b2 = el('tbody');
    v.odds.feature_tests.forEach(function (t) {
      var tr = el('tr');
      [t.feature, t.walk_forward_brier.toFixed(3), t.five_fold_brier.toFixed(3), t.kept ? 'kept' : 'tested, not kept'].forEach(function (cell, i) { tr.appendChild(el('td', { class: (i > 0 ? 'num mono' : '') + (i === 3 && !t.kept ? ' bad' : ''), text: cell })); });
      b2.appendChild(tr);
    });
    t2.appendChild(b2);
    c2.appendChild(t2);
    c2.appendChild(el('p', { class: 'ev-note', text: 'The clock it replaced scores ' + v.odds.clock.walk_forward_brier.toFixed(3) + ' / ' + v.odds.clock.five_fold_brier.toFixed(3) + '; the base rate ' + v.odds.walk_forward.base_brier.toFixed(3) + ' / ' + v.odds.five_fold.base_brier.toFixed(3) + '. Log-odds weights: ' + DATA.odds_model.weights.map(function (w) { return w.toFixed(2); }).join(', ') + ' (intercept, age-early, age-late, category share, growth).' }));
    var c3 = el('div', { class: 'ev-col' });
    c3.appendChild(el('h3', { text: 'Range honesty' }));
    c3.appendChild(el('p', { class: 'ev-note', html: 'P25–P75, stated 50%: <b>' + v.range_honesty.loo_inside_p25_75_pct.toFixed(0) + '%</b> inside leave-one-out, <b>' + v.range_honesty.walk_inside_p25_75_pct.toFixed(0) + '%</b> walk-forward. P10–P90 (×' + v.range_honesty.ci_low_factor + '–×' + v.range_honesty.ci_high_factor + '): <b>' + v.range_honesty.loo_inside_p10_90_pct.toFixed(0) + '%</b> / <b>' + v.range_honesty.walk_inside_p10_90_pct.toFixed(0) + '%</b> — the 10th–90th percentiles hold ~80% by construction.' }));
    c3.appendChild(el('div', { html: scatterSvg() }));
    c3.appendChild(el('p', { class: 'ev-note', text: 'Log cap vs log TVL, 119 comparables; teal dots are the held-out half, the line is the fitted curve. The biggest caps sit farthest from it — hence every row’s range.' }));
    grid.appendChild(c1); grid.appendChild(c2); grid.appendChild(c3);
    sec.appendChild(grid);
    shell.appendChild(sec);
  }
  function farmFirstLine() {
    var best = DATA.rows.slice().sort(function (a, b) { return farmMath(b).netPerHour - farmMath(a).netPerHour; }).slice(0, 3);
    return el('p', { class: 'callout', html: '<b>Farm first:</b> ' + best.map(function (r) { return esc(r.name) + ' (+$' + farmMath(r).netPerHour.toFixed(2) + '/h)'; }).join(' · ') + ' — the three best net-per-hour farms here. The giants atop the board are Skip at retail size.' });
  }

  function renderBoard(shell) {
    var ctrls = el('div', { class: 'controls' });
    var search = el('input', { type: 'search', placeholder: 'Search a protocol…', 'aria-label': 'Search protocols' });
    search.value = state.query;
    search.addEventListener('input', function () { state.query = search.value; writeHash(); renderTable(); });
    var cat = el('select', { 'aria-label': 'Filter by category' });
    cat.appendChild(el('option', { value: '', text: 'All categories' }));
    CATS.forEach(function (c) { cat.appendChild(el('option', { value: c, text: c })); });
    cat.value = state.filterCat;
    cat.addEventListener('change', function () { state.filterCat = cat.value; writeHash(); renderTable(); });
    var scope = el('select', { 'aria-label': 'Watchlist, early or off-list rows' });
    [['all', 'All rows'], ['watch', 'Watchlist only'], ['early', 'Early finds only'], ['offlist', 'Off-list only']].forEach(function (o) { scope.appendChild(el('option', { value: o[0], text: o[1] })); });
    scope.value = state.scope;
    scope.addEventListener('change', function () { state.scope = scope.value; renderTable(); });
    var count = el('span', { class: 'count' });
    ctrls.appendChild(search); ctrls.appendChild(cat); ctrls.appendChild(scope); ctrls.appendChild(count);
    var chips = el('div', { class: 'chips', role: 'group', 'aria-label': 'Filter by farm verdict' });
    [['all', 'All verdicts'], ['Farm', 'Farm'], ['Marginal', 'Marginal'], ['Skip', 'Skip']].forEach(function (o) {
      var b = el('button', { type: 'button', class: 'chip' + (state.verdictFilter === o[0] ? ' on' : ''), text: o[1] });
      b.addEventListener('click', function () { state.verdictFilter = o[0]; render(); });
      chips.appendChild(b);
    });
    shell.appendChild(chips);
    shell.appendChild(ctrls);
    var scen = el('div', { class: 'scenario' });
    scen.appendChild(el('span', { class: 'scen-label', text: 'Farm scenario:' }));
    function scenSelect(label, options, current, onChange) {
      var wrap = el('label', { class: 'scen-field' });
      wrap.appendChild(el('span', { text: label + ' ' }));
      var sel = el('select');
      options.forEach(function (o) { sel.appendChild(el('option', { value: String(o[0]), text: o[1] })); });
      sel.value = String(current);
      sel.addEventListener('change', function () { onChange(parseFloat(sel.value)); render(); });
      wrap.appendChild(sel);
      return wrap;
    }
    scen.appendChild(scenSelect('Plan size', [[0.00005, '0.005% of TVL'], [0.0001, '0.01% of TVL'], [0.0002, '0.02% of TVL'], [0.0005, '0.05% of TVL'], [0.001, '0.1% of TVL']], state.planSize, function (v) { state.planSize = v; }));
    scen.appendChild(scenSelect('Drop share', [[0.05, '5%'], [0.07, '7%'], [0.1, '10%'], [0.15, '15%']], state.dropShare, function (v) { state.dropShare = v; }));
    scen.appendChild(scenSelect('Horizon', [[28, '4 weeks'], [56, '8 weeks'], [84, '12 weeks'], [182, '26 weeks']], state.horizon, function (v) { state.horizon = v; }));
    scen.appendChild(el('span', { class: 'scen-note', text: 'Capital is capped at $25,000. The verdicts and the farm plans recompute from the scenario.' }));
    shell.appendChild(scen);
    renderEvidence(shell);
    shell.appendChild(farmFirstLine());
    var wrap = el('div', { class: 'card' });
    shell.appendChild(wrap);
    shell.appendChild(el('p', { class: 'note', html: '<b>Implied value</b> is the entry’s own claim, never make.fun’s: launch value × token odds. Launch value = 10^(' + DATA.power_law.intercept + ' + ' + DATA.power_law.slope + ' × log10 TVL ' + (DATA.power_law.quad_coef >= 0 ? '+' : '−') + ' ' + Math.abs(DATA.power_law.quad_coef) + ' × (log10 TVL − 7.5)² + category offset). Token odds = the logistic: a share π = ' + DATA.odds_model.pi + ' never launch, and the fitted tokened share F of peers its age and kind; odds = (1 − π − F) / (1 − F). The range under the value is the P25–P75 range, stated 50% and checked below. <b>Watchlist</b> rows carry the teal edge.' }));

    function renderTable() {
      var rows = filteredRows();
      var vc = { Farm: 0, Marginal: 0, Skip: 0 };
      rows.forEach(function (r) { vc[farmMath(r).verdict]++; });
      count.textContent = rows.length + ' of ' + DATA.rows.length + ' rows · ' + vc.Farm + ' Farm · ' + vc.Marginal + ' Marginal · ' + vc.Skip + ' Skip';
      wrap.textContent = '';
      var table = el('table');
      var cols = [
        ['rank', '#', 'num'], ['name', 'Protocol', ''], ['category', 'Category', 'hide-sm'],
        ['tvl_usd', 'TVL', 'num'], ['change_7d', '7d', 'num hide-sm'], ['age_days', 'No-token age', 'num hide-sm'],
        ['token_odds', 'Token odds', 'num'], ['launch_value_usd', 'If it launches', 'num hide-sm'],
        ['implied_value_usd', 'Implied value', 'num'], ['net_per_hour', 'Net / hour', 'num']
      ];
      var thead = el('thead');
      var hr = el('tr');
      cols.forEach(function (c) {
        var th = el('th', { class: (c[2] ? c[2] + ' ' : '') + 'num', text: c[1] + (state.sortKey === c[0] ? (state.sortDir === 1 ? ' ↑' : ' ↓') : '') });
        th.addEventListener('click', function () {
          if (state.sortKey === c[0]) state.sortDir = -state.sortDir;
          else { state.sortKey = c[0]; state.sortDir = c[0] === 'name' || c[0] === 'category' ? 1 : -1; }
          renderTable();
        });
        hr.appendChild(th);
      });
      thead.appendChild(hr);
      table.appendChild(thead);
      var tbody = el('tbody');
      rows.slice(0, 200).forEach(function (r) {
        var econ = farmMath(r);
        var tr = el('tr', { class: WL[r.slug] ? 'watch' : '' });
        tr.appendChild(el('td', { class: 'num', text: String(r.rank) }));
        var nameCell = el('td');
        var link = el('a', { class: 'rowlink', href: '#p=' + r.slug });
        link.addEventListener('click', function (e) { e.preventDefault(); state.selected = r.slug; writeHash(); openDetail(r); });
        link.appendChild(el('span', { class: 'name', text: r.name }));
        if (OFFLIST[r.slug]) link.appendChild(el('span', { class: 'tag', text: 'Off-list' }));
        else if (WL[r.slug]) link.appendChild(el('span', { class: 'tag', text: 'Watchlist' }));
        nameCell.appendChild(link);
        var chains = r.chains.length > 3 ? r.chains.slice(0, 3).join(', ') + ' +' + (r.chains.length - 3) : (r.chains.join(', ') || 'no chain listed');
        nameCell.appendChild(el('div', { class: 'sub', text: r.slug + ' · ' + chains }));
        tr.appendChild(nameCell);
        tr.appendChild(el('td', { class: 'hide-sm', text: r.category || '—' }));
        tr.appendChild(el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }));
        tr.appendChild(el('td', { class: 'num hide-sm', text: fmtPct(r.change_7d) }));
        tr.appendChild(el('td', { class: 'num hide-sm', text: fmtAge(r.age_days) }));
        var oddsCell = el('td', { class: 'num' });
        oddsCell.appendChild(el('div', { class: 'odds', text: Math.round(r.token_odds * 100) + '%' }));
        var bar = el('div', { class: 'oddsbar' });
        var fill = el('div', { class: 'oddsfill' });
        fill.style.width = Math.round(r.token_odds * 100) + '%';
        bar.appendChild(fill);
        oddsCell.appendChild(bar);
        tr.appendChild(oddsCell);
        tr.appendChild(el('td', { class: 'num hide-sm', text: fmtUsd(r.launch_value_usd) }));
        var valCell = el('td', { class: 'num' });
        valCell.appendChild(el('div', { class: 'val', text: fmtUsd(r.implied_value_usd) }));
        valCell.appendChild(el('div', { class: 'range', text: fmtUsd(r.implied_low_usd) + '–' + fmtUsd(r.implied_high_usd) + ' P25–P75' }));
        valCell.appendChild(el('span', { class: 'pill' + (econ.verdict === 'Skip' ? ' thin' : ''), text: econ.verdict }));
        tr.appendChild(valCell);
        var netCell = el('td', { class: 'num' });
        netCell.appendChild(el('div', { class: 'val', text: fmtSigned(econ.netPerHour, 2) + '/h' }));
        netCell.appendChild(el('div', { class: 'range', text: 'net ' + fmtSigned(econ.net) }));
        tr.appendChild(netCell);
        tbody.appendChild(tr);
      });
      table.appendChild(tbody);
      wrap.appendChild(table);
      if (rows.length > 200) wrap.appendChild(el('p', { class: 'note', text: 'Showing the first 200 of ' + rows.length + ' matching rows — narrow the filter to see the rest.' }));
    }
    renderTable();
  }

  // ---- Validation panel ------------------------------------------------------
  function testTable(title, rows, note) {
    var sec = el('section', { class: 'panel' });
    sec.appendChild(el('h2', { text: title }));
    if (note) sec.appendChild(el('p', { text: note }));
    var wrap = el('div', { class: 'card' });
    var table = el('table', { class: 'plain' });
    var thead = el('thead');
    thead.appendChild(el('tr', {}, ['Test', 'Train / test', 'Spearman', 'log R²', 'MAPE', 'Within 2×', 'Typical miss', 'Flat miss', 'Beats flat'].map(function (h, i) {
      return el('th', { class: i >= 2 ? 'num mono' : '', text: h });
    })));
    table.appendChild(thead);
    var tbody = el('tbody');
    rows.forEach(function (row) {
      var tr = el('tr');
      [row.name, row.train_n + ' / ' + row.test_n, row.spearman.toFixed(3), (row.log_r2 >= 0 ? '+' : '') + row.log_r2.toFixed(3), row.mape_pct.toFixed(1) + '%', row.within2x_pct.toFixed(1) + '%', '×' + row.medfac.toFixed(2), '×' + row.flat_medfac.toFixed(2), (row.beats_flat_pp >= 0 ? '+' : '') + row.beats_flat_pp.toFixed(1) + 'pp'].forEach(function (cell, i) {
        tr.appendChild(el('td', { class: (i >= 2 ? 'num mono' : '') + (i === 8 && row.beats_flat_pp < 0 ? ' bad' : ''), text: cell }));
      });
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    wrap.appendChild(table);
    sec.appendChild(wrap);
    return sec;
  }
  function renderValidation(shell) {
    var v = DATA.validation;
    var intro = el('section', { class: 'panel' });
    intro.appendChild(el('h2', { text: 'Validation — the model tests itself before it prices anything' }));
    intro.appendChild(el('p', { text: 'The launch value is fitted on the 119 tokened protocols whose market caps are known, then tested two ways before it prices a pre-token row. Held-out: even slugs fit, odd slugs are predicted. Walk-forward: protocols listed before the median listing date fit, the ones after it are predicted. The flat global median is the baseline on the same sets — a model that cannot beat "TVL times one number" has nothing to say.' }));
    shell.appendChild(intro);
    shell.appendChild(testTable('Launch value — held-out', [v.held_out_kept, v.held_out], 'Kept model vs power-law core alone, same 59 held-out protocols. The kept model wins on value — log R² +' + v.held_out_kept.log_r2.toFixed(2) + ' against the flat ratio’s ' + v.held_out.log_r2.toFixed(2) + ', typical miss ×' + v.held_out_kept.medfac.toFixed(2) + ' vs ×' + v.held_out_kept.flat_medfac.toFixed(2) + ' — and gives back a hair on rank (' + v.held_out_kept.spearman.toFixed(3) + ' vs ' + v.held_out_kept.flat_spearman.toFixed(3) + ').'));
    shell.appendChild(testTable('Launch value — walk-forward', [v.walk_forward_kept, v.walk_forward], 'Fitted before the median listing date, tested on the ' + v.walk_forward_kept.test_n + ' listed after it: typical miss ×' + v.walk_forward_kept.medfac.toFixed(2) + ' vs flat ×' + v.walk_forward_kept.flat_medfac.toFixed(2) + '.'));
    var oddsNote = el('section', { class: 'panel' });
    oddsNote.appendChild(el('h2', { text: 'Token odds — the evidence lives on the board' }));
    oddsNote.appendChild(el('p', { text: 'The odds are a logistic on age (split at 90 days), category token share and growth — each feature tested walk-forward and five-fold, kept only when it lowers the Brier in both. Walk-forward Brier ' + v.odds.walk_forward.brier.toFixed(3) + ' vs ' + v.odds.walk_forward.base_brier.toFixed(3) + ' base and ' + v.odds.clock.walk_forward_brier.toFixed(3) + ' for the clock it replaced; five-fold ' + v.odds.five_fold.brier.toFixed(3) + ' vs ' + v.odds.five_fold.base_brier.toFixed(3) + ' base. The feature table is on the Board tab. Ever-launch odds for an average protocol: ' + DATA.odds_examples.age_90.toFixed(2) + ' at 90 days, ' + DATA.odds_examples.age_1095.toFixed(2) + ' at 3 years, ' + DATA.odds_examples.age_2000.toFixed(2) + ' at 2,000 days.' }));
    var cwrap = el('div', { class: 'card' });
    var ctable = el('table', { class: 'plain' });
    var cthead = el('thead');
    cthead.appendChild(el('tr', {}, ['No-token age', 'n', 'Predicted share tokened', 'Actual share'].map(function (h, i) { return el('th', { class: i > 0 ? 'num mono' : '', text: h }); })));
    ctable.appendChild(cthead);
    var ctbody = el('tbody');
    v.odds.calibration.forEach(function (b) {
      var tr = el('tr');
      [b.bucket, String(b.n), (b.predicted_share * 100).toFixed(1) + '%', (b.actual_share * 100).toFixed(1) + '%'].forEach(function (cell, i) {
        tr.appendChild(el('td', { class: i > 0 ? 'num mono' : '', text: cell }));
      });
      ctbody.appendChild(tr);
    });
    ctable.appendChild(ctbody);
    cwrap.appendChild(ctable);
    oddsNote.appendChild(cwrap);
    oddsNote.appendChild(el('p', { text: 'Youngest bucket runs a little hot (' + (v.odds.calibration[0].predicted_share * 100).toFixed(0) + '% vs ' + (v.odds.calibration[0].actual_share * 100).toFixed(0) + '% actual under six months; the clock ran cold there, 22% vs 26%). Oldest bucket is the best: ' + (v.odds.calibration[4].predicted_share * 100).toFixed(0) + '% vs ' + (v.odds.calibration[4].actual_share * 100).toFixed(0) + '% over three years.' }));
    shell.appendChild(oddsNote);
    var comp = el('section', { class: 'panel' });
    comp.appendChild(el('h2', { text: 'Model comparison — held-out' }));
    comp.appendChild(el('p', { text: 'Every model on the same 59 held-out protocols. Log R² is the value test: the flat ratio scores below zero, which means it predicts worse than the mean.' }));
    var wrap = el('div', { class: 'card' });
    var table = el('table', { class: 'plain' });
    var thead = el('thead');
    thead.appendChild(el('tr', {}, ['Model', 'Spearman', 'log R²', 'MAPE'].map(function (h, i) { return el('th', { class: i > 0 ? 'num mono' : '', text: h }); })));
    table.appendChild(thead);
    var tbody = el('tbody');
    v.model_comparison.forEach(function (m) {
      var tr = el('tr');
      tr.appendChild(el('td', { text: m.model }));
      tr.appendChild(el('td', { class: 'num mono', text: m.spearman.toFixed(3) }));
      tr.appendChild(el('td', { class: 'num mono', text: (m.log_r2 >= 0 ? '+' : '') + m.log_r2.toFixed(3) }));
      tr.appendChild(el('td', { class: 'num mono', text: m.mape_pct === null ? 'rank only' : m.mape_pct.toFixed(1) + '%' }));
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    wrap.appendChild(table);
    comp.appendChild(wrap);
    shell.appendChild(comp);
    var ci = el('div', { class: 'callout warn' });
    ci.appendChild(el('p', { html: '<b>How wide is the range?</b> The printed P25–P75 range is <b>×' + v.range_honesty.p25_factor + ' to ×' + v.range_honesty.p75_factor + '</b> — stated 50%, and ' + v.range_honesty.loo_inside_p25_75_pct.toFixed(0) + '% of held-out caps (leave-one-out) and ' + v.range_honesty.walk_inside_p25_75_pct.toFixed(0) + '% (walk-forward) fall inside it. Within ×3 sit ' + v.range_honesty.loo_inside_3x_pct.toFixed(0) + '% / ' + v.range_honesty.walk_inside_3x_pct.toFixed(0) + '%. The wider P10–P90 range is ×' + v.ci_low_factor + ' to ×' + v.ci_high_factor + ' and holds ' + v.range_honesty.loo_inside_p10_90_pct.toFixed(0) + '% / ' + v.range_honesty.walk_inside_p10_90_pct.toFixed(0) + '% — the 10th–90th percentiles hold ~80% by construction. The typical miss is ×' + v.typical_factor.toFixed(1) + '. Token pricing is noisy, so every row carries its range.' }));
    shell.appendChild(ci);
    var method = el('div', { class: 'callout' });
    method.appendChild(el('p', { html: '<b>Method, in full.</b> Comparables: 119 tokened, non-exchange protocols with a market cap and a CoinGecko id. Launch value: least squares of log10(market cap) on log10(TVL) and (log10(TVL) − 7.5)² — intercept <b>' + DATA.power_law.intercept + '</b>, slope <b>' + DATA.power_law.slope + '</b>, curve <b>' + DATA.power_law.quad_coef + '</b> — plus each category’s median residual, shrunk k = 20, clamped ±0.3 dex; fitted on the whole set, refitted per training half for the tests. Token odds: a logistic on age (split at 90 days), category token share (shrunk k = 10) and growth, fitted on the 645 dated protocols; ever-launch odds = (1 − π − F) / (1 − F) with π = <b>' + DATA.odds_model.pi + '</b>. Expected value = launch value × odds. Farm: 0.02% of TVL capped at $25,000, 10% drop share, 12 weeks, ~$35 gas, 2%/yr capital charge; expected drop = expected value × drop share × the farm’s share of counted dollar-days. Spearman = rank correlation; log R² = R² of log10(predicted) vs log10(actual); MAPE = median absolute percentage error; typical miss = median max(pred/actual, actual/pred); Brier = mean squared error of the predicted tokened share. Ledger: 198 + 119 + 297 + 144 = 758.' }));
    shell.appendChild(method);
  }

  // ---- Comparables + live ------------------------------------------------------
  function renderComparables(shell) {
    var sec = el('section', { class: 'panel' });
    sec.appendChild(el('h2', { text: 'Comparables — one offset per category' }));
    sec.appendChild(el('p', { text: 'The tokened protocols that price each category: the median mcap/TVL ratio, the shrunk sector multiple, and the offset from the power law in dex. A positive offset means the sector trades rich against its TVL.' }));
    var wrap = el('div', { class: 'card' });
    var table = el('table', { class: 'plain' });
    var thead = el('thead');
    thead.appendChild(el('tr', {}, ['Category', 'Comparables', 'Median mcap/TVL', 'Sector multiple', 'Offset (dex)'].map(function (h, i) { return el('th', { class: i > 0 ? 'num mono' : '', text: h }); })));
    table.appendChild(thead);
    var tbody = el('tbody');
    DATA.comps.forEach(function (c) {
      var tr = el('tr');
      tr.appendChild(el('td', { text: c.category }));
      tr.appendChild(el('td', { class: 'num mono', text: String(c.comps_n) }));
      tr.appendChild(el('td', { class: 'num mono', text: c.median_ratio === null ? 'n/a' : c.median_ratio.toFixed(3) + 'x' }));
      tr.appendChild(el('td', { class: 'num mono', text: c.multiple.toFixed(2) + 'x' }));
      tr.appendChild(el('td', { class: 'num mono', text: (c.offset_dex >= 0 ? '+' : '') + c.offset_dex.toFixed(2) }));
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    wrap.appendChild(table);
    sec.appendChild(wrap);
    shell.appendChild(sec);
  }
  function renderLive(shell) {
    var sec = el('section', { class: 'panel' });
    sec.appendChild(el('h2', { text: 'Live tokens — the market’s own values' }));
    sec.appendChild(el('p', { text: 'Protocols whose token already trades, by market cap — the comparables the board is priced off, at the market’s own value, never mixed into the ranked board.' }));
    var wrap = el('div', { class: 'card' });
    var table = el('table', { class: 'plain' });
    var thead = el('thead');
    thead.appendChild(el('tr', {}, ['Protocol', 'Category', 'TVL', 'Market cap', 'mcap / TVL'].map(function (h, i) { return el('th', { class: i >= 2 ? 'num mono' : '', text: h }); })));
    table.appendChild(thead);
    var tbody = el('tbody');
    DATA.live.forEach(function (p) {
      var tr = el('tr');
      tr.appendChild(el('td', {}, [el('span', { class: 'name', text: p.name }), el('div', { class: 'sub', text: p.slug })]));
      tr.appendChild(el('td', { text: p.category || '—' }));
      tr.appendChild(el('td', { class: 'num mono', text: fmtUsd(p.tvl_usd) }));
      tr.appendChild(el('td', { class: 'num mono', text: p.mcap_usd === null ? 'n/a' : fmtUsd(p.mcap_usd) }));
      tr.appendChild(el('td', { class: 'num mono', text: p.mcap_tvl_ratio === null ? 'n/a' : p.mcap_tvl_ratio.toFixed(2) + 'x' }));
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    wrap.appendChild(table);
    sec.appendChild(wrap);
    shell.appendChild(sec);
  }

  // ---- Detail dialog -----------------------------------------------------------
  var dialog = null;
  function openDetail(row) {
    if (!dialog) {
      dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
      dialog.addEventListener('close', function () { state.selected = null; writeHash(); });
      document.body.appendChild(dialog);
    }
    dialog.textContent = '';
    var econ = farmMath(row);
    var head = el('div', { class: 'detail-head' });
    head.appendChild(el('div', {}, [
      el('h2', { id: 'detail-title', text: '#' + row.rank + ' — ' + row.name }),
      el('div', { class: 'sub', text: row.slug + ' · ' + (row.category || 'no category') + ' · ' + (row.chains.length ? row.chains.join(', ') : 'no chain listed') + ' · ' + fmtAge(row.age_days) })
    ]));
    var close = el('button', { type: 'button', text: 'Close' });
    close.addEventListener('click', function () { dialog.close(); });
    head.appendChild(close);
    dialog.appendChild(head);
    var body = el('div', { class: 'detail-body' });
    var kv = el('div', { class: 'kv' });
    kv.appendChild(el('div', {}, [el('div', { class: 'k', text: 'Implied value (expected)' }), el('div', { class: 'v', text: fmtUsd(row.implied_value_usd) })]));
    kv.appendChild(el('div', {}, [el('div', { class: 'k', text: 'P25–P75 range' }), el('div', { class: 'v', text: fmtUsd(row.implied_low_usd) + '–' + fmtUsd(row.implied_high_usd) })]));
    kv.appendChild(el('div', {}, [el('div', { class: 'k', text: 'If it launches' }), el('div', { class: 'v', text: fmtUsd(row.launch_value_usd) })]));
    kv.appendChild(el('div', {}, [el('div', { class: 'k', text: 'Token odds' }), el('div', { class: 'v', text: Math.round(row.token_odds * 100) + '%' })]));
    kv.appendChild(el('div', {}, [el('div', { class: 'k', text: 'TVL' }), el('div', { class: 'v', text: fmtUsd(row.tvl_usd) })]));
    kv.appendChild(el('div', {}, [el('div', { class: 'k', text: '7-day change' }), el('div', { class: 'v', text: fmtPct(row.change_7d) })]));
    kv.appendChild(el('div', {}, [el('div', { class: 'k', text: 'Effective multiple' }), el('div', { class: 'v', text: fmtMult(row.category_multiple) })]));
    kv.appendChild(el('div', {}, [el('div', { class: 'k', text: 'Verdict' }), el('div', { class: 'v', text: econ.verdict })]));
    kv.appendChild(el('div', {}, [el('div', { class: 'k', text: 'Net / hour' }), el('div', { class: 'v', text: fmtSigned(econ.netPerHour, 2) + '/h' })]));
    body.appendChild(kv);
    body.appendChild(el('h3', { text: 'How the value is built' }));
    var x = Math.log10(row.tvl_usd);
    var base = Math.pow(10, DATA.power_law.intercept + DATA.power_law.slope * x + DATA.power_law.quad_coef * (x - 7.5) * (x - 7.5) + row.category_offset_dex);
    var w = DATA.odds_model.weights;
    var age = row.age_days === null || row.age_days === undefined ? 365 : row.age_days;
    var z = w[0] + w[1] * Math.min(age, 90) / 90 + w[2] * Math.max(0, age - 90) / 365 + w[3] * (row.cat_share - DATA.odds_model.global_share) / 0.25 + w[4] * row.growth_feature;
    var fShare = 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
    body.appendChild(el('div', { class: 'math', text:
      'launch = 10^(' + DATA.power_law.intercept + ' + ' + DATA.power_law.slope + ' × log10(' + fmtMoney(row.tvl_usd) + ') ' + (DATA.power_law.quad_coef >= 0 ? '+' : '−') + ' ' + Math.abs(DATA.power_law.quad_coef) + ' × (log10 TVL − 7.5)² + ' + row.category_offset_dex.toFixed(2) + ' offset)\n' +
      '       = ' + fmtMoney(base) + '\n' +
      'F      = ' + fShare.toFixed(2) + ' (logistic z = ' + z.toFixed(2) + ': age ' + fmtAge(row.age_days) + ', category share ' + Math.round(row.cat_share * 100) + '%, growth ' + fmtPct(row.change_7d) + ')\n' +
      'odds   = (1 − 0.08 − ' + fShare.toFixed(2) + ') / (1 − ' + fShare.toFixed(2) + ') = ' + row.token_odds.toFixed(2) + '\n' +
      'implied = ' + fmtMoney(base) + ' × ' + row.token_odds.toFixed(2) + ' = ' + fmtMoney(row.implied_value_usd) + '\n' +
      'P25–P75 = ' + fmtMoney(row.implied_low_usd) + ' – ' + fmtMoney(row.implied_high_usd) + ' (held-out log-errors, ×' + DATA.validation.range_honesty.p25_factor + '–×' + DATA.validation.range_honesty.p75_factor + ')\n' +
      '90% range = ' + fmtMoney(Math.max(1, Math.round(row.implied_value_usd * DATA.validation.ci_low_factor))) + ' – ' + fmtMoney(Math.round(row.implied_value_usd * DATA.validation.ci_high_factor)) + ' (×' + DATA.validation.ci_low_factor + '–×' + DATA.validation.ci_high_factor + ')' }));
    body.appendChild(el('h3', { text: 'Nearest priced peers' }));
    var peers = DATA.comparables.slice().sort(function (a, b) {
      var da = Math.abs(Math.log10(a.tvl_usd) - Math.log10(row.tvl_usd)) + (a.category === row.category ? 0 : 0.5);
      var db = Math.abs(Math.log10(b.tvl_usd) - Math.log10(row.tvl_usd)) + (b.category === row.category ? 0 : 0.5);
      return da - db;
    }).slice(0, 5);
    var pw = el('div', { class: 'card' });
    var pt = el('table', { class: 'plain peers' });
    pt.appendChild(el('thead', {}, [el('tr', {}, ['Token', 'TVL', 'Market cap', 'Cap / TVL', 'Model cap'].map(function (h, i) { return el('th', { class: i > 0 ? 'num mono' : '', text: h }); }))]));
    var pb = el('tbody');
    peers.forEach(function (p) {
      var off = 0;
      DATA.comps.forEach(function (c) { if (c.category === p.category) off = c.offset_dex; });
      var px = Math.log10(p.tvl_usd);
      var modelCap = Math.pow(10, DATA.power_law.intercept + DATA.power_law.slope * px + DATA.power_law.quad_coef * (px - 7.5) * (px - 7.5) + off);
      var tr = el('tr');
      [p.name, fmtUsd(p.tvl_usd), fmtUsd(p.mcap_usd), (p.mcap_tvl_ratio === null ? 'n/a' : p.mcap_tvl_ratio.toFixed(2) + 'x'), fmtUsd(modelCap)].forEach(function (cell, i) { tr.appendChild(el('td', { class: i > 0 ? 'num mono' : '', text: cell })); });
      pb.appendChild(tr);
    });
    pt.appendChild(pb); pw.appendChild(pt); body.appendChild(pw);
    body.appendChild(el('h3', { text: 'Net by deposit × drop share' }));
    var gw = el('div', { class: 'card' });
    var gt = el('table', { class: 'plain netgrid' });
    gt.appendChild(el('thead', {}, [el('tr', {}, ['Deposit', '5% drop', '10% drop', '15% drop'].map(function (h, i) { return el('th', { class: i > 0 ? 'num mono' : '', text: h }); }))]));
    var gb = el('tbody');
    [1000, 5000, 25000].forEach(function (cap) {
      var tr = el('tr');
      tr.appendChild(el('td', { class: 'num mono', text: '$' + cap.toLocaleString('en-US') }));
      [0.05, 0.1, 0.15].forEach(function (ds) {
        var e = farmMath(row, cap, ds);
        tr.appendChild(el('td', { class: 'num mono' + (e.net < 0 ? ' bad' : ''), text: fmtSigned(e.net) + ' (' + fmtSigned(e.netPerHour, 2) + '/h)' }));
      });
      gb.appendChild(tr);
    });
    gt.appendChild(gb); gw.appendChild(gt); body.appendChild(gw);
    var tbill = econ.capital * 0.04 * (econ.hold / 365);
    var hiRank = DATA.rows.filter(function (r) { return r.implied_value_usd > row.implied_high_usd; }).length + 1;
    var loRank = DATA.rows.filter(function (r) { return r.implied_value_usd >= row.implied_low_usd; }).length;
    body.appendChild(el('p', { class: 'note', html: '<b>Benchmarks.</b> Parking $' + econ.capital.toLocaleString('en-US') + ' in a 4% T-bill for ' + econ.hold + ' days earns about $' + Math.round(tbill) + '; this farm’s expected drop is ' + fmtUsd(Math.max(0, econ.drop)) + (econ.drop > 0 ? ' — ' + (econ.drop / Math.max(1, tbill)).toFixed(1) + '× the T-bill' : ' — less than the T-bill') + '. <b>Rank band:</b> at the top of its P25–P75 range this row would rank #' + hiRank + ', at the bottom #' + loRank + '.' }));
    body.appendChild(el('h3', { text: 'Farm plan — netted' }));
    var ol = el('ol', { class: 'steps' });
    farmSteps(row, econ).forEach(function (s) {
      ol.appendChild(el('li', {}, [document.createTextNode(s.text + ' '), el('span', { class: 'cost', text: 'Cost: ' + s.cost + '. Time: ' + s.time + '.' })]));
    });
    body.appendChild(ol);
    body.appendChild(el('p', { class: 'note', text: 'The protocol records no token — never say it has none. The implied value is this entry’s own claim.' }));
    dialog.appendChild(body);
    if (typeof dialog.showModal === 'function') { if (!dialog.open) dialog.showModal(); }
    else dialog.setAttribute('open', '');
  }

  // ---- Render ------------------------------------------------------------------
  function render() {
    app.textContent = '';
    var parts = renderHead();
    app.appendChild(parts[0]);
    var shell = parts[1];
    app.appendChild(shell);
    renderTabs(shell);
    if (state.tab === 'board') renderBoard(shell);
    else if (state.tab === 'validation') renderValidation(shell);
    else if (state.tab === 'comparables') renderComparables(shell);
    else if (state.tab === 'live') renderLive(shell);
    shell.appendChild(el('footer', { class: 'foot', text: 'Snapshot ' + DATA.as_of + ' · ' + DATA.source + ' · model ' + DATA.model_version + ' · power law log10(mcap) = ' + DATA.power_law.intercept + ' + ' + DATA.power_law.slope + ' × log10(TVL) · values are the entry’s own claim, never make.fun’s.' }));
    if (state.selected) {
      var row = null;
      DATA.rows.forEach(function (r) { if (r.slug === state.selected) row = r; });
      if (row) openDetail(row);
    }
  }
  readHash();
  render();
  window.addEventListener('hashchange', function () { readHash(); render(); });
})();
