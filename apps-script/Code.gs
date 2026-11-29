/**
 * IHSG Signal — Backend Google Apps Script (database = Google Spreadsheet)
 *
 * Pasang di: Spreadsheet > Extensions > Apps Script (script "bound" ke spreadsheet).
 * Deploy  : Deploy > New deployment > Web app
 *           Execute as: Me | Who has access: Anyone
 * Lalu salin URL "/exec" ke aplikasi (Pengaturan Server).
 *
 * Sheet dibuat otomatis: Users, Sessions, Portfolio, Watchlist, Fundamental, Settings.
 * Password disimpan sebagai hash (SHA-256 + salt + iterasi). Token sesi disimpan sebagai hash.
 */

var SHEETS = {
  Users: ['id', 'username', 'email', 'salt', 'hash', 'createdAt'],
  Sessions: ['tokenHash', 'userId', 'expires'],
  Portfolio: ['id', 'userId', 'ticker', 'lot', 'avgPrice', 'note', 'updatedAt'],
  Watchlist: ['userId', 'ticker'],
  Fundamental: ['userId', 'ticker', 'sector', 'eps', 'bvps', 'dps', 'roe', 'npm', 'der', 'epsGrowth', 'revGrowth', 'updatedAt'],
  Settings: ['userId', 'json']
};
var SESSION_DAYS = 14;
var HASH_ROUNDS = 500;
var MAX_TICKERS_PER_CALL = 25;
var MAX_GF_FALLBACK = 3; // maksimal ticker via GOOGLEFINANCE per panggilan (lambat)

/* ================= Entry point ================= */

function doGet() {
  return json_({ ok: true, app: 'IHSG Signal API', time: new Date().toISOString() });
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var action = String(body.action || '');
    var writes = ['register', 'login', 'logout', 'savePosition', 'deletePosition', 'toggleWatch', 'saveFundamental', 'deleteFundamental', 'saveSettings'];
    if (writes.indexOf(action) >= 0) lock.waitLock(20000);

    var pub = { register: register_, login: login_, ping: function () { return { pong: true }; } };
    if (pub[action]) return json_({ ok: true, data: pub[action](body) });

    var uid = auth_(body.token);
    var priv = {
      logout: logout_, me: me_, getPortfolio: getPortfolio_, savePosition: savePosition_, deletePosition: deletePosition_,
      getWatchlist: getWatchlist_, toggleWatch: toggleWatch_, getFundamentals: getFundamentals_, saveFundamental: saveFundamental_,
      deleteFundamental: deleteFundamental_, getSettings: getSettings_, saveSettings: saveSettings_, prices: prices_, news: news_
    };
    if (!priv[action]) throw new Error('Aksi tidak dikenal');
    return json_({ ok: true, data: priv[action](uid, body) });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/* ================= Helper sheet ================= */

function setup() { // jalankan sekali dari editor untuk membuat semua sheet & memberi izin
  Object.keys(SHEETS).forEach(function (n) { sheet_(n); });
  var def = SpreadsheetApp.getActive().getSheetByName('Sheet1');
  if (def && def.getLastRow() === 0 && SpreadsheetApp.getActive().getSheets().length > 1) SpreadsheetApp.getActive().deleteSheet(def);
  Logger.log('Setup selesai. Sheet: ' + Object.keys(SHEETS).join(', '));
}

function sheet_(name) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.appendRow(SHEETS[name]);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, SHEETS[name].length).setFontWeight('bold').setBackground('#e8eefc');
    sh.getRange(2, 1, sh.getMaxRows() - 1, SHEETS[name].length).setNumberFormat('@'); // teks agar "007" tidak jadi angka
  }
  return sh;
}

function rows_(name) {
  var sh = sheet_(name), v = sh.getDataRange().getValues();
  var head = v.shift();
  return v.map(function (r, i) {
    var o = { _row: i + 2 };
    head.forEach(function (k, j) { o[k] = r[j]; });
    return o;
  }).filter(function (o) { return o[head[0]] !== '' && o[head[0]] !== null; });
}

