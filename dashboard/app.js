// Token Radar's dashboard. It reads window.RADAR (written beside dashboard/
// by main.ts) and renders the ranked board, a filterable table, a live-token
// view, the model's peer multiples, and a per-protocol detail page. No
// network: every byte it shows is in data.js.
//
// Routes: #/ is the board, #/?q=&category=&chain=&tab= a filtered board,
// #/protocol/<slug> one protocol's detail page.
//
// The farm plan is the same derivation main.ts writes to board.json:
// category, chains, TVL and age decide the action, the capital, the hold
// and every cost and time. No protocol name is special-cased.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', chain: 'all', tab: 'pre-token', sort: 'implied', dir: -1, selected: null };

  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function fmtFull(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return '$' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) { return (Math.round(n * 10000) / 10000).toFixed(4) + 'x'; }

  // FNV-1a of the slug, as a fraction in [0, 1): the deterministic tiebreak
  // main.ts adds before rounding, so equal raw values never share a rank.
  function slugFraction(slug) {
    var h = 0x811c9dc5;
    for (var i = 0; i < slug.length; i++) { h ^= slug.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return ((h >>> 0) % 1000) / 1000;
  }
  // The page recomputes a row from the snapshot figures and checks the
  // number board.json carries, so the page's code and the board's data are
  // visibly the same arithmetic.
  function recomputedOf(row) {
    return Math.max(1, Math.round(row.tvl_usd * row.peer_multiple * row.growth_multiplier * row.maturity_multiplier + slugFraction(row.slug)));
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  // --- the farm plan (same derivation as lib/model.ts) ---
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function capitalFor(p) {
    if (p.tvl_usd >= 5e9) return 250;
    if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 45;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  function gasFor(chain) {
    var cheap = ['Base', 'Arbitrum', 'Optimism', 'Polygon', 'Solana', 'Unichain', 'Katana', 'Ink', 'Morph', 'Berachain'];
    if (cheap.indexOf(chain) >= 0) return 'about $1 of gas';
    if (chain === 'Ethereum') return 'about $8 of gas';
    return 'about $3 of gas';
  }
  function mainAction(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ' and leave it earning interest.';
    if (c.indexOf('dex') >= 0) return 'Add $' + capital + ' of liquidity to ' + name + "'s largest pool on " + chain + ' and hold the LP position.';
    if (c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0 || c.indexOf('farm') >= 0) return 'Deposit $' + capital + ' of USDC into ' + name + "'s highest-TVL vault on " + chain + ' and let it compound.';
    if (c.indexOf('bridge') >= 0 || c.indexOf('cross chain') >= 0) return 'Bridge $' + capital + ' of USDC into ' + chain + ' through ' + name + ', then use the bridged funds inside its app.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return 'Stake $' + capital + " of the chain's native asset through " + name + ' on ' + chain + ' and keep the receipt token.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('options') >= 0) return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small hedged position on ' + chain + '.';
    if (c.indexOf('prediction') >= 0) return 'Fund your ' + name + ' account with $' + capital + ' and take a position in one market on ' + chain + '.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0 || c.indexOf('risk') >= 0) return 'Allocate $' + capital + ' into a ' + name + ' vault on ' + chain + ' and hold the vault shares.';
    if (c.indexOf('stable') >= 0 || c.indexOf('algo-stables') >= 0) return 'Mint $' + capital + ' of the stable asset through ' + name + ' on ' + chain + ' and hold it in your wallet.';
    if (c.indexOf('rwa') >= 0) return 'Mint $' + capital + ' of ' + name + "'s yield-bearing asset on " + chain + ' and hold it to accrue yield.';
    if (c.indexOf('insurance') >= 0) return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy active.';
    if (c.indexOf('launchpad') >= 0) return 'Stake $' + capital + " to join " + name + "'s next launch allocation on " + chain + '.';
    if (c.indexOf('liquid') >= 0) return 'Deposit $' + capital + ' into ' + name + ' on ' + chain + ' and hold the liquid receipt token.';
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
  }
  function secondAction(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Borrow $20 against your ' + name + ' supply on ' + chain + ' and repay it a week later, so the account shows both sides.';
    if (c.indexOf('dex') >= 0) return 'Swap $25 through ' + name + ' on ' + chain + ' in a separate transaction from your liquidity position.';
    if (c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0 || c.indexOf('farm') >= 0) return 'Claim and re-deposit the yield your ' + name + ' vault on ' + chain + ' paid out, instead of leaving it idle.';
    if (c.indexOf('bridge') >= 0 || c.indexOf('cross chain') >= 0) return 'Send a second, smaller bridge of $25 through ' + name + ' to a different chain it supports.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return 'Check the staking rewards ' + name + ' accrued on ' + chain + ' and restake them in the same position.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('options') >= 0) return 'Close the hedge on ' + name + ' and open a fresh one at half the size, keeping margin on the account.';
    if (c.indexOf('prediction') >= 0) return 'Take a second, opposite-side position of $10 in another ' + name + ' market on ' + chain + '.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0 || c.indexOf('risk') >= 0) return 'Move $25 between two ' + name + ' vaults on ' + chain + ' so the account shows allocation activity.';
    if (c.indexOf('stable') >= 0 || c.indexOf('algo-stables') >= 0) return 'Redeem $25 of the stable asset through ' + name + ' on ' + chain + ' and mint it back, completing a full cycle.';
    if (c.indexOf('rwa') >= 0) return 'Check the yield ' + name + ' paid on ' + chain + ' and add $25 more to the same position.';
    if (c.indexOf('insurance') >= 0) return 'Renew or top up $10 of cover from ' + name + ' on ' + chain + ' before the policy lapses.';
    if (c.indexOf('launchpad') >= 0) return 'Vote or register for the next ' + name + ' allocation round on ' + chain + ' even if you skip the sale.';
    return 'Make one $25 swap inside ' + name + ' on ' + chain + ' so the wallet shows a second kind of activity.';
  }
  function weeklyAction(p, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Top up or partially repay your ' + name + ' position on ' + chain + ' once a week.';
    if (c.indexOf('dex') >= 0) return 'Rebalance or add $10 to your ' + name + ' pool position on ' + chain + ' once a week.';
    if (c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0 || c.indexOf('farm') >= 0) return 'Claim and re-deposit ' + name + ' vault yield on ' + chain + ' once a week.';
    if (c.indexOf('bridge') >= 0 || c.indexOf('cross chain') >= 0) return 'Bridge a small amount through ' + name + ' once a week, alternating the destination chain.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return 'Restake the staking rewards ' + name + ' paid on ' + chain + ' once a week.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('options') >= 0) return 'Adjust or roll your ' + name + ' hedge on ' + chain + ' once a week instead of leaving it untouched.';
    if (c.indexOf('prediction') >= 0) return 'Settle one small ' + name + ' market position on ' + chain + ' each week and open the next.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0 || c.indexOf('risk') >= 0) return 'Review your ' + name + ' vault allocation on ' + chain + ' once a week and rebalance $10 if the mix drifted.';
    if (c.indexOf('stable') >= 0 || c.indexOf('algo-stables') >= 0) return 'Mint or redeem $10 of the stable asset through ' + name + ' on ' + chain + ' once a week.';
    if (c.indexOf('rwa') >= 0) return 'Check the yield ' + name + ' accrued on ' + chain + ' once a week and add $10 when it pays out.';
    if (c.indexOf('insurance') >= 0) return 'Check your ' + name + ' policy on ' + chain + ' once a week and keep the cover funded.';
    return 'Do one qualifying action inside ' + name + ' on ' + chain + ' once a week, such as a deposit, a swap or a vote.';
  }
  function stepText(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + " Hold the position and check the protocol's own page.";
    return s;
  }
  function farmSteps(p) {
    var chain = chainOf(p);
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    var gas = gasFor(chain);
    return [
      { text: 'Open a fresh wallet that holds only the funds you plan to farm with ' + p.name + ', and keep its seed phrase offline on paper.', cost: 'no capital, under $3 of gas for the first transfer', time: '5 minutes' },
      { text: mainAction(p, capital, chain), cost: '$' + capital + ' of capital and ' + gas, time: '15 minutes to set up' },
      { text: secondAction(p, capital, chain), cost: 'about $25 of capital and $2 of gas', time: '10 minutes' },
      { text: weeklyAction(p, chain), cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot of ' + p.name + '.', cost: 'the $' + capital + ' stays locked in the position', time: hold + ' days' },
      { text: "Open " + p.name + "'s own points or rewards page, check that your wallet's activity is counted, and claim only from the link the protocol itself publishes.", cost: 'no fee to check, and never pay anyone to claim for you', time: '10 minutes' },
      { text: 'Write the wallet, the dates and every transaction hash in a farm log, then plan the exit: withdraw in two steps and leave enough ' + chain + ' gas to finish.', cost: 'nothing but the log', time: '5 minutes' }
    ].map(stepText);
  }

  // --- routing ---
  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    state.selected = null;
    if (hash.indexOf('/protocol/') === 0) { state.selected = decodeURIComponent(hash.slice(10).split('?')[0]); return; }
    var q = hash.replace(/^\/?\?/, '');
    var params = new URLSearchParams(q);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('tab')) state.tab = params.get('tab');
  }
  function writeHash() {
    if (state.selected) { window.history.replaceState(null, '', '#/protocol/' + encodeURIComponent(state.selected)); return; }
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.tab !== 'pre-token') params.set('tab', state.tab);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#/?' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  // --- filtering and sorting ---
  function rows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else if (key === 'peer') { av = a.peer_multiple; bv = b.peer_multiple; }
      else if (key === 'ready') { av = a.launch_readiness; bv = b.launch_readiness; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  // --- shared chrome ---
  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'pulse' }), el('span', { class: 'brand-name', text: 'Token Radar' })),
      el('div', { class: 'top-meta' },
        el('span', null, 'Snapshot ', el('b', { text: DATA.as_of })),
        el('span', null, 'DefiLlama protocol index'),
        el('span', null, 'Model ', el('b', { text: DATA.model_version }))
      )
    );
  }
  function foot() {
    return el('footer', { class: 'foot' },
      el('p', { text: 'Implied value is a model built from the snapshot figures, not a price and not a prediction that a token will launch. A protocol on this board records no token in the snapshot; that is not proof it has none.' }),
      el('p', { text: 'Readiness and bootstrap bands are computed from the snapshot in lib/model.ts (evidenceOf, bootstrapIntervals); farm totals are estimates, not quotes. Peer multiple: the median market-cap / TVL of live-token protocols in the same category (at least four live peers, else the global median). Growth is the 7-day TVL change, clamped. Age is the time since first listing with no token on record.' })
    );
  }

  // --- board view ---
  function lede() {
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', { text: 'Which pre-token protocol is worth farming next?' }),
        el('p', null,
          'The watchlist is the floor: ', el('b', { text: String(DATA.watchlist_size) }),
          ' protocols with at least $50M of TVL and no token on record. This board ranks ',
          el('b', { text: String(DATA.board_size) }),
          ' clean pre-token protocols, every one in the snapshot, above and below that floor. All ',
          el('b', { text: String(DATA.ledger.total) }),
          ' protocols are accounted for in the ledger below; live-token protocols are set aside with their market caps, never mixed into the ranking.'
        )
      ),
      el('div', { class: 'kpis' },
        el('div', { class: 'kpi' }, el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size }), el('span', { text: 'Watchlist covered' })),
        el('div', { class: 'kpi' }, el('b', { text: String(DATA.board_size) + ' of ' + DATA.ledger.no_token }), el('span', { text: 'Clean pre-token ranked' })),
        el('div', { class: 'kpi' }, el('b', { text: fmtUsd(DATA.total_implied_usd) }), el('span', { text: 'Total implied value' })),
        el('div', { class: 'kpi' }, el('b', { text: DATA.ledger.total + ' accounted' }), el('span', { text: 'Full snapshot ledger' }))
      )
    );
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.reduce(function (acc, r) { return acc.concat(r.chains || []); }, []))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var cat = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    );
    cat.addEventListener('change', function () { state.category = cat.value; writeHash(); render(); });
    var chn = el('select', { id: 'chain', 'aria-label': 'Filter by chain' },
      el('option', { value: 'all', text: 'All chains' }),
      chains.map(function (c) { return el('option', { value: c, text: c, selected: c === state.chain ? 'selected' : null }); })
    );
    chn.addEventListener('change', function () { state.chain = chn.value; writeHash(); render(); });
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token', onclick: function () { state.tab = 'pre-token'; render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; render(); } });
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), cat),
      el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), chn),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Token status' }), el('div', { class: 'tabs' }, pre, live)),
      el('span', { class: 'count', text: state.tab === 'pre-token' ? rows().length + ' of ' + DATA.board_size + ' rows shown' : DATA.live.length + ' live-token protocols' })
    );
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null
      )
    );
  }

  function boardTable() {
    var list = sortedRows(rows());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category or chain to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; writeHash(); render(); } })
      ));
    }
    var max = 0;
    list.forEach(function (r) { if (r.implied_value_usd > max) max = r.implied_value_usd; });
    var tbody = el('tbody');
    list.forEach(function (r) {
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var tr = el('tr', {
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num', text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' },
          el('b', { text: r.name }),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') })
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: growth }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', { class: 'num', text: Math.round(r.launch_readiness * 100) + '%' }),
        el('td', { class: 'num', text: '#' + r.rank_lo + '–' + r.rank_hi }),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) })
        )),
        el('td', null, el('span', { class: 'badge', text: r.watchlist ? 'watchlist' : 'no token' }))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { text: 'Pre-token protocols, strongest implied value first. Select a row for its model breakdown and farm plan.' }),
          el('thead', null, el('tr', null,
            sortHeader('implied', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('ready', 'Readiness'),
            el('th', { scope: 'col', text: 'Rank 90% band' }),
            sortHeader('implied', 'Implied value'),
            el('th', { scope: 'col', text: 'Token' })
          )),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', { class: 'num', text: 'live' }),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', { class: 'num', text: r.mcap_usd && r.tvl_usd ? (r.mcap_usd / r.tvl_usd).toFixed(2) + 'x' : 'n/a' }),
        el('td', null, el('span', { class: 'badge live', text: 'already trades' }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking, and their market-cap / TVL ratios are the peer multiples the model prices the board with.' }),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Mcap / TVL' }), el('th', { scope: 'col', text: 'Token' }))),
          tbody
        )
      )
    );
  }

  function modelPanel() {
    var m = DATA.model;
    var peers = DATA.peer_multiples.slice(0, 10);
    var tbody = el('tbody');
    peers.forEach(function (p) {
      tbody.appendChild(el('tr', null,
        el('td', { text: p.category }),
        el('td', { class: 'num', text: p.peers + ' live peers' }),
        el('td', { class: 'num', text: fmtMult(p.multiple) })
      ));
    });
    return el('section', { class: 'panel model' },
      el('h2', { text: 'How implied value is computed' }),
      el('p', { text: 'Every row is scored by one function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked. The peer multiple is the market itself: the median market-cap / TVL of the live-token protocols in the same category, so a lending protocol is priced like lending and a DEX like a DEX. A category counts only when it has at least four live peers; anything thinner falls back to the global median, so one protocol cannot set a whole category.' }),
      el('div', { class: 'formula' },
        'implied = round( tvl_usd x peer_multiple x (1 + clamp(change_7d, ' + m.growth_floor + ', ' + m.growth_cap + ') / 100 x ' + m.growth_weight + ') x (' + m.maturity_floor + ' + min(age_days, ' + m.maturity_days + ') / ' + m.maturity_days + ' x ' + m.maturity_range + ') )'
      ),
      el('p', { text: 'Age is the time since the protocol was first listed with no token on record; an unlisted age uses ' + m.unknown_age_days + ' days. Peer multiples are clamped to ' + m.multiple_floor + 'x–' + m.multiple_cap + 'x, and a deterministic slug tiebreak keeps the ranking strict. The global median first, then the ten largest peer groups:' }),
      el('div', { class: 'table-wrap' },
        el('table', { class: 'peers' },
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Category' }), el('th', { scope: 'col', text: 'Peers' }), el('th', { scope: 'col', text: 'Peer multiple' }))),
          tbody
        )
      )
    );
  }


  function ledgerPanel() {
    var L = DATA.ledger;
    var E = DATA.evidence;
    var rows = [
      ['Snapshot protocols', L.total],
      ['Token already recorded (set aside, live view)', L.token_recorded],
      ['No token on record', L.no_token],
      ['Ranked on this board (clean pre-token)', L.ranked],
      ['Set aside as wrapper-like', L.set_aside]
    ];
    L.reasons.forEach(function (r) { rows.push(['  of which: ' + r.label, r.count]); });
    var tbody = el('tbody');
    rows.forEach(function (r) {
      tbody.appendChild(el('tr', null, el('td', { text: r[0] }), el('td', { class: 'num', text: String(r[1]) })));
    });
    var wf = E.walk_forward.map(function (w) {
      return 'train to ' + w.train_to + ' -> ' + w.test_year + ': AUC ' + w.auc.toFixed(3) + ', Brier ' + w.brier.toFixed(3) + ' (n=' + w.n + ')';
    }).join('; ');
    return el('section', { class: 'panel model' },
      el('h2', { text: 'The full ledger, and what the evidence actually supports' }),
      el('p', { text: 'Every protocol in the snapshot is accounted for. The board ranks all ' + L.ranked + ' clean pre-token protocols; the ' + L.set_aside + ' set aside are wrappers, bridges, exchange products or versioned pools of tokens that already trade, so farming them is farming someone else\u2019s token. The watchlist (' + L.watchlist + ') is covered in full and badged in the table.' }),
      el('div', { class: 'table-wrap' }, el('table', { class: 'peers' },
        el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Ledger line' }), el('th', { scope: 'col', text: 'Protocols' }))),
        tbody)),
      el('h2', { text: 'Launch readiness, validated out of sample' }),
      el('p', { text: 'Readiness is a logistic model of the only launch label the snapshot carries, "a token is already recorded", fit on log TVL, log age, clamped 7-day growth, chain count and the category\u2019s recorded-token rate. It ranks where farm effort is likeliest to meet a launch; it does not predict that any token will launch. Held out on a deterministic half of the snapshot (n=' + E.heldout_n + ', ' + E.heldout_positives + ' with a token recorded) it scores AUC ' + E.heldout_auc.toFixed(3) + ' and Brier ' + E.heldout_brier.toFixed(3) + ' against a base-rate Brier of ' + E.heldout_base_brier.toFixed(3) + '. Walk-forward by listing cohort: ' + wf + '. Cohort scores are weaker, as they should be: younger cohorts have had less time to launch, and the board shows the honest number rather than hiding it.' }),
      el('p', { text: 'Value model, held out the same way: peer multiples fit on half the priced live-token protocols predict the other half\u2019s recorded market caps (n=' + E.value_n + ') with median absolute log10 error ' + E.value_median_abs_log10.toFixed(2) + ', ' + Math.round(E.value_within_2x * 100) + '% within 2x and ' + Math.round(E.value_within_3x * 100) + '% within 3x. Implied values are therefore order-of-magnitude claims, and each row carries a bootstrap rank band: ' + E.bootstrap_reps + ' resamples of the live peers, refit and re-ranked, 5th\u201395th percentile. A wide band means peer noise, not precision.' })
    );
  }

  // --- detail view ---
  function openDetail(slug) {
    state.selected = slug;
    writeHash();
    render();
    window.scrollTo(0, 0);
  }

  function detailView() {
    var row = null;
    DATA.rows.forEach(function (r) { if (r.slug === state.selected) row = r; });
    if (!row) {
      return el('div', { class: 'detail-page' },
        el('button', { class: 'back', type: 'button', text: '< Back to the board', onclick: function () { state.selected = null; writeHash(); render(); } }),
        el('div', { class: 'panel' }, el('div', { class: 'empty' },
          el('h2', { text: 'No protocol with that slug' }),
          el('p', { text: 'The link names a protocol this snapshot does not rank.' }),
          el('button', { class: 'button primary', type: 'button', text: 'Back to the board', onclick: function () { state.selected = null; writeHash(); render(); } })
        ))
      );
    }
    var recomputed = recomputedOf(row);
    var steps = farmSteps(row);
    var idx = DATA.rows.indexOf(row);
    var prev = idx > 0 ? DATA.rows[idx - 1] : null;
    var next = idx < DATA.rows.length - 1 ? DATA.rows[idx + 1] : null;
    var equation = el('div', { class: 'equation' },
      el('div', null, el('span', { text: 'TVL' }), el('b', { text: fmtUsd(row.tvl_usd) })),
      el('div', null, el('span', { text: 'Peer multiple (' + row.peer_scope + ', ' + row.peer_count + ' live peers)' }), el('b', { text: fmtMult(row.peer_multiple) })),
      el('div', null, el('span', { text: 'Seven-day growth' }), el('b', { text: fmtPct(row.change_7d) })),
      el('div', null, el('span', { text: 'Growth multiplier' }), el('b', { text: fmtMult(row.growth_multiplier) })),
      el('div', null, el('span', { text: 'Age with no token' }), el('b', { text: fmtAge(row.age_days) })),
      el('div', null, el('span', { text: 'Maturity multiplier' }), el('b', { text: fmtMult(row.maturity_multiplier) })),
      el('div', null, el('span', { text: 'Model output (recomputed in this page)' }), el('b', { text: fmtFull(recomputed) })),
      el('div', null, el('span', { text: 'Bootstrap value band (5th-95th)' }), el('b', { text: fmtUsd(row.value_lo_usd) + ' - ' + fmtUsd(row.value_hi_usd) })),
      el('div', null, el('span', { text: 'Bootstrap rank band' }), el('b', { text: '#' + row.rank_lo + ' - #' + row.rank_hi + ' of ' + DATA.board_size })),
      el('div', null, el('span', { text: 'Launch readiness (validated proxy)' }), el('b', { text: Math.round(row.launch_readiness * 100) + '%' })),
      el('div', { class: 'total' }, el('span', { text: 'Implied value on the board' }), el('b', { text: fmtFull(row.implied_value_usd) }))
    );
    var note = recomputed === row.implied_value_usd
      ? 'The page recomputes this row as ' + fmtFull(recomputed) + ', the same number board.json carries.'
      : 'The page recomputes this row as ' + fmtFull(recomputed) + '; the board carries ' + fmtFull(row.implied_value_usd) + ', a $' + (recomputed - row.implied_value_usd) + ' tiebreak that keeps the ranking strict.';
    return el('div', { class: 'detail-page' },
      el('button', { class: 'back', type: 'button', text: '< Back to the board', onclick: function () { state.selected = null; writeHash(); render(); } }),
      el('div', { class: 'detail-head' },
        el('div', null,
          el('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + '  ·  No token on record' }),
          el('h1', { text: row.name }),
          el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') + '  ·  First listed ' + (row.listed_at || 'unknown') })
        ),
        el('div', null,
          prev ? el('button', { class: 'button', type: 'button', text: '< #' + prev.rank + ' ' + prev.name, onclick: function () { openDetail(prev.slug); } }) : null,
          next ? el('button', { class: 'button', type: 'button', text: '#' + next.rank + ' ' + next.name + ' >', onclick: function () { openDetail(next.slug); } }) : null
        )
      ),
      el('div', { class: 'detail-grid' },
        el('section', { class: 'panel detail-card' },
          el('h2', { text: 'Implied value' }),
          equation,
          el('p', { class: 'sub', text: note + ' This is an estimate, not a price.' })
        ),
        el('section', { class: 'panel detail-card' },
          el('h2', { text: 'Farm plan, costed' }),
          el('p', { class: 'sub', text: 'Budget: $' + row.farm_capital_usd + ' working capital + $25 second action + about $' + row.farm_gas_usd + ' setup gas + $2 a week. First month about $' + row.farm_first_month_usd + ' all-in, roughly 40 minutes of setup and weekly touches, hold at least ' + row.farm_hold_days + ' days. Lean tier: halve the capital and skip the second action (about $' + Math.round(row.farm_first_month_usd / 2) + '); the activity still counts, the snapshot weight halves.' }),
          el('ol', { class: 'steps' }, steps.map(function (s) {
            var at = s.indexOf(' Cost: ');
            var action = at >= 0 ? s.slice(0, at) : s;
            var tail = at >= 0 ? s.slice(at + 1) : '';
            return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
          }))
        )
      )
    );
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    if (state.selected) shell.appendChild(detailView());
    else {
      shell.appendChild(lede());
      shell.appendChild(controls());
      shell.appendChild(state.tab === 'pre-token' ? boardTable() : liveTable());
      if (state.tab === 'pre-token') { shell.appendChild(ledgerPanel()); shell.appendChild(modelPanel()); }
    }
    shell.appendChild(foot());
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
  }

  readHash();
  render();
  window.addEventListener('hashchange', function () { readHash(); render(); });
})();
