# Kolam Pancing TikTok Live (v2.0)

Game interaktif **Kolam Pancing GPH** yang siap dijalankan di cloud (**Render / Railway**), dibuka lewat browser HP, atau dipasang sebagai Web Overlay di **Prism Live Studio**.

## Fitur Utama
- **Satu Server untuk Backend + Game:** `server.js` sekaligus menyajikan `kolam_pancing_live.html`, endpoint status `/health`, dan WebSocket (`ws`) dalam 1 port — hemat & cukup 1 kali deploy.
- **Kompatibel `tiktok-live-connector` v2.6:** memakai `TikTokLiveConnection`, `WebcastEvent`, dan `ControlEvent`, lengkap dengan *auto-reconnect* (exponential backoff), *heartbeat*, *like batching*, serta deduplikasi *streak gift*.
- **Tampilan Kolam Lebih Hidup:**
  - Dek kayu bertekstur, lentera sudut, rumput & dedaunan bergoyang, bunga teratai, riak air & cahaya *caustics*.
  - 3 lapak atas: **Warung Kopi** (dengan uap animasi), **Pos Komentator** (host bergerak + balon komentar dinamis), dan **Warung Mie**.
  - 6 jenis ikan (termasuk Lele berkumis & Ikan Mas Monster beraura emas).
  - Animasi pemancing: topi bervariasi, mahkota emas untuk Juara #1, joran melengkung saat strike (`!`), ikan lompat melengkung saat tertangkap, teks `+kg`, dan balon chat singkat.
- **Interaksi Penonton Lebih Seru:**
  - `mancing` / `ikut` → duduk & melempar kail (maksimal 16 kursi).
  - `tarik` → bantu tarik kail lebih cepat saat sedang *strike*.
  - `ganti` / `warna` → ganti warna baju pemancing.
  - **Like Bar (3000 like)** → aktifkan **FEVER MODE** 15 detik (kecepatan strike 2.5× + bonus berat ikan).
  - **Gift Tiers:** Mawar (5–10 kg), Cinta (5–30 kg), Rosa (5–50 kg), Parfum (5–100 kg) lengkap dengan partikel efek & munculnya ikan besar.
  - **Follow & Share:** Follow mempercepat umpan, Share menambah +75 Like Fever.
  - Tombol **SFX Suara** (default mute) & **Panel Simulasi** yang bisa disembunyikan.
- **Aman:** seluruh input nama/komentar dirender dengan `textContent` (bebas XSS).

## Menjalankan di Lokal
```bash
npm install
# Default sudah mengarah ke @wicrispy; bisa diganti lewat env:
TIKTOK_USERNAME=wicrispy npm start
```
Lalu buka:
- Game + Panel Simulasi: `http://localhost:8080/`
- Mode Overlay (tanpa panel): `http://localhost:8080/?overlay=1`
- Cek Status Server: `http://localhost:8080/health`

## Deploy ke Render.com (Gratis)
1. Hubungkan repository GitHub ini di Render sebagai **Web Service** (otomatis terbaca dari `render.yaml`).
2. Environment Variable `TIKTOK_USERNAME` sudah diset ke `wicrispy` (bisa diubah kapan saja di dashboard Render tanpa tanda `@`).
3. Setelah aktif, dapatkan URL seperti `https://kolam-pancing-tiktok-live.onrender.com`.

## Pasang di Prism Live Studio / HP
Tambahkan **Web Overlay** dengan URL:
- **Langsung dari server cloud:**
  `https://kolam-pancing-anda.onrender.com/?overlay=1`
- **Jika HTML di-host terpisah (Netlify / GitHub Pages):**
  `https://link-game-anda.netlify.app/kolam_pancing_live.html?overlay=1&ws=wss://kolam-pancing-anda.onrender.com`