function appendObj_(name, obj) {
  var sh = sheet_(name);
  sh.appendRow(SHEETS[name].map(function (k) { return obj[k] === undefined ? '' : obj[k]; }));
}

function updateRow_(name, row, obj) {
  var sh = sheet_(name);
  sh.getRange(row, 1, 1, SHEETS[name].length).setValues([SHEETS[name].map(function (k) { return obj[k] === undefined ? '' : obj[k]; })]);
}

function deleteRow_(name, row) { sheet_(name).deleteRow(row); }

/* ================= Keamanan ================= */

function b64_(bytes) { return Utilities.base64Encode(bytes); }

function hashPw_(pw, salt) {
  var h = salt + ':' + pw;
  for (var i = 0; i < HASH_ROUNDS; i++) h = b64_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h));
  return h;
}

function hashToken_(t) { return b64_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'tok:' + t)); }

function newToken_() { return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''); }

function auth_(token) {
  if (!token) throw new Error('Belum login');
  var th = hashToken_(String(token)), now = Date.now();
  var rows = rows_('Sessions');
  for (var i = 0; i < rows.length; i++) {
    if (rows[i].tokenHash === th) {
      if (Number(rows[i].expires) < now) throw new Error('Sesi berakhir, silakan login lagi');
      return String(rows[i].userId);
    }
  }
  throw new Error('Sesi tidak valid, silakan login lagi');
}

function cleanSessions_() {
  var sh = sheet_('Sessions'), v = sh.getDataRange().getValues(), now = Date.now();
  for (var i = v.length - 1; i >= 1; i--) if (Number(v[i][2]) < now) sh.deleteRow(i + 1);
}

/* ================= Akun ================= */

function register_(b) {
  var username = String(b.username || '').trim(), email = String(b.email || '').trim(), pw = String(b.password || '');
  if (!/^[a-zA-Z0-9_.]{3,24}$/.test(username)) throw new Error('Username 3–24 karakter (huruf, angka, _ atau .)');
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Format email tidak valid');
  if (pw.length < 8) throw new Error('Password minimal 8 karakter');
  var users = rows_('Users');
  for (var i = 0; i < users.length; i++) {
    if (String(users[i].username).toLowerCase() === username.toLowerCase()) throw new Error('Username sudah dipakai');
  }
  var salt = Utilities.getUuid();
  appendObj_('Users', { id: Utilities.getUuid(), username: username, email: email, salt: salt, hash: hashPw_(pw, salt), createdAt: new Date().toISOString() });
  return { registered: true };
}

function login_(b) {
  var username = String(b.username || '').trim(), pw = String(b.password || '');
  var cache = CacheService.getScriptCache(), key = 'fail_' + username.toLowerCase();
  var fails = Number(cache.get(key) || 0);
  if (fails >= 5) throw new Error('Terlalu banyak percobaan gagal. Coba lagi dalam 10 menit.');
  var users = rows_('Users'), u = null;
  for (var i = 0; i < users.length; i++) {
    if (String(users[i].username).toLowerCase() === username.toLowerCase()) { u = users[i]; break; }
  }
  if (!u || hashPw_(pw, String(u.salt)) !== String(u.hash)) {
    cache.put(key, String(fails + 1), 600);
    throw new Error('Username atau password salah');
  }
  cache.remove(key);
  cleanSessions_();
  var token = newToken_();
  appendObj_('Sessions', { tokenHash: hashToken_(token), userId: u.id, expires: Date.now() + SESSION_DAYS * 86400000 });
  return { token: token, user: { id: u.id, username: u.username, email: u.email } };
}

function logout_(uid, b) {
  var th = hashToken_(String(b.token)), rows = rows_('Sessions');
  rows.forEach(function (r) { if (r.tokenHash === th) deleteRow_('Sessions', r._row); });
  return { loggedOut: true };
}

