/* engine.js — Mesin skoring sinyal Buy/Sell saham IHSG.
 * Hanya memberi SARAN berbasis aturan (bukan perintah / nasihat investasi).
 * 4 komponen skor (-100..+100): Teknikal, Volume, Fundamental, Valuasi.
 * Dapat dipakai di browser (window.Engine) maupun Node (require).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Engine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const LOT = 100; // 1 lot = 100 lembar
  const DEFAULT_WEIGHTS = { technical: 35, volume: 15, fundamental: 25, valuation: 25 };
  const DEFAULT_OPTS = { weights: DEFAULT_WEIGHTS, modal: 100000000, riskPct: 1, maxAllocPct: 25, cutLossPct: 8 };

  // Patokan PER & PBV "wajar" per sektor (heuristik kasar — silakan sesuaikan).
  const SECTOR_BENCH = {
    'Bank': { per: 12, pbv: 2.0 },
    'Telekomunikasi': { per: 15, pbv: 2.0 },
    'Otomotif': { per: 10, pbv: 1.5 },
    'Konsumer': { per: 18, pbv: 3.0 },
    'Kesehatan': { per: 20, pbv: 3.0 },
    'Energi': { per: 8, pbv: 1.2 },
    'Tambang': { per: 12, pbv: 1.5 },
    'Semen & Material': { per: 14, pbv: 1.2 },
    'Properti': { per: 10, pbv: 0.9 },
    'Ritel': { per: 18, pbv: 3.0 },
    'Infrastruktur': { per: 18, pbv: 2.0 },
    'Teknologi': { per: 25, pbv: 3.0 },
    'Lainnya': { per: 14, pbv: 1.5 }
  };
  const SECTORS = Object.keys(SECTOR_BENCH);
  const FINANCIAL_SECTORS = ['Bank'];

  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const mean = a => a.reduce((s, x) => s + x, 0) / (a.length || 1);
  const num = x => (x === '' || x === null || x === undefined || !isFinite(Number(x))) ? null : Number(x);

  /* ---------- Fraksi harga BEI ---------- */
  function tick(p) { return p < 200 ? 1 : p < 500 ? 2 : p < 2000 ? 5 : p < 5000 ? 10 : 25; }
  function roundTick(p, dir) {
    const t = tick(p), q = p / t;
    const n = dir === 'down' ? Math.floor(q + 1e-9) : dir === 'up' ? Math.ceil(q - 1e-9) : Math.round(q);
    return n * t;
  }

  /* ---------- Indikator ---------- */
  function sma(v, n) {
    const out = new Array(v.length).fill(null);
    let sum = 0;
    for (let i = 0; i < v.length; i++) {
      sum += v[i];
      if (i >= n) sum -= v[i - n];
      if (i >= n - 1) out[i] = sum / n;
    }
    return out;
  }
  function ema(v, n) {
    const out = new Array(v.length).fill(null);
    if (v.length < n) return out;
    const k = 2 / (n + 1);
    let prev = 0;
    for (let i = 0; i < n; i++) prev += v[i];
    prev /= n; out[n - 1] = prev;
    for (let i = n; i < v.length; i++) { prev = v[i] * k + prev * (1 - k); out[i] = prev; }
    return out;
  }
  function rsi(v, n) {
    n = n || 14;
    const out = new Array(v.length).fill(null);
    if (v.length <= n) return out;
    let g = 0, l = 0;
    for (let i = 1; i <= n; i++) { const d = v[i] - v[i - 1]; if (d >= 0) g += d; else l -= d; }
    g /= n; l /= n;
    out[n] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
    for (let i = n + 1; i < v.length; i++) {
      const d = v[i] - v[i - 1];
      g = (g * (n - 1) + (d > 0 ? d : 0)) / n;
      l = (l * (n - 1) + (d < 0 ? -d : 0)) / n;
      out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
    }
    return out;
  }
  function macd(v, f, s, sg) {
    f = f || 12; s = s || 26; sg = sg || 9;
    const ef = ema(v, f), es = ema(v, s);
    const line = v.map((_, i) => (ef[i] != null && es[i] != null) ? ef[i] - es[i] : null);
    const idx = line.findIndex(x => x != null);
    const signal = new Array(v.length).fill(null);
    if (idx >= 0) {
      const e = ema(line.slice(idx), sg);
      for (let i = 0; i < e.length; i++) signal[idx + i] = e[i];
    }
    const hist = line.map((x, i) => (x != null && signal[i] != null) ? x - signal[i] : null);
    return { line, signal, hist };
  }
  function bollinger(v, n, k) {
    n = n || 20; k = k || 2;
    const mid = sma(v, n);
    const upper = new Array(v.length).fill(null), lower = new Array(v.length).fill(null);
    for (let i = n - 1; i < v.length; i++) {
      let s = 0;
      for (let j = i - n + 1; j <= i; j++) s += (v[j] - mid[i]) ** 2;
      const sd = Math.sqrt(s / n);
      upper[i] = mid[i] + k * sd; lower[i] = mid[i] - k * sd;
    }
    return { mid, upper, lower };
  }
  function stoch(h, l, c, n, d) {
    n = n || 14; d = d || 3;
    const k = new Array(c.length).fill(null);
    for (let i = n - 1; i < c.length; i++) {
      let hh = -Infinity, ll = Infinity;
      for (let j = i - n + 1; j <= i; j++) { hh = Math.max(hh, h[j]); ll = Math.min(ll, l[j]); }
      k[i] = hh === ll ? 50 : (c[i] - ll) / (hh - ll) * 100;
    }
    const idx = k.findIndex(x => x != null);
    const dd = new Array(c.length).fill(null);
    if (idx >= 0) { const s = sma(k.slice(idx), d); for (let i = 0; i < s.length; i++) dd[idx + i] = s[i]; }
    return { k, d: dd };
  }
  function atr(h, l, c, n) {
    n = n || 14;
    const out = new Array(c.length).fill(null);
    if (c.length <= n) return out;
    const tr = c.map((_, i) => i === 0 ? h[0] - l[0] : Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1])));
    let a = mean(tr.slice(1, n + 1));
    out[n] = a;
    for (let i = n + 1; i < c.length; i++) { a = (a * (n - 1) + tr[i]) / n; out[i] = a; }
    return out;
  }
  function obv(c, v) {
    const out = [0];
    for (let i = 1; i < c.length; i++) out.push(out[i - 1] + (c[i] > c[i - 1] ? v[i] : c[i] < c[i - 1] ? -v[i] : 0));
    return out;
  }

  /* ---------- Penampung skor ---------- */
  function bucket() { return { sum: 0, max: 0, items: [] }; }
  function add(b, pts, max, text) { b.sum += pts; b.max += max; b.items.push({ pts, max, text }); }
  function info(b, text) { b.items.push({ pts: 0, max: 0, text, info: true }); }
  function done(b) { return b.max > 0 ? clamp(Math.round(b.sum / b.max * 100), -100, 100) : null; }
  const sgn = x => (x > 0 ? 1 : x < 0 ? -1 : 0);

  /* ---------- 1. Teknikal ---------- */
  function scoreTechnical(x) {
    const b = bucket(), i = x.i, px = x.c[i], ind = x.ind;
    const s20 = ind.sma20[i], s50 = ind.sma50[i], s200 = ind.sma200[i];
    if (s20 != null) add(b, px > s20 ? 8 : -8, 8, px > s20 ? 'Harga di atas SMA20 — tren jangka pendek naik' : 'Harga di bawah SMA20 — tren jangka pendek lemah');
    if (s50 != null) add(b, px > s50 ? 10 : -10, 10, px > s50 ? 'Harga di atas SMA50 — tren menengah positif' : 'Harga di bawah SMA50 — tren menengah negatif');
    if (s200 != null) add(b, px > s200 ? 12 : -12, 12, px > s200 ? 'Harga di atas SMA200 — tren jangka panjang naik' : 'Harga di bawah SMA200 — tren jangka panjang turun');
    else info(b, 'SMA200 belum tersedia (data kurang dari 200 hari)');
    if (s20 != null && s50 != null) add(b, s20 > s50 ? 8 : -8, 8, s20 > s50 ? 'SMA20 di atas SMA50 (susunan bullish)' : 'SMA20 di bawah SMA50 (susunan bearish)');
    if (s50 != null && s200 != null) add(b, s50 > s200 ? 8 : -8, 8, s50 > s200 ? 'SMA50 di atas SMA200 (golden zone)' : 'SMA50 di bawah SMA200 (death zone)');

    const r = ind.rsi[i];
    if (r != null) {
      let p, t;
      if (r < 30) { p = 14; t = `RSI ${r.toFixed(0)} — jenuh jual, potensi rebound`; }
      else if (r < 45) { p = 3; t = `RSI ${r.toFixed(0)} — momentum masih lemah`; }
      else if (r < 60) { p = 7; t = `RSI ${r.toFixed(0)} — momentum sehat`; }
      else if (r < 70) { p = 4; t = `RSI ${r.toFixed(0)} — momentum kuat`; }
      else if (r < 80) { p = -8; t = `RSI ${r.toFixed(0)} — mulai jenuh beli`; }
      else { p = -14; t = `RSI ${r.toFixed(0)} — jenuh beli, rawan koreksi`; }
      add(b, p, 14, t);
    }
    const mh = ind.macd.hist, ml = ind.macd.line;
    if (mh[i] != null) {
      add(b, mh[i] > 0 ? 10 : -10, 10, mh[i] > 0 ? 'Histogram MACD positif' : 'Histogram MACD negatif');
      let cross = 0;
      for (let k = Math.max(1, i - 2); k <= i; k++) {
        if (mh[k] != null && mh[k - 1] != null) {
          if (mh[k - 1] <= 0 && mh[k] > 0) cross = 1;
          if (mh[k - 1] >= 0 && mh[k] < 0) cross = -1;
        }
      }
      if (cross) add(b, cross * 8, 8, cross > 0 ? 'MACD baru saja cross-up (3 hari terakhir)' : 'MACD baru saja cross-down (3 hari terakhir)');
      else add(b, 0, 8, ml[i] > 0 ? 'Garis MACD di atas nol' : 'Garis MACD di bawah nol');
    }
    const bu = ind.bb.upper[i], bl = ind.bb.lower[i];
    if (bu != null && bu > bl) {
      const pb = (px - bl) / (bu - bl);
      if (pb < 0.05) add(b, 8, 8, 'Harga menyentuh Bollinger bawah — area murah jangka pendek');
      else if (pb < 0.2) add(b, 4, 8, 'Harga dekat Bollinger bawah');
      else if (pb > 0.95) add(b, -8, 8, 'Harga menembus Bollinger atas — rawan balik arah');
      else if (pb > 0.8) add(b, -4, 8, 'Harga dekat Bollinger atas');
      else add(b, 0, 8, 'Harga di tengah band Bollinger');
    }
    const sk = ind.stoch.k[i], sd = ind.stoch.d[i];
    if (sk != null && sd != null) {
      if (sk < 20 && sk > sd) add(b, 8, 8, `Stochastic ${sk.toFixed(0)} — cross-up di zona jenuh jual`);
      else if (sk < 20) add(b, 3, 8, `Stochastic ${sk.toFixed(0)} — zona jenuh jual`);
      else if (sk > 80 && sk < sd) add(b, -8, 8, `Stochastic ${sk.toFixed(0)} — cross-down di zona jenuh beli`);
      else if (sk > 80) add(b, -3, 8, `Stochastic ${sk.toFixed(0)} — zona jenuh beli`);
      else add(b, 0, 8, `Stochastic ${sk.toFixed(0)} — netral`);
    }
    return b;
  }

  /* ---------- 2. Volume ---------- */
  function scoreVolume(x) {
    const b = bucket(), i = x.i, c = x.c, v = x.v;
    const avg20 = mean(v.slice(i - 20, i));
    const ratio = avg20 > 0 ? v[i] / avg20 : 1;
    const up = c[i] > c[i - 1], down = c[i] < c[i - 1];
    if (ratio >= 1.5 && (up || down)) add(b, up ? 35 : -35, 35, `Volume ${ratio.toFixed(1)}× rata-rata 20 hari saat harga ${up ? 'naik — konfirmasi akumulasi' : 'turun — tekanan distribusi'}`);
    else if (ratio >= 1.0 && (up || down)) add(b, up ? 12 : -12, 35, `Volume ${ratio.toFixed(1)}× rata-rata, harga ${up ? 'naik' : 'turun'}`);
    else add(b, 0, 35, ratio < 0.6 ? `Volume sepi (${ratio.toFixed(1)}× rata-rata) — sinyal kurang meyakinkan` : `Volume ${ratio.toFixed(1)}× rata-rata, tanpa arah jelas`);

    const o = x.ind.obv, os = x.ind.obvSma[i];
    if (os != null) add(b, o[i] > os ? 25 : -25, 25, o[i] > os ? 'OBV di atas rata-ratanya — dana masuk' : 'OBV di bawah rata-ratanya — dana keluar');

    let upV = 0, dnV = 0;
    for (let k = i - 19; k <= i; k++) { if (c[k] > c[k - 1]) upV += v[k]; else if (c[k] < c[k - 1]) dnV += v[k]; }
    const ud = dnV > 0 ? upV / dnV : (upV > 0 ? 9.9 : 1);
    if (ud > 1.3) add(b, 25, 25, `Volume hari naik ${ud.toFixed(1)}× volume hari turun (20 hari) — akumulasi`);
    else if (ud < 0.77) add(b, -25, 25, `Volume hari turun ${(1 / ud).toFixed(1)}× volume hari naik (20 hari) — distribusi`);
    else add(b, 0, 25, 'Volume hari naik vs turun seimbang (20 hari)');

    const avg5 = mean(v.slice(i - 4, i + 1));
    const p5 = c[i] - c[i - 5];
    if (avg20 > 0 && avg5 > 1.2 * avg20 && p5 !== 0) add(b, sgn(p5) * 15, 15, `Volume 5 hari naik ${((avg5 / avg20 - 1) * 100).toFixed(0)}% saat harga ${p5 > 0 ? 'menguat' : 'melemah'}`);
    else add(b, 0, 15, 'Tidak ada lonjakan volume 5 hari terakhir');
    return b;
  }

  /* ---------- 3. Fundamental ---------- */
  function resolveFund(f, px) {
    if (!f) return null;
    const eps = num(f.eps), bvps = num(f.bvps), dps = num(f.dps);
    let roe = num(f.roe);
    if (roe == null && eps != null && bvps > 0) roe = eps / bvps * 100;
    const per = eps == null ? null : (eps > 0 ? px / eps : -1);
    const pbv = bvps > 0 ? px / bvps : null;
    const dy = dps != null && px > 0 ? dps / px * 100 : null;
    const epsG = num(f.epsGrowth);
    const peg = (per > 0 && epsG > 0) ? per / epsG : null;
    return {
      sector: f.sector || 'Lainnya', eps, bvps, dps, roe, npm: num(f.npm), der: num(f.der),
      epsGrowth: epsG, revGrowth: num(f.revGrowth), per, pbv, dy, peg
    };
  }
  function scoreFundamental(r) {
    const b = bucket();
    if (!r) return b;
    if (r.roe != null) {
      const v = r.roe;
      if (v >= 15) add(b, 25, 25, `ROE ${v.toFixed(1)}% — profitabilitas tinggi`);
      else if (v >= 10) add(b, 12, 25, `ROE ${v.toFixed(1)}% — cukup baik`);
      else if (v >= 5) add(b, 0, 25, `ROE ${v.toFixed(1)}% — biasa saja`);
      else if (v >= 0) add(b, -15, 25, `ROE ${v.toFixed(1)}% — rendah`);
      else add(b, -25, 25, `ROE ${v.toFixed(1)}% — negatif`);
    }
    if (r.npm != null) {
      const v = r.npm;
      if (v >= 15) add(b, 15, 15, `Margin laba bersih ${v.toFixed(1)}% — tebal`);
      else if (v >= 8) add(b, 8, 15, `Margin laba bersih ${v.toFixed(1)}% — sehat`);
      else if (v >= 0) add(b, 0, 15, `Margin laba bersih ${v.toFixed(1)}% — tipis`);
      else add(b, -15, 15, `Margin laba bersih ${v.toFixed(1)}% — merugi`);
    }
    if (r.der != null && FINANCIAL_SECTORS.indexOf(r.sector) < 0) {
      const v = r.der;
      if (v <= 0.5) add(b, 15, 15, `DER ${v.toFixed(2)}× — utang rendah`);
      else if (v <= 1) add(b, 8, 15, `DER ${v.toFixed(2)}× — utang terkendali`);
      else if (v <= 2) add(b, 0, 15, `DER ${v.toFixed(2)}× — utang cukup tinggi`);
      else add(b, -12, 15, `DER ${v.toFixed(2)}× — utang tinggi, rawan`);
    }
    if (r.epsGrowth != null) {
      const v = r.epsGrowth;
      if (v >= 15) add(b, 25, 25, `Pertumbuhan EPS ${v.toFixed(1)}% — laba tumbuh kencang`);
      else if (v >= 5) add(b, 12, 25, `Pertumbuhan EPS ${v.toFixed(1)}%`);
      else if (v >= 0) add(b, 0, 25, `Pertumbuhan EPS ${v.toFixed(1)}% — stagnan`);
      else if (v > -20) add(b, -12, 25, `EPS turun ${Math.abs(v).toFixed(1)}%`);
      else add(b, -25, 25, `EPS anjlok ${Math.abs(v).toFixed(1)}%`);
    }
    if (r.revGrowth != null) {
      const v = r.revGrowth;
      if (v >= 10) add(b, 10, 10, `Pendapatan tumbuh ${v.toFixed(1)}%`);
      else if (v >= 0) add(b, 4, 10, `Pendapatan tumbuh ${v.toFixed(1)}%`);
      else add(b, -10, 10, `Pendapatan turun ${Math.abs(v).toFixed(1)}%`);
    }
    if (r.dy != null) {
      const v = r.dy;
      if (v >= 4) add(b, 10, 10, `Dividend yield ${v.toFixed(1)}% — menarik`);
      else if (v >= 2) add(b, 5, 10, `Dividend yield ${v.toFixed(1)}%`);
      else add(b, 0, 10, `Dividend yield ${v.toFixed(1)}% — kecil`);
    }
    return b;
  }

  /* ---------- Berita: sentimen & petunjuk angka fundamental ---------- */
  // [regex, bobot, label, berat?]  — bobot item dijumlah lalu dibatasi ±4
  const NEWS_RULES = [
    [/\b(laba|keuntungan|profit)(?: bersih)?\b[^.,;:|]{0,35}\b(naik|tumbuh|melonjak|meningkat|melesat|menguat|moncer)\b/i, 3, 'Laba naik'],
    [/\b(laba|keuntungan|profit)(?: bersih)?\b[^.,;:|]{0,35}\b(turun|anjlok|merosot|menyusut|susut|melemah|tergerus|terkoreksi)\b/i, -3, 'Laba turun'],
    [/\b(cetak|catat|bukukan|raup|kantongi)\w*\s+(laba|keuntungan)\b/i, 2, 'Cetak laba'],
    [/\b(pendapatan|penjualan|omzet|revenue)\b[^.,;:|]{0,35}\b(naik|tumbuh|melonjak|meningkat|melesat|menguat)\b/i, 2, 'Pendapatan naik'],
    [/\b(pendapatan|penjualan|omzet|revenue)\b[^.,;:|]{0,35}\b(turun|anjlok|merosot|menyusut|susut|melemah)\b/i, -2, 'Pendapatan turun'],
    [/\b(rekor|tertinggi)\b[^.,;:|]{0,20}\b(laba|pendapatan|penjualan)\b/i, 2, 'Rekor kinerja'],
    [/\b(rugi|merugi|kerugian)\b/i, -3, 'Rugi'],
    [/\b(bagi|bagikan|tebar|umumkan|setor|siapkan)\w*\s+dividen|dividen\s+(jumbo|naik|interim|tambahan)/i, 2, 'Dividen'],
    [/\bbuyback\b|pembelian kembali saham/i, 1, 'Buyback'],
    [/\b(raih|kantongi|dapat|peroleh|menang)\w*\s+(kontrak|proyek)|\b(kontrak|proyek)\s+(baru|jumbo)/i, 1, 'Kontrak baru'],
    [/\b(naikkan|tingkatkan)\s+(target|rekomendasi)|rekomendasi\s+(beli|buy|akumulasi)|\bupgrade\b/i, 1, 'Analis positif'],
    [/\b(turunkan|pangkas)\s+(target|rekomendasi)|rekomendasi\s+(jual|sell)|\bdowngrade\b/i, -1, 'Analis negatif'],
    [/\b(utang|beban|biaya)\b[^.,;:|]{0,20}\b(membengkak|melonjak|naik tajam)\b/i, -2, 'Beban/utang naik'],
    [/\brights issue\b|private placement/i, -1, 'Dilusi'],
    [/\b(gagal bayar|pkpu|pailit|delisting|disuspensi|suspensi|dihentikan sementara|korupsi|tersangka|restatement)\b/i, -4, 'Risiko berat', true],
    [/\b(sanksi|denda|gugatan|digugat|disanksi)\b/i, -2, 'Sanksi/gugatan']
  ];
  const POS_VERB = 'naik|tumbuh|melonjak|meningkat|melesat|menguat';
  const NEG_VERB = 'turun|anjlok|merosot|menyusut|susut|melemah|tergerus';
  function growthHint(items, nounRe) {
    const re = new RegExp('\\b(?:' + nounRe + ')(?: bersih)?\\b[^%.;|]{0,60}?\\b(' + POS_VERB + '|' + NEG_VERB + ')\\b[^%\\d]{0,28}?(\\d{1,3}(?:[.,]\\d+)?)\\s*(?:%|persen)', 'i');
    for (const it of items) {
      const m = re.exec(it.title);
      if (!m) continue;
      let v = parseFloat(m[2].replace(',', '.'));
      if (!isFinite(v) || v > 500) continue;
      if (new RegExp('^(' + NEG_VERB + ')$', 'i').test(m[1])) v = -v;
      return { value: v, title: it.title, link: it.link, t: it.t };
    }
    return null;
  }
  /* items: [{title, link, t(ms), source}] terbaru dulu. Mengembalikan skor −100..+100 dan petunjuk. */
  function scoreNews(raw, now) {
    now = now || Date.now();
    const seen = new Set(), items = [];
    (raw || []).forEach(r => {
      const title = String(r.title || '').trim();
      const key = title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 60);
      if (!title || seen.has(key)) return; seen.add(key);
      let s = 0, severe = false; const tags = [];
      NEWS_RULES.forEach(rule => { if (rule[0].test(title)) { s += rule[1]; tags.push(rule[2]); if (rule[3]) severe = true; } });
      s = clamp(s, -4, 4);
      const age = r.t ? (now - r.t) / 864e5 : 30;
      const w = age <= 7 ? 1 : age <= 30 ? 0.7 : 0.4;
      items.push({ title, link: r.link, source: r.source, t: r.t, s, tags, w, severe, ageDays: age });
    });
    const total = items.reduce((a, i) => a + i.s * i.w, 0);
    const score = clamp(Math.round(total / 8 * 100), -100, 100);
    const pos = items.filter(i => i.s > 0).length, neg = items.filter(i => i.s < 0).length;
    const severeItems = items.filter(i => i.severe && i.ageDays <= 14);
    return {
      score, count: items.length, pos, neg, items, severe: severeItems,
      hints: { epsGrowth: growthHint(items, 'laba|keuntungan|profit'), revGrowth: growthHint(items, 'pendapatan|penjualan|omzet|revenue') }
    };
  }

  /* ---------- 4. Valuasi ---------- */
  function scoreValuation(r) {
    const b = bucket();
    if (!r) return b;
    const bench = SECTOR_BENCH[r.sector] || SECTOR_BENCH['Lainnya'];
    if (r.per != null) {
      if (r.per <= 0) add(b, -25, 35, 'PER tidak bermakna (EPS negatif/rugi)');
      else {
        const q = r.per / bench.per, t = `PER ${r.per.toFixed(1)}× vs patokan sektor ${bench.per}×`;
        if (q < 0.6) add(b, 35, 35, t + ' — sangat murah');
        else if (q < 0.9) add(b, 22, 35, t + ' — murah');
        else if (q < 1.2) add(b, 5, 35, t + ' — wajar');
        else if (q < 1.6) add(b, -15, 35, t + ' — mahal');
        else add(b, -30, 35, t + ' — sangat mahal');
      }
    }
    if (r.pbv != null) {
      const q = r.pbv / bench.pbv, t = `PBV ${r.pbv.toFixed(2)}× vs patokan sektor ${bench.pbv}×`;
      if (q < 0.6) add(b, 30, 30, t + ' — sangat murah');
      else if (q < 0.9) add(b, 18, 30, t + ' — murah');
      else if (q < 1.2) add(b, 4, 30, t + ' — wajar');
      else if (q < 1.6) add(b, -12, 30, t + ' — mahal');
      else add(b, -25, 30, t + ' — sangat mahal');
    }
    if (r.peg != null) {
      if (r.peg < 1) add(b, 20, 20, `PEG ${r.peg.toFixed(2)} — harga murah dibanding pertumbuhan`);
      else if (r.peg <= 2) add(b, 0, 20, `PEG ${r.peg.toFixed(2)} — wajar`);
      else add(b, -10, 20, `PEG ${r.peg.toFixed(2)} — mahal dibanding pertumbuhan`);
    }
    return b;
  }

  /* ---------- Sinyal ---------- */
  const SIGNALS = {
    STRONG_BUY: { key: 'STRONG_BUY', label: 'STRONG BUY', tone: 'buy2' },
    BUY: { key: 'BUY', label: 'BUY', tone: 'buy' },
    HOLD: { key: 'HOLD', label: 'HOLD', tone: 'hold' },
    SELL: { key: 'SELL', label: 'SELL', tone: 'sell' },
    STRONG_SELL: { key: 'STRONG_SELL', label: 'STRONG SELL', tone: 'sell2' }
  };
  function signalFromTotal(t) {
    return t >= 55 ? SIGNALS.STRONG_BUY : t >= 20 ? SIGNALS.BUY : t > -20 ? SIGNALS.HOLD : t > -55 ? SIGNALS.SELL : SIGNALS.STRONG_SELL;
  }

  /* ---------- Analisis utama ---------- */
  function analyze(candles, fund, options, newsItems) {
    const opts = Object.assign({}, DEFAULT_OPTS, options || {});
    opts.weights = Object.assign({}, DEFAULT_WEIGHTS, (options && options.weights) || {});
    if (!candles || candles.length < 30) return { error: 'Data harga kurang dari 30 hari' };

    const c = candles.map(x => x.c), h = candles.map(x => x.h), l = candles.map(x => x.l), v = candles.map(x => x.v);
    const i = c.length - 1, px = c[i];
    const obvA = obv(c, v);
    const ind = {
      sma20: sma(c, 20), sma50: sma(c, 50), sma200: sma(c, 200),
      rsi: rsi(c, 14), macd: macd(c), bb: bollinger(c), stoch: stoch(h, l, c),
      atr: atr(h, l, c), obv: obvA, obvSma: sma(obvA, 20)
    };
    const x = { c, h, l, v, i, ind };

    const fr = resolveFund(fund, px);
    const tB = scoreTechnical(x), vB = scoreVolume(x), fB = scoreFundamental(fr), valB = scoreValuation(fr);
    // Berita terbaru ikut menggeser skor Fundamental (maks ±20 poin dari bobot komponen ini)
    let news = null;
    if (newsItems && newsItems.length && opts.useNews !== false) {
      news = scoreNews(newsItems, opts.now);
      const lbl = news.score >= 25 ? 'positif' : news.score <= -25 ? 'negatif' : 'netral';
      const txt = `Sentimen berita 30 hari: ${lbl} (${news.pos} positif, ${news.neg} negatif dari ${news.count} berita)`;
      if (fB.max > 0) add(fB, Math.round(news.score / 100 * 20), 20, txt);
      else if (news.count >= 2) add(fB, Math.round(news.score / 100 * 30), 60, txt + ' — satu-satunya dasar skor Fundamental (dibatasi ±50 sampai data laporan diisi)');
      else info(fB, txt + ' — terlalu sedikit untuk dijadikan dasar skor');
    }
    const scores = { technical: done(tB), volume: done(vB), fundamental: done(fB), valuation: done(valB) };
    const details = { technical: tB.items, volume: vB.items, fundamental: fB.items, valuation: valB.items };

    let wsum = 0, acc = 0;
    Object.keys(scores).forEach(k => { if (scores[k] != null) { wsum += opts.weights[k]; acc += scores[k] * opts.weights[k]; } });
    const total = wsum > 0 ? Math.round(acc / wsum) : 0;
    let signal = signalFromTotal(total);
    const flags = [];

    // Pengaman 1: jangan menangkap pisau jatuh
    const s50 = ind.sma50[i], s200 = ind.sma200[i], mh = ind.macd.hist[i];
    if ((signal.key === 'BUY' || signal.key === 'STRONG_BUY') && s50 != null && px < s50 && (s200 == null || s50 < s200) && mh != null && mh < 0) {
      signal = SIGNALS.HOLD;
      flags.push({ tone: 'warn', text: 'Sinyal beli diturunkan ke HOLD: tren masih turun (harga < SMA50 < SMA200 & MACD negatif). Tunggu konfirmasi pembalikan.' });
    }
    // Pengaman 2: jenuh beli ekstrem
    const rr = ind.rsi[i];
    if (signal.key === 'STRONG_BUY' && rr != null && rr > 80) {
      signal = SIGNALS.BUY;
      flags.push({ tone: 'warn', text: 'STRONG BUY diturunkan ke BUY: RSI > 80 (jenuh beli ekstrem), hindari mengejar harga.' });
    }
    // Pengaman 3: berita risiko berat (suspensi, PKPU, gagal bayar, dll.) dalam 14 hari
    if (news && news.severe.length) {
      if (signal.key === 'BUY' || signal.key === 'STRONG_BUY') signal = SIGNALS.HOLD;
      flags.push({ tone: 'warn', text: `Berita berisiko tinggi (≤14 hari): “${news.severe[0].title}”. Sinyal beli ditahan di HOLD — cek keterbukaan informasi resmi di IDX.` });
    }
    // Peringatan likuiditas
    const val20 = mean(v.slice(i - 19, i + 1)) * px;
    if (val20 < 2e9) flags.push({ tone: 'warn', text: `Likuiditas rendah: rata-rata nilai transaksi 20 hari ≈ Rp ${(val20 / 1e9).toFixed(2)} miliar. Risiko sulit jual/beli.` });
    if (scores.fundamental == null && scores.valuation == null) flags.push({ tone: 'info', text: 'Data fundamental & valuasi belum diisi — sinyal hanya dari teknikal & volume.' });
    if (fund && fund._illustrative) flags.push({ tone: 'warn', text: 'Fundamental/valuasi memakai angka CONTOH (ilustrasi), bukan data laporan keuangan. Isi data asli di menu Fundamental.' });

    const avail = Object.keys(scores).filter(k => scores[k] != null);
    const agree = avail.filter(k => Math.abs(scores[k]) >= 10 && sgn(scores[k]) === sgn(total)).length;
    const confidence = { agree, of: avail.length };

    // Rencana transaksi
    const A = ind.atr[i] != null ? ind.atr[i] : px * 0.03;
    let stop = roundTick(px - 2 * A, 'down');
    if (!(stop < px) || stop <= 0) stop = roundTick(px * 0.95, 'down');
    const risk = px - stop;
    const tp1 = roundTick(px + 1.5 * risk, 'up'), tp2 = roundTick(px + 3 * risk, 'up');
    const last20 = candles.slice(-20);
    const support = Math.min.apply(null, last20.map(k => k.l)), resistance = Math.max.apply(null, last20.map(k => k.h));
    const riskRp = opts.modal * opts.riskPct / 100;
    let lots = Math.floor(riskRp / (risk * LOT));
    const maxLots = Math.floor(opts.modal * opts.maxAllocPct / 100 / (px * LOT));
    lots = Math.max(0, Math.min(lots, maxLots));
    const plan = { entry: px, stop, tp1, tp2, risk, riskPct: risk / px * 100, atr: A, support, resistance, lots, maxLots, cost: lots * px * LOT, riskRp };

    const prev = c[i - 1];
    return {
      price: px, prevClose: prev, change: px - prev, changePct: (px - prev) / prev * 100,
      lastDate: candles[i].t, scores, details, total, signal, flags, confidence, plan, ind, fund: fr, weights: opts.weights, news
    };
  }

  /* ---------- Saran untuk posisi yang dimiliki ---------- */
  function advise(a, holding, options) {
    const opts = Object.assign({}, DEFAULT_OPTS, options || {});
    if (!a || a.error || !holding || !(holding.lot > 0)) return null;
    const avg = Number(holding.avgPrice), pnlPct = (a.price - avg) / avg * 100, key = a.signal.key;
    const lotTxt = `${holding.lot} lot`;
    if (pnlPct <= -opts.cutLossPct)
      return { action: 'CUT_LOSS', tone: 'sell2', text: `Rugi ${pnlPct.toFixed(1)}% sudah melewati batas cut-loss ${opts.cutLossPct}%. Disiplin: pertimbangkan keluar agar kerugian tidak membesar.` };
    if (key === 'STRONG_SELL' || key === 'SELL') {
      return pnlPct > 0
        ? { action: 'SELL', tone: 'sell', text: `Sinyal ${a.signal.label} dan posisi untung ${pnlPct.toFixed(1)}%. Pertimbangkan amankan profit (jual sebagian/seluruh ${lotTxt}).` }
        : { action: 'REDUCE', tone: 'sell', text: `Sinyal ${a.signal.label}, posisi ${pnlPct.toFixed(1)}%. Pertimbangkan kurangi posisi, atau tunggu pantulan ke resistance ${fmt(a.plan.resistance)}; patuhi cut-loss.` };
    }
    if (key === 'BUY' || key === 'STRONG_BUY') {
      const room = a.plan.lots - holding.lot;
      return room > 0
        ? { action: 'ADD', tone: 'buy', text: `Sinyal ${a.signal.label}. Masih ada ruang tambah bertahap ± ${room} lot sesuai batas risiko Anda (total ideal ${a.plan.lots} lot).` }
        : { action: 'HOLD', tone: 'buy', text: `Sinyal ${a.signal.label}. Posisi ${lotTxt} sudah mencapai batas risiko/alokasi — tahan, jangan menambah.` };
    }
    const trail = roundTick(a.price - 2 * a.plan.atr, 'down');
    return { action: 'HOLD', tone: 'hold', text: pnlPct >= 15 ? `Sinyal HOLD, untung ${pnlPct.toFixed(1)}%. Tahan dan pasang trailing stop sekitar ${fmt(trail)}.` : `Sinyal HOLD, posisi ${pnlPct.toFixed(1)}%. Tahan dan pantau level support ${fmt(a.plan.support)}.` };
  }
  function fmt(n) { return Math.round(n).toLocaleString('id-ID'); }

  return {
    LOT, DEFAULT_WEIGHTS, DEFAULT_OPTS, SECTOR_BENCH, SECTORS, SIGNALS,
    tick, roundTick, sma, ema, rsi, macd, bollinger, stoch, atr, obv,
    resolveFund, analyze, advise, signalFromTotal, scoreNews
  };
});
