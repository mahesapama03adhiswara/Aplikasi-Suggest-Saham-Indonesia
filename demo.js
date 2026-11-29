/* demo.js — Data SIMULASI untuk mode demo + contoh fundamental (ILUSTRASI).
 * Harga di sini dibangkitkan acak (deterministik per kode) — BUKAN harga pasar.
 * Angka fundamental juga hanya contoh agar fitur dapat dicoba.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Demo = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // [kode, nama, sektor, harga, eps, bvps, dps, npm%, der, epsGrowth%, revGrowth%, volume harian (juta lembar)]
  const ROWS = [
    ['BBCA', 'Bank Central Asia', 'Bank', 9000, 480, 2000, 300, 40, null, 8, 6, 80],
    ['BBRI', 'Bank Rakyat Indonesia', 'Bank', 4000, 380, 2400, 270, 25, null, 3, 5, 150],
    ['BMRI', 'Bank Mandiri', 'Bank', 5000, 650, 3300, 400, 30, null, 5, 7, 70],
    ['BBNI', 'Bank Negara Indonesia', 'Bank', 4300, 700, 4300, 300, 28, null, 4, 5, 40],
    ['BRIS', 'Bank Syariah Indonesia', 'Bank', 2800, 190, 1300, 20, 22, null, 12, 14, 30],
    ['TLKM', 'Telkom Indonesia', 'Telekomunikasi', 3000, 220, 1250, 170, 17, 0.9, -2, 2, 100],
    ['ASII', 'Astra International', 'Otomotif', 5000, 700, 5200, 340, 11, 0.8, 1, 2, 40],
    ['UNTR', 'United Tractors', 'Tambang', 25000, 3600, 21000, 2000, 12, 0.4, -5, -3, 3],
    ['ICBP', 'Indofood CBP', 'Konsumer', 11000, 650, 5500, 300, 12, 0.5, 6, 7, 6],
    ['INDF', 'Indofood Sukses Makmur', 'Konsumer', 7000, 1000, 8000, 300, 8, 0.7, 5, 4, 10],
    ['UNVR', 'Unilever Indonesia', 'Konsumer', 2000, 120, 150, 110, 12, 2.5, -10, -4, 15],
    ['KLBF', 'Kalbe Farma', 'Kesehatan', 1400, 80, 700, 40, 13, 0.2, 4, 5, 40],
    ['MYOR', 'Mayora Indah', 'Konsumer', 2300, 100, 750, 40, 7, 0.6, 5, 6, 10],
    ['ADRO', 'Adaro Andalan Indonesia', 'Energi', 2500, 400, 2800, 200, 18, 0.5, -20, -10, 50],
    ['PTBA', 'Bukit Asam', 'Energi', 2800, 400, 1800, 250, 13, 0.5, -15, -5, 20],
    ['ITMG', 'Indo Tambangraya Megah', 'Energi', 25000, 3500, 28000, 3000, 12, 0.3, -18, -8, 1],
    ['ANTM', 'Aneka Tambang', 'Tambang', 2800, 130, 1100, 40, 9, 0.4, 15, 12, 80],
    ['INCO', 'Vale Indonesia', 'Tambang', 4000, 120, 4300, 30, 9, 0.1, -5, -2, 10],
    ['MDKA', 'Merdeka Copper Gold', 'Tambang', 2200, 30, 600, 0, 4, 0.9, 40, 20, 60],
    ['MEDC', 'Medco Energi', 'Energi', 1400, 220, 1800, 0, 10, 1.6, 5, 6, 40],
    ['PGAS', 'Perusahaan Gas Negara', 'Energi', 1600, 160, 1500, 90, 8, 0.6, 2, 1, 30],
    ['CPIN', 'Charoen Pokphand Indonesia', 'Konsumer', 4800, 300, 2000, 120, 7, 0.4, 6, 5, 15],
    ['SMGR', 'Semen Indonesia', 'Semen & Material', 3500, 230, 4200, 50, 3, 0.7, -30, -4, 10],
    ['INTP', 'Indocement', 'Semen & Material', 7000, 650, 9000, 300, 8, 0.2, 3, 2, 2],
    ['GOTO', 'GoTo Gojek Tokopedia', 'Teknologi', 70, -5, 40, 0, -50, 0.1, 10, 8, 800],
    ['AMRT', 'Sumber Alfaria Trijaya', 'Ritel', 2300, 100, 400, 20, 3, 1.2, 15, 11, 40],
    ['MAPI', 'Mitra Adiperkasa', 'Ritel', 1500, 130, 600, 15, 6, 1.0, 10, 12, 30],
    ['TOWR', 'Sarana Menara Nusantara', 'Infrastruktur', 600, 55, 350, 20, 18, 2.5, 5, 6, 20],
    ['BSDE', 'Bumi Serpong Damai', 'Properti', 1000, 150, 2000, 0, 25, 0.4, 10, 8, 30],
    ['CTRA', 'Ciputra Development', 'Properti', 1100, 110, 1100, 15, 15, 0.8, 8, 7, 20],
    ['PWON', 'Pakuwon Jati', 'Properti', 450, 40, 500, 10, 25, 0.5, 6, 5, 30]
  ];

  const LIST = ROWS.map(r => ({ code: r[0], name: r[1], sector: r[2], price: r[3], volM: r[11] }));
  const BY = {};
  ROWS.forEach(r => { BY[r[0]] = { code: r[0], name: r[1], sector: r[2], price: r[3], volM: r[11] }; });

  // Fundamental contoh (ILUSTRASI)
  const SEED_FUND = {};
  ROWS.forEach(r => {
    SEED_FUND[r[0]] = {
      sector: r[2], eps: r[4], bvps: r[5], dps: r[6], roe: '', npm: r[7], der: r[8] == null ? '' : r[8],
      epsGrowth: r[9], revGrowth: r[10], _illustrative: true
    };
  });

  function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; }
  function rng(seed) {
    return function () {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function tick(p) { return p < 200 ? 1 : p < 500 ? 2 : p < 2000 ? 5 : p < 5000 ? 10 : 25; }
  const rt = p => Math.max(1, Math.round(p / tick(p)) * tick(p));

  function candles(code, n, endDate) {
    const row = BY[code];
    if (!row) return null;
    n = n || 260;
    const r = rng(hash(code));
    const g = () => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r());
    let drift = (r() - 0.5) * 0.002, vol = 0.011 + r() * 0.012, p = 1;
    const raw = [];
    for (let i = 0; i < n; i++) {
      if (r() < 0.025) drift = (r() - 0.5) * 0.004;
      const ret = drift + vol * g();
      p *= Math.exp(ret);
      raw.push({ p, ret });
    }
    const scale = row.price / raw[n - 1].p;
    // tanggal hari kerja mundur dari endDate
    const d = new Date(endDate || Date.now());
    d.setHours(0, 0, 0, 0);
    const days = [];
    while (days.length < n) {
      const wd = d.getDay();
      if (wd !== 0 && wd !== 6) days.unshift(d.getTime());
      d.setDate(d.getDate() - 1);
    }
    const out = [];
    let prevC = rt(raw[0].p * scale);
    for (let i = 0; i < n; i++) {
      const cl = rt(raw[i].p * scale);
      const op = rt(prevC * (1 + (r() - 0.5) * vol * 0.6));
      const hi = Math.max(rt(Math.max(op, cl) * (1 + Math.abs(g()) * vol * 0.45)), op, cl);
      const lo = Math.min(rt(Math.min(op, cl) * (1 - Math.abs(g()) * vol * 0.45)), op, cl);
      const act = 1 + Math.min(4, Math.abs(raw[i].ret) / vol * 0.8);
      const vv = Math.round(row.volM * 1e6 * (0.55 + 0.9 * r()) * act / 2.2 / 100) * 100;
      out.push({ t: days[i], o: op, h: hi, l: lo, c: cl, v: Math.max(100, vv) });
      prevC = cl;
    }
    return out;
  }

  return { LIST, BY, SEED_FUND, candles };
});
