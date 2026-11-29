/* chart.js — Chart candlestick ringan berbasis <canvas> (tanpa library eksternal).
 * Panel: Harga (candle + SMA20/50/200 + Bollinger + level stop/target), Volume, RSI, MACD.
 * Crosshair + tooltip OHLCV saat disentuh/diarahkan.
 */
(function (root) {
  'use strict';
  const COL = {
    up: '#22c55e', down: '#ef4444', grid: 'rgba(148,163,184,.13)', text: '#8b9bb8', strong: '#e6edf7',
    sma20: '#f59e0b', sma50: '#38bdf8', sma200: '#a78bfa', bb: 'rgba(148,163,184,.55)',
    macd: '#38bdf8', sig: '#f59e0b', rsi: '#a78bfa', tipBg: 'rgba(11,18,32,.92)'
  };
  const fmt = n => Math.round(n).toLocaleString('id-ID');
  const dfmt = (t, long) => new Date(t).toLocaleDateString('id-ID', long ? { day: '2-digit', month: 'short', year: 'numeric' } : { day: '2-digit', month: 'short' });

  function create(canvas) {
    const ctx = canvas.getContext('2d');
    let st = { candles: [], ind: null, levels: [], show: {}, bars: 120 };
    let hover = -1, ro = null;

    function setData(d) { st = Object.assign(st, d); hover = -1; draw(); }

    function resize() {
      const r = canvas.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.round(r.width * dpr));
      canvas.height = Math.max(1, Math.round(r.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw();
    }

    function draw() {
      const W = canvas.clientWidth, H = canvas.clientHeight;
      ctx.clearRect(0, 0, W, H);
      const all = st.candles;
      if (!all.length || !st.ind || W < 50) return;
      const n = all.length, m = Math.min(st.bars, n), s0 = n - m;
      const cs = all.slice(s0);
      const padL = 6, padR = 56, padT = 6, padB = 18, gap = 8;
      const plotW = W - padL - padR, step = plotW / m, bw = Math.max(1, step * 0.68);
      const x = k => padL + (k + 0.5) * step;
      const show = st.show;

      // tata letak panel
      const panels = [{ id: 'price', w: 6 }, { id: 'vol', w: 1.5 }];
      if (show.rsi) panels.push({ id: 'rsi', w: 1.6 });
      if (show.macd) panels.push({ id: 'macd', w: 1.6 });
      const totalW = panels.reduce((a, p) => a + p.w, 0);
      const avail = H - padT - padB - gap * (panels.length - 1);
      let y0 = padT;
      panels.forEach(p => { p.y = y0; p.h = avail * p.w / totalW; y0 += p.h + gap; });
      const P = {}; panels.forEach(p => P[p.id] = p);

      const sl = a => a.slice(s0);
      const ind = st.ind;
      const s20 = sl(ind.sma20), s50 = sl(ind.sma50), s200 = sl(ind.sma200), bbu = sl(ind.bb.upper), bbl = sl(ind.bb.lower);

      function panelFrame(p, lo, hi, ticks, label) {
        ctx.strokeStyle = COL.grid; ctx.fillStyle = COL.text; ctx.lineWidth = 1; ctx.font = '10px system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        const Y = v => p.y + (hi - v) / (hi - lo) * p.h;
        ticks.forEach(v => {
          const yy = Math.round(Y(v)) + .5;
          if (yy < p.y - 1 || yy > p.y + p.h + 1) return;
          ctx.beginPath(); ctx.moveTo(padL, yy); ctx.lineTo(padL + plotW, yy); ctx.stroke();
          ctx.fillText(label(v), padL + plotW + 4, yy);
        });
        ctx.strokeRect(padL + .5, p.y + .5, plotW - 1, p.h - 1);
        return Y;
      }
      const line = (arr, Y, color, w) => {
        ctx.strokeStyle = color; ctx.lineWidth = w || 1.3; ctx.beginPath();
        let on = false;
        arr.forEach((v, k) => { if (v == null) { on = false; return; } const px = x(k), py = Y(v); if (!on) { ctx.moveTo(px, py); on = true; } else ctx.lineTo(px, py); });
        ctx.stroke();
      };
      const niceTicks = (lo, hi, cnt) => {
        const raw = (hi - lo) / cnt, mag = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / mag;
        const stp = (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * mag, out = [];
        for (let v = Math.ceil(lo / stp) * stp; v <= hi; v += stp) out.push(v);
        return out;
      };

      /* --- Harga --- */
      let lo = Infinity, hi = -Infinity;
      cs.forEach(c => { lo = Math.min(lo, c.l); hi = Math.max(hi, c.h); });
      const extra = [];
      if (show.sma20) extra.push(s20); if (show.sma50) extra.push(s50); if (show.sma200) extra.push(s200);
      if (show.bb) extra.push(bbu, bbl);
      extra.forEach(a => a.forEach(v => { if (v != null) { lo = Math.min(lo, v); hi = Math.max(hi, v); } }));
      (st.levels || []).forEach(L => { if (L.y > lo * 0.8 && L.y < hi * 1.25) { lo = Math.min(lo, L.y); hi = Math.max(hi, L.y); } });
      const padv = (hi - lo) * 0.05 || 1; lo -= padv; hi += padv;
      const pp = P.price;
      const Yp = panelFrame(pp, lo, hi, niceTicks(lo, hi, 5), v => fmt(v));
      if (show.bb) { line(bbu, Yp, COL.bb, 1); line(bbl, Yp, COL.bb, 1); }
      cs.forEach((c, k) => {
        const col = c.c >= c.o ? COL.up : COL.down, cx = x(k);
        ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(cx, Yp(c.h)); ctx.lineTo(cx, Yp(c.l)); ctx.stroke();
        const yo = Yp(c.o), yc = Yp(c.c);
        ctx.fillRect(cx - bw / 2, Math.min(yo, yc), bw, Math.max(1, Math.abs(yc - yo)));
      });
      if (show.sma200) line(s200, Yp, COL.sma200);
      if (show.sma50) line(s50, Yp, COL.sma50);
      if (show.sma20) line(s20, Yp, COL.sma20);
      (st.levels || []).forEach(L => {
        const yy = Yp(L.y);
        if (yy < pp.y || yy > pp.y + pp.h) return;
        ctx.save(); ctx.setLineDash([5, 4]); ctx.strokeStyle = L.color; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(padL, yy); ctx.lineTo(padL + plotW, yy); ctx.stroke(); ctx.restore();
        ctx.font = '10px system-ui, sans-serif'; ctx.fillStyle = L.color; ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
        ctx.fillText(L.label + ' ' + fmt(L.y), padL + plotW - 4, yy - 2);
      });
      // legenda
      ctx.font = '10px system-ui, sans-serif'; ctx.textBaseline = 'top'; ctx.textAlign = 'left';
      let lx = padL + 6; const ly = pp.y + 4;
      [['SMA20', 'sma20', s20], ['SMA50', 'sma50', s50], ['SMA200', 'sma200', s200]].forEach(a => {
        if (!show[a[1]]) return;
        const last = a[2][a[2].length - 1];
        const t = a[0] + (last != null ? ' ' + fmt(last) : '');
        ctx.fillStyle = COL[a[1]]; ctx.fillText(t, lx, ly + (hover >= 0 ? 14 : 0)); lx += ctx.measureText(t).width + 10;
      });

      /* --- Volume --- */
      const vp = P.vol, vmax = Math.max.apply(null, cs.map(c => c.v)) * 1.1 || 1;
      const Yv = panelFrame(vp, 0, vmax, [vmax / 1.1 * 0.5], v => (v / 100 >= 1e6 ? (v / 1e8).toFixed(1) + ' jt' : v / 100 >= 1e3 ? Math.round(v / 1e5) + ' rb' : Math.round(v / 100)));
      cs.forEach((c, k) => { ctx.fillStyle = c.c >= c.o ? 'rgba(34,197,94,.55)' : 'rgba(239,68,68,.55)'; ctx.fillRect(x(k) - bw / 2, Yv(c.v), bw, vp.y + vp.h - Yv(c.v)); });
      ctx.fillStyle = COL.text; ctx.textBaseline = 'top'; ctx.textAlign = 'left'; ctx.fillText('Volume (lot)', padL + 6, vp.y + 3);

      /* --- RSI --- */
      if (show.rsi) {
        const rp = P.rsi, r = sl(ind.rsi);
        const Yr = panelFrame(rp, 0, 100, [30, 50, 70], v => v);
        ctx.fillStyle = 'rgba(239,68,68,.06)'; ctx.fillRect(padL, Yr(100), plotW, Yr(70) - Yr(100));
        ctx.fillStyle = 'rgba(34,197,94,.06)'; ctx.fillRect(padL, Yr(30), plotW, Yr(0) - Yr(30));
        line(r, Yr, COL.rsi);
        const lastR = r[hover >= 0 ? hover : r.length - 1];
        ctx.fillStyle = COL.text; ctx.textBaseline = 'top'; ctx.fillText('RSI 14' + (lastR != null ? '  ' + lastR.toFixed(1) : ''), padL + 6, rp.y + 3);
      }
      /* --- MACD --- */
      if (show.macd) {
        const mp = P.macd, ml = sl(ind.macd.line), ms = sl(ind.macd.signal), mh = sl(ind.macd.hist);
        let mx = 0; [ml, ms, mh].forEach(a => a.forEach(v => { if (v != null) mx = Math.max(mx, Math.abs(v)); }));
        mx = (mx || 1) * 1.15;
        const Ym = panelFrame(mp, -mx, mx, [0], () => '0');
        mh.forEach((v, k) => { if (v == null) return; ctx.fillStyle = v >= 0 ? 'rgba(34,197,94,.55)' : 'rgba(239,68,68,.55)'; const a = Ym(0), b = Ym(v); ctx.fillRect(x(k) - bw / 2, Math.min(a, b), bw, Math.max(1, Math.abs(b - a))); });
        line(ml, Ym, COL.macd); line(ms, Ym, COL.sig);
        ctx.fillStyle = COL.text; ctx.textBaseline = 'top'; ctx.fillText('MACD 12,26,9', padL + 6, mp.y + 3);
      }

      /* --- Sumbu X --- */
      ctx.fillStyle = COL.text; ctx.font = '10px system-ui, sans-serif'; ctx.textBaseline = 'top'; ctx.textAlign = 'center';
      const every = Math.max(1, Math.round(m / 6));
      for (let k = Math.floor(every / 2); k < m; k += every) ctx.fillText(dfmt(cs[k].t), x(k), H - padB + 4);

      /* --- Crosshair & tooltip --- */
      if (hover >= 0 && hover < m) {
        const c = cs[hover], cx = x(hover);
        ctx.strokeStyle = 'rgba(230,237,247,.35)'; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(cx, padT); ctx.lineTo(cx, H - padB); ctx.stroke(); ctx.setLineDash([]);
        const prev = hover > 0 ? cs[hover - 1].c : (s0 > 0 ? all[s0 - 1].c : c.o), chg = (c.c - prev) / prev * 100;
        const lines = [dfmt(c.t, true), `O ${fmt(c.o)}  H ${fmt(c.h)}`, `L ${fmt(c.l)}  C ${fmt(c.c)}`, `${chg >= 0 ? '+' : ''}${chg.toFixed(2)}%  Vol ${fmt(c.v / 100)} lot`];
        ctx.font = '11px system-ui, sans-serif';
        const tw = Math.max.apply(null, lines.map(t => ctx.measureText(t).width)) + 14, th = lines.length * 15 + 8;
        let tx = cx + 12; if (tx + tw > padL + plotW) tx = cx - tw - 12;
        const ty = pp.y + 4;
        ctx.fillStyle = COL.tipBg; ctx.strokeStyle = 'rgba(148,163,184,.35)';
        ctx.beginPath(); ctx.rect(tx, ty, tw, th); ctx.fill(); ctx.stroke();
        ctx.textAlign = 'left'; ctx.textBaseline = 'top';
        lines.forEach((t, i) => { ctx.fillStyle = i === 0 ? COL.text : (i === 3 ? (chg >= 0 ? COL.up : COL.down) : COL.strong); ctx.fillText(t, tx + 7, ty + 5 + i * 15); });
      }
    }

    function onMove(e) {
      const r = canvas.getBoundingClientRect(), W = r.width, m = Math.min(st.bars, st.candles.length);
      const plotW = W - 6 - 56, k = Math.floor((e.clientX - r.left - 6) / (plotW / m));
      const nk = (k >= 0 && k < m) ? k : -1;
      if (nk !== hover) { hover = nk; draw(); }
    }
    function onLeave() { if (hover !== -1) { hover = -1; draw(); } }
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerdown', onMove);
    canvas.addEventListener('pointerleave', onLeave);
    canvas.style.touchAction = 'pan-y';
    if (window.ResizeObserver) { ro = new ResizeObserver(resize); ro.observe(canvas); } else window.addEventListener('resize', resize);
    resize();

    return {
      setData,
      destroy() {
        if (ro) ro.disconnect(); else window.removeEventListener('resize', resize);
        canvas.removeEventListener('pointermove', onMove); canvas.removeEventListener('pointerdown', onMove); canvas.removeEventListener('pointerleave', onLeave);
      }
    };
  }
  root.Chart = { create };
})(window);
