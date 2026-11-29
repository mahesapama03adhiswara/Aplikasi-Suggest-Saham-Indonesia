/* api.js — Lapisan data. Dua adapter dengan antarmuka sama:
 *  - Remote : Google Apps Script + Google Spreadsheet (mode produksi)
 *  - Local  : localStorage (mode demo, tanpa server)
 */
(function (root) {
  'use strict';

  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} }
  };
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id' + Date.now() + Math.random().toString(16).slice(2));

  function getUrl() { return (LS.get('ihsg.apiUrl', null) || (root.APP_CONFIG && root.APP_CONFIG.API_URL) || '').trim(); }
  function setUrl(u) { u ? LS.set('ihsg.apiUrl', u.trim()) : LS.del('ihsg.apiUrl'); }
  const isRemote = () => !!getUrl();

  /* ---------- Remote ---------- */
  async function call(action, payload) {
    const url = getUrl();
    let res;
    try {
      res = await fetch(url, {
        method: 'POST',
        // text/plain menghindari preflight CORS pada Apps Script
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(Object.assign({ action, token: LS.get('ihsg.token', null) }, payload || {})),
        redirect: 'follow'
      });
    } catch (e) { throw new Error('Tidak dapat terhubung ke server. Periksa koneksi internet & URL server.'); }
    let j;
    try { j = await res.json(); } catch (e) { throw new Error('Respons server tidak valid. Pastikan Web App di-deploy dengan akses "Anyone".'); }
    if (!j.ok) {
      if (/login|Sesi/i.test(j.error || '')) LS.del('ihsg.token');
      throw new Error(j.error || 'Terjadi kesalahan');
    }
    return j.data;
  }

  const toCandles = a => a.map(r => ({ t: r[0] * 1000, o: r[1], h: r[2], l: r[3], c: r[4], v: r[5] }));

  const Remote = {
    mode: 'remote',
    async register(p) { return call('register', p); },
    async login(p) { const d = await call('login', p); LS.set('ihsg.token', d.token); return d.user; },
    async logout() { try { await call('logout'); } catch (e) {} LS.del('ihsg.token'); },
    async me() { if (!LS.get('ihsg.token', null)) return null; try { return await call('me'); } catch (e) { return null; } },
    getPortfolio: () => call('getPortfolio'),
    savePosition: position => call('savePosition', { position }),
    deletePosition: id => call('deletePosition', { id }),
    getWatchlist: () => call('getWatchlist'),
    toggleWatch: ticker => call('toggleWatch', { ticker }),
    getFundamentals: () => call('getFundamentals'),
    saveFundamental: fund => call('saveFundamental', { fund }),
    deleteFundamental: ticker => call('deleteFundamental', { ticker }),
    getSettings: () => call('getSettings'),
    saveSettings: settings => call('saveSettings', { settings }),
    async prices(tickers) {
      const out = {};
      for (let i = 0; i < tickers.length; i += 20) {
        const d = await call('prices', { tickers: tickers.slice(i, i + 20) });
        Object.keys(d).forEach(t => { out[t] = d[t].error ? { error: d[t].error } : { source: d[t].source, candles: toCandles(d[t].candles) }; });
      }
      return out;
    },
    async news(tickers, names) {
      const d = await call('news', { tickers, names });
      const out = {};
      Object.keys(d).forEach(t => {
        out[t] = d[t].error ? { error: d[t].error } : { items: d[t].items.map(r => ({ title: r[0], link: r[1], t: r[2], source: r[3] })) };
      });
      return out;
    },
    async ping() { return call('ping'); }
  };

  /* ---------- Local (demo) ---------- */
  async function sha(s) {
    if (root.crypto && crypto.subtle) {
      const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
      return Array.from(new Uint8Array(b)).map(x => x.toString(16).padStart(2, '0')).join('');
    }
    let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return String(h);
  }
  const cur = () => LS.get('ihsg.local.session', null);
  const need = () => { const u = cur(); if (!u) throw new Error('Belum login'); return u.id; };
  const key = (n) => `ihsg.local.${n}.${need()}`;

  const Local = {
    mode: 'local',
    async register({ username, email, password }) {
      username = String(username || '').trim(); email = String(email || '').trim();
      if (!/^[a-zA-Z0-9_.]{3,24}$/.test(username)) throw new Error('Username 3–24 karakter (huruf, angka, _ atau .)');
      if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Format email tidak valid');
      if (String(password || '').length < 8) throw new Error('Password minimal 8 karakter');
      const users = LS.get('ihsg.local.users', []);
      if (users.some(u => u.username.toLowerCase() === username.toLowerCase())) throw new Error('Username sudah dipakai');
      const salt = uid();
      users.push({ id: uid(), username, email, salt, hash: await sha(salt + ':' + password), createdAt: new Date().toISOString() });
      LS.set('ihsg.local.users', users);
      return { registered: true };
    },
    async login({ username, password }) {
      const q = String(username || '').trim().toLowerCase();
      const u = LS.get('ihsg.local.users', []).find(x => x.username.toLowerCase() === q);
      if (!u || (await sha(u.salt + ':' + password)) !== u.hash) throw new Error('Username atau password salah');
      const s = { id: u.id, username: u.username, email: u.email };
      LS.set('ihsg.local.session', s);
      return s;
    },
    async logout() { LS.del('ihsg.local.session'); },
    async me() { return cur(); },
    async getPortfolio() { return LS.get(key('portfolio'), []); },
    async savePosition(p) {
      const t = String(p.ticker || '').trim().toUpperCase();
      if (!/^[A-Z]{4,5}$/.test(t)) throw new Error('Kode saham harus 4–5 huruf, mis. BBCA');
      const lot = Math.floor(Number(p.lot)), avg = Number(p.avgPrice);
      if (!(lot > 0)) throw new Error('Jumlah lot harus bilangan bulat > 0');
      if (!(avg > 0)) throw new Error('Harga rata-rata harus > 0');
      const list = LS.get(key('portfolio'), []);
      const ex = list.find(x => (p.id && x.id === p.id) || (!p.id && x.ticker === t));
      const obj = { id: ex ? ex.id : uid(), ticker: t, lot, avgPrice: avg, note: String(p.note || '').slice(0, 200), updatedAt: new Date().toISOString() };
      if (ex) Object.assign(ex, obj); else list.push(obj);
      LS.set(key('portfolio'), list);
      return obj;
    },
    async deletePosition(id) { LS.set(key('portfolio'), LS.get(key('portfolio'), []).filter(x => x.id !== id)); return { deleted: true }; },
    async getWatchlist() { return LS.get(key('watch'), []); },
    async toggleWatch(t) {
      let w = LS.get(key('watch'), []);
      const on = !w.includes(t);
      w = on ? w.concat(t) : w.filter(x => x !== t);
      LS.set(key('watch'), w);
      return { watched: on };
    },
    async getFundamentals() { return LS.get(key('fund'), {}); },
    async saveFundamental(f) {
      const all = LS.get(key('fund'), {});
      all[String(f.ticker).toUpperCase()] = Object.assign({}, f, { updatedAt: new Date().toISOString() });
      LS.set(key('fund'), all);
      return { saved: true };
    },
    async deleteFundamental(t) { const all = LS.get(key('fund'), {}); delete all[t]; LS.set(key('fund'), all); return { deleted: true }; },
    async getSettings() { return LS.get(key('settings'), {}); },
    async saveSettings(s) { LS.set(key('settings'), s); return { saved: true }; },
    async prices(tickers) {
      const out = {};
      tickers.forEach(t => {
        const c = root.Demo.candles(t, 260);
        out[t] = c ? { source: 'demo', candles: c } : { error: 'Mode demo hanya mendukung emiten contoh. Hubungkan Google Sheets untuk ticker lain.' };
      });
      return out;
    },
    async news(tickers) {
      const out = {};
      tickers.forEach(t => { out[t] = { error: 'Berita hanya tersedia setelah aplikasi terhubung ke Google Sheets (server mengambil berita).' }; });
      return out;
    },
    async ping() { return { pong: true }; }
  };

  root.API = {
    get: () => (isRemote() ? Remote : Local),
    isRemote, getUrl, setUrl,
    clearLocal() { Object.keys(localStorage).filter(k => k.startsWith('ihsg.local.')).forEach(k => localStorage.removeItem(k)); }
  };
})(typeof self !== 'undefined' ? self : this);
