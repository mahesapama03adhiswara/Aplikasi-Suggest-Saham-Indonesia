# IHSG Signal — PWA Saran Buy & Sell Saham IHSG

Aplikasi **saran** (bukan eksekusi otomatis) Buy/Hold/Sell untuk saham IHSG berdasarkan 4 parameter:
**Teknikal, Volume, Fundamental, Valuasi**. Dilengkapi chart candlestick, input lot, portofolio,
daftar & login, dengan **Google Spreadsheet sebagai database**.

> Bukan nasihat investasi. Sinyal adalah hasil aturan/heuristik, bukan jaminan. Selalu verifikasi harga di sekuritas Anda.

## Isi folder
| File | Fungsi |
|---|---|
| `index.html`, `style.css`, `app.js` | Antarmuka & logika aplikasi |
| `engine.js` | Mesin skoring (indikator, skor, sinyal, rencana transaksi, ukuran posisi) |
| `chart.js` | Chart candlestick + SMA/Bollinger/Volume/RSI/MACD (tanpa library) |
| `api.js` | Lapisan data: Google Sheets (produksi) atau localStorage (demo) |
| `demo.js` | Data SIMULASI + fundamental CONTOH untuk 31 emiten |
| `apps-script/Code.gs` | Backend Google Apps Script (akun, sesi, portofolio, harga) |
| `config.js` | Tempat mengisi URL server |
| `manifest.json`, `sw.js`, `icons/` | PWA (instal & offline) |

## Cara pakai cepat (Mode Demo)
Buka lewat server statis, mis. `python3 -m http.server 8000` lalu `http://localhost:8000`.
Daftar akun (username + password; email opsional) → data tersimpan di browser. Login hanya memakai username dan password. **Harga di mode demo adalah simulasi acak, bukan harga pasar.**

## Menghubungkan Google Spreadsheet (produksi)
1. Buat Google Spreadsheet baru (kosong).
2. **Extensions → Apps Script**. Hapus isi default, tempel isi `apps-script/Code.gs`, simpan.
3. Pilih fungsi `setup` → **Run** → setujui izin. Sheet `Users, Sessions, Portfolio, Watchlist, Fundamental, Settings` dibuat otomatis.
4. **Deploy → New deployment → Web app**: *Execute as* **Me**, *Who has access* **Anyone** → Deploy. Salin URL berakhiran `/exec`.
5. Di aplikasi: layar login → **Pengaturan server** → tempel URL → *Simpan & uji*. (Atau isi `API_URL` di `config.js`.)
6. Daftar akun. Semua akun & input (lot, fundamental, pengaturan) kini tersimpan di spreadsheet.
7. Setelah mengubah kode Apps Script (mis. memperbarui `Code.gs` untuk fitur berita), pilih **Deploy → Manage deployments → ✏️ → Version: New version → Deploy** agar perubahan aktif. Pertama kali memakai berita, Google meminta izin tambahan (akses URL eksternal) — setujui.

**Hosting PWA:** unggah folder ke hosting statis HTTPS (GitHub Pages, Netlify, Cloudflare Pages). HTTPS wajib agar bisa dipasang & offline.

## Cara kerja skor (−100 s/d +100)
- **Teknikal**: posisi harga vs SMA20/50/200, susunan SMA, RSI, MACD (+cross), Bollinger, Stochastic.
- **Volume**: rasio volume vs rata-rata 20 hari searah harga, OBV, volume hari naik vs turun, lonjakan 5 hari.
- **Fundamental**: ROE, margin laba, DER (bank dikecualikan), pertumbuhan EPS & pendapatan, dividend yield, **ditambah sentimen berita terbaru** (lihat bawah).
- **Valuasi**: PER, PBV vs patokan sektor, PEG. (PER/PBV/DY dihitung otomatis dari harga terbaru.)
- Total = rata-rata berbobot (default 35/15/25/25, bisa diubah). Komponen tanpa data dikeluarkan, bobot dinormalisasi.
- Sinyal: ≥55 Strong Buy · ≥20 Buy · −20..20 Hold · ≤−20 Sell · ≤−55 Strong Sell.
- **Pengaman**: sinyal beli diturunkan ke Hold bila tren masih turun (harga<SMA50<SMA200 & MACD negatif); Strong Buy → Buy bila RSI>80; peringatan saham tidak likuid.
- **Rencana transaksi**: stop-loss 2×ATR, target RR 1:1,5 dan 1:3 (mengikuti fraksi harga BEI), ukuran posisi dari risiko % modal dan batas alokasi.
- **Saran posisi Anda**: dari lot & harga rata-rata → cut-loss / amankan profit / kurangi / tambah / tahan.

## Fundamental berdasarkan berita terbaru
- Server (Apps Script) mengambil judul berita 30 hari terakhir per saham dari **Google News RSS** (cache 30 menit). Hanya tersedia di mode Google Sheets; mode demo tidak mengarang berita.
- Setiap judul dinilai dengan aturan kata kunci (laba naik/turun, pendapatan, rugi, dividen, buyback, kontrak baru, rekomendasi analis, rights issue, sanksi, suspensi/PKPU/gagal bayar, dll.), dibobot kebaruan (≤7 hari penuh, ≤30 hari 0,7, lebih lama 0,4), duplikat dibuang.
- Hasilnya menggeser skor **Fundamental** maksimal ±20 poin. Bila angka laporan belum diisi, berita (min. 2 judul) menjadi dasar skor Fundamental dengan batas ±50.
- **Berita risiko berat** dalam 14 hari (suspensi, PKPU, gagal bayar, delisting, tersangka, dll.) menahan sinyal beli di HOLD.
- Bila judul memuat angka (“laba naik 12,5%”, “pendapatan turun 4%”), tombol **Perbarui fundamental dari berita** mengisi kolom pertumbuhan EPS/pendapatan di form. Anda tetap memeriksa lalu menekan Simpan.
- Dapat dimatikan di Pengaturan. Tombol “Muat berita portofolio & favorit” ada di menu Fundamental.
- Keterbatasan: penilaian hanya dari **judul** berdasarkan kata kunci — bisa salah baca (sindiran, konteks, nama mirip). Selalu baca beritanya dan cek keterbukaan informasi/laporan keuangan resmi di IDX.

## Keterbatasan penting
- **Data fundamental tidak ada sumber gratis yang stabil** → Anda isi sendiri dari laporan keuangan (menu *Fundamental*). Angka bawaan hanya CONTOH ilustrasi dan diberi label jelas.
- **Harga** diambil server dari Yahoo Finance (`KODE.JK`), cadangan `GOOGLEFINANCE`. Endpoint tidak resmi, bisa tertunda/berubah/dibatasi. Bila gagal, aplikasi menampilkan error — tidak diam-diam memakai data palsu.
- Patokan PER/PBV sektor (`SECTOR_BENCH` di `engine.js`) adalah angka kasar; sesuaikan.
- Keamanan akun: password di-hash+salt di sheet, token sesi di-hash, ada pembatasan percobaan login. Spreadsheet milik pemilik aplikasi — pemiliknya dapat melihat data semua akun. Jangan bagikan akses edit spreadsheet.
- Backtest belum dilakukan; bobot & ambang adalah titik awal, bukan hasil optimasi.
