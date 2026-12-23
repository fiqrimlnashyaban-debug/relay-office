# Relay Office

Kantor 3D untuk tim agent Claude Code kamu. Setiap agent tampil sebagai karakter: duduk mengetik saat bekerja,
istirahat ke dapur, kolam, atau ruang game saat santai, dan panik saat ada error berat. Kamu juga bisa berjalan
di dalam kantor (mode Walk in) dan melihat layar tiap agent.

## Yang dibutuhkan

- Claude Code (aplikasi desktop atau terminal)
- Node.js 22.18 atau lebih baru (https://nodejs.org)
- Browser modern (Chrome, Edge, Safari, Firefox)
- macOS (utama) atau Linux. Windows belum diuji.

## Cara pasang (2 prompt)

1. Ekstrak zip ini ke folder yang kamu suka.
2. Buka folder `relay-office` di Claude Code.
3. Ketik: **pasang office ini**
   Claude akan memeriksa Node.js, menanyakan jumlah orang di tim, lalu membuka office di browser.
4. Di layar **Pilih Karakter**: geser ◀ ▶, beri nama dan tugas, pilih ketua tim atau masuk tim siapa, lalu
   tekan **Selesai & masuk office**.
5. Kembali ke Claude Code, ketik: **sudah**
   Claude membuat file agent untuk tiap orang dan (dengan izinmu) menyambungkan office ke Claude Code.

## Memakai

- Office: http://127.0.0.1:4180/
- Panggil agent dengan namanya di Claude Code, mis. "minta eve-content-creator membuat 5 ide konten".
- **👥 Atur tim**: ganti nama, tugas, karakter, atau pindah tim kapan saja.
- **Simulasi**: lihat office bergerak tanpa Claude Code.
- Walk in: WASD berjalan, Shift lari, Spasi lompat, E melihat layar agent.

## Isi paket

- Kantor 3D: 3 ruang tim (26 meja), ruang meeting, studio video/podcast/foto, dapur & kopi, ruang santai,
  ruang game, lobi, ruang server, kolam & taman.
- 24 karakter yang bisa dipilih + 14 karakter NPC tetap (satpam, resepsionis, OB, barista, koki, petugas kebersihan,
  teknisi IT, penjaga kolam, staf).
- 18 animasi (berjalan, berlari, duduk, mengetik, berenang, memasak, membuat kopi, main game, biliar, dan lainnya),
  bisa diganti gerakan Mixamo yang lebih natural (lihat `PANDUAN-MIXAMO.md`).
- Aturan kerja siap pakai untuk 24 tugas: Scriptwriter, Content Creator, Programmer, Ads Specialist, SEO, Admin Toko Online, dan lainnya.

## Privasi

Semua berjalan di komputermu. Server hanya mendengarkan `127.0.0.1`. Hook hanya mengirim nama event, nama alat,
dan ringkasan singkat ke server lokal itu; isi file, kata sandi, dan kunci API tidak dikirim.

## Melepas

Minta Claude: "lepas office ini", atau jalankan `node scripts/uninstall-hooks.mjs` lalu hapus foldernya.

## Panduan lain

- `PANDUAN-PASANG.md` — yang perlu dipasang di komputer dan langkah pasang lengkap.
- `PANDUAN-MIXAMO.md` — gerakan lebih natural dengan animasi Mixamo (gratis).
- `PANDUAN-MASALAH.md` — kalau ada masalah.
- `roles/` — aturan kerja tiap tugas (24 peran) yang dipakai file agent; boleh kamu ubah.

Lisensi: lihat `LICENSE.txt`.
