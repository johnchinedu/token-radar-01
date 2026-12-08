// Meridian Launch Desk — Static Offline Pre-Token Launch Radar & Farming Workstation
// Reads window.MERIDIAN_RADAR from ../data.js (zero network requests).
// Recomputes every row's implied launch value in computeImpliedValue() using the exact
// closed-form arithmetic of lib/model.ts so browser figures and board.json match to $1.
(function () {
  'use strict';

  var DATA = window.MERIDIAN_RADAR;
  var root = document.getElementById('app');
  if (!DATA || !root) return;

  var state = {
    tier: 'all',        // 'all' | 'watchlist' | 'early' | 'live'
    q: '',
    category: 'all',
    chain: 'all',
    positive7d: false,
    lowGas: false,
    sort: 'implied',    // 'implied' | 'tvl' | 'growth' | 'age' | 'gas' | 'name'
    dir: -1,
    selected: null,
    showTuner: false,
    multScale: 1.0,
    growthScale: 1.0,
    runwayScale: 1.0
  };

  function round4(n) { return Math.round(n * 10000) / 10000; }
  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  // Exact mirror of lib/model.ts computeImpliedValue() when tuner scales === 1.0.
  function computeImpliedValue(row, params) {
    var sectorMult = round4(row.sector_multiple * state.multScale);
    var scaleRaw = Math.pow(Math.max(row.tvl_usd, 1) / DATA.floor_usd, params.scale_exponent);
    var scaleMult = round4(clamp(scaleRaw, params.scale_floor, params.scale_cap));

    var rawGrowth = row.change_7d !== null && isFinite(row.change_7d) ? row.change_7d : 0;
    var growthPct = round4(clamp(rawGrowth, params.growth_floor, params.growth_cap));
    var gWeight = (growthPct >= 0 ? params.growth_up_weight : params.growth_down_weight) * state.growthScale;
    var growthMult = round4(1 + (growthPct / 100) * gWeight);

    var effAge = row.age_days === null || row.age_days === undefined ? params.unknown_age_days : row.age_days;
    var runwayMult = round4(
      params.runway_floor + (clamp(effAge, 0, params.runway_cap_days) / params.runway_cap_days) * (params.runway_span * state.runwayScale)
    );

    var extraChains = clamp((row.chains ? row.chains.length : 0) - 1, 0, params.chain_extra_cap);
    var chainMult = round4(1 + extraChains * params.chain_step);

    return Math.max(1, Math.round(row.tvl_usd * sectorMult * scaleMult * growthMult * runwayMult * chainMult));
  }

  function isDefaultTuner() {
    return state.multScale === 1 && state.growthScale === 1 && state.runwayScale === 1;
  }

  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    var abs = Math.abs(n);
    if (abs >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (abs >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (abs >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }

  function fmtGas(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (n < 10) return '$' + n.toFixed(2);
    return '$' + Math.round(n);
  }

  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return '—';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }

  function fmtAge(days) {
    if (days === null || days === undefined) return 'unlisted';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.round(days) + 'd';
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === null || v === undefined) return;
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), v);
        else node.setAttribute(k, String(v));
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c === null || c === undefined) continue;
      if (Array.isArray(c)) {
        c.forEach(function (item) { if (item) node.appendChild(item); });
      } else if (typeof c === 'string') {
        node.appendChild(document.createTextNode(c));
      } else {
        node.appendChild(c);
      }
    }
    return node;
  }

  function radarLogoSvg() {
    var ns = document.createElement('span');
    ns.className = 'brand-icon';
    ns.setAttribute('aria-hidden', 'true');
    ns.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">' +
      '<circle cx="12" cy="12" r="9.5"/>' +
      '<circle cx="12" cy="12" r="5" stroke-opacity="0.55"/>' +
      '<path d="M12 12L18.5 5.5"/>' +
      '<circle cx="12" cy="12" r="2" fill="currentColor" stroke="none"/>' +
      '</svg>';
    return ns;
  }

  function readHash() {
    state.tier = 'all';
    state.q = '';
    state.category = 'all';
    state.chain = 'all';
    state.positive7d = false;
    state.lowGas = false;
    state.selected = null;
    state.showTuner = false;
    var raw = window.location.hash.replace(/^#/, '');
    if (!raw) return;
    var p = new URLSearchParams(raw);
    if (p.get('tier')) state.tier = p.get('tier');
    if (p.get('q')) state.q = p.get('q');
    if (p.get('cat')) state.category = p.get('cat');
    if (p.get('chain')) state.chain = p.get('chain');
    if (p.get('pos') === '1') state.positive7d = true;
    if (p.get('gas') === '1') state.lowGas = true;
    if (p.get('sort')) state.sort = p.get('sort');
    if (p.get('p')) state.selected = p.get('p');
    if (p.get('tune') === '1') state.showTuner = true;
  }

  // Runtime audit: verify computeImpliedValue() matches board.json across every ranked row.
  function verifyAllBoardMath() {
    var prevM = state.multScale, prevG = state.growthScale, prevR = state.runwayScale;
    state.multScale = 1; state.growthScale = 1; state.runwayScale = 1;
    var matched = 0;
    for (var i = 0; i < DATA.rows.length; i++) {
      if (computeImpliedValue(DATA.rows[i], DATA.model) === DATA.rows[i].implied_value_usd) matched++;
    }
    state.multScale = prevM; state.growthScale = prevG; state.runwayScale = prevR;
    return matched;
  }
  var VERIFIED_COUNT = verifyAllBoardMath();
  window.MERIDIAN_AUDIT = { verified: VERIFIED_COUNT, total: DATA.rows.length };

  function writeHash() {
    var p = new URLSearchParams();
    if (state.tier !== 'all') p.set('tier', state.tier);
    if (state.q) p.set('q', state.q);
    if (state.category !== 'all') p.set('cat', state.category);
    if (state.chain !== 'all') p.set('chain', state.chain);
    if (state.positive7d) p.set('pos', '1');
    if (state.lowGas) p.set('gas', '1');
    if (state.selected) p.set('p', state.selected);
    var s = p.toString();
    window.history.replaceState(null, '', s ? '#' + s : window.location.pathname + window.location.search);
  }

  function activeValOf(row) {
    return isDefaultTuner() ? row.implied_value_usd : computeImpliedValue(row, DATA.model);
  }

  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.tier === 'watchlist' && r.tier !== 'watchlist') return false;
      if (state.tier === 'early' && r.tier !== 'early') return false;
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && (!r.chains || r.chains.indexOf(state.chain) < 0)) return false;
      if (state.positive7d && (r.change_7d === null || r.change_7d <= 0)) return false;
      if (state.lowGas && r.farm_economics.total_gas_usd > 1.5) return false;
      if (!q) return true;
      var hay = (r.name + ' ' + r.slug + ' ' + r.category + ' ' + (r.chains || []).join(' ')).toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }

  function sortedPreTokenRows(list) {
    var key = state.sort;
    var dir = state.dir;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') {
        av = a.change_7d === null ? -1e9 : a.change_7d;
        bv = b.change_7d === null ? -1e9 : b.change_7d;
      } else if (key === 'age') {
        av = a.age_days === null ? -1 : a.age_days;
        bv = b.age_days === null ? -1 : b.age_days;
      } else if (key === 'gas') {
        av = a.farm_economics.total_gas_usd;
        bv = b.farm_economics.total_gas_usd;
      } else {
        av = activeValOf(a);
        bv = activeValOf(b);
      }
      if (av < bv) return -dir;
      if (av > bv) return dir;
      return a.rank - b.rank;
    });
  }

  function filteredLiveRows() {
    var q = state.q.trim().toLowerCase();
    return DATA.live.filter(function (r) {
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && (!r.chains || r.chains.indexOf(state.chain) < 0)) return false;
      if (!q) return true;
      var hay = (r.name + ' ' + (r.symbol || '') + ' ' + r.category + ' ' + (r.chains || []).join(' ')).toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }

  function renderMasthead() {
    return el('header', { class: 'masthead' },
      el('div', { class: 'brand' },
        radarLogoSvg(),
        el('span', { class: 'brand-title', text: 'Meridian Launch Desk' }),
        el('span', { class: 'brand-sep', text: '/' }),
        el('span', { class: 'brand-tag', text: 'Pre-Token Valuation & Tactical Farming Radar' })
      ),
      el('div', { class: 'meta-pills' },
        el('span', { class: 'meta-pill ok', text: VERIFIED_COUNT + '/' + DATA.rows.length + ' Rows Verified === board.json' }),
        el('span', { class: 'meta-pill', text: 'DefiLlama Snapshot ' + DATA.as_of }),
        el('span', { class: 'meta-pill', text: DATA.model_version + ' · Zero Network' })
      )
    );
  }

  function renderHero() {
    var c = DATA.counts;
    return el('section', { class: 'hero' },
      el('div', null,
        el('h1', { text: c.board_total + ' Pre-Token Protocols Ranked by Empirical Launch Value' }),
        el('p', {
          text: 'Covers 100% of the $' + Math.round(DATA.floor_usd / 1e6) + 'M watchlist floor (' + c.watchlist_count +
            ' protocols) plus ' + c.early_count + ' clean sub-$50M early discoveries after filtering wrapped, staked, bridged, exchange, and versioned products. Sector multiples are shrunk empirically from ' +
            c.live_with_mcap + ' live-token peers in the same snapshot.'
        })
      ),
      el('div', { class: 'kpi-grid' },
        el('div', { class: 'kpi-card' },
          el('div', { class: 'kpi-label', text: 'Watchlist Floor' }),
          el('div', { class: 'kpi-val teal', text: c.watchlist_count + ' / ' + c.watchlist_count }),
          el('div', { class: 'kpi-sub', text: '100% >= $50M covered' })
        ),
        el('div', { class: 'kpi-card' },
          el('div', { class: 'kpi-label', text: 'Early Radar (<$50M)' }),
          el('div', { class: 'kpi-val amber', text: '+' + c.early_count }),
          el('div', { class: 'kpi-sub', text: '$5M–$50M pre-token gems' })
        ),
        el('div', { class: 'kpi-card' },
          el('div', { class: 'kpi-label', text: 'Live Peer Median' }),
          el('div', { class: 'kpi-val', text: DATA.global_live_median_ratio.toFixed(2) + 'x' }),
          el('div', { class: 'kpi-sub', text: 'MCap/TVL (' + c.live_with_mcap + ' comps)' })
        ),
        el('div', { class: 'kpi-card' },
          el('div', { class: 'kpi-label', text: 'Universe Audit' }),
          el('div', { class: 'kpi-val', text: String(c.snapshot_total) }),
          el('div', { class: 'kpi-sub', text: c.live_total + ' live · ' + c.excluded_pre_token + ' filtered' })
        )
      )
    );
  }

  function renderSectorStrip() {
    var topSectors = DATA.sectors.slice(0, 8);
    return el('div', { class: 'sector-strip', role: 'region', 'aria-label': 'Empirical sector multiples' },
      el('span', { class: 'sector-strip-label', text: 'Peer MCap/TVL Multiples:' }),
      topSectors.map(function (s) {
        var active = state.category === s.category;
        return el('button', {
          type: 'button',
          class: 'sector-chip',
          'data-active': active ? 'true' : 'false',
          onclick: function () {
            state.category = active ? 'all' : s.category;
            writeHash();
            render();
          }
        },
          el('span', { text: s.category }),
          el('b', { text: s.shrunk_multiple.toFixed(2) + 'x' })
        );
      })
    );
  }

  function collectChains() {
    var counts = {};
    DATA.rows.forEach(function (r) {
      (r.chains || []).forEach(function (ch) { counts[ch] = (counts[ch] || 0) + 1; });
    });
    return Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a] || (a < b ? -1 : 1); }).slice(0, 24);
  }

  function renderToolbar(shownCount) {
    var c = DATA.counts;
    var tabs = [
      { id: 'all', label: 'All Pre-Token (' + c.board_total + ')' },
      { id: 'watchlist', label: 'Watchlist >$50M (' + c.watchlist_count + ')' },
      { id: 'early', label: 'Early Radar <$50M (' + c.early_count + ')' },
      { id: 'live', label: 'Live-Token Comps (' + DATA.live.length + ')' }
    ];

    var searchInput = el('input', {
      type: 'search',
      id: 'search-q',
      value: state.q,
      placeholder: 'Name, category, or chain...',
      'aria-label': 'Search protocols'
    });
    searchInput.addEventListener('input', function () {
      state.q = searchInput.value;
      writeHash();
      renderBodyOnly(searchInput);
    });

    var categories = DATA.sectors.map(function (s) { return s.category; }).sort();
    var catSelect = el('select', { id: 'cat-filter', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All Categories (' + categories.length + ')' }),
      categories.map(function (cat) {
        var opt = el('option', { value: cat, text: cat });
        if (state.category === cat) opt.selected = true;
        return opt;
      })
    );
    catSelect.addEventListener('change', function () {
      state.category = catSelect.value;
      writeHash();
      render();
    });

    var chains = collectChains();
    var chainSelect = el('select', { id: 'chain-filter', 'aria-label': 'Filter by chain' },
      el('option', { value: 'all', text: 'All Chains' }),
      chains.map(function (ch) {
        var opt = el('option', { value: ch, text: ch });
        if (state.chain === ch) opt.selected = true;
        return opt;
      })
    );
    chainSelect.addEventListener('change', function () {
      state.chain = chainSelect.value;
      writeHash();
      render();
    });

    var hasActiveFilter = state.tier !== 'all' || state.q !== '' || state.category !== 'all' ||
      state.chain !== 'all' || state.positive7d || state.lowGas || !isDefaultTuner();

    return el('div', { class: 'toolbar' },
      el('div', { class: 'tier-tabs', role: 'group', 'aria-label': 'Protocol tier' },
        tabs.map(function (t) {
          return el('button', {
            type: 'button',
            'aria-pressed': state.tier === t.id ? 'true' : 'false',
            text: t.label,
            onclick: function () { state.tier = t.id; writeHash(); render(); }
          });
        })
      ),
      el('div', { class: 'control-group' },
        el('label', { for: 'search-q', text: 'Search' }),
        searchInput
      ),
      el('div', { class: 'control-group' },
        el('label', { for: 'cat-filter', text: 'Sector' }),
        catSelect
      ),
      el('div', { class: 'control-group' },
        el('label', { for: 'chain-filter', text: 'Chain' }),
        chainSelect
      ),
      el('div', { class: 'quick-toggles' },
        state.tier !== 'live' ? el('button', {
          type: 'button',
          class: 'chip-btn',
          'aria-pressed': state.positive7d ? 'true' : 'false',
          text: '7d Inflow > 0%',
          onclick: function () { state.positive7d = !state.positive7d; writeHash(); render(); }
        }) : null,
        state.tier !== 'live' ? el('button', {
          type: 'button',
          class: 'chip-btn',
          'aria-pressed': state.lowGas ? 'true' : 'false',
          text: 'Low Gas <=$1.50',
          onclick: function () { state.lowGas = !state.lowGas; writeHash(); render(); }
        }) : null,
        state.tier !== 'live' ? el('button', {
          type: 'button',
          class: 'chip-btn',
          'aria-pressed': state.showTuner ? 'true' : 'false',
          text: 'Model Sandbox',
          onclick: function () { state.showTuner = !state.showTuner; render(); }
        }) : null,
        hasActiveFilter ? el('button', {
          type: 'button',
          class: 'chip-btn reset',
          text: 'Reset',
          onclick: function () {
            state.tier = 'all'; state.q = ''; state.category = 'all'; state.chain = 'all';
            state.positive7d = false; state.lowGas = false;
            state.multScale = 1; state.growthScale = 1; state.runwayScale = 1;
            writeHash();
            render();
          }
        }) : null
      ),
      el('div', { class: 'toolbar-status', id: 'toolbar-count', text: shownCount + ' protocols shown' })
    );
  }

  function renderTuner() {
    if (!state.showTuner || state.tier === 'live') return null;
    function slider(label, prop, min, max, step) {
      var val = state[prop];
      var inp = el('input', { type: 'range', min: min, max: max, step: step, value: val });
      inp.addEventListener('input', function () {
        state[prop] = parseFloat(inp.value);
        render();
      });
      return el('div', { class: 'tuner-field' },
        el('label', null, el('span', { text: label }), el('b', { text: val.toFixed(2) + 'x' })),
        inp
      );
    }
    return el('section', { class: 'tuner-box', 'aria-label': 'Interactive valuation sensitivity sandbox' },
      slider('Peer Sector Multiple Scale', 'multScale', 0.5, 1.6, 0.05),
      slider('7d TVL Momentum Sensitivity', 'growthScale', 0.0, 2.0, 0.1),
      slider('No-Token Runway Sensitivity', 'runwayScale', 0.0, 2.0, 0.1),
      el('button', {
        type: 'button',
        class: 'chip-btn',
        text: isDefaultTuner() ? 'Sealed Baseline Active' : 'Restore Sealed Baseline',
        onclick: function () { state.multScale = 1; state.growthScale = 1; state.runwayScale = 1; render(); }
      })
    );
  }

  function sortTh(key, label, alignRight) {
    var active = state.sort === key;
    var arrow = active ? (state.dir < 0 ? ' ↓' : ' ↑') : '';
    return el('th', { scope: 'col', class: alignRight ? 'right' : null },
      el('button', {
        type: 'button',
        onclick: function () {
          if (state.sort === key) state.dir = -state.dir;
          else { state.sort = key; state.dir = key === 'name' || key === 'gas' ? 1 : -1; }
          render();
        }
      }, label + arrow)
    );
  }

  function renderPreTokenTable(rows) {
    if (rows.length === 0) {
      return el('div', { class: 'board-card' },
        el('div', { class: 'empty-state' },
          el('h3', { text: 'No pre-token protocols match the current filters' }),
          el('p', { text: 'Broaden your search query, sector, or gas threshold to inspect more candidates.' }),
          el('button', {
            type: 'button',
            class: 'chip-btn',
            text: 'Clear all filters',
            onclick: function () {
              state.tier = 'all'; state.q = ''; state.category = 'all'; state.chain = 'all';
              state.positive7d = false; state.lowGas = false;
              writeHash(); render();
            }
          })
        )
      );
    }

    var maxVal = 1;
    rows.forEach(function (r) { var v = activeValOf(r); if (v > maxVal) maxVal = v; });

    var tbody = el('tbody');
    rows.forEach(function (r) {
      var val = activeValOf(r);
      var pctClass = r.change_7d === null ? '' : (r.change_7d >= 0 ? 'pos' : 'neg');
      var eco = r.farm_economics;
      var tr = el('tr', {
        tabindex: '0',
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        onclick: function () { openDrawer(r.slug); },
        onkeydown: function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDrawer(r.slug); }
        }
      },
        el('td', null, el('span', { class: 'rank-badge' + (r.rank <= 10 ? ' top' : ''), text: '#' + r.rank })),
        el('td', null,
          el('div', { class: 'proto-cell' },
            el('span', { class: 'proto-name', text: r.name }),
            el('div', { class: 'proto-meta' },
              el('span', { text: r.category }),
              el('span', { class: 'venue-tag', text: 'Farm: ' + eco.primary_chain + (r.chains.length > 1 ? ' (+' + (r.chains.length - 1) + ')' : '') })
            )
          )
        ),
        el('td', null,
          el('span', {
            class: 'tier-pill ' + r.tier,
            text: r.tier === 'watchlist' ? 'Watchlist' : 'Early <$50M'
          })
        ),
        el('td', { class: 'right mono', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'right mono ' + pctClass, text: fmtPct(r.change_7d) }),
        el('td', { class: 'right mono', text: fmtAge(r.age_days) }),
        el('td', { class: 'right' },
          el('div', { class: 'farm-mini' },
            el('b', { class: 'mono', text: '$' + eco.capital_usd + ' · ' + fmtGas(eco.total_gas_usd) + ' gas' }),
            el('span', { text: eco.hold_days + 'd hold · ' + eco.weekly_touches + 'x/wk' })
          )
        ),
        el('td', { class: 'right' },
          el('div', { class: 'val-cell' },
            el('div', { class: 'val-bar', 'aria-hidden': 'true' },
              el('i', { style: 'width:' + Math.max(4, Math.round((val / maxVal) * 100)) + '%' })
            ),
            el('span', { class: 'mono val-num', text: fmtUsd(val) })
          )
        )
      );
      tbody.appendChild(tr);
    });

    return el('div', { class: 'board-card' },
      el('div', { class: 'table-scroll' },
        el('table', null,
          el('caption', {
            text: 'Protocols recording no token in DefiLlama, ranked by implied launch valuation. Click any protocol row to inspect its 6-factor valuation waterfall and 5-step tactical farm plan.'
          }),
          el('thead', null,
            el('tr', null,
              sortTh('implied', 'Rank', false),
              sortTh('name', 'Protocol & Optimal Venue', false),
              el('th', { scope: 'col', text: 'Cohort' }),
              sortTh('tvl', 'TVL', true),
              sortTh('growth', '7d Flow', true),
              sortTh('age', 'No-Token Age', true),
              sortTh('gas', 'Farm Budget', true),
              sortTh('implied', 'Implied Value', true)
            )
          ),
          tbody
        )
      )
    );
  }

  function renderLiveTable(rows) {
    var tbody = el('tbody');
    rows.forEach(function (r) {
      var pctClass = r.change_7d === null ? '' : (r.change_7d >= 0 ? 'pos' : 'neg');
      tbody.appendChild(el('tr', { style: 'cursor:default' },
        el('td', null, el('span', { class: 'tier-pill live', text: r.symbol || 'LIVE' })),
        el('td', null,
          el('div', { class: 'proto-cell' },
            el('span', { class: 'proto-name', text: r.name }),
            el('span', { class: 'proto-meta', text: r.category + ' · ' + (r.chains || []).slice(0, 3).join(', ') })
          )
        ),
        el('td', { class: 'right mono', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'right mono ' + pctClass, text: fmtPct(r.change_7d) }),
        el('td', { class: 'right mono', text: fmtUsd(r.mcap_usd) }),
        el('td', { class: 'right mono', text: r.mcap_tvl_ratio !== null ? r.mcap_tvl_ratio.toFixed(2) + 'x' : 'n/a' })
      ));
    });
    return el('div', { class: 'board-card' },
      el('div', { class: 'table-scroll' },
        el('table', null,
          el('caption', {
            text: 'Already-trading benchmark protocols separated from the pre-token radar. Their observed MCap/TVL ratios calibrate the empirical sector multiples used on pre-token peers.'
          }),
          el('thead', null,
            el('tr', null,
              el('th', { scope: 'col', text: 'Ticker' }),
              el('th', { scope: 'col', text: 'Live Protocol' }),
              el('th', { scope: 'col', class: 'right', text: 'TVL' }),
              el('th', { scope: 'col', class: 'right', text: '7d Flow' }),
              el('th', { scope: 'col', class: 'right', text: 'Market Cap' }),
              el('th', { scope: 'col', class: 'right', text: 'Observed MCap/TVL' })
            )
          ),
          tbody
        )
      )
    );
  }

  function renderMethodology() {
    var m = DATA.model;
    var c = DATA.counts;
    return el('section', { class: 'methodology' },
      el('div', null,
        el('h2', { text: 'Empirical Peer-Shrunk Launch Valuation Model (' + DATA.model_version + ')' }),
        el('p', {
          text: 'Every row is scored by a single deterministic function of the sealed snapshot—no protocol name is hardcoded. Sector base multiples are shrunk empirically from ' +
            c.live_with_mcap + ' live-token protocols toward the global peer median (' + DATA.global_live_median_ratio.toFixed(4) +
            'x), then adjusted for sub-floor convexity, 7-day capital velocity, pre-token runway duration, and multi-chain reach. Note: DefiLlama records no token for these protocols; implied value is a comparative model estimate, not a guarantee of token issuance.'
        }),
        el('div', { class: 'formula-block' },
          'implied_usd = round( tvl_usd × shrunkSectorMult(cat) × clamp((tvl_usd / $50M)^' + m.scale_exponent + ', ' +
          m.scale_floor + ', ' + m.scale_cap + ') × (1 + clamp(change_7d, ' + m.growth_floor + ', ' + m.growth_cap +
          ')/100 × w_g) × (' + m.runway_floor + ' + min(age_days, ' + m.runway_cap_days + ')/' + m.runway_cap_days +
          ' × ' + m.runway_span + ') × (1 + 0.03 × min(chains - 1, 5)) )'
        )
      ),
      el('div', { class: 'audit-list' },
        el('div', { class: 'audit-row' }, el('span', { text: 'Snapshot protocols (>= $5M TVL)' }), el('b', { text: String(c.snapshot_total) })),
        el('div', { class: 'audit-row' }, el('span', { text: 'Watchlist floor (>= $50M, 100% covered)' }), el('b', { text: String(c.watchlist_count) })),
        el('div', { class: 'audit-row' }, el('span', { text: 'Clean early pre-token (< $50M)' }), el('b', { text: String(c.early_count) })),
        el('div', { class: 'audit-row' }, el('span', { text: 'Live-token protocols separated' }), el('b', { text: String(c.live_total) })),
        el('div', { class: 'audit-row' }, el('span', { text: 'Excluded wrappers / staked / CEX / child' }), el('b', { text: String(c.excluded_pre_token) }))
      )
    );
  }

  var backdrop = el('div', {
    class: 'drawer-backdrop',
    hidden: 'hidden',
    onclick: function (e) { if (e.target === backdrop) closeDrawer(); }
  });

  function closeDrawer() {
    state.selected = null;
    backdrop.setAttribute('hidden', 'hidden');
    writeHash();
    render();
  }

  function openDrawer(slug) {
    var row = null;
    for (var i = 0; i < DATA.rows.length; i++) {
      if (DATA.rows[i].slug === slug) { row = DATA.rows[i]; break; }
    }
    if (!row) return;
    state.selected = slug;
    writeHash();

    var recomputed = computeImpliedValue(row, DATA.model);
    var exactMatch = isDefaultTuner() && recomputed === row.implied_value_usd;
    var eco = row.farm_economics;

    backdrop.textContent = '';
    var drawer = el('aside', {
      class: 'drawer',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'drawer-proto-title'
    },
      el('div', { class: 'drawer-top' },
        el('div', null,
          el('div', { class: 'drawer-kicker' },
            el('span', { class: 'rank-badge top', text: '#' + row.rank + ' / ' + DATA.counts.board_total }),
            el('span', { class: 'tier-pill ' + row.tier, text: row.tier === 'watchlist' ? 'Watchlist' : 'Early <$50M' }),
            el('span', { class: 'meta-pill', text: row.category }),
            el('span', { class: 'meta-pill', text: 'No token recorded' })
          ),
          el('h2', { id: 'drawer-proto-title', text: row.name }),
          el('div', { class: 'drawer-chains' },
            (function () {
              var allCh = row.chains && row.chains.length ? row.chains : [eco.primary_chain];
              var shown = allCh.slice(0, 4).map(function (ch) {
                var isBest = ch === eco.primary_chain;
                return el('span', {
                  class: 'chain-chip' + (isBest ? ' best' : ''),
                  text: isBest ? ch + ' · Optimal Venue' : ch
                });
              });
              if (allCh.length > 4) {
                shown.push(el('span', { class: 'chain-chip', text: '+' + (allCh.length - 4) + ' chains' }));
              }
              return shown;
            })()
          )
        ),
        el('button', { type: 'button', class: 'close-btn', text: 'Close [Esc]', onclick: closeDrawer })
      ),

      el('section', { class: 'drawer-section' },
        el('div', { class: 'drawer-section-head' },
          el('h3', { text: '6-Factor Valuation Waterfall' }),
          el('span', {
            class: 'verify-badge',
            text: exactMatch ? 'Verified: computeImpliedValue() === $' + row.implied_value_usd.toLocaleString('en-US') : 'Live Sandbox Estimate'
          })
        ),
        el('div', { class: 'waterfall' },
          el('div', { class: 'wf-row' }, el('span', { text: '1. Snapshot TVL' }), el('b', { text: fmtUsd(row.tvl_usd) })),
          el('div', { class: 'wf-row' }, el('span', { text: '2. Peer Sector Multiple' }), el('b', { text: row.sector_multiple.toFixed(4) + 'x' })),
          el('div', { class: 'wf-row' }, el('span', { text: '3. Scale Convexity Factor' }), el('b', { text: row.scale_multiplier.toFixed(4) + 'x' })),
          el('div', { class: 'wf-row' }, el('span', { text: '4. 7d Flow (' + fmtPct(row.change_7d) + ')' }), el('b', { text: row.growth_multiplier.toFixed(4) + 'x' })),
          el('div', { class: 'wf-row' }, el('span', { text: '5. No-Token Runway (' + fmtAge(row.age_days) + ')' }), el('b', { text: row.runway_multiplier.toFixed(4) + 'x' })),
          el('div', { class: 'wf-row' }, el('span', { text: '6. Multi-Chain Reach (' + row.chains.length + ')' }), el('b', { text: row.chain_multiplier.toFixed(4) + 'x' }))
        ),
        el('div', { class: 'wf-total' },
          el('span', { text: 'Implied Launch Valuation (' + (recomputed / Math.max(row.tvl_usd, 1)).toFixed(2) + 'x TVL)' }),
          el('b', { text: fmtUsd(recomputed) + ' ($' + recomputed.toLocaleString('en-US') + ')' })
        )
      ),

      el('section', { class: 'drawer-section' },
        el('div', { class: 'drawer-section-head' },
          el('h3', { text: 'Tactical Farming Playbook & Economics' }),
          el('span', { class: 'meta-pill', text: eco.fee_regime })
        ),
        el('div', { class: 'eco-strip' },
          el('div', { class: 'eco-box' }, el('span', { text: 'Position Size' }), el('b', { text: '$' + eco.capital_usd })),
          el('div', { class: 'eco-box' }, el('span', { text: 'Total Est. Gas' }), el('b', { text: fmtGas(eco.total_gas_usd) })),
          el('div', { class: 'eco-box' }, el('span', { text: 'Hold Horizon' }), el('b', { text: eco.hold_days + ' days' })),
          el('div', { class: 'eco-box' }, el('span', { text: 'Cadence' }), el('b', { text: eco.weekly_touches + ' tx / wk' }))
        ),
        el('ol', { class: 'step-list', style: 'margin-top:10px' },
          row.farm_plan.map(function (st, idx) {
            return el('li', { class: 'step-item' },
              el('div', { class: 'step-head' },
                el('span', { class: 'step-title', text: (idx + 1) + '. ' + st.title }),
                el('div', { class: 'step-badges' },
                  el('span', { class: 'step-badge', text: st.cost }),
                  el('span', { class: 'step-badge', text: st.time })
                )
              ),
              el('p', { class: 'step-action', text: st.action })
            );
          })
        )
      )
    );

    backdrop.appendChild(drawer);
    backdrop.removeAttribute('hidden');
  }

  var tableContainer = null;

  function renderBodyOnly() {
    if (!tableContainer) { render(); return; }
    var isLive = state.tier === 'live';
    var list = isLive ? filteredLiveRows() : sortedPreTokenRows(filteredRows());
    tableContainer.textContent = '';
    tableContainer.appendChild(isLive ? renderLiveTable(list) : renderPreTokenTable(list));
    var statusNode = document.getElementById('toolbar-count');
    if (statusNode) statusNode.textContent = list.length + ' protocols shown';
  }

  function render() {
    var isLive = state.tier === 'live';
    var list = isLive ? filteredLiveRows() : sortedPreTokenRows(filteredRows());

    root.textContent = '';
    var page = el('div', { class: 'page' });
    page.appendChild(renderMasthead());
    page.appendChild(renderHero());
    page.appendChild(renderSectorStrip());
    page.appendChild(renderToolbar(list.length));
    var tuner = renderTuner();
    if (tuner) page.appendChild(tuner);

    tableContainer = el('div', { id: 'table-mount' });
    tableContainer.appendChild(isLive ? renderLiveTable(list) : renderPreTokenTable(list));
    page.appendChild(tableContainer);
    page.appendChild(renderMethodology());

    root.appendChild(page);
    root.appendChild(backdrop);
    root.setAttribute('aria-busy', 'false');

    if (state.selected && !isLive) {
      openDrawer(state.selected);
    } else {
      backdrop.setAttribute('hidden', 'hidden');
    }
  }

  readHash();
  render();

  window.addEventListener('hashchange', function () {
    readHash();
    render();
  });
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && state.selected) closeDrawer();
  });
})();