function me_(uid) {
  var u = rows_('Users').filter(function (r) { return String(r.id) === uid; })[0];
  if (!u) throw new Error('Akun tidak ditemukan');
  return { id: u.id, username: u.username, email: u.email };
}

/* ================= Portofolio ================= */

function validTicker_(t) {
  t = String(t || '').trim().toUpperCase();
  if (!/^[A-Z]{4,5}$/.test(t)) throw new Error('Kode saham harus 4–5 huruf, mis. BBCA');
  return t;
}

function getPortfolio_(uid) {
  return rows_('Portfolio').filter(function (r) { return String(r.userId) === uid; }).map(function (r) {
    return { id: r.id, ticker: r.ticker, lot: Number(r.lot), avgPrice: Number(r.avgPrice), note: r.note, updatedAt: r.updatedAt };
  });
}

function savePosition_(uid, b) {
  var p = b.position || {}, ticker = validTicker_(p.ticker), lot = Math.floor(Number(p.lot)), avg = Number(p.avgPrice);
  if (!(lot > 0) || lot > 100000000) throw new Error('Jumlah lot harus bilangan bulat > 0');
  if (!(avg > 0)) throw new Error('Harga rata-rata harus > 0');
  var note = String(p.note || '').slice(0, 200);
  var rows = rows_('Portfolio').filter(function (r) { return String(r.userId) === uid; });
  var ex = null;
  rows.forEach(function (r) { if ((p.id && r.id === p.id) || (!p.id && r.ticker === ticker)) ex = r; });
  var obj = { id: ex ? ex.id : Utilities.getUuid(), userId: uid, ticker: ticker, lot: lot, avgPrice: avg, note: note, updatedAt: new Date().toISOString() };
  if (ex) updateRow_('Portfolio', ex._row, obj); else appendObj_('Portfolio', obj);
  return { id: obj.id, ticker: ticker, lot: lot, avgPrice: avg, note: note, updatedAt: obj.updatedAt };
}

function deletePosition_(uid, b) {
  rows_('Portfolio').forEach(function (r) { if (String(r.userId) === uid && r.id === b.id) deleteRow_('Portfolio', r._row); });
  return { deleted: true };
}

/* ================= Watchlist ================= */

function getWatchlist_(uid) {
  return rows_('Watchlist').filter(function (r) { return String(r.userId) === uid; }).map(function (r) { return r.ticker; });
}

function toggleWatch_(uid, b) {
  var t = validTicker_(b.ticker), found = null;
  rows_('Watchlist').forEach(function (r) { if (String(r.userId) === uid && r.ticker === t) found = r; });
  if (found) { deleteRow_('Watchlist', found._row); return { watched: false }; }
  appendObj_('Watchlist', { userId: uid, ticker: t });
  return { watched: true };
}

/* ================= Fundamental (per akun) ================= */

function getFundamentals_(uid) {
  var out = {};
  rows_('Fundamental').forEach(function (r) {
    if (String(r.userId) !== uid) return;
    out[r.ticker] = { sector: r.sector, eps: r.eps, bvps: r.bvps, dps: r.dps, roe: r.roe, npm: r.npm, der: r.der, epsGrowth: r.epsGrowth, revGrowth: r.revGrowth, updatedAt: r.updatedAt };
  });
  return out;
}

function numOrBlank_(x) { return (x === '' || x === null || x === undefined || !isFinite(Number(x))) ? '' : Number(x); }

function saveFundamental_(uid, b) {
  var f = b.fund || {}, t = validTicker_(f.ticker);
  var obj = {
    userId: uid, ticker: t, sector: String(f.sector || 'Lainnya').slice(0, 40),
    eps: numOrBlank_(f.eps), bvps: numOrBlank_(f.bvps), dps: numOrBlank_(f.dps), roe: numOrBlank_(f.roe), npm: numOrBlank_(f.npm),
    der: numOrBlank_(f.der), epsGrowth: numOrBlank_(f.epsGrowth), revGrowth: numOrBlank_(f.revGrowth), updatedAt: new Date().toISOString()
  };
  var ex = null;
  rows_('Fundamental').forEach(function (r) { if (String(r.userId) === uid && r.ticker === t) ex = r; });
  if (ex) updateRow_('Fundamental', ex._row, obj); else appendObj_('Fundamental', obj);
  return { saved: true };
}

