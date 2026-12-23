# Panduan pasang Relay Office

## 1. Yang perlu ada di komputer

| Program | Untuk apa | Cara memasang |
|---|---|---|
| **Claude Code** | Memasang office dan menjalankan agent kamu | Ikuti panduan pemasangan resmi di https://claude.com/claude-code (aplikasi desktop atau terminal). Butuh akun Claude. |
| **Node.js 22.18 atau lebih baru** | Menjalankan server office di komputermu | Unduh versi **LTS** dari https://nodejs.org, buka installer-nya, klik Next sampai selesai. Cek: buka Terminal, ketik `node -v` → harus `v22.18` atau lebih tinggi. |
| **Browser** | Menampilkan office | Chrome, Edge, Safari, atau Firefox versi terbaru. |

Tidak perlu memasang Blender, Python, atau program 3D apa pun. Tidak perlu `npm install`: aplikasi sudah jadi.

**Sistem**: macOS (utama) dan Linux. Windows belum diuji.
**Komputer**: kartu grafis bawaan laptop 3–4 tahun terakhir sudah cukup (office berjalan ±60 fps di MacBook M1).

## 2. Memasang (cukup 2 kalimat ke Claude)

1. Ekstrak `relay-office-<versi>.zip` ke folder yang kamu suka (mis. `Documents/relay-office`).
2. Buka folder itu di Claude Code.
3. Ketik: **pasang office ini**
   - Claude memeriksa Node.js, menanyakan jumlah orang di timmu, lalu membuka office di browser.
4. Di layar **Pilih Karakter**: geser ◀ ▶, beri nama, pilih tugas, centang **Ketua tim** (lalu pilih ruangannya) atau pilih **Masuk tim**,
   tekan **Pakai karakter ini**. Setelah semua terpilih, tekan **Selesai & masuk office**.
5. Kembali ke Claude Code, ketik: **sudah**
   - Claude membuat file agent untuk setiap orang (lengkap dengan aturan kerja sesuai tugasnya) dan, dengan izinmu,
     menyambungkan office ke Claude Code.

## 3. Memakai

- Buka office: http://127.0.0.1:4180/
- Minta tugas ke agent di Claude Code dengan menyebut namanya, mis. *"minta eve-scriptwriter membuat naskah reels 30 detik
  tentang produk baru"*. Karakter Eve akan berjalan ke mejanya dan bekerja.
- **Walk in**: WASD jalan, Shift lari, Spasi lompat, E melihat layar agent, Esc keluar.
- **👥 Atur tim**: ganti nama, tugas, karakter, atau pindah tim.
- **Chat** (panel kanan): ngobrol langsung dengan agent dan pilih folder kerjanya.
- **Simulasi**: lihat office bergerak tanpa menjalankan Claude Code.

Office tidak memakai token. Token hanya terpakai saat kamu meminta agent bekerja (memakai akun Claude-mu sendiri).

## 4. Menyalakan office lagi

- macOS dengan "nyala otomatis" (ditawarkan saat pasang): office menyala sendiri setiap login.
- Selain itu: buka Terminal di folder office, ketik `npm run office`, lalu buka http://127.0.0.1:4180/.
  Atau minta Claude: *"nyalakan office"*.

## 5. Tambahan

- Gerakan karakter lebih natural dengan animasi Mixamo (gratis): lihat `PANDUAN-MIXAMO.md`.
- Ada masalah? Lihat `PANDUAN-MASALAH.md`.
- Melepas office: minta Claude *"lepas office ini"*.
