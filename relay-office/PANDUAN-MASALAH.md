# Kalau ada masalah

Paling mudah: ceritakan masalahnya ke Claude di folder office, mis. *"office tidak mau terbuka"*. Claude akan membaca
panduan ini dan memeriksanya. Di bawah ini penyebab yang paling sering.

| Gejala | Penyebab & solusi |
|---|---|
| `node: command not found` atau versi di bawah 22.18 | Pasang Node.js LTS dari https://nodejs.org, tutup lalu buka lagi Terminal/Claude Code. |
| "Port 4180 sudah dipakai" | Office sudah menyala (buka http://127.0.0.1:4180/). Atau pakai port lain: `NEW_CLAUDE_OFFICE_PORT=4185 npm run office`. Hindari port 4190 (diblokir browser). |
| Halaman office kosong/putih | Pakai browser terbaru dan pastikan akselerasi grafis (hardware acceleration) aktif di pengaturan browser. |
| Layar Pilih Karakter tidak muncul | Tim sudah pernah dipilih. Buka lewat tombol **👥 Atur tim**. |
| "Gagal menyimpan" di Pilih Karakter | Baca pesan merahnya: nama ganda, karakter dipakai dua kali, anggota belum punya tim, atau meja tim penuh. |
| Agent bekerja tapi karakter tidak bergerak | Hook belum terpasang atau office dinyalakan setelah Claude Code. Minta Claude: *"pasang hook office"*, lalu mulai sesi Claude Code baru. Pastikan nama agent diawali nama karakternya (mis. `eve-scriptwriter`). |
| Panel menulis "Offline" | Server office mati. Jalankan `npm run office` di folder office. |
| Chat ke agent tidak jalan | Chat butuh mode **Live** (server menyala) dan Claude Code yang sudah login di komputer ini. |
| Office terasa berat | Tutup tab lain, pakai mode Overview, atau buka `http://127.0.0.1:4180/?fx=0` (efek layar dimatikan). |
| Gerakan aneh setelah pasang Mixamo | Lihat `PANDUAN-MIXAMO.md` bagian "Kalau ada yang dilewati", atau kembali ke bawaan: *"lepas animasi Mixamo"*. |

## Melepas office sepenuhnya

Minta Claude: *"lepas office ini"*. Claude akan:
1. melepas hook (`node scripts/uninstall-hooks.mjs`, pengaturan Claude Code lain tidak diubah);
2. macOS: mematikan nyala otomatis (`zsh scripts/uninstall-launchagent.sh`);
3. menghapus file agent buatan office (dengan izinmu);
4. setelah itu folder office boleh kamu hapus.