function deleteFundamental_(uid, b) {
  var t = validTicker_(b.ticker);
  rows_('Fundamental').forEach(function (r) { if (String(r.userId) === uid && r.ticker === t) deleteRow_('Fundamental', r._row); });
  return { deleted: true };
}

/* ================= Pengaturan ================= */

function getSettings_(uid) {
  var r = rows_('Settings').filter(function (x) { return String(x.userId) === uid; })[0];
  try { return r ? JSON.parse(r.json) : {}; } catch (e) { return {}; }
}

function saveSettings_(uid, b) {
  var s = b.settings || {}, str = JSON.stringify(s);
  if (str.length > 2000) throw new Error('Pengaturan terlalu besar');
  var ex = rows_('Settings').filter(function (x) { return String(x.userId) === uid; })[0];
  if (ex) updateRow_('Settings', ex._row, { userId: uid, json: str }); else appendObj_('Settings', { userId: uid, json: str });
  return { saved: true };
}

/* ================= Harga (Yahoo Finance → fallback GOOGLEFINANCE) ================= */

function prices_(uid, b) {
  var list = (b.tickers || []).map(validTicker_).filter(function (t, i, a) { return a.indexOf(t) === i; });
  if (!list.length) return {};
  if (list.length > MAX_TICKERS_PER_CALL) throw new Error('Maksimal ' + MAX_TICKERS_PER_CALL + ' ticker per permintaan');
  var cache = CacheService.getScriptCache(), out = {}, need = [];
  list.forEach(function (t) {
    var c = cache.get('px_' + t);
    if (c) { try { out[t] = JSON.parse(c); return; } catch (e) {} }
    need.push(t);
  });
  if (need.length) {
    var reqs = need.map(function (t) {
      return { url: 'https://query1.finance.yahoo.com/v8/finance/chart/' + t + '.JK?range=1y&interval=1d', muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' } };
    });
    var res = [];
    try { res = UrlFetchApp.fetchAll(reqs); } catch (e) {}
    need.forEach(function (t, i) {
      try {
        if (res[i] && res[i].getResponseCode() === 200) {
          var cs = parseYahoo_(JSON.parse(res[i].getContentText()));
          if (cs.length > 30) out[t] = { source: 'yahoo', candles: cs };
        }
      } catch (e) {}
    });
    var gf = 0;
    need.forEach(function (t) {
      if (!out[t] && gf < MAX_GF_FALLBACK) {
        gf++;
        try { var cs = viaGoogleFinance_(t); if (cs.length > 30) out[t] = { source: 'googlefinance', candles: cs }; } catch (e) {}
      }
      if (out[t]) { try { cache.put('px_' + t, JSON.stringify(out[t]), 600); } catch (e) {} }
      else out[t] = { error: 'Data harga tidak tersedia untuk ' + t };
    });
  }
  return out;
}

// format kandel ringkas: [epochDetik, open, high, low, close, volume]
function parseYahoo_(j) {
  var r = j.chart.result[0], ts = r.timestamp || [], q = r.indicators.quote[0], out = [];
  for (var i = 0; i < ts.length; i++) {
    var o = q.open[i], h = q.high[i], l = q.low[i], c = q.close[i], v = q.volume[i];
    if (c == null || o == null || h == null || l == null) continue;
    out.push([ts[i], round2_(o), round2_(h), round2_(l), round2_(c), v || 0]);
  }
  return out;
}

function viaGoogleFinance_(t) {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), sh = ss.getSheetByName('_gf') || ss.insertSheet('_gf');
  sh.hideSheet();
  sh.clear();
  sh.getRange('A1').setFormula('=GOOGLEFINANCE("IDX:' + t + '","all",TODAY()-370,TODAY(),"DAILY")');
  SpreadsheetApp.flush();
  var vals = [];
  for (var k = 0; k < 6; k++) {
    Utilities.sleep(800);
    vals = sh.getDataRange().getValues();
    if (vals.length > 1 && vals[1][0] instanceof Date) break;
  }
  var out = [];
  for (var i = 1; i < vals.length; i++) {
    var r = vals[i];
    if (!(r[0] instanceof Date) || !(r[4] > 0)) continue;
    out.push([Math.floor(r[0].getTime() / 1000), round2_(r[1]), round2_(r[2]), round2_(r[3]), round2_(r[4]), Number(r[5]) || 0]);
  }
  sh.clear();
  return out;
}

