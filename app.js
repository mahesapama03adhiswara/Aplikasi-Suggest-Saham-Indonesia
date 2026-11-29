/* app.js — Logika aplikasi IHSG Signal (PWA) */
(function () {
  'use strict';

  /* ================= Util ================= */
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = n => Math.round(n).toLocaleString('id-ID');
  const fmtN = (n, d) => Number(n).toLocaleString('id-ID', { minimumFractionDigits: d == null ? 2 : d, maximumFractionDigits: d == null ? 2 : d });
  const fmtRp = n => (n < 0 ? '-' : '') + 'Rp ' + fmt(Math.abs(n));
  const fmtShort = n => { const a = Math.abs(n), s = n < 0 ? '-' : ''; return a >= 1e9 ? s + 'Rp ' + fmtN(a / 1e9, 2) + ' M' : a >= 1e6 ? s + 'Rp ' + fmtN(a / 1e6, 1) + ' jt' : fmtRp(n); };
  const pct = (n, d) => (n > 0 ? '+' : '') + fmtN(n, d == null ? 2 : d) + '%';
  const sg = n => (n > 0 ? '+' : '') + n;
  const dstr = t => new Date(t).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
  const LABEL = { technical: 'Teknikal', volume: 'Volume', fundamental: 'Fundamental', valuation: 'Valuasi' };
  const KEYS = ['technical', 'volume', 'fundamental', 'valuation'];
  const ADV = { CUT_LOSS: 'Cut loss', SELL: 'Amankan profit', REDUCE: 'Kurangi', ADD: 'Boleh tambah', HOLD: 'Tahan' };

  function toast(msg, kind) {
    const el = document.createElement('div');
    el.className = 'toast ' + (kind || '');
    el.textContent = msg;
    $('#toast').appendChild(el);
    setTimeout(() => el.remove(), kind === 'err' ? 5500 : 2800);
  }
  function openModal(html) {
    const m = $('#modal');
    m.innerHTML = '<div class="modal-box">' + html + '</div>';
    m.classList.remove('hidden');
    m.onclick = e => { if (e.target === m) closeModal(); };
    document.body.style.overflow = 'hidden';
  }
  function closeModal() { const m = $('#modal'); m.classList.add('hidden'); m.innerHTML = ''; document.body.style.overflow = ''; }
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#modal').classList.contains('hidden')) closeModal(); });
  const loader = msg => `<div class="empty"><span class="spin"></span>${esc(msg)}</div>`;

  /* ================= State ================= */
  function defaults() {
    return { weights: Object.assign({}, Engine.DEFAULT_WEIGHTS), modal: 100000000, riskPct: 1, maxAllocPct: 25, cutLossPct: 8, useSeed: !API.isRemote(), useNews: true };
  }
  function mergeSettings(s) {
    const d = defaults(); s = s || {};
    const out = Object.assign(d, s);
    out.weights = Object.assign({}, Engine.DEFAULT_WEIGHTS, s.weights || {});
    return out;
  }
  const S = {
    user: null, view: 'signals', ticker: null, settings: defaults(), fund: {}, portfolio: [], watch: [],
    prices: {}, errors: {}, an: {}, filter: 'ALL', sort: 'score', q: '', news: {}, newsErr: {}, newsBusy: {},
    range: 120, show: { sma20: true, sma50: true, sma200: true, bb: false, rsi: true, macd: true, levels: true },
    demoFallback: false, chart: null, installEvt: null
  };
  const nameOf = t => (Demo.BY[t] && Demo.BY[t].name) || '';
  const allTickers = () => Array.from(new Set(Demo.LIST.map(x => x.code).concat(S.watch, S.portfolio.map(p => p.ticker))));
  function fundFor(t) {
    if (S.fund[t]) return S.fund[t];
    if (S.settings.useSeed && Demo.SEED_FUND[t]) return Demo.SEED_FUND[t];
    return null;
  }
  const fundSrc = t => S.fund[t] ? 'user' : (S.settings.useSeed && Demo.SEED_FUND[t] ? 'seed' : 'none');
  function recompute(t) {
    const p = S.prices[t];
    if (!p) { delete S.an[t]; return; }
    const a = Engine.analyze(p.candles, fundFor(t), S.settings, S.news[t]);
    if (a.error) { S.errors[t] = a.error; delete S.an[t]; return; }
    a.source = p.source; a.fundSource = fundSrc(t);
    S.an[t] = a;
  }
  const recomputeAll = () => Object.keys(S.prices).forEach(recompute);

  /* ---- Berita ---- */
  async function fetchNews(list, force) {
    if (!API.isRemote()) return;
    const todo = list.filter(t => force || !S.news[t]);
    for (let i = 0; i < todo.length; i += 5) {
      const part = todo.slice(i, i + 5), names = {};
      part.forEach(t => { if (nameOf(t)) names[t] = nameOf(t); S.newsBusy[t] = true; });
      try {
        const r = await API.get().news(part, names);
        part.forEach(t => {
          if (r[t] && r[t].items) { S.news[t] = r[t].items; delete S.newsErr[t]; } else S.newsErr[t] = (r[t] && r[t].error) || 'Gagal memuat berita';
        });
      } catch (e) {
        if (/login|Sesi/i.test(e.message)) { toast(e.message, 'err'); return logout(); }
        part.forEach(t => { S.newsErr[t] = e.message; });
      }
      part.forEach(t => { delete S.newsBusy[t]; recompute(t); });
    }
  }
  async function loadNewsFor(t, force) {
    await fetchNews([t], force);
    if (S.view === 'detail' && S.ticker === t) { const y = window.scrollY; render(); window.scrollTo(0, y); }
    const fm = $('#f-news'); if (fm && fm.dataset.t === t) renderFundNews(t);
  }
  const ago = ms => { if (!ms) return ''; const d = Math.floor((Date.now() - ms) / 864e5); return d <= 0 ? 'hari ini' : d === 1 ? 'kemarin' : d + ' hari lalu'; };
  function newsBox(t, compact) {
    const items = S.news[t], A = S.an[t], n = A && A.news;
    if (!API.isRemote()) return '<p class="sm mu">Berita terbaru hanya tersedia setelah aplikasi terhubung ke Google Sheets (server yang mengambil berita dari Google News). Lihat README.</p>';
    if (S.newsBusy[t]) return loader('Memuat berita…');
    if (S.newsErr[t] && !items) return `<p class="sm mu">${esc(S.newsErr[t])} <button class="linkbtn" data-act="news-reload" data-t="${t}">Coba lagi</button></p>`;
    if (!items) return `<p class="sm mu">Berita belum dimuat. <button class="linkbtn" data-act="news-reload" data-t="${t}">Muat berita</button></p>`;
    if (!n) return '<p class="sm mu">Tidak ada berita 30 hari terakhir untuk emiten ini.</p>';
    const lbl = n.score >= 25 ? ['Positif', 'live'] : n.score <= -25 ? ['Negatif', 'sim'] : ['Netral', ''];
    const list = n.items.slice(0, compact ? 5 : 8).map(i => `<li><span class="dot ${i.s > 0 ? 'p' : i.s < 0 ? 'n' : ''}"></span><div><a href="${esc(i.link)}" target="_blank" rel="noopener noreferrer">${esc(i.title)}</a><div class="xs mu">${esc(i.source || '')}${i.source ? ' · ' : ''}${ago(i.t)}${i.tags.length ? ' · ' + esc(i.tags.join(', ')) : ''}</div></div></li>`).join('');
    return `<div class="sm" style="margin-bottom:6px"><span class="chip ${lbl[1]}">Sentimen ${lbl[0]} (${sg(n.score)})</span> <span class="mu xs">${n.pos} positif · ${n.neg} negatif · ${n.count} berita</span></div><ul class="news">${list}</ul>`;
  }
  function hintText(t) {
    const A = S.an[t], h = A && A.news && A.news.hints; if (!h) return '';
    const p = [];
    if (h.epsGrowth) p.push(`laba ${pct(h.epsGrowth.value, 1)}`);
    if (h.revGrowth) p.push(`pendapatan ${pct(h.revGrowth.value, 1)}`);
    return p.join(' · ');
  }

  async function loadPrices(list, quiet) {
    const api = API.get(), chunk = 20;
    for (let i = 0; i < list.length; i += chunk) {
      const part = list.slice(i, i + chunk);
      if (!quiet) $('#view').innerHTML = loader(`Memuat harga ${Math.min(i + chunk, list.length)}/${list.length}…`);
      try {
        const r = await api.prices(part);
        part.forEach(t => {
          const x = r[t];
          if (x && !x.error) { S.prices[t] = x; delete S.errors[t]; }
          else {
            S.errors[t] = (x && x.error) || 'Gagal memuat';
            if (S.demoFallback) { const c = Demo.candles(t, 260); if (c) { S.prices[t] = { source: 'demo', candles: c }; delete S.errors[t]; } }
          }
        });
      } catch (e) {
        if (/login|Sesi/i.test(e.message)) { toast(e.message, 'err'); return logout(); }
        part.forEach(t => { S.errors[t] = e.message; });
      }
    }
    part_recompute(list);
  }
  const part_recompute = list => list.forEach(recompute);

  /* ================= Navigasi ================= */
  function go(view, t, replace) {
    S.view = view; if (t) S.ticker = t;
    const st = { view, t: S.ticker };
    if (replace) history.replaceState(st, ''); else history.pushState(st, '');
    render(); window.scrollTo(0, 0);
  }
  window.addEventListener('popstate', e => {
    const st = e.state || { view: 'signals' };
    S.view = st.view; if (st.t) S.ticker = st.t;
    if (S.user) { render(); window.scrollTo(0, 0); }
  });
  function updateChrome() {
    $$('#nav button').forEach(b => b.classList.toggle('on', b.dataset.view === S.view || (S.view === 'detail' && b.dataset.view === 'signals')));
    const rm = API.isRemote();
    const chip = $('#mode-chip');
    chip.textContent = rm ? 'Google Sheets' : 'MODE DEMO';
    chip.className = 'chip ' + (rm ? 'live' : 'demo');
    $('#user-chip').textContent = S.user ? S.user.username : '';
  }
  function renderBanner() {
    const b = $('#banner'), notes = [];
    const failed = Object.keys(S.errors).filter(t => !S.an[t]).length;
    const sim = Object.keys(S.an).filter(t => S.an[t].source === 'demo').length;
    if (!API.isRemote()) notes.push('<div class="note warn"><b>Mode demo.</b> Akun &amp; data tersimpan hanya di browser ini, dan harga adalah <b>simulasi acak</b> (bukan harga pasar). Hubungkan Google Sheets agar memakai database &amp; harga asli — lihat README.</div>');
    else if (failed > 0 && !Object.keys(S.an).length) notes.push('<div class="note bad"><b>Data harga gagal dimuat.</b> Server/penyedia data tidak merespons. <button class="linkbtn" data-act="retry">Coba lagi</button> · <button class="linkbtn" data-act="use-sim">Pakai data simulasi untuk mencoba</button></div>');
    else if (failed > 0) notes.push(`<div class="note warn">${failed} emiten gagal dimuat. <button class="linkbtn" data-act="retry">Muat ulang</button></div>`);
    if (API.isRemote() && sim > 0) notes.push(`<div class="note bad"><b>${sim} emiten memakai data SIMULASI</b> (ditandai chip merah) — jangan dipakai untuk keputusan.</div>`);
    b.innerHTML = notes.join('');
  }

  function render() {
    if (S.chart) { S.chart.destroy(); S.chart = null; }
    updateChrome(); renderBanner();
    const v = S.view;
    if (v === 'signals') viewSignals();
    else if (v === 'detail') viewDetail();
    else if (v === 'portfolio') viewPortfolio();
    else if (v === 'fund') viewFund();
    else viewSettings();
  }

  /* ================= Komponen ================= */
  function barOnly(v) {
    if (v == null) return '<div class="bar"></div>';
    const w = Math.abs(v) / 2;
    return `<div class="bar"><i style="${v >= 0 ? 'left:50%' : 'right:50%'};width:${w}%;background:var(${v >= 0 ? '--buy' : '--sell'})"></i></div>`;
  }
  function meter(k, v) {
    return `<div class="meter"><div class="lb"><span>${LABEL[k]}</span><span class="num ${v > 0 ? 'up' : v < 0 ? 'dn' : ''}">${v == null ? '–' : sg(v)}</span></div>${barOnly(v)}</div>`;
  }
  const badge = a => `<span class="badge sig-${a.signal.tone}">${a.signal.label}</span>`;
  function normW() {
    const w = S.settings.weights, sum = KEYS.reduce((s, k) => s + Number(w[k] || 0), 0) || 1;
    const o = {}; KEYS.forEach(k => { o[k] = Math.round(Number(w[k] || 0) / sum * 100); }); return o;
  }

  /* ================= Sinyal ================= */
  function viewSignals() {
    const items = allTickers().filter(t => S.an[t]);
    const cnt = { b: 0, h: 0, s: 0 };
    items.forEach(t => { const k = S.an[t].signal.key; if (k === 'BUY' || k === 'STRONG_BUY') cnt.b++; else if (k === 'HOLD') cnt.h++; else cnt.s++; });
    const dates = items.map(t => S.an[t].lastDate);
    const last = dates.length ? dstr(Math.max.apply(null, dates)) : '–';
    const pills = [['ALL', 'Semua'], ['BUY', 'Buy'], ['HOLD', 'Hold'], ['SELL', 'Sell'], ['FAV', '★ Favorit'], ['MINE', 'Portofolio']];
    $('#view').innerHTML = `
      <div class="kpis">
        <div class="kpi"><div class="l">Saham dianalisis</div><div class="v">${items.length}</div></div>
        <div class="kpi"><div class="l">Sinyal Buy</div><div class="v up">${cnt.b}</div></div>
        <div class="kpi"><div class="l">Sinyal Hold</div><div class="v" style="color:var(--hold)">${cnt.h}</div></div>
        <div class="kpi"><div class="l">Sinyal Sell</div><div class="v dn">${cnt.s}</div></div>
      </div>
      <div class="toolbar">
        <input id="q" class="grow" placeholder="Cari kode/nama saham…" value="${esc(S.q)}" autocomplete="off">
        <select id="sort" style="width:auto">
          <option value="score">Skor tertinggi</option><option value="score_asc">Skor terendah</option><option value="ticker">Kode A–Z</option><option value="chg">Naik terbesar</option>
        </select>
      </div>
      <div class="toolbar">
        <div class="pills" id="pills">${pills.map(p => `<button class="pill ${S.filter === p[0] ? 'on' : ''}" data-act="filter" data-f="${p[0]}">${p[1]}</button>`).join('')}</div>
        <span class="grow"></span>
        <form id="add-form" style="display:flex;gap:6px"><input id="add-t" placeholder="Tambah kode, mis. BBCA" maxlength="5" style="width:170px;text-transform:uppercase" autocapitalize="characters"><button class="btn sm" type="submit">Tambah</button></form>
      </div>
      <p class="xs mu" style="margin:-4px 0 10px">Harga terakhir: ${esc(last)} · Skor −100 s/d +100 · Klik saham untuk chart &amp; rencana transaksi</p>
      <div class="list" id="list"></div>`;
    $('#sort').value = S.sort;
    updateList();
  }
  function updateList() {
    const q = S.q.trim().toUpperCase();
    let list = allTickers().filter(t => S.an[t]).filter(t => {
      if (q && !(t.includes(q) || nameOf(t).toUpperCase().includes(q))) return false;
      const k = S.an[t].signal.key;
      switch (S.filter) {
        case 'BUY': return k === 'BUY' || k === 'STRONG_BUY';
        case 'SELL': return k === 'SELL' || k === 'STRONG_SELL';
        case 'HOLD': return k === 'HOLD';
        case 'FAV': return S.watch.includes(t);
        case 'MINE': return S.portfolio.some(p => p.ticker === t);
        default: return true;
      }
    });
    const A = t => S.an[t];
    list.sort((a, b) => S.sort === 'ticker' ? a.localeCompare(b) : S.sort === 'score_asc' ? A(a).total - A(b).total : S.sort === 'chg' ? A(b).changePct - A(a).changePct : A(b).total - A(a).total);
    const failed = allTickers().filter(t => !S.an[t] && S.errors[t]);
    let html = list.map(t => {
      const a = A(t), up = a.change >= 0, fav = S.watch.includes(t);
      return `<div class="row" role="button" tabindex="0" data-act="open" data-t="${t}">
        <div><div class="tk">${t}<button class="star ${fav ? 'on' : ''}" data-act="star" data-t="${t}" aria-label="Favorit ${t}">★</button>${a.source === 'demo' ? '<span class="chip sim">SIMULASI</span>' : ''}</div><div class="xs mu">${esc(nameOf(t))}</div></div>
        <div><div class="num" style="font-weight:600">${fmt(a.price)}</div><div class="sm num ${up ? 'up' : 'dn'}">${pct(a.changePct)}</div></div>
        <div>${badge(a)}<div class="xs mu num" style="margin-top:3px">Skor ${sg(a.total)} · ${a.confidence.agree}/${a.confidence.of} searah</div></div>
        <div class="meters">${KEYS.map(k => meter(k, a.scores[k])).join('')}</div>
      </div>`;
    }).join('');
    if (!list.length) html = `<div class="empty">${Object.keys(S.an).length ? 'Tidak ada saham yang cocok dengan filter.' : 'Belum ada data harga.'}</div>`;
    if (failed.length) html += `<div class="note" style="margin-top:8px"><b>Gagal dimuat (${failed.length}):</b> ${failed.slice(0, 12).map(esc).join(', ')}${failed.length > 12 ? '…' : ''}<div class="xs mu" style="margin-top:4px">${esc(S.errors[failed[0]])}</div></div>`;
    $('#list').innerHTML = html;
  }
  async function addTicker(raw) {
    const t = String(raw || '').trim().toUpperCase();
    if (!/^[A-Z]{4,5}$/.test(t)) return toast('Kode saham harus 4–5 huruf, mis. BBCA', 'err');
    if (S.an[t]) { return go('detail', t); }
    try {
      if (!S.watch.includes(t)) { await API.get().toggleWatch(t); S.watch.push(t); }
      await loadPrices([t], true);
      if (!S.an[t]) {
        const msg = S.errors[t] || 'Data tidak tersedia';
        S.watch = S.watch.filter(x => x !== t); try { await API.get().toggleWatch(t); } catch (e) {}
        return toast(`${t}: ${msg}`, 'err');
      }
      toast(t + ' ditambahkan', 'ok');
      render();
    } catch (e) { toast(e.message, 'err'); }
  }
  async function toggleStar(t) {
    try {
      const r = await API.get().toggleWatch(t);
      S.watch = r.watched ? S.watch.concat(t) : S.watch.filter(x => x !== t);
      if (S.view === 'detail') { const b = $('#star'); if (b) b.classList.toggle('on', r.watched); } else updateList();
    } catch (e) { toast(e.message, 'err'); }
  }

  /* ================= Detail ================= */
  function viewDetail() {
    const t = S.ticker, a = S.an[t];
    if (!a) { S.view = 'signals'; return viewSignals(); }
    const pos = S.portfolio.find(p => p.ticker === t), fav = S.watch.includes(t), p = a.plan, W = normW();
    const buyish = a.signal.key === 'BUY' || a.signal.key === 'STRONG_BUY';
    const adv = pos ? Engine.advise(a, pos, S.settings) : null;
    const fs = a.fundSource, f = a.fund;
    const ratios = f ? `
      <div class="kv">
        <span>PER</span><span>${f.per == null ? '–' : f.per > 0 ? fmtN(f.per, 1) + '×' : 'rugi'}</span>
        <span>PBV</span><span>${f.pbv == null ? '–' : fmtN(f.pbv, 2) + '×'}</span>
        <span>ROE</span><span>${f.roe == null ? '–' : fmtN(f.roe, 1) + '%'}</span>
        <span>Dividend yield</span><span>${f.dy == null ? '–' : fmtN(f.dy, 2) + '%'}</span>
        <span>Margin laba bersih</span><span>${f.npm == null ? '–' : fmtN(f.npm, 1) + '%'}</span>
        <span>DER</span><span>${f.der == null ? '–' : fmtN(f.der, 2) + '×'}</span>
        <span>Pertumbuhan EPS</span><span>${f.epsGrowth == null ? '–' : pct(f.epsGrowth, 1)}</span>
        <span>Sektor (patokan PER/PBV)</span><span>${esc(f.sector)} (${Engine.SECTOR_BENCH[f.sector] ? Engine.SECTOR_BENCH[f.sector].per + '× / ' + Engine.SECTOR_BENCH[f.sector].pbv + '×' : '–'})</span>
      </div>` : '<p class="sm mu">Belum ada data fundamental. Isi EPS, BVPS, dan rasio lain agar skor Fundamental &amp; Valuasi aktif.</p>';
    const planTitle = buyish ? 'Rencana transaksi (acuan)' : 'Level acuan';
    const autoNews = API.isRemote() && S.settings.useNews && !S.news[t] && !S.newsErr[t] && !S.newsBusy[t];
    if (autoNews) S.newsBusy[t] = true;
    const hint = hintText(t);
    $('#view').innerHTML = `
    <section>
      <div class="d-head">
        <button class="iconbtn" data-act="back" aria-label="Kembali">←</button>
        <div style="flex:1;min-width:0">
          <h2>${t} <span class="mu" style="font-size:14px;font-weight:500">${esc(nameOf(t))}</span> ${a.source === 'demo' ? '<span class="chip sim">SIMULASI</span>' : ''}</h2>
          <div><span class="price num">${fmt(a.price)}</span> <span class="num ${a.change >= 0 ? 'up' : 'dn'}">${sg(Math.round(a.change))} (${pct(a.changePct)})</span> <span class="xs mu">· ${dstr(a.lastDate)}</span></div>
        </div>
        <button id="star" class="iconbtn star ${fav ? 'on' : ''}" data-act="star" data-t="${t}" aria-label="Favorit">★</button>
      </div>

      <div class="card sigcard t-${a.signal.tone}">
        <div><div class="big">${a.signal.label}</div><div class="tot num">Skor total ${sg(a.total)} / 100 · ${a.confidence.agree} dari ${a.confidence.of} komponen searah</div></div>
        <div class="flags">${a.flags.map(x => `<div class="note ${x.tone === 'warn' ? 'warn' : 'info'}" style="margin:0">${esc(x.text)}</div>`).join('') || '<span class="sm mu">Tidak ada peringatan khusus.</span>'}</div>
      </div>

      <div class="card chartbox">
        <div class="chart-tools">
          <div class="pills">${[[60, '3B'], [120, '6B'], [250, '1T']].map(r => `<button class="pill ${S.range === r[0] ? 'on' : ''}" data-act="range" data-n="${r[0]}">${r[1]}</button>`).join('')}</div>
          <div class="pills">${[['sma20', 'SMA20'], ['sma50', 'SMA50'], ['sma200', 'SMA200'], ['bb', 'Bollinger'], ['rsi', 'RSI'], ['macd', 'MACD'], ['levels', 'SL/TP']].map(x => `<label class="tg ${S.show[x[0]] ? 'on' : ''}"><input type="checkbox" data-k="${x[0]}" ${S.show[x[0]] ? 'checked' : ''}>${x[1]}</label>`).join('')}</div>
        </div>
        <canvas id="chart" aria-label="Chart harga ${t}"></canvas>
      </div>

      <div class="grid2">
        <div class="card">
          <h3>Rincian skor <span class="xs mu">bobot: ${KEYS.map(k => LABEL[k].slice(0, 3) + ' ' + W[k] + '%').join(' · ')}</span></h3>
          ${KEYS.map(k => {
            const v = a.scores[k], items = a.details[k];
            return `<div class="srow"><details><summary><span>${LABEL[k]}</span><div class="meter">${barOnly(v)}</div><b class="num ${v > 0 ? 'up' : v < 0 ? 'dn' : ''}">${v == null ? '–' : sg(v)}</b></summary>
              ${items.length ? `<ul>${items.map(i => `<li><b class="${i.info ? 'mu' : i.pts > 0 ? 'up' : i.pts < 0 ? 'dn' : 'mu'}">${i.info ? 'ⓘ' : sg(i.pts)}</b><span>${esc(i.text)}</span></li>`).join('')}</ul>` : `<p class="sm mu" style="margin-top:6px">${k === 'fundamental' || k === 'valuation' ? 'Belum ada data — isi di menu Fundamental.' : '—'}</p>`}
            </details></div>`;
          }).join('')}
        </div>

        <div class="stack">
          <div class="card">
            <h3>${planTitle}</h3>
            <div class="kv">
              <span>Harga terakhir (entry)</span><span>${fmt(p.entry)}</span>
              <span>Stop-loss (2×ATR)</span><span class="dn">${fmt(p.stop)} (${pct(-p.riskPct, 1)})</span>
              <span>Target 1 (RR 1:1,5)</span><span class="up">${fmt(p.tp1)}</span>
              <span>Target 2 (RR 1:3)</span><span class="up">${fmt(p.tp2)}</span>
              <span>Support 20 hari</span><span>${fmt(p.support)}</span>
              <span>Resistance 20 hari</span><span>${fmt(p.resistance)}</span>
              <span>Saran maks. posisi</span><span>${buyish ? (p.lots > 0 ? `${fmt(p.lots)} lot (≈ ${fmtShort(p.cost)})` : '0 lot — risiko/modal terlampaui') : '— (bukan sinyal beli)'}</span>
            </div>
            <p class="xs mu" style="margin-top:8px">${buyish ? `Ukuran posisi: risiko ${S.settings.riskPct}% dari modal ${fmtShort(S.settings.modal)} (= ${fmtShort(p.riskRp)}), maksimum ${S.settings.maxAllocPct}% modal per saham. Ubah di Pengaturan.` : 'Untuk sinyal non-beli, level di atas hanya acuan memantau/keluar — bukan ajakan membuka posisi baru.'}</p>
          </div>
          <div class="card">
            <h3>Rasio fundamental &amp; valuasi <span class="chip ${fs === 'seed' ? 'sim' : fs === 'user' ? 'live' : ''}">${fs === 'user' ? 'Data Anda' : fs === 'seed' ? 'Angka CONTOH' : 'Belum diisi'}</span></h3>
            ${ratios}
            <div class="row-btns" style="justify-content:flex-start;margin-top:10px"><button class="btn sm ghost" data-act="edit-fund" data-t="${t}">${fs === 'user' ? 'Ubah' : 'Isi'} data fundamental</button></div>
          </div>
          <div class="card">
            <h3>Berita terbaru &amp; sentimen <button class="btn sm ghost" data-act="news-reload" data-t="${t}" data-force="1">Muat ulang</button></h3>
            ${newsBox(t)}
            ${hint ? `<div class="advice hold" style="margin-top:10px"><b>Angka terdeteksi dari berita:</b> ${esc(hint)}.<div class="row-btns" style="justify-content:flex-start;margin-top:6px"><button class="btn sm" data-act="edit-fund" data-t="${t}" data-news="1">Perbarui fundamental dari berita</button></div></div>` : ''}
            <p class="xs mu" style="margin-top:8px">Sentimen dinilai dari kata kunci judul (laba, pendapatan, dividen, suspensi, dll.) dan hanya menggeser skor Fundamental (maks ±20 poin). Judul bisa menyesatkan — baca beritanya &amp; cek laporan keuangan resmi.</p>
          </div>
        </div>
      </div>

      <div class="card" style="margin-top:14px">
        <h3>Posisi saya di ${t} ${pos ? '<span class="chip live">Dimiliki</span>' : ''}</h3>
        <form id="pos-form" data-t="${t}" novalidate>
          <div class="form-grid">
            <label class="f"><span>Jumlah lot (1 lot = 100 lembar)</span><input id="p-lot" type="number" min="1" step="1" inputmode="numeric" value="${pos ? pos.lot : ''}" placeholder="mis. 10"></label>
            <label class="f"><span>Harga rata-rata beli (Rp/lembar)</span><input id="p-avg" type="number" min="1" step="any" inputmode="decimal" value="${pos ? pos.avgPrice : a.price}"></label>
            <label class="f full"><span>Catatan (opsional)</span><input id="p-note" maxlength="200" value="${esc(pos ? pos.note : '')}" placeholder="mis. beli bertahap"></label>
          </div>
          <div class="sm mu" id="p-prev"></div>
          <div class="err" id="p-err"></div>
          <div class="row-btns" style="justify-content:flex-start">
            <button class="btn" type="submit">${pos ? 'Perbarui posisi' : 'Simpan ke portofolio'}</button>
            ${buyish && p.lots > 0 ? `<button class="btn ghost" type="button" data-act="fill-lot" data-n="${p.lots}">Isi saran ${p.lots} lot</button>` : ''}
            ${pos ? '<button class="btn danger" type="button" data-act="del-pos" data-id="' + esc(pos.id) + '">Hapus posisi</button>' : ''}
          </div>
        </form>
        ${adv ? `<div class="advice ${adv.tone}"><b>Saran: ${ADV[adv.action]}.</b> ${esc(adv.text)}</div>` : ''}
      </div>
    </section>`;
    S.chart = Chart.create($('#chart'));
    drawChart();
    updPosPreview();
    if (autoNews) loadNewsFor(t);
  }
  function drawChart() {
    const a = S.an[S.ticker]; if (!a || !S.chart) return;
    const p = S.prices[S.ticker], pos = S.portfolio.find(x => x.ticker === S.ticker), pl = a.plan;
    const levels = S.show.levels ? [
      { y: pl.stop, label: 'SL', color: '#ef4444' }, { y: pl.tp1, label: 'TP1', color: '#22c55e' }, { y: pl.tp2, label: 'TP2', color: '#22c55e' }
    ].concat(pos ? [{ y: pos.avgPrice, label: 'Avg', color: '#4f8cff' }] : []) : [];
    S.chart.setData({ candles: p.candles, ind: a.ind, levels, show: S.show, bars: S.range });
  }
  function updPosPreview() {
    const a = S.an[S.ticker], el = $('#p-prev'); if (!a || !el) return;
    const lot = Math.floor(Number($('#p-lot').value)), avg = Number($('#p-avg').value);
    if (!(lot > 0) || !(avg > 0)) { el.textContent = 'Isi jumlah lot & harga rata-rata untuk melihat nilai posisi.'; return; }
    const cost = lot * avg * 100, val = lot * a.price * 100, pl = val - cost;
    el.innerHTML = `${fmt(lot)} lot = ${fmt(lot * 100)} lembar · Nilai beli <b>${fmtRp(cost)}</b> · Nilai kini <b>${fmtRp(val)}</b> · <b class="${pl >= 0 ? 'up' : 'dn'}">${pl >= 0 ? '+' : ''}${fmtRp(pl)} (${pct(pl / cost * 100)})</b>`;
  }
  async function savePos(form) {
    const t = form.dataset.t, err = $('#p-err'), pos = S.portfolio.find(x => x.ticker === t);
    const lot = Number($('#p-lot').value), avg = Number($('#p-avg').value);
    if (!(lot >= 1) || Math.floor(lot) !== lot) { err.textContent = 'Jumlah lot harus bilangan bulat ≥ 1'; return; }
    if (!(avg > 0)) { err.textContent = 'Harga rata-rata harus > 0'; return; }
    err.textContent = '';
    try {
      await API.get().savePosition({ id: pos && pos.id, ticker: t, lot, avgPrice: avg, note: $('#p-note').value });
      S.portfolio = await API.get().getPortfolio();
      toast('Posisi tersimpan', 'ok');
      const y = window.scrollY; render(); window.scrollTo(0, y);
    } catch (e) { err.textContent = e.message; }
  }
  async function delPos(id) {
    if (!confirm('Hapus posisi ini dari portofolio?')) return;
    try {
      await API.get().deletePosition(id);
      S.portfolio = await API.get().getPortfolio();
      toast('Posisi dihapus', 'ok'); render();
    } catch (e) { toast(e.message, 'err'); }
  }

  /* ================= Portofolio ================= */
  function viewPortfolio() {
    let cost = 0, val = 0, priced = 0;
    S.portfolio.forEach(p => { const a = S.an[p.ticker]; if (a) { cost += p.lot * p.avgPrice * 100; val += p.lot * a.price * 100; priced++; } });
    const pl = val - cost, plp = cost ? pl / cost * 100 : 0, lots = S.portfolio.reduce((s, p) => s + p.lot, 0);
    const rows = S.portfolio.slice().sort((a, b) => a.ticker.localeCompare(b.ticker)).map(p => {
      const a = S.an[p.ticker], adv = a ? Engine.advise(a, p, S.settings) : null;
      const c = p.lot * p.avgPrice * 100, v = a ? p.lot * a.price * 100 : null, g = v == null ? null : v - c;
      return `<div class="prow">
        <div><button class="linkbtn tk" data-act="open" data-t="${p.ticker}" style="font-size:16px;font-weight:700;color:var(--tx)">${p.ticker}</button><div class="xs mu">${esc(nameOf(p.ticker))}</div></div>
        <div><div class="num">${fmt(p.lot)} lot</div><div class="xs mu num">avg ${fmt(p.avgPrice)} · ${fmtShort(c)}</div></div>
        <div>${a ? `<div class="num">${fmt(a.price)} <span class="xs ${a.change >= 0 ? 'up' : 'dn'}">${pct(a.changePct)}</span></div><div class="sm num ${g >= 0 ? 'up' : 'dn'}">${g >= 0 ? '+' : ''}${fmtShort(g)} (${pct(g / c * 100)})</div>` : '<span class="mu sm">Harga tidak tersedia</span>'}</div>
        <div>${a ? badge(a) : ''}${adv ? `<div class="xs mu" style="margin-top:3px">${ADV[adv.action]}</div>` : ''}</div>
        <div class="actions"><button class="btn sm ghost" data-act="edit-pos" data-id="${esc(p.id)}">Ubah</button><button class="btn sm danger" data-act="del-pos" data-id="${esc(p.id)}">Hapus</button></div>
        ${adv ? `<div class="advice ${adv.tone}" style="grid-column:1/-1;margin:0"><b>${ADV[adv.action]}.</b> ${esc(adv.text)}</div>` : ''}
      </div>`;
    }).join('');
    $('#view').innerHTML = `
      <div class="kpis">
        <div class="kpi"><div class="l">Modal terpakai</div><div class="v num">${fmtShort(cost)}</div></div>
        <div class="kpi"><div class="l">Nilai pasar</div><div class="v num">${fmtShort(val)}</div></div>
        <div class="kpi"><div class="l">Untung/Rugi</div><div class="v num ${pl >= 0 ? 'up' : 'dn'}">${pl >= 0 ? '+' : ''}${fmtShort(pl)}</div><div class="xs num ${pl >= 0 ? 'up' : 'dn'}">${pct(plp)}</div></div>
        <div class="kpi"><div class="l">Emiten · Total lot</div><div class="v num">${S.portfolio.length} · ${fmt(lots)}</div></div>
      </div>
      <div class="card" style="margin-bottom:14px">
        <h3>Tambah / perbarui posisi</h3>
        <form id="add-pos-form" novalidate>
          <div class="form-grid" style="grid-template-columns:1fr 1fr 1fr">
            <label class="f"><span>Kode saham</span><input id="n-t" maxlength="5" placeholder="BBCA" style="text-transform:uppercase" autocapitalize="characters" list="tk-list"></label>
            <label class="f"><span>Jumlah lot</span><input id="n-lot" type="number" min="1" step="1" inputmode="numeric" placeholder="10"></label>
            <label class="f"><span>Harga rata-rata (Rp)</span><input id="n-avg" type="number" min="1" step="any" inputmode="decimal" placeholder="9000"></label>
          </div>
          <datalist id="tk-list">${allTickers().map(t => `<option value="${t}">${esc(nameOf(t))}</option>`).join('')}</datalist>
          <div class="err" id="n-err"></div>
          <button class="btn" type="submit">Simpan posisi</button>
          <span class="xs mu" style="margin-left:8px">Kode yang sama akan diperbarui (bukan digandakan).</span>
        </form>
      </div>
      <div class="list">${rows || '<div class="empty">Portofolio masih kosong. Tambahkan posisi di atas atau dari halaman detail saham.</div>'}</div>
      ${S.portfolio.length && priced < S.portfolio.length ? '<p class="xs mu" style="margin-top:8px">Sebagian posisi tidak punya data harga dan tidak dihitung pada total.</p>' : ''}`;
  }
  async function addPosFromForm() {
    const t = $('#n-t').value.trim().toUpperCase(), lot = Number($('#n-lot').value), avg = Number($('#n-avg').value), err = $('#n-err');
    if (!/^[A-Z]{4,5}$/.test(t)) { err.textContent = 'Kode saham harus 4–5 huruf'; return; }
    if (!(lot >= 1) || Math.floor(lot) !== lot) { err.textContent = 'Jumlah lot harus bilangan bulat ≥ 1'; return; }
    if (!(avg > 0)) { err.textContent = 'Harga rata-rata harus > 0'; return; }
    err.textContent = '';
    try {
      await API.get().savePosition({ ticker: t, lot, avgPrice: avg });
      S.portfolio = await API.get().getPortfolio();
      if (!S.an[t]) await loadPrices([t], true);
      toast('Posisi tersimpan', 'ok'); render();
    } catch (e) { err.textContent = e.message; }
  }
  function editPosModal(id) {
    const p = S.portfolio.find(x => x.id === id); if (!p) return;
    openModal(`<h3>Ubah posisi ${p.ticker}</h3>
      <form id="edit-pos-form" data-id="${esc(id)}" data-t="${p.ticker}" novalidate>
        <div class="form-grid">
          <label class="f"><span>Jumlah lot</span><input id="e-lot" type="number" min="1" step="1" value="${p.lot}"></label>
          <label class="f"><span>Harga rata-rata (Rp)</span><input id="e-avg" type="number" min="1" step="any" value="${p.avgPrice}"></label>
          <label class="f full"><span>Catatan</span><input id="e-note" maxlength="200" value="${esc(p.note || '')}"></label>
        </div>
        <div class="err" id="e-err"></div>
        <div class="row-btns"><button class="btn ghost" type="button" data-act="close">Batal</button><button class="btn" type="submit">Simpan</button></div>
      </form>`);
  }
  async function saveEditPos(form) {
    const lot = Number($('#e-lot').value), avg = Number($('#e-avg').value), err = $('#e-err');
    if (!(lot >= 1) || Math.floor(lot) !== lot) { err.textContent = 'Jumlah lot harus bilangan bulat ≥ 1'; return; }
    if (!(avg > 0)) { err.textContent = 'Harga rata-rata harus > 0'; return; }
    try {
      await API.get().savePosition({ id: form.dataset.id, ticker: form.dataset.t, lot, avgPrice: avg, note: $('#e-note').value });
      S.portfolio = await API.get().getPortfolio();
      closeModal(); toast('Posisi diperbarui', 'ok'); render();
    } catch (e) { err.textContent = e.message; }
  }

  /* ================= Fundamental ================= */
  function viewFund() {
    const q = (S.fq || '').toUpperCase();
    const list = allTickers().filter(t => !q || t.includes(q) || nameOf(t).toUpperCase().includes(q)).sort();
    $('#view').innerHTML = `
      <div class="note info">Skor <b>Fundamental</b> &amp; <b>Valuasi</b> membutuhkan data laporan keuangan. Isi per emiten (EPS, BVPS, DPS, ROE, margin, DER, pertumbuhan). PER, PBV &amp; dividend yield dihitung <b>otomatis</b> dari harga terbaru.
      ${S.settings.useSeed ? '<br><b>Saat ini angka CONTOH dipakai</b> untuk emiten yang belum Anda isi (bisa dimatikan di Pengaturan).' : ''}</div>
      <div class="toolbar"><input id="fq" class="grow" placeholder="Cari kode/nama…" value="${esc(S.fq || '')}" autocomplete="off">
        ${API.isRemote() ? '<button class="btn sm" data-act="news-all">Muat berita portofolio &amp; favorit</button>' : ''}</div>
      <div class="list" id="flist">${fundRows(list)}</div>`;
  }
  function fundRows(list) {
    return list.map(t => {
      const a = S.an[t], fs = fundSrc(t), f = a && a.fund;
      return `<div class="prow frow">
        <div><div class="tk">${t}</div><div class="xs mu">${esc(nameOf(t))}</div></div>
        <div><span class="chip ${fs === 'user' ? 'live' : fs === 'seed' ? 'sim' : ''}">${fs === 'user' ? 'Data Anda' : fs === 'seed' ? 'Contoh' : 'Belum diisi'}</span>${a && a.news ? ` <span class="chip ${a.news.score >= 25 ? 'live' : a.news.score <= -25 ? 'sim' : ''}" title="Sentimen berita">Berita ${sg(a.news.score)}</span>` : ''}</div>
        <div class="sm mu num">${f ? `PER ${f.per == null ? '–' : f.per > 0 ? fmtN(f.per, 1) : 'rugi'} · PBV ${f.pbv == null ? '–' : fmtN(f.pbv, 2)} · ROE ${f.roe == null ? '–' : fmtN(f.roe, 1) + '%'}` : '–'}</div>
        <div class="actions"><button class="btn sm ghost" data-act="edit-fund" data-t="${t}">${fs === 'user' ? 'Ubah' : 'Isi'}</button></div>
      </div>`;
    }).join('') || '<div class="empty">Tidak ditemukan.</div>';
  }
  function renderFundNews(t) {
    const el = $('#f-news'); if (!el) return;
    const h = S.an[t] && S.an[t].news && S.an[t].news.hints, hs = hintText(t);
    let html = '<div class="sm" style="font-weight:600;margin-bottom:6px">Pembaruan dari berita terbaru</div>' + newsBox(t, true);
    if (S.news[t] && !S.newsBusy[t]) {
      if (h && (h.epsGrowth || h.revGrowth)) {
        html += `<div class="advice hold" style="margin-top:8px"><b>Terdeteksi:</b> ${esc(hs)}.` +
          (h.epsGrowth ? `<div class="xs mu" style="margin-top:3px">Laba: “${esc(h.epsGrowth.title)}”</div>` : '') +
          (h.revGrowth ? `<div class="xs mu" style="margin-top:3px">Pendapatan: “${esc(h.revGrowth.title)}”</div>` : '') +
          `<div class="row-btns" style="justify-content:flex-start;margin-top:6px"><button class="btn sm" type="button" data-act="apply-news" data-t="${t}">Isi pertumbuhan ke form</button></div></div>`;
      } else html += '<p class="xs mu" style="margin-top:6px">Tidak ada angka pertumbuhan laba/pendapatan yang terbaca dari judul berita. Isi manual dari laporan keuangan.</p>';
    }
    el.innerHTML = html;
  }
  function applyNewsHints(t) {
    const h = S.an[t] && S.an[t].news && S.an[t].news.hints; if (!h) return;
    const set = (id, v) => { const el = $(id); if (el) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); } };
    let n = 0;
    if (h.epsGrowth) { set('#f-eg', h.epsGrowth.value); n++; }
    if (h.revGrowth) { set('#f-rg', h.revGrowth.value); n++; }
    toast(n ? 'Terisi dari berita — periksa lalu tekan Simpan' : 'Tidak ada angka untuk diisi', n ? 'ok' : 'err');
  }
  function fundModal(t, fromNews) {
    const cur = S.fund[t] || {}, seed = Demo.SEED_FUND[t], a = S.an[t];
    const sector = cur.sector || (Demo.BY[t] && Demo.BY[t].sector) || 'Lainnya';
    const fld = (id, label, val, step) => `<label class="f"><span>${label}</span><input id="${id}" type="number" step="${step || 'any'}" inputmode="decimal" value="${val == null || val === '' ? '' : val}"></label>`;
    openModal(`<h3>Fundamental ${t} <span class="mu" style="font-weight:400;font-size:13px">${esc(nameOf(t))}</span></h3>
      ${!S.fund[t] && seed && S.settings.useSeed ? '<div class="note warn xs">Sementara dipakai angka CONTOH. Kolom di bawah sengaja kosong — isi dengan data laporan keuangan terbaru Anda.</div>' : ''}
      <form id="fund-form" data-t="${t}" novalidate>
        <label class="f"><span>Sektor (menentukan patokan PER/PBV)</span><select id="f-sector">${Engine.SECTORS.map(s => `<option ${s === sector ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
        <div class="form-grid">
          ${fld('f-eps', 'EPS — laba per saham (Rp/tahun)', cur.eps)}
          ${fld('f-bvps', 'BVPS — nilai buku per saham (Rp)', cur.bvps)}
          ${fld('f-dps', 'DPS — dividen per saham (Rp/tahun)', cur.dps)}
          ${fld('f-roe', 'ROE (%) — kosong = EPS÷BVPS', cur.roe)}
          ${fld('f-npm', 'Margin laba bersih (%)', cur.npm)}
          ${fld('f-der', 'DER (× ekuitas)', cur.der)}
          ${fld('f-eg', 'Pertumbuhan EPS YoY (%)', cur.epsGrowth)}
          ${fld('f-rg', 'Pertumbuhan pendapatan YoY (%)', cur.revGrowth)}
        </div>
        <div class="sm mu" id="f-live"></div>
        <div id="f-news" data-t="${t}" class="fnews"></div>
        <div class="err" id="f-err"></div>
        <div class="row-btns">
          ${S.fund[t] ? '<button class="btn danger" type="button" data-act="del-fund" data-t="' + t + '">Hapus data saya</button>' : ''}
          <button class="btn ghost" type="button" data-act="close">Batal</button><button class="btn" type="submit">Simpan</button>
        </div>
      </form>`);
    const live = () => {
      const px = a ? a.price : null, eps = parseFloat($('#f-eps').value), bv = parseFloat($('#f-bvps').value), dps = parseFloat($('#f-dps').value);
      if (!px) { $('#f-live').textContent = ''; return; }
      const parts = [`Harga ${fmt(px)}`];
      if (isFinite(eps)) parts.push('PER ' + (eps > 0 ? fmtN(px / eps, 1) + '×' : 'rugi'));
      if (isFinite(bv) && bv > 0) parts.push('PBV ' + fmtN(px / bv, 2) + '×');
      if (isFinite(dps)) parts.push('DY ' + fmtN(dps / px * 100, 2) + '%');
      $('#f-live').textContent = parts.join(' · ');
    };
    $('#fund-form').addEventListener('input', live); live();
    renderFundNews(t);
    if (API.isRemote() && !S.news[t] && !S.newsErr[t] && !S.newsBusy[t]) loadNewsFor(t).then(() => { if (fromNews) applyNewsHints(t); });
    else if (fromNews) applyNewsHints(t);
  }
  async function saveFund(form) {
    const t = form.dataset.t, g = id => $(id).value.trim(), err = $('#f-err');
    const f = { ticker: t, sector: $('#f-sector').value, eps: g('#f-eps'), bvps: g('#f-bvps'), dps: g('#f-dps'), roe: g('#f-roe'), npm: g('#f-npm'), der: g('#f-der'), epsGrowth: g('#f-eg'), revGrowth: g('#f-rg') };
    const nums = ['eps', 'bvps', 'dps', 'roe', 'npm', 'der', 'epsGrowth', 'revGrowth'];
    for (const k of nums) { if (f[k] !== '' && !isFinite(Number(f[k]))) { err.textContent = 'Isian harus berupa angka'; return; } }
    if (!nums.some(k => f[k] !== '')) { err.textContent = 'Isi minimal satu angka.'; return; }
    try {
      await API.get().saveFundamental(f);
      S.fund = await API.get().getFundamentals();
      recompute(t); closeModal(); toast('Fundamental tersimpan', 'ok'); render();
    } catch (e) { err.textContent = e.message; }
  }
  async function delFund(t) {
    if (!confirm('Hapus data fundamental ' + t + ' milik Anda?')) return;
    try { await API.get().deleteFundamental(t); S.fund = await API.get().getFundamentals(); recompute(t); closeModal(); toast('Data dihapus', 'ok'); render(); }
    catch (e) { toast(e.message, 'err'); }
  }

  /* ================= Pengaturan ================= */
  function viewSettings() {
    const s = S.settings, W = normW(), rm = API.isRemote();
    $('#view').innerHTML = `
    <div class="grid2" style="margin-top:0">
      <div class="stack">
        <div class="card">
          <h3>Bobot skor <span class="xs mu">dinormalisasi otomatis</span></h3>
          ${KEYS.map(k => `<div class="sl"><span>${LABEL[k]}</span><input type="range" min="0" max="60" step="5" id="w-${k}" value="${s.weights[k]}"><b class="num" id="wl-${k}">${W[k]}%</b></div>`).join('')}
          <p class="xs mu">Teknikal = tren, RSI, MACD, Bollinger, Stochastic. Volume = lonjakan, OBV, akumulasi/distribusi. Fundamental = ROE, margin, DER, pertumbuhan, dividen. Valuasi = PER, PBV, PEG vs patokan sektor.</p>
        </div>
        <div class="card">
          <h3>Manajemen risiko &amp; ukuran posisi</h3>
          <label class="f"><span>Modal trading (Rp)</span><input id="s-modal" type="number" min="0" step="1000000" value="${s.modal}"></label>
          <div class="form-grid">
            <label class="f"><span>Risiko per transaksi (% modal)</span><input id="s-risk" type="number" min="0.1" max="10" step="0.1" value="${s.riskPct}"></label>
            <label class="f"><span>Maks. alokasi per saham (%)</span><input id="s-alloc" type="number" min="1" max="100" step="1" value="${s.maxAllocPct}"></label>
            <label class="f"><span>Batas cut-loss posisi (%)</span><input id="s-cut" type="number" min="1" max="50" step="1" value="${s.cutLossPct}"></label>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px">
            <label class="tg ${s.useSeed ? 'on' : ''}"><input type="checkbox" id="s-seed" ${s.useSeed ? 'checked' : ''}>Pakai fundamental CONTOH bila belum diisi</label>
            <label class="tg ${s.useNews ? 'on' : ''}"><input type="checkbox" id="s-news" ${s.useNews ? 'checked' : ''}>Sertakan sentimen berita dalam skor Fundamental</label>
          </div>
          <div class="err" id="s-err"></div>
          <button class="btn" data-act="save-settings">Simpan pengaturan</button>
        </div>
      </div>
      <div class="stack">
        <div class="card">
          <h3>Akun</h3>
          <div class="kv"><span>Username</span><span>${esc(S.user.username)}</span><span>Email</span><span>${esc(S.user.email || '–')}</span><span>Penyimpanan</span><span>${rm ? 'Google Sheets' : 'Browser ini (demo)'}</span></div>
          <div class="row-btns" style="justify-content:flex-start;margin-top:12px"><button class="btn ghost" data-act="logout">Keluar</button></div>
        </div>
        <div class="card">
          <h3>Server data</h3>
          <p class="sm mu">${rm ? 'Terhubung ke Google Apps Script:<br><span class="xs" style="word-break:break-all">' + esc(API.getUrl()) + '</span>' : 'Belum terhubung ke Google Sheets. Aplikasi memakai penyimpanan lokal & harga simulasi.'}</p>
          <p class="xs mu" style="margin-top:6px">Untuk mengganti server, keluar lalu buka “Pengaturan server” di layar masuk.</p>
          ${!rm ? '<div class="row-btns" style="justify-content:flex-start;margin-top:10px"><button class="btn sm danger" data-act="wipe-local">Hapus semua data demo lokal</button></div>' : ''}
        </div>
        <div class="card">
          <h3>Pasang sebagai aplikasi</h3>
          <p class="sm mu">${S.installEvt ? 'Pasang ke layar utama agar terbuka seperti aplikasi.' : 'Android/Chrome: menu ⋮ → “Instal aplikasi”. iPhone/Safari: tombol Bagikan → “Tambah ke Layar Utama”. (Perlu diakses lewat HTTPS.)'}</p>
          ${S.installEvt ? '<div class="row-btns" style="justify-content:flex-start;margin-top:10px"><button class="btn" data-act="install">Pasang aplikasi</button></div>' : ''}
        </div>
      </div>
    </div>`;
  }
  async function saveSettings() {
    const err = $('#s-err'), w = {};
    KEYS.forEach(k => { w[k] = Number($('#w-' + k).value); });
    const modal = Number($('#s-modal').value), risk = Number($('#s-risk').value), alloc = Number($('#s-alloc').value), cut = Number($('#s-cut').value);
    if (!KEYS.some(k => w[k] > 0)) { err.textContent = 'Minimal satu bobot harus > 0'; return; }
    if (!(modal > 0)) { err.textContent = 'Modal harus > 0'; return; }
    if (!(risk > 0 && risk <= 10)) { err.textContent = 'Risiko per transaksi 0,1–10%'; return; }
    if (!(alloc >= 1 && alloc <= 100)) { err.textContent = 'Maks. alokasi 1–100%'; return; }
    if (!(cut >= 1 && cut <= 50)) { err.textContent = 'Cut-loss 1–50%'; return; }
    err.textContent = '';
    const ns = { weights: w, modal, riskPct: risk, maxAllocPct: alloc, cutLossPct: cut, useSeed: $('#s-seed').checked, useNews: $('#s-news').checked };
    try { await API.get().saveSettings(ns); S.settings = mergeSettings(ns); recomputeAll(); toast('Pengaturan disimpan', 'ok'); render(); }
    catch (e) { err.textContent = e.message; }
  }

  /* ================= Event delegasi ================= */
  const ACT = {
    open: el => go('detail', el.dataset.t),
    star: el => toggleStar(el.dataset.t),
    back: () => { if (history.state && history.state.view === 'detail') history.back(); else go('signals', null, true); },
    filter: el => { S.filter = el.dataset.f; $$('#pills .pill').forEach(b => b.classList.toggle('on', b === el)); updateList(); },
    range: el => { S.range = Number(el.dataset.n); $$('[data-act=range]').forEach(b => b.classList.toggle('on', b === el)); drawChart(); },
    'fill-lot': el => { $('#p-lot').value = el.dataset.n; updPosPreview(); },
    'del-pos': el => delPos(el.dataset.id),
    'edit-pos': el => editPosModal(el.dataset.id),
    'edit-fund': el => fundModal(el.dataset.t, !!el.dataset.news),
    'apply-news': el => applyNewsHints(el.dataset.t),
    'news-reload': el => { const t = el.dataset.t; delete S.newsErr[t]; if (el.dataset.force) { delete S.news[t]; } S.newsBusy[t] = true; if (S.view === 'detail') { const y = window.scrollY; render(); window.scrollTo(0, y); } else renderFundNews(t); loadNewsFor(t, true); },
    'news-all': async el => {
      const list = Array.from(new Set(S.portfolio.map(p => p.ticker).concat(S.watch))).filter(t => S.an[t]);
      if (!list.length) return toast('Belum ada saham di portofolio/favorit', 'err');
      el.disabled = true; el.textContent = 'Memuat berita…';
      await fetchNews(list, true); toast('Berita diperbarui untuk ' + list.length + ' saham', 'ok'); if (S.view === 'fund') viewFund();
    },
    'del-fund': el => delFund(el.dataset.t),
    close: () => closeModal(),
    'save-settings': () => saveSettings(),
    logout: () => logout(),
    install: async () => { if (S.installEvt) { S.installEvt.prompt(); try { await S.installEvt.userChoice; } catch (e) {} S.installEvt = null; render(); } },
    'wipe-local': () => { if (confirm('Hapus SEMUA akun & data demo di browser ini? Tidak dapat dibatalkan.')) { API.clearLocal(); logout(); } },
    retry: async () => { const miss = allTickers().filter(t => !S.an[t]); await loadPrices(miss); render(); },
    'use-sim': async () => { S.demoFallback = true; const miss = allTickers().filter(t => !S.an[t]); await loadPrices(miss); render(); }
  };
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    if (el.dataset.act === 'star' || el.tagName === 'BUTTON') e.stopPropagation();
    const fn = ACT[el.dataset.act]; if (fn) fn(el);
  });
  document.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.row[data-act=open]')) { e.preventDefault(); ACT.open(e.target); }
  });
  document.addEventListener('submit', e => {
    const f = e.target; e.preventDefault();
    if (f.id === 'add-form') { const i = $('#add-t'); const v = i.value; i.value = ''; addTicker(v); }
    else if (f.id === 'pos-form') savePos(f);
    else if (f.id === 'add-pos-form') addPosFromForm();
    else if (f.id === 'edit-pos-form') saveEditPos(f);
    else if (f.id === 'fund-form') saveFund(f);
    else if (f.id === 'auth-form') doAuth();
  });
  document.addEventListener('input', e => {
    const t = e.target;
    if (t.id === 'q') { S.q = t.value; updateList(); }
    else if (t.id === 'fq') { S.fq = t.value; const q = t.value.toUpperCase(); $('#flist').innerHTML = fundRows(allTickers().filter(x => !q || x.includes(q) || nameOf(x).toUpperCase().includes(q)).sort()); }
    else if (t.id === 'p-lot' || t.id === 'p-avg') updPosPreview();
    else if (t.id && t.id.startsWith('w-')) {
      const raw = {}; let sum = 0;
      KEYS.forEach(k => { raw[k] = Number($('#w-' + k).value); sum += raw[k]; });
      KEYS.forEach(k => { $('#wl-' + k).textContent = Math.round(raw[k] / (sum || 1) * 100) + '%'; });
    }
  });
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'sort') { S.sort = t.value; updateList(); }
    else if (t.dataset && t.dataset.k) { S.show[t.dataset.k] = t.checked; t.closest('.tg').classList.toggle('on', t.checked); drawChart(); }
    else if (t.id === 's-seed' || t.id === 's-news') t.closest('.tg').classList.toggle('on', t.checked);
  });
  $('#nav').addEventListener('click', e => { const b = e.target.closest('button[data-view]'); if (b) go(b.dataset.view); });
  $('#user-chip').addEventListener('click', () => go('settings'));

  /* ================= Auth ================= */
  let authMode = 'login';
  function setAuthMode(m) {
    authMode = m;
    $('#tab-login').classList.toggle('on', m === 'login'); $('#tab-reg').classList.toggle('on', m === 'reg');
    $('#f-email').hidden = $('#f-pass2').hidden = $('#pw-hint').hidden = m !== 'reg';
    $('#l-user').textContent = 'Username';
    $('#a-pass').autocomplete = m === 'reg' ? 'new-password' : 'current-password';
    $('#auth-btn').textContent = m === 'reg' ? 'Buat akun' : 'Masuk';
    $('#auth-err').textContent = '';
  }
  function authNote() {
    $('#mode-note').textContent = API.isRemote() ? 'Terhubung ke Google Sheets — akun & data Anda tersimpan di spreadsheet pemilik aplikasi.' : 'Mode demo: akun & data hanya tersimpan di browser ini, dan harga adalah simulasi. Hubungkan Google Sheets lewat “Pengaturan server”.';
    $('#srv-url').value = API.getUrl();
  }
  async function doAuth() {
    const err = $('#auth-err'), btn = $('#auth-btn'), u = $('#a-user').value.trim(), p = $('#a-pass').value;
    err.textContent = '';
    if (!u || !p) { err.textContent = 'Isi username dan password.'; return; }
    if (authMode === 'reg') {
      if (p !== $('#a-pass2').value) { err.textContent = 'Konfirmasi password tidak sama.'; return; }
    }
    btn.disabled = true; const label = btn.textContent; btn.textContent = 'Memproses…';
    try {
      const api = API.get();
      if (authMode === 'reg') await api.register({ username: u, email: $('#a-email').value.trim(), password: p });
      const user = await api.login({ username: u, password: p });
      $('#a-pass').value = $('#a-pass2').value = '';
      await enter(user);
    } catch (e) { err.textContent = e.message; }
    finally { btn.disabled = false; btn.textContent = label; }
  }
  $('#tab-login').onclick = () => setAuthMode('login');
  $('#tab-reg').onclick = () => setAuthMode('reg');
  $('#srv-toggle').onclick = () => { $('#srv-box').hidden = !$('#srv-box').hidden; };
  $('#srv-save').onclick = async () => {
    const url = $('#srv-url').value.trim(), msg = $('#srv-msg'), old = API.getUrl();
    if (!/^https:\/\/.+/i.test(url)) { msg.textContent = 'URL harus diawali https://'; return; }
    API.setUrl(url); msg.textContent = 'Menguji koneksi…';
    try { await API.get().ping(); msg.textContent = 'Terhubung ✓ — silakan daftar/masuk.'; }
    catch (e) { API.setUrl(old); msg.textContent = 'Gagal: ' + e.message; }
    authNote();
  };
  $('#srv-clear').onclick = () => { API.setUrl(''); $('#srv-msg').textContent = 'Mode demo aktif.'; authNote(); };

  function showAuth() {
    $('#app').classList.add('hidden'); $('#auth').classList.remove('hidden');
    setAuthMode('login'); authNote();
  }
  async function enter(user) {
    S.user = user; S.prices = {}; S.errors = {}; S.an = {}; S.demoFallback = false;
    $('#auth').classList.add('hidden'); $('#app').classList.remove('hidden');
    S.view = 'signals'; history.replaceState({ view: 'signals' }, '');
    updateChrome(); $('#view').innerHTML = loader('Memuat akun…');
    const api = API.get();
    try {
      const r = await Promise.all([api.getSettings(), api.getFundamentals(), api.getPortfolio(), api.getWatchlist()]);
      S.settings = mergeSettings(r[0]); S.fund = r[1] || {}; S.portfolio = r[2] || []; S.watch = r[3] || [];
    } catch (e) {
      toast(e.message, 'err');
      if (/login|Sesi/i.test(e.message)) return logout();
      S.settings = mergeSettings({});
    }
    await loadPrices(allTickers());
    render();
    // berita untuk portofolio & favorit dimuat di latar belakang (maks. 10 saham)
    if (API.isRemote() && S.settings.useNews) {
      const mine = Array.from(new Set(S.portfolio.map(p => p.ticker).concat(S.watch))).filter(t => S.an[t]).slice(0, 10);
      if (mine.length) fetchNews(mine).then(() => { if (S.user && S.view === 'signals') updateList(); });
    }
  }
  async function logout() {
    try { await API.get().logout(); } catch (e) {}
    if (S.chart) { S.chart.destroy(); S.chart = null; }
    S.user = null; S.prices = {}; S.an = {}; S.errors = {}; S.fund = {}; S.portfolio = []; S.watch = [];
    closeModal(); showAuth();
  }

  /* ================= PWA ================= */
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); S.installEvt = e; if (S.user && S.view === 'settings') render(); });
  window.addEventListener('appinstalled', () => { S.installEvt = null; });
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }

  /* ================= Start ================= */
  (async function start() {
    try {
      const u = await API.get().me();
      if (u) await enter(u); else showAuth();
    } catch (e) { showAuth(); }
  })();
})();
