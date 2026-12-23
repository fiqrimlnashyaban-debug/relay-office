# Relay Office — panduan untuk Claude

Folder ini adalah paket **Relay Office**: kantor 3D yang menampilkan agent Claude Code sebagai karakter yang
bekerja di meja, berjalan, istirahat, dan bereaksi saat ada error. Semua berjalan lokal di komputer pengguna
(server di `127.0.0.1:4180`). Tidak ada data yang dikirim ke luar.

Pakai bahasa yang dipakai pengguna (paket ini berbahasa Indonesia). Jelaskan tanpa istilah teknis.

## Bila pengguna meminta memasang ("pasang office ini", "install", "setup")

Kerjakan berurutan. Jangan melewati langkah izin.

1. **Periksa Node.js**: jalankan `node -v`. Butuh versi **22.18 atau lebih baru**.
   Bila belum ada/terlalu lama: minta pengguna memasang Node.js LTS dari https://nodejs.org, lalu lanjutkan.
   Jangan memasangnya sendiri tanpa izin.
2. **Tanya jumlah orang**: "Berapa orang di tim kamu?" (maksimal 26 orang, maksimal 3 ketua tim karena ada 3 ruang tim:
   8, 10, dan 8 meja). Tulis jawabannya ke `app/public/config/office.json` → `setup.count` (angka). Ubah hanya kunci itu.
3. **Nyalakan office** di latar belakang: `npm run office` (dari folder ini; tidak perlu `npm install`, aplikasi sudah
   jadi). Tunggu sampai tercetak "siap", lalu buka http://127.0.0.1:4180/ di browser pengguna
   (macOS: `open`, Windows: `start`, Linux: `xdg-open`). Bila port 4180 dipakai, beri tahu pengguna.
4. **Minta pengguna memilih tim di layar Pilih Karakter**: geser ◀ ▶ untuk melihat karakter, isi nama dan tugas,
   centang "Ketua tim" untuk ketua (pilih ruangannya), atau pilih "Masuk tim" untuk anggota, lalu tekan
   **Selesai & masuk office**. Minta pengguna membalas "sudah" setelah selesai.
5. Setelah pengguna membalas: pastikan `team.json` ada di folder ini. Jalankan
   `node scripts/make-agents.mjs --dry-run` dan tampilkan daftar file agent yang akan dibuat.
6. **Minta izin SATU kali** untuk dua hal berikut, jelaskan dengan singkat:
   - membuat file agent di `~/.claude/agents/` (satu file per orang; file lain yang sudah ada tidak ditimpa);
   - memasang hook di `~/.claude/settings.json` supaya office tahu agent mana yang sedang bekerja
     (cadangan dibuat otomatis; hanya mengirim nama event/alat ke server lokal; bisa dilepas kapan saja).
   Bila disetujui: `node scripts/make-agents.mjs` lalu `node scripts/install-hooks.mjs`.
   Bila ditolak: office tetap bisa dipakai (mode Simulasi), lewati langkah ini.
7. **macOS (opsional, tanyakan dulu)**: supaya office menyala sendiri saat login:
   `zsh scripts/install-launchagent.sh` (lepas: `zsh scripts/uninstall-launchagent.sh`).
   Di Windows/Linux: beri tahu pengguna untuk menjalankan `npm run office` di folder ini setiap ingin membuka office.
8. Tutup dengan ringkasan: alamat office, cara memanggil agent (sebut nama agent saat meminta tugas di Claude Code,
   mis. "minta eve-content-creator membuat 5 ide konten"), tombol **👥 Atur tim** untuk mengubah tim, dan cara melepas.

## Aturan kerja agent

Setiap file agent dibuat dari `roles/<id-tugas>.md` (24 peran: langkah kerja, format hasil, daftar periksa, larangan)
ditambah aturan kerja tim dan batasan keamanan. Tugas "Lainnya" memakai aturan umum. Bila pengguna ingin mengubah
aturan suatu peran, ubah file di `roles/` lalu jalankan lagi `node scripts/make-agents.mjs` (dengan izin).

## Bila pengguna meminta animasi Mixamo ("pasang animasi Mixamo dari folder …")

Ikuti `PANDUAN-MIXAMO.md`. Pastikan file `.fbx` ada di folder yang disebut (bawaan: `mixamo/`), lalu jalankan
`node scripts/mixamo-import.mjs <folder>` dan laporkan hasilnya (gerakan terpasang, yang belum ada, yang dilewati).
Minta pengguna memuat ulang halaman office. Melepas: `node scripts/mixamo-import.mjs --remove`.
Jangan mengunduh animasi Mixamo atas nama pengguna (butuh login Adobe pengguna) dan jangan menyebarkan file FBX-nya.

## Bila ada masalah / pengguna meminta menyalakan office

Lihat `PANDUAN-MASALAH.md`. Menyalakan: `npm run office` di folder ini (latar belakang), lalu buka http://127.0.0.1:4180/.

## Bila pengguna mengubah tim

- Lewat office: tombol **👥 Atur tim** → ubah → Selesai. Lalu jalankan lagi `node scripts/make-agents.mjs`
  (tambahkan `--prune` untuk menghapus file agent orang yang sudah dikeluarkan; minta izin dulu).
- Lewat chat ("ganti Eve jadi Mia, tugasnya riset"): ubah `team.json` (nama, `id` huruf kecil tanpa spasi, `role`),
  jaga aturan: id unik, satu karakter satu orang, anggota menunjuk id ketuanya di `team`, ketua punya ruangan di `rooms`.
  Lalu jalankan `node scripts/make-agents.mjs --prune` (dengan izin) dan minta pengguna memuat ulang halaman office.

## Melepas

`node scripts/uninstall-hooks.mjs`, macOS `zsh scripts/uninstall-launchagent.sh`, hapus file agent buatan paket
dengan `node scripts/make-agents.mjs --prune` setelah mengosongkan tim, lalu hapus folder ini. Minta izin sebelum menghapus.

## Aturan

- Jangan mengubah pengaturan Claude Code lain, izin, model, atau hook milik pengguna selain yang dijelaskan di atas.
- Jangan mengirim data office ke layanan luar.
- Aset (model 3D, animasi, tekstur) dilisensikan untuk dipakai pembeli, bukan untuk dijual ulang; lihat `LICENSE.txt`.
