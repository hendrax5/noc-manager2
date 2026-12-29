# NOC Manager — Laporan Kinerja

Domain pengukuran performa operasional tim dan individu pada periode bulanan WIB yang bersumber dari bukti kerja nyata.

## Language

**Kategori Pekerjaan**:
Klasifikasi jenis pekerjaan pada tiket berdasarkan master kategori pekerjaan (misalnya `Installasi`, `Troubleshoot`, `Terminate`, `Upgrade/Downgrade`, `BOD`, `CrossConnect`, atau `Tanpa Kategori` bila kosong).
_Avoid_: Produk layanan, bucket Ops Report

**Tiket Selesai**:
Tiket yang diselesaikan di dalam rentang bulan WIB terpilih dan diatribusikan ke PIC dalam cakupan akses laporan.
_Avoid_: Tiket di-update, tiket tanpa PIC

**TTR Siklus Aktif**:
Durasi penyelesaian tiket sejak tiket dibuat (atau sejak diaktifkan kembali pada siklus reopen terakhir) hingga tiket dinyatakan selesai.
_Avoid_: Durasi sejak penugasan semata

**Poin Kategori**:
Akumulasi poin yang melekat pada tiket selesai di kategori dan periode terpilih; berbeda dari total poin kontribusi bulanan yang juga mencakup aktivitas pada tiket belum selesai.
_Avoid_: Nilai formal evaluasi, skor cohort

**Cakupan Laporan**:
Batas visibilitas anggota, kategori tim, dan daftar tiket penelusuran sesuai peran serta izin pengguna yang mengakses laporan.

## Autentikasi & Akses API

**Token Akses Pribadi (PAT)**:
Kredensial API milik satu pengguna tertentu dengan batas cakupan domain dan masa berlaku yang bertindak atas nama pengguna tersebut tanpa melampaui hak perannya.
_Avoid_: API key global, login cookie script, password script

**Kunci Aplikasi Integrasi**:
Kredensial server-to-server milik sebuah sistem atau konektor eksternal yang tidak terikat ke identitas pengguna tertentu.
_Avoid_: Token user, PAT
