# Live TikTok dari VPS Linux

VPS menjalankan game, menampilkan overlay di layar virtual, lalu **live sendiri ke TikTok**:
Streamlabs memberi stream key baru tiap Go Live, ffmpeg mengirim layar overlay + suara + musik.
Laptop boleh mati; dashboard dibuka dari HP.

> ⚠️ Memakai API Streamlabs yang **tidak resmi** (sama seperti Stream Key Generator). Bisa berhenti
> kalau Streamlabs mengubahnya, dan ada risiko pada akun. Token = password: jangan dibagikan.

## 1. Kemas proyek di laptop

Matikan server game dulu (supaya database tidak tersalin setengah jalan), lalu di PowerShell dari `D:\ISOAE\TebakKata`:

```powershell
tar --exclude=node_modules --exclude=.next --exclude=screenshots -czf ..\tebak.tgz .
```

## 2. Kirim ke VPS dan ekstrak

```powershell
scp ..\tebak.tgz root@IP_VPS:/opt/
```

Lalu di VPS (lewat SSH atau Web Console):

```bash
mkdir -p /opt/tebakkata && tar -xzf /opt/tebak.tgz -C /opt/tebakkata && cd /opt/tebakkata
```

`apps/server/.env` dan `apps/server/prisma/dev.db` (bank soal, juara) ikut terbawa.

## 3. Isi `.env` di VPS

```bash
nano apps/server/.env
```

Tambahkan / ubah:

| Baris | Isi |
|---|---|
| `LIVE_OUTPUT=vps` | VPS yang live |
| `STREAMLABS_TIKTOK_TOKEN=` | isi `token` dari `config.json` Stream Key Generator di laptop |
| `STREAM_TITLE="..."` | judul LIVE |
| `STREAM_CATEGORY=` | kosong = Other (atau game_mask_id dari Generator) |
| `STREAM_MUSIC=/opt/tebakkata/musik.mp3` | musik latar (upload file-nya dulu), kosong = tanpa musik |
| `STREAM_MUSIC_VOLUME=0.25` | 0–1, keras musik dibanding efek suara |
| `HOST_TOKEN=` | ganti dengan teks panjang acak — dashboard bisa diakses dari internet |

Sisanya (`STREAM_SIZE=720x1280`, `STREAM_BITRATE=2500k`, dll.) sudah ada default-nya.

## 4. Jalankan setup (sekali saja, ±10–15 menit)

```bash
sudo bash deploy/vps/setup.sh
```

Memasang swap 2 GB, Chrome, layar & audio virtual, ffmpeg, Node 22, PM2; build proyek;
membuka port 3000; menyalakan semuanya dan otomatis hidup lagi saat VPS restart.

## 5. Pakai

1. Buka `http://IP_VPS:3000/host` di HP → masukkan `HOST_TOKEN`.
2. Kartu **📡 Stream TikTok (VPS)** → **Go Live** → status jadi **● LIVE**.
3. Mulai sesi game seperti biasa.
4. Selesai: **Akhiri LIVE** (sesi), lalu **Akhiri stream**.
   Atau centang **Auto restart**: setelah Akhiri LIVE → 2 menit → stream diakhiri → 6 menit → live lagi + game mulai otomatis.

## Perintah berguna

```bash
sudo -u tebak pm2 status          # semua proses harus "online"
sudo -u tebak pm2 logs server     # log game + ffmpeg
sudo -u tebak pm2 restart all
```

## Kalau ada masalah

- **"Token Streamlabs ditolak"** → buka Stream Key Generator di laptop, login ulang, salin token baru ke `.env`, lalu `pm2 restart server`.
- **Live patah-patah / CPU penuh** (`top`) → turunkan `STREAM_BITRATE=2000k` atau `STREAM_FPS=24`, lalu `pm2 restart server`.
- **Tidak ada suara** → cek `sudo -u tebak pm2 logs pulse`; proses `pulse` dan `overlay-browser` harus online.
- **Update kode** → kemas & kirim ulang seperti langkah 1–2 (jangan timpa `.env`/`dev.db` di VPS), lalu:
  `sudo -u tebak bash -c "cd /opt/tebakkata && npm ci && npm run build:shared && npm run build -w apps/web" && sudo -u tebak pm2 restart all`