function round2_(x) { return Math.round(Number(x) * 100) / 100; }

/* ================= Berita (Google News RSS) =================
 * Server hanya mengambil judul/tautan/tanggal/sumber. Penilaian sentimen dilakukan di aplikasi (engine.js).
 * Hasil per ticker: { items: [[judul, tautan, epochMs, sumber], ...] } atau { error }.
 */
var NEWS_MAX_TICKERS = 5;
var NEWS_MAX_ITEMS = 20;

function news_(uid, b) {
  var list = (b.tickers || []).map(validTicker_).filter(function (t, i, a) { return a.indexOf(t) === i; }).slice(0, NEWS_MAX_TICKERS);
  var names = b.names || {}, cache = CacheService.getScriptCache(), out = {}, need = [];
  list.forEach(function (t) {
    var c = cache.get('nw_' + t);
    if (c) { try { out[t] = JSON.parse(c); return; } catch (e) {} }
    need.push(t);
  });
  if (need.length) {
    var reqs = need.map(function (t) {
      var nm = String(names[t] || '').replace(/["<>]/g, '').trim().slice(0, 60);
      var q = (nm ? '("' + t + '" OR "' + nm + '")' : '"' + t + '"') + ' saham when:30d';
      return { url: 'https://news.google.com/rss/search?q=' + encodeURIComponent(q) + '&hl=id&gl=ID&ceid=ID:id', muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' } };
    });
    var res = [];
    try { res = UrlFetchApp.fetchAll(reqs); } catch (e) {}
    need.forEach(function (t, i) {
      try {
        if (res[i] && res[i].getResponseCode() === 200) {
          out[t] = { items: parseNews_(res[i].getContentText()) };
          try { cache.put('nw_' + t, JSON.stringify(out[t]), 1800); } catch (e) {}
        } else out[t] = { error: 'Sumber berita tidak merespons (kode ' + (res[i] ? res[i].getResponseCode() : '-') + ')' };
      } catch (e) { out[t] = { error: 'Gagal membaca berita: ' + e.message }; }
    });
  }
  return out;
}

function parseNews_(xmlText) {
  var ch = XmlService.parse(xmlText).getRootElement().getChild('channel');
  var items = ch ? ch.getChildren('item') : [], out = [], seen = {};
  items.forEach(function (it) {
    var title = String(it.getChildText('title') || '').trim(), link = String(it.getChildText('link') || ''), src = '';
    var s = it.getChild('source'); if (s) src = String(s.getText() || '').trim();
    if (src && title.slice(-(src.length + 3)) === ' - ' + src) title = title.slice(0, -(src.length + 3)).trim();
    var ms = Date.parse(it.getChildText('pubDate') || '');
    var key = title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 60);
    if (!title || !/^https?:\/\//.test(link) || seen[key]) return;
    seen[key] = 1;
    out.push([title, link, isFinite(ms) ? ms : 0, src]);
  });
  out.sort(function (a, b) { return b[2] - a[2]; });
  return out.slice(0, NEWS_MAX_ITEMS);
}
