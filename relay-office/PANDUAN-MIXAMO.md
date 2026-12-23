# Gerakan lebih natural dengan Mixamo (gratis)

Office sudah punya animasi bawaan. Kalau ingin gerakan yang lebih halus dan natural (hasil motion capture),
kamu bisa memakai animasi dari **Mixamo** milik Adobe. Gratis, cukup punya akun Adobe.

> Lisensi: animasi Mixamo boleh dipakai di proyekmu sendiri, tapi file animasinya tidak boleh dibagikan atau
> dijual ulang. Karena itu animasi ini tidak disertakan di paket; kamu mengunduhnya sendiri.

## 1. Unduh 12 gerakan

1. Buka https://www.mixamo.com dan masuk (daftar akun Adobe gratis bila belum punya).
2. Di tab **Characters**, pilih karakter apa saja (mis. **Y Bot**). Karakternya tidak dipakai, hanya gerakannya.
3. Di tab **Animations**, cari dan unduh satu per satu gerakan berikut:

| Cari di Mixamo | Dipakai untuk |
|---|---|
| Breathing Idle | diam/berdiri |
| Walking | berjalan |
| Running | berlari |
| Sitting Idle | duduk |
| Sitting Talking | duduk sambil ngobrol (rapat) |
| Typing | mengetik di meja |
| Talking | ngobrol berdiri |
| Drinking | minum |
| Clapping | tepuk tangan |
| Waving | melambai |
| Jumping | melompat |
| Swimming | berenang |

4. Untuk **Walking** dan **Running**, centang **In Place** sebelum mengunduh (bila ada pilihannya).
5. Saat menekan **Download**, pakai pengaturan ini:
   - Format: **FBX Binary (.fbx)**
   - Skin: **Without Skin**
   - Frames per Second: **30**
   - Keyframe Reduction: **none**
6. Jangan ganti nama filenya (mis. `Breathing Idle.fbx`, `Walking.fbx`). Nama file dipakai untuk mengenali gerakan.

Tidak harus lengkap 12: gerakan yang tidak kamu unduh tetap memakai animasi bawaan.

## 2. Pasang ke office

1. Buat folder `mixamo` di dalam folder office (sejajar dengan `README.md`), lalu masukkan semua file `.fbx` tadi.
2. Di Claude Code (folder office), ketik: **pasang animasi Mixamo dari folder mixamo**
   - Claude menjalankan `node scripts/mixamo-import.mjs mixamo` dan melaporkan gerakan yang terpasang.
3. Muat ulang halaman office. Semua karakter langsung memakai gerakan baru.

Tidak perlu Blender atau program lain.

## Melepas / kembali ke animasi bawaan

Ketik ke Claude: **lepas animasi Mixamo** (Claude menjalankan `node scripts/mixamo-import.mjs --remove`).

## Kalau ada yang dilewati

- *"nama tidak dikenali"*: nama file sudah diganti. Kembalikan ke nama aslinya dari Mixamo (mis. `Sitting Idle.fbx`).
- *"tulang Hips tidak ditemukan"*: file bukan dari Mixamo atau diunduh dengan karakter non-standar. Unduh ulang memakai Y Bot.
- Karakter berjalan maju-mundur di tempat: unduh ulang Walking/Running dengan **In Place** dicentang.
