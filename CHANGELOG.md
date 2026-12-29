# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).
Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/)
where practical. The rules for adding entries live in
[`docs/CHANGELOG_GUIDE.md`](docs/CHANGELOG_GUIDE.md).

## [Unreleased]

### Added

- **Lepas kode lama (alias `ServiceIdentifier`) di halaman detail aset.** Menambahkan tombol **Lepas** (khusus Admin / `manage_assets`, dengan konfirmasi dan audit log `circuit.unlinked`) serta endpoint `DELETE /api/assets/services/[id]/identifiers` agar CID lama yang salah ikat setelah rename dapat dilepas dan dipakai layanan lain. Menolak pelepasan CID aktif atau kode yang masih tersimpan di field legacy `customData`.

### Changed

- **Optimasi P1: index PostgreSQL dan paralelisasi query halaman tiket.** Menambahkan index komposit pada `Ticket`, `Comment`, `TicketHistory`, `Service`, dan `TicketNote` di `prisma/schema.prisma`, serta menjalankan query lookup pada `app/tickets/new/page.js` dan `app/tickets/[id]/page.js` secara paralel via `Promise.all`.
- **Optimasi muat halaman `/assets` (paralelisasi query, hapus join `hops` tak terpakai, pangkas payload relasi, skeleton loading).** Menjalankan 4 query `AssetsPage` secara paralel dengan `Promise.all`; menghapus join `CircuitHop` (`hops`) yang tidak dipakai di daftar `/assets`; mempersempit `select` relasi `customer` & `template` pada baris `Service` menjadi `{ id, name, active }`; serta menambahkan `app/assets/loading.js`.
- **Optimasi navigasi `/dashboard` (paralelisasi query, `groupBy`, pangkas payload RSC, skeleton loading).** Menjalankan seluruh query `buildDashboardOverview` dan `app/dashboard/page.js` secara paralel via `Promise.all`; mengganti loop `3 × N` count per kategori menjadi 3 query `groupBy`; menghentikan serialisasi seluruh array `resolvedData` dan `todayTickets` ke props client (hanya mengirim count, dengan rata-rata TTR dibatasi 2.000 tiket selesai terbaru); serta menambahkan `app/dashboard/loading.js`.
- **Optimasi performa paket P0 (build standalone Docker, polling, lazy-load Recharts, caching).** Memindahkan `npm run build` ke tahap Docker build dan menjalankan `node .next/standalone/server.js` langsung saat container start; memisahkan timer live `TeamQueuePanel` ke komponen leaf `<ElapsedTimer>` serta membatasi polling saat tab aktif; menghapus fetch duplikat `/notes` di `TicketDetailClient`; memuat `DashboardCharts` secara lazy dengan `next/dynamic`; dan menambahkan cache TTL 30 detik in-memory pada `getAppConfig()` serta `getPersonalCategoryIds()`.
- **Antrean Tim: permission role `view_team_queue`, hanya kasus berjalan, dan tampilan Split Master-Detail.** Menambahkan checkbox `view_team_queue` pada pengaturan role agar akses Antrean Tim bisa diberikan tanpa mengubah role menjadi Admin/Manager; memfilter daftar agar hanya menampilkan personel dan tiket yang masih aktif; serta mengganti layout accordion lama dengan panel dua kolom (roster + beban kerja di kiri, detail kasus aktif & durasi berjalan di kanan).

## [3.24.1] - 2026-12-05

### Changed

- **Satuan kapasitas `LOT` tunggal untuk produk `ION CLOUD`.** Formulir tiket (Instalasi & Pekerjaan Layanan), pembuatan/edit layanan di `/assets`, ringkasan aset, portofolio (`unit: 'lot'`, `totalLots`), dan penautan CID kini memakai `LOT` sebagai satu-satunya input kapasitas untuk `ION CLOUD` tanpa meminta input ganda `Kapasitas (Gbps)` maupun menampilkan field `LOT` duplikat. Operasi `Upgrade`/`Downgrade` menghitung perubahan berdasarkan jumlah `LOT` dan `BOD` diblokir untuk produk bersatuan `LOT`.

## [3.24.0] - 2026-11-26

### Added

- **Rincian performa per kategori & drill-down tiket di `/reports` (Kinerja).** Tab *Performa Tim* dan *Rincian Anggota / Kinerja Saya* menampilkan breakdown per `JobCategory` (tiket selesai + delta periode pembanding, median respons, median TTR siklus aktif, patuh SLA %, dan poin tiket), filter kategori terpadu pada *Performa Tim*, serta daftar tiket nyata yang dapat ditelusuri langsung ke `/tickets/[id]`.
- **Dukungan produk non-kapasitas (`Pengadaan` & `ManageService`) dan operasi `BackupLink`.** Produk non-kapasitas tidak lagi meminta input kapasitas pada tiket maupun asset portfolio (`unit: "none"`), `Colocation` tervalidasi dalam satuan `U` saat instalasi baru, dan penambahan backup link & perangkat eksisting tercatat pada tiket + `CircuitHop.pathRole`.

### Changed

- **Optimasi deteksi duplikat customer di `/assets`.** Menyingkat waktu muat halaman `/assets` dan pencocokan customer dari >20 detik menjadi sekitar 1 detik tanpa mengubah hasil pencocokan.

## [3.21.0] - 2026-10-31

### Added

- **Aktivasi CID Pending mengikuti RFS, bukan Resolve.** Registrasi Instalasi Baru/CID baru Data Center menyimpan target aktivasi (`Service.plannedActiveAt` = RFS pukul 00:00 WIB). Sweep baru `POST /api/internal/rfs-activation/run` (header `x-cron-secret`, idempoten, audit `service.activated_at_rfs`) dijalankan `scripts/schedule_cron.js` tiap jam dan sesaat setelah tiket registrasi dibuat/diubah/di-Resolve, sehingga layanan menjadi `Active` tanpa ada tiket yang berubah status sendiri. Layanan Pending lama tanpa target tidak ikut aktif.
- **Panel "RFS terlewat, tiket belum ditutup" di dashboard.** Menampilkan tiket ServiceWork yang RFS-nya lewat tetapi belum di-Resolve beserta keterlambatan dan PIC; hanya laporan, tidak mengubah status.
- **Dialog bukti penyelesaian saat Resolve.** Detail tiket meminta tanggal selesai aktual, bukti penyelesaian (link BA/EWO, foto, atau catatan), dan konfirmasi eksplisit sebelum mengirim `completion`.

### Changed

- **RFS menjadi tanggal target, bukan penghalang Resolve.** Guard "RFS belum tiba" dihapus; pekerjaan dapat ditutup kapan pun dengan bukti, dan ketepatan terhadap RFS tetap diukur laporan.
- **Resolve ServiceWork (selain BOD) wajib bukti penyelesaian.** Server memvalidasi konfirmasi, tanggal selesai (tidak di masa depan, WIB), dan bukti 1–4000 karakter; snapshot menyimpan `serviceChange.completion` (aktor + waktu) dan riwayat tiket mencatatnya. Resolve berulang/reopen tidak meminta bukti lagi.
- **Perubahan RFS pada tiket menyinkronkan target aktivasi**, dan menghapus tiket sebelum Resolve mengosongkan target agar layanan Pending tidak aktif sendiri. Bila sweep sudah mengaktifkan sebelum Resolve, Resolve tidak menganggapnya konflik dan tidak menurunkan status.

## [3.20.4] - 2026-10-29

### Fixed

- **Konflik site yang sudah dikonfirmasi tidak lagi menetap sebagai konflik.** Setelah operator mengonfirmasi kode yang sama muncul pada nama/site berbeda dan **semua tiket sumber sudah tertaut** ke satu layanan, baris Penautan CID kembali berstatus **Sudah tertaut** (bukan konflik), sehingga antrean konflik mencerminkan pekerjaan yang benar-benar belum selesai. Konflik dengan sumber yang baru sebagian tertaut atau kode dimiliki lebih dari satu layanan tetap berstatus konflik.

## [3.20.3] - 2026-10-29

### Fixed

- **Nama customer dengan akhiran partnership tidak lagi diusulkan sebagai customer baru.** Kata umum `ION`/`PARTNERSHIP` pada nama tiket (mis. `PT INDO TELEMEDIA SOLUSI (ION PARTNERSHIP) Site …`) tidak lagi memecah pencocokan, sehingga baris tersebut tetap mengarah ke **PT INDO TELEMEDIA SOLUSI (ION PARTNERSHIP)** dan tidak muncul sebagai usulan customer baru pada baris konflik.

## [3.20.2] - 2026-10-29

### Fixed

- **Alias brand dicek dari Subject asli.** Nama brand di alias kini dikenali walau muncul di tengah/catatan Subject (`PT INDOTEL-MUHAMMAD SAIFUL ANAM`, `INDO TELEMEDIA SOLUSI, PT (INDOTEL) -…`, `PT VELO-PT PAKET EXPRESS …`), sehingga seluruh baris brand tersebut konsisten menuju **PT INDO TELEMEDIA SOLUSI (ION PARTNERSHIP)** / **PT NetToCyber Indonesia**, bukan terpecah menjadi usulan customer baru.

## [3.20.1] - 2026-10-29

### Fixed

- **Nama brand dengan catatan customer setelah tanda hubung.** Subject seperti `PT INDOTEL- CV BUY COMP SITE GONILAN` kini dibaca sebagai brand `PT Indotel` saja, sehingga saran customer mengikuti alias **PT INDO TELEMEDIA SOLUSI (ION PARTNERSHIP)** dan tidak lagi salah jatuh ke customer catatan (`CV BUY COMP`).

## [3.20.0] - 2026-10-29

### Added

- **Alias customer untuk nama brand lama.** Customer kini punya daftar **alias** (contoh: `INDOTEL`/`INTELMEDIA` → **PT INDO TELEMEDIA SOLUSI (ION PARTNERSHIP)**; `VELO`/`VELO NET` → **PT NetToCyber Indonesia**) yang dipakai lebih dulu saat Penautan CID menyarankan customer, sebelum pencocokan nama. Kolom `Customer.aliases` bersifat additif (`JSONB`, boleh null) sehingga image lama tetap aman. Koreksi data produksi: customer duplikat hasil batch (`PT Indotel`, `PT Indo Telemedia Solusi`, `PT Intelmedia`, `PT Intelmedia - M. SHOFA`, `PT Indotel - PT Naura Mustika Abadi`, `PT Nettocyber Indonesia`) dihapus karena belum punya layanan, `VELO` diganti nama menjadi `PT NetToCyber Indonesia`, dan alias dipasang pada kedua customer target.

## [3.19.0] - 2026-10-29

### Added

- **Bulk tautkan tiket untuk baris “Asset tersedia”.** Baris CID yang sudah memiliki layanan di Inventory tetapi tiket sumbernya belum tertaut kini bisa dicentang dan ditautkan sekaligus lewat tombol **“Tautkan tiket terpilih ke Asset”** (maksimal 50 CID). Tidak membuat layanan baru/duplikat; hanya menautkan tiket ke layanan yang sudah ada. Pilihan campuran (belum tertaut + asset tersedia) ditolak dengan pesan agar memilih satu jenis; tiket lama yang perlu konfirmasi meminta konfirmasi sebelum dijalankan. Endpoint bulk kini menerima `action: "link"` selain mode pembuatan layanan.

## [3.18.0] - 2026-10-29

### Added

- **Bulk penautan CID.** Tab **Penautan CID** kini punya checkbox per baris; pilih hingga **50 CID** berstatus belum tertaut lalu isi **customer, produk, kapasitas, perusahaan, dan status sekali** di satu dialog. Satu layanan dibuat per CID (nama layanan mengikuti nama sumber tiket) dan tiket sumber ditautkan tanpa mengubah status atau poin. Hasil per baris ditampilkan (berhasil/gagal) sehingga satu CID bermasalah tidak membatalkan sisanya. Baris **konflik** tetap harus ditangani satu per satu; tiket lama yang perlu konfirmasi wajib dicentang sebelum batch dijalankan. Endpoint: `POST /api/assets/circuit-candidates/bulk` (maksimal 50 CID, transaksi per CID).

## [3.17.1] - 2026-10-29

### Fixed

- **Saran customer tidak lagi menyatukan dua perusahaan berbeda.** Pencocokan nama sekarang hanya menganggap sama bila nama perusahaan tercatat **utuh** di nama tiket, atau customer terdaftar hanya menambah kata pemasaran umum (`NUSANTARA`, `SOLUSI`, `MEDIA`, …). Contoh yang tidak lagi salah cocok: `PT Mega Data Akses` vs `PT Mega Data Net`, `PT Lintas Teknologi Solusindo` vs `PT Lintas Media Solusindo`, `PT Sarana Cipta Komunikasi` vs `PT Cipta Data Global` — semuanya kini muncul sebagai usulan customer baru, bukan terisi otomatis ke customer lain.

## [3.17.0] - 2026-10-29

### Added

- **Saran customer & perusahaan di Penautan CID.** Tabel **Penautan CID** kini punya kolom **Customer (saran)** dan dialog **Tautkan customer & layanan** otomatis mengisi customer/perusahaan. Nama PT diekstrak dari nama tiket lama (mis. `PT JARINGAN TIANG INDONESIA GROUP-OFFICE KALIGELAN` → **PT Jaringan Tiang Indonesia Group**) lalu dicocokkan secara konservatif ke registry: bila yakin, **Customer ID** ditampilkan dan customer terisi otomatis; bila belum ada, nama PT **diusulkan** dan bisa dibuat satu klik tanpa menutup dialog. **Perusahaan layanan** (ION/SDC) disarankan dari field `company`/`Order Origin` tiket lama. Pencocokan tidak menyatukan dua perusahaan hanya karena kata kota/umum yang sama.

## [3.16.0] - 2026-10-29

### Added

- **Cross Connect dan Instalasi Rack dapat mendaftarkan CID baru.** Jenis pekerjaan Data Center kini punya pilihan **Daftarkan layanan/CID baru** — pilih customer terdaftar atau tambah customer baru, lalu isi CID, site, produk, dan kapasitas pada form tiket yang sama. Layanan didaftarkan **Pending** dan diaktifkan otomatis saat tiket Resolve, sehingga instalasi rack atau cross connect baru tidak lagi terblokir karena CID belum ada di Inventory. Pekerjaan Data Center pada CID existing tetap memakai alur satu CID seperti sebelumnya.

### Changed

- **Penautan CID selesai dalam satu dialog.** Dialog **Tautkan customer & layanan** di Assets → Penautan CID kini dapat **menambah customer baru secara inline**, mengisi **perusahaan layanan** dan **kapasitas** saat membuat layanan baru, serta melengkapi/mengubah kapasitas dan perusahaan layanan existing yang dipilih — tanpa berpindah tab ke Customers, Produk, atau detail Asset. Menautkan CID saja tidak menulis ulang kapasitas/perusahaan; validasi produk (OPEN PORT minimal 10 Gbps, DARKFIBER pair), konfirmasi alias, dan guard BOD aktif tetap berlaku.

### Fixed

- **Detail pekerjaan Data Center bertahan saat tiket diedit.** Lokasi, endpoint, detail pekerjaan, dan detail teknis kini dimuat kembali ke form edit, tidak lagi kosong atau hilang ketika tiket Data Center diperbarui.

## [3.15.0] - 2026-10-28

### Changed

- **Kapasitas 0 Mbps dianggap nilai sah.** Layanan yang kapasitasnya eksplisit 0 (termasuk hasil pembersihan data `bandwidthMbps: 0`) kini terbaca **0 Gbps**, bukan "belum diketahui": tampil di Portfolio dan halaman layanan, dan tiket **Upgrade/BOD** dapat dimulai dari 0 (arah Upgrade tetap harus menaikkan). Nilai negatif, teks, atau field tanpa satuan tetap dianggap belum diketahui.

## [3.14.2] - 2026-10-28

### Changed

- **Editor produk layanan tanpa Extended Parameters.** Dialog Tambah/Edit produk di **Assets → Produk layanan** tidak lagi menampilkan section **Extended Parameters / + Add Field**; produk cukup memiliki nama. Kolom **Field tambahan** di daftar produk juga dihapus. Definisi field lama tetap tersimpan di database dan tetap tidak diminta di form layanan — kapasitas memakai kolom **Kapasitas** yang sudah ada.

## [3.14.1] - 2026-10-28

### Fixed

- **Field produk yang tidak perlu di Assets.** Tab **Technical Parameters** pada detail layanan tidak lagi menampilkan field internal (`cidSource`, `bandwidthMbps`); kapasitas tampil sebagai baris **Kapasitas** (Gbps/pair) dan parameter produk asli tetap ditampilkan. **Edit Details** juga tidak lagi meminta input `Bandwidth` duplikat — kapasitas diisi lewat kolom Kapasitas yang sudah ada.

## [3.14.0] - 2026-10-28

### Added

- **Saran & adopsi kapasitas dari riwayat tiket.** Form Pekerjaan Layanan menampilkan bandwidth existing hasil pembacaan riwayat tiket CID (konfigurasi perangkat, nama client, `Kapasitas Existing`, EWO) dengan tombol **Isi ke Inventory**, dan kapasitas tujuan Upgrade/Downgrade terisi otomatis dari teks EWO. Server juga mengadopsi kapasitas Inventory otomatis saat Upgrade/Downgrade/BOD dibuat bila bukti terbaru tidak ambigu; bukti yang bertentangan ditolak dengan daftar kandidat. Tersedia `scripts/backfill_capacity_hints.mjs` (dry-run/apply + CSV review) untuk backfill massal per customer, dengan audit `service.capacity_from_ticket` dan cap waktu asal tiket.

## [3.13.1] - 2026-10-27

### Added

- **Preflight Google Drive read-only.** `GET /api/internal/drive-sync/check` menukar kredensial menjadi token lalu membaca metadata folder tujuan (tanpa menulis ke Drive), sehingga aktivasi bisa divalidasi sebelum lampiran pertama diunggah.
- **Skrip operasi Drive.** `scripts/_deploy/_check-gdrive.sh` (status read-only: env, counter, preflight, error terakhir) dan `scripts/_deploy/_activate-gdrive.sh` (aktivasi satu perintah, idempotent, `--dry-run`, dan otomatis mengembalikan `.env` + container bila preflight gagal).

## [3.13.0] - 2026-10-27

### Added

- **Arsip lampiran tiket ke Google Drive.** Lampiran tiket dan lampiran balasan diarsipkan otomatis ke Google Drive dalam satu folder per tiket, dengan link **Drive** di samping nama file pada halaman tiket. Mendukung service account (Shared Drive atau domain-wide delegation) dan OAuth refresh token; percobaan ulang otomatis lewat sweep 5 menit, plus endpoint backfill untuk arsip lama. Fitur dorman sampai env `GDRIVE_*` diisi — panduan lengkap di `docs/GOOGLE_DRIVE.md`.
- **Migrasi aditif tabel `Attachment`** (`driveStatus`, `driveFileId`, `driveUrl`, `driveFolderId`, `driveSyncedAt`, `driveAttempts`, `driveError`). Jalankan `prisma/changes/20261027_drive_attachments.sql` sebelum mengganti image; lampiran lama ditandai `skipped` sehingga tidak ada backfill otomatis.

## [3.12.2] - 2026-10-27

### Fixed

- **Impacted topology only for trouble tickets.** The “Network Topology (Impacted)” heading and the per-CID “pemulihan CID” checklist no longer appear on new-installation/service-work tickets. “(Impacted)” now applies to trouble tickets only, and the recovery count/checklist appears only on tickets that link more than one CID — the case that actually gates Resolve/Closed.
- **Resolve guard names the RFS date.** Resolving a service-work ticket before its RFS/effective date now reports that date, for example “RFS 2026-11-01 belum tiba; tiket belum dapat di-Resolve.”, instead of the generic “tanggal efektif di masa depan”.

## [3.12.1] - 2026-10-26

### Fixed

- **Company validation message.** An unknown company now returns HTTP 400 with the allowed list instead of a generic 500 on service create/edit.

## [3.12.0] - 2026-10-26

### Added

- **Unified company master.** One structured company list in **Settings Ã¢â€ â€™ Branding** now feeds the Asset *Perusahaan layanan* dropdown, ticket/team filters, and evaluation placement. Each entry has a code, display name, operational group, aliases, active flag, and a "selectable in Asset" flag.
- **`GET /api/companies`** so every dropdown reads the same source; new companies can be added from Settings without a deploy.

### Changed

- Service create/edit company validation now accepts any active company code or alias from the configured master (defaults: ION, SDC, INDOTEL, Alcen, CMD; *Sistercompany* stays ticket-filter only).
- `companyNames` is derived from the active companies on save, keeping ticket filters and workflow policies compatible.

## [3.11.1] - 2026-10-26

### Fixed

- **Confirmed mapping with a legacy code format.** A site-name conflict can now be confirmed when the row also carries the "Pekerjaan layanan teridentifikasi" reason (produced by a legacy-format code), instead of being rejected as an unrelated conflict.

## [3.11.0] - 2026-10-26

### Added

- **Change a service product.** The Asset edit form now lets an operator switch the product/template (for example METRO-E ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ OPEN PORT). Capacity fields follow the new product automatically: OPEN PORT seeds the 10 Gbps minimum, DARKFIBER keeps a pair count, and an invalid switch is rejected with a clear message.

## [3.10.2] - 2026-10-26

### Fixed

- **Downtime permission scope.** `edit_own_tickets` no longer allows editing downtime on someone else's ticket; broad rights (`edit_other_tickets`, `modify_tickets`, `manage_tickets`, `manage_sla`), the CS/Manager/Admin roles, and the ticket's PIC or creator still may edit it.

## [3.10.1] - 2026-10-26

### Added

- **Downtime editing for the CS desk and the ticket PIC.** The outage badge now has an "Ubah waktu downtime" / "Catat downtime" action that edits only the downtime fields, without granting the broad ticket-edit permission. Admin, Manager, CS department, permission holders (`manage_sla`, `manage_tickets`, edit permissions), the assignee and the ticket creator may use it.

### Fixed

- The internal `serviceRecovery` value no longer appears in the ticket's "Attached Parameters" list.

## [3.10.0] - 2026-10-26

### Added

- **Per-CID recovery checklist.** Tickets that affect several circuits show a "CID pulih" checklist and the per-CID SLA deadlines on the ticket; a multi-CID ticket can only be Resolved/Closed after every circuit is marked recovered.
- **Per-CID outage report.** The outage/SLA report gains a CID filter; when filtered by customer or CID it lists one row per requested circuit, so the report never shows another customer's circuit or another CID of the same ticket.

## [3.9.2] - 2026-10-26

### Fixed

- **New-ticket form feels unresponsive.** Submitting with a missing or invalid field now scrolls the offending field into view and shows the reason next to the button and as a toast; unexpected client errors are surfaced instead of silently doing nothing.

## [3.9.1] - 2026-10-26

### Fixed

- **Confirmed mapping also works when the source ticket also needs classification confirmation.** The site-name conflict check no longer rejects rows that carry the expected "review" reason, since that confirmation is already required separately.

## [3.9.0] - 2026-10-26

### Added

- **Confirmed mapping for site-name conflicts.** A CID whose source tickets name different sites can now be mapped after an explicit confirmation; the server still refuses it when a source ticket is already linked, another service owns the code, or the conflict involves anything other than the differing site names.

## [3.8.0] - 2026-10-26

### Added

- **Search by ticket number on CID mapping.** The Penautan CID search now matches source ticket tracking IDs as well as the CID and source names, the source ticket number is visible on each row, and the empty state explains what the search covers.

## [3.7.1] - 2026-10-26

### Changed

- **Installation subject without the company name.** The subject now reads `Instalasi Baru - CID: <CID> - Site <site>`, and a service name that starts with the customer/company name (including legal forms written before or after the name, and brand notes in parentheses) is reduced to the site part. The customer already has its own field, so it is no longer repeated in the subject.

## [3.7.0] - 2026-10-26

### Changed

- **Auto-filled installation subject.** The new-ticket form now builds an installation subject from the work type, the CID and the "Nama layanan/site" value ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Â for example `Instalasi Baru - SAP-C-0006-0770 - ERIK CAHYONO ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦`. It updates as those fields are filled in and stops once the operator edits the subject manually, so the site name no longer has to be typed twice.

## [3.6.3] - 2026-10-26

### Fixed

- **Preventive JSON rendering hardening.** All `customData` value rendering now goes through one shared formatter, so a JSON object or array can no longer reach React as a raw child. The service detail parameter tab (same latent pattern) is covered too.
- **Recoverable page errors.** A route-level error boundary now shows a retry screen with the error digest instead of an unusable page when a render fails.

## [3.6.2] - 2026-10-26

### Fixed

- **Ticket detail crash on work-routed tickets.** The "Attached Parameters" list rendered raw `customData` values, so tickets created through the work flow (which store a `serviceRouting` array) failed with "Objects are not valid as a React child" and the page showed an application error. Values are now formatted to text and internal routing metadata is excluded from the list.

## [3.6.1] - 2026-10-26

### Fixed

- **Light/dark contrast.** The top bar, navigation links, theme and profile buttons, dropdowns, badges and overlays now read from the theme tokens instead of fixed white values, so the dashboard is legible in light mode while dark mode is unchanged.

## [3.6.0] - 2026-10-25

### Added

- **Ticket involvement list.** Personal Kinerja now lists the tickets where the member was PIC or responded, with a link to each ticket, status, resolution date, response minutes and points.
- **Monthly comparison.** The team view compares the current month with the previous month: average activity score, points per member, resolved tickets per member and their deltas, sorted by score growth.

### Changed

- **Unified team table.** The activity ranking now includes formal score/status columns when formal results exist, with a Rincian action; the separate formal member and department tables were removed so each department has one table.

## [3.5.1] - 2026-10-25

### Fixed

- **Kinerja performance.** Ticket-timeline evidence (resolved-ticket comments and assignment history) is loaded only for the personal view; the team overview no longer repeats those queries for every member.

## [3.5.0] - 2026-10-25

### Added

- **Ticket timeline metrics.** Personal Kinerja now derives first response (including internal replies), handling time from assignment, total resolution time, on-time completion, SLA cleanliness and follow-up timeliness from ticket timestamps and assignment history. Resolved tickets therefore have evidence even when there are no public replies or manual reviews.

### Changed

- **Evidence metrics.** The public-response-only metric is replaced by an assignment-based response metric; manual quality/timeliness rows are shown only when reviews exist; the analysis highlights tickets resolved and on-time/SLA outcomes.

### Fixed

- Internal-only tickets no longer report insufficient evidence for first response when `firstRespondedAt` is recorded.

## [3.4.0] - 2026-10-25

### Added

- **Department-scoped activity ranking.** Activity scores and ranks are now calculated inside each department/company cohort, and the team table sorts by department before rank. A small department is no longer compared with a large one.
- **Personal department rank.** In simulation, each member sees their own activity rank and score inside their department. Staff still cannot list or see other members' rankings.

### Changed

- **Kinerja activity ranking.** Volume components are normalised against the department/company maximum instead of the whole accessible scope; competition ranks are assigned per cohort.

## [3.3.0] - 2026-10-25

### Added

- **Activity score.** The team activity table now calculates a 0ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Å“100 operational score ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Â 40% points, 35% resolved tickets, 25% responses, each relative to the highest value in the current filter ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Â and sorts members by it. It is labelled as operational activity, not the formal evidence-based evaluation.

### Changed

- **Kinerja overview API.** Each member row now includes `score`, and the activity ranking uses it before falling back to points.

## [3.2.0] - 2026-10-25

### Added

- **Team activity ranking.** The Kinerja team view now ranks members by the month's operational activity ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Â resolved tickets, comments (responses) and ledger points ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Â with monthly totals. It is labelled as operational activity and kept separate from the formal evaluation.

### Changed

- **Kinerja overview API.** Adds `activitySummary` and per-member `resolved`, `responses` and `points`, aggregated from tickets resolved in the month, comments authored in the month, and `TicketHistory` points.

## [3.1.1] - 2026-10-25

### Added

- **Kinerja readiness panel.** The team view now explains why formal scores are unavailable instead of only showing `0%`, listing how many members have a full-month placement, a published policy, a schedule context and reviewed evidence, with links to the setup and review pages.

### Changed

- **Kinerja overview API.** Each member row now carries its blocking reasons and the response includes a readiness summary (assigned, with policy, with context, reviewed activities, ready and excluded). The team count line now explicitly says ÃƒÂ¢Ã¢â€šÂ¬Ã…â€œnilai formalÃƒÂ¢Ã¢â€šÂ¬Ã‚Â.

## [3.1.0] - 2026-10-24

### Added

- **Master data CRUD for trouble and service work types.** Add, edit, deactivate and delete entries from a dialog, with row-level status switches, usage counts and search. Entries still referenced by tickets cannot be deleted; the dialog explains why and offers deactivation instead.
- **Accessible `MasterPicker` combobox.** Replaces native selects in the master forms and in the ticket work type, department and PIC fields. Supports arrow/Home/End navigation, typeahead, Escape without closing the surrounding dialog, `aria-activedescendant` and flip-up placement on short viewports.
- **Changelog process.** Adds `CHANGELOG.md`, a writing guide and an automated format check (`npm run changelog:check`) so every release records its notable changes.

### Changed

- **Settings.** The workflow rule list loads when the page opens, publishing asks for confirmation, failed writes show an inline error instead of appending the API error body as a table row, API keys are masked in the branding form, and status uses text badges instead of emoji.
- **Reports, tickets and dashboard.** Primary, secondary and destructive actions are visually distinct; wide report and ticket tables use labelled, keyboard-scrollable regions with captions and column scopes; save and delete errors appear next to the action that produced them; the outage report preview scrolls into view when opened.
- **Ticket detail.** Closing a ticket asks for confirmation, comment failures are reported inline without losing the text, and Edit is the primary action while Delete is a danger ghost.

### Fixed

- **Button variants overridden by page CSS.** Primary buttons no longer lose their accent fill to page-level descendant selectors such as `.actions button`; report tab, pager and preset rules are guarded with `:where()` so their active states still win.
- **Mobile readability.** Report tables scroll inside a labelled region with a minimum width instead of collapsing into unreadable columns, and settings forms collapse to one column on narrow screens.
- **Ticket test harnesses.** The work-v2 form can be bundled in tests again (`node:crypto` stub and CSS output path), and the stale work-type and classification UI tests were rewritten for the current form.

### Security

- **Guarded master deletion.** `DELETE` endpoints return `409` with the ticket usage count for masters that are still referenced, preventing dangling ticket history.

## [3.0.0] - 2026-10-24

### Added

- **CID-linked trouble classification.** Trouble and installation tickets require a service CID, a symptom and a cause; managed master data, inactive snapshots and per-ticket outage reporting feed the SLA and outage reports.
- **Service work from a CID.** Installation, upgrade, downgrade, change and terminate work update inventory atomically, with a circuit identifier registry, multi-format CID parser, read-only audit and controlled backfill.
- **Customer-centric Assets.** Grouped customer inventory, compact service rows, searchable CID mapping and contextual ticket actions from a service.
- **Workflow policies.** Versioned rules with ordered phases, per-phase job categories, audited category overrides and admin workflow settings.
- **Performance evidence and reports.** Evidence-based monthly evaluation in simulation mode, private department rankings, versioned rules, structured daily reports and scoped monthly archives.
- **Service capacity reporting.** Canonical Gbps inputs, DARKFIBER pair units, OPEN PORT 10G minimum, circuit capacity totals and a reversible missing-bandwidth backfill.

### Changed

- **Work-v2 ticket forms.** Classification is independent of scoring category, CID is required for service work, temporary BOD has an explicit lifecycle, and legacy fields are removed from the form.
- **Shared interface foundation.** System typography, compact spacing, flat surfaces, responsive tables, accessible controls and light/dark design tokens applied across pages.

### Removed

- **Legacy ticket fields.** Custom parameters, manual company/vendor, priority, ticket type, queue and manual category were removed from the create form.

### Fixed

- Ticket status contrast and theme colour regressions, asset filter stability, compact customer product lists, and mobile settings tables.

## [2.5.1] - 2026-09-29

### Added
- **Work hours: on-call and WFH**: `S1+OC` now counts the S1 hours (08:00ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Å“17:00) as the shift and the `S1+OC` window (22:00ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Å“08:00) as a separate on-call window. Activity there is an `oncall` segment with `stats.onCallHours`, not overtime or idle. Core (POLA_2) weekend working days are flagged `shift.workMode = "wfh"`; on-call is always WFH. The timeline now positions segments by clock time.
- **Schedule generate warnings**: when the weekly OFF quota cannot be met in a month-boundary week, generate still succeeds and the toast lists the person and week to fix manually.

### Changed
- **Weekly OFF quota per MondayÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Å“Sunday cycle is hard, including month-boundary weeks**: Core 1 weekday + 1 Saturday/Sunday OFF; POLA_4/5/6 exactly 3 OFF. OFF days already in the previous month (history) and the next month (if generated, sent as `future`) are counted. POLA_6 full weeks moved from soft 2ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Å“4 to hard 3. If the hard version is infeasible, the solver retries with the boundary quota as a heavy penalty and returns `warnings`.
- Shift solver CPU is capped by `SOLVER_WORKERS` (default 4 threads).
- 12-hour polas (POLA_4/5/6) use 08:00ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Å“20:00 / 20:00ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Å“08:00 shift windows in work hours; overnight shifts are counted until the next morning.
- CS engagement score = 1 per ticket created + 1 per reply + 1 per other status action (the ÃƒÆ’Ã¢â‚¬â€5 on created tickets is removed).

### Fixed
- Bug report EWO2-API-20260929: `resolvedCount` counts resolved tickets assigned to the user in the period; TTR is measured per resolve cycle (from `reopenedAt` when reopened); SLA `uptimePercentage` is averaged per affected customer with overlapping outages merged (new `affectedCustomers`); open outages on resolved tickets end at `resolvedAt`; service-desk `byStatus` respects the `days` window and `breachRate` has 2 decimals.
- Shift solver temp department data is cleaned up even when a solve fails.

## [2.5.0] - 2026-09-29

### Added
- **Integration API v1 (read-only) for all main menus**: New `X-API-Key` endpoints for Dashboard (`/api/v1/dashboard`, `/dashboard/live-ops`, `/dashboard/sla-alerts`), Points & Performance (`/api/v1/reports/performance/{userId}`, `/reports/leaderboard`, `/reports/work-hours`), SLA & Analytics (`/api/v1/reports/sla`, `/reports/service-desk`), full ticket detail (`/api/v1/tickets/{trackingId}/full`, `GET /api/v1/tickets?view=full`) and reference data (`/api/v1/meta/users`, `/meta/job-categories`, `/meta/queues`, `/meta/custom-fields`).
- **New integration scopes**: `tickets:read:full`, `dashboard:read`, `reports:performance:read`, `reports:sla:read`. Ticket list gains filters `priority`, `ticketType`, `assigneeId`, `jobCategoryId`, `queueId`, `slaBreached`, `q`.
- **Docs**: `docs/AI_AGENT_TICKETS.md` rewritten as an AI-agent guide covering every menu; `docs/API_V1.md` and OpenAPI (1.1.0) updated.

### Changed
- Report logic (performance, leaderboard, SLA, service desk, work hours, dashboard, live ops, SLA alerts) moved into `lib/reports/*` and shared by the UI and the Integration API.

### Security
- Passwords are now bcrypt-hashed on create/update; legacy plain-text passwords are re-hashed on next login. The `password` field is omitted from every Prisma user query by default.
- Removed the unauthenticated `/api/debug` endpoint.
- `/api/seed` is Admin-only (except on an empty database) and never resets existing passwords.
- `/api/analyze-performance` requires a session with performance view permission.
- `GET /api/settings/branding` is Admin-only (it exposed API keys).
- Public CSAT and ticket tracking accept only the tracking ID (no numeric-ID enumeration).
- `/api/uploads` hardened against path traversal and serves unknown file types as attachments with `nosniff` + CSP sandbox.

### Fixed
- Branding settings update now awaits the config write.

## [2.4.1] - 2026-06-13

### Added
- **Configurable Gemini AI Model**: Introduced a new "Gemini AI Model ID" configuration field in the Admin Settings (Preferences). This allows administrators to dynamically switch between Gemini model versions (e.g. from `gemini-1.5-flash` to `gemini-2.0-flash`) without redeploying the application, solving the `404 Not Found` API model restrictions.

## [2.4.0] - 2026-06-13

### Added
- **TypeScript Infrastructure (Phase 1)**: Integrated TypeScript compiler with `allowJs: true` to begin an incremental architectural migration. Created `tsconfig.json` and refactored the first batch of core files (`ComparisonModal.tsx` and `app/api/analyze-performance/route.ts`) to enforce strict type-safety.
- **Global Loading Skeletons**: Installed and implemented `react-loading-skeleton` globally to replace legacy CSS spinners with elegant, placeholder content blocks during async data fetching.
- **Global Error Toaster**: Installed `react-hot-toast` and injected `<Toaster />` into `app/layout.js`. Standardized error handling visually to prevent silent API failures (such as invalid AI configurations) by rendering beautiful, screen-floating notifications.

## [2.3.1] - 2026-06-13

### Changed
- **Gemini AI API Key Configuration**: Removed the Gemini API Key input field from the NOC Member Comparison Modal. The API Key configuration is now securely centralized in the Admin Settings (`/settings` -> Preferences tab -> Application Branding) and injected dynamically into the analysis route.

## [2.3.0] - 2026-06-13

### Added
- **Gemini AI Performance Analysis**: Integrated `@google/generative-ai` (`gemini-1.5-flash`) to generate human-readable narratives comparing staff performance (resolved, involved, comments) directly in the NOC Member Comparison Modal. Added UI input to set the `GEMINI_API_KEY` dynamically.
- **Multiple Linked Incidents**: Upgraded the new ticket form to support multiple telecom assets/services selections at once via a pill-based UI layout, linking all selected IDs directly to the ticket entity.
- **Auto-enable SLA Tracking**: Implemented dynamic automation that automatically checks the "Enable External SLA Tracking" timer whenever a customer asset/service is selected.
- **OKLCH Theme Migration**: Refactored `globals.css` to adopt a modern, perceptually uniform OKLCH color space (scales 50-900) mapped seamlessly to existing functional CSS variables.

## [2.2.1] - 2026-06-06

### Added
- **Ticket Reopen Cycle Timer**: Reset timer functionality when reopened from a resolved state using a metadata-based cycle age (`reopenedAt`) stored in `customData` without losing the original ticket `createdAt` history. This preserves audit integrity, aligns comment timestamps chronologically, and updates workload grids, LiveOps boards, and TTR analytics.

## [2.2.0] - 2026-06-06

### Added
- **Team Work Hours Timeline**: Visual horizontal daily timeline tracking active work blocks, scheduled shift windows, and overtime blocks dynamically.
- **PIC Diligence & Loyalty Analysis**: System-generated score (0-100) and qualitative evaluation of PIC contributions based on ticket activities, comment detail length, touch frequency, and tech/courtesy keywords.
- **UI/UX Scroll-Experience Upgrade**: Added premium thin rounded scrollbars that adapt dynamically to Dark/Light themes, smooth scrolling, overscroll confinement (`overscroll-behavior: contain`), and touch momentum for mobile/tablet devices.

## [2.1.7] - 2026-06-04

### Added
- **Master Ticket Permission Extensions**: Enhanced `manage_tickets` to allow master administrators and CS to edit `Customer / Reporter Name` and edit *all* comments/replies inside any ticket.
- **Auto-Grow & Plain-Text Textarea Editor**: Textarea editor for ticket description now automatically adjusts its height according to content length (auto-grow) and automatically cleans legacy HTML tags into clean plain-text line breaks when entering edit mode.
- **Manual Downtime LiveOps Override**: Integrated manual downtime parameters (`startDowntime` and `endDowntime` / `downtimeMinutes`) to override standard creation time and age durations on the Live Operations Board, main dashboard workload grids, and CSV exports (with orange `ÃƒÂ¢Ã‚ÂÃ‚Â±ÃƒÂ¯Ã‚Â¸Ã‚Â` icons).

### Removed
- **Impacting Services (Optional Link)**: Removed the deprecated Impacting Services dropdown and badges from the ticket creation form.

## [2.1.6] - 2026-06-04

### Added
- **Autocomplete Customer Search**: Replaced manual "Customer / Reporter Name" input with `AsyncSearchSelect` connected to the customer database search endpoint `/api/assets/customers/search`, while still allowing manual text overrides for new customers.
- **Outage Downtime Tracking**: Added "Catat Waktu Outage / Downtime" checkbox to ticket creation and edit forms. This prompts for start and end datetime-local inputs and automatically calculates downtime duration in minutes, storing it safely in the `customData` JSON field.
- **Monthly SLA & Downtime Analytics**: Added a new dashboard card to the Service Detail page (`ServiceDetailClient.js`) that calculates total monthly tickets, total accumulated downtime, and availability SLA percentages dynamically for the selected month (with green/yellow/red SLA status indicators).

## [2.1.5] - 2026-06-04

### Added
- **Permission Option `modify_tickets`**: Integrated `modify_tickets` capability check as a togglable option in the Access Settings checklist, mapping to ticket editing, status transitions, and assignment actions.
- **Permission Option `manage_departments`**: Isolated sub-department creations, updates, and routing preferences behind a dedicated `manage_departments` permission.
- **Permission Option `view_live_ops`**: Added `view_live_ops` to control access to real-time operations board and dashboard metrics.

### Security
- **Strict Role API Gating**: Removed the `manage_users` fallback check from Security Roles APIs and UI components. Role creation/modification is now strictly constrained to users with `manage_roles` permission or `Admin` role.
- **Removed Hardcoded Role Overrides**: Eliminated hardcoded `role === 'Manager'` checks across all modules (Assets, Knowledge Base, Meetings, Schedules, Reports, Dashboard, and Tickets) to ensure the checklist permissions are strictly respected.
- **Access Manager Tab Gating**: Secured the team settings tabs to only show Users, Roles, or Departments lists to users with corresponding permissions.

## [2.1.4] - 2026-06-04

### Added
- **Master Ticket Management Permission (`manage_tickets`)**: Introduced a master permission allowing users to bypass granular checks and perform all ticket operations (view, create, edit, assign, change category, modify SLA, and delete tickets).
- **Ticket Creation Permission (`create_tickets`)**: Restressed ticket creation capabilities to users with `create_tickets` or `manage_tickets` permissions, and conditionally rendered "+ Create Ticket" button on tickets dashboard and dashboard pages.
- **SLA Timer Management Permission (`manage_sla`)**: Restricted the capability of checking/unchecking SLA timers and changing follow-up minutes on the ticket edit form and ticket replies.
- **Internal notes visibility and creation control (`view_internal_notes`, `manage_ticket_notes`)**: Restricted reading and writing of internal activity notes to authorized roles only.

## [2.1.3] - 2026-06-04

### Added
- **Granular Ticket Edit Permissions**: Introduced two new dynamic capabilities `edit_own_tickets` (Edit tickets created by oneself) and `edit_other_tickets` (Edit tickets created by others).
- **Backend & Frontend Enforcement**: Enforced checks on both the client (hiding/showing Edit details button based on ticket ownership and capability) and the server (validating user ownership and permissions in the PATCH api endpoint).
- **Settings checklist integration**: Added new security role permission check items on the Team & NOC Staff access management settings page.

## [2.1.2] - 2026-06-03

### Fixed
- **Next-Auth Session Cache & Admin Menu Visibility**: Updated the Next-Auth session callback to fetch user roles and permissions dynamically from the database on every session check instead of relying on static, cached values in the JWT. This ensures that role promotions/demotions and permission overrides take effect instantly across the Navbar and all client/server components without requiring the user to manually log out and log back in.

## [2.1.1] - 2026-06-03

### Added
- **External API Key Admin Setting**: Added a setting field under the branding configuration form in Team Preferences, letting Admins set and rotate the secret API Key directly from the UI.
- **Dynamic Configuration Sync**: Enabled endpoint `/api/external/tickets` to fetch keys dynamically from `/app-config.json` when `EXTERNAL_API_KEY` is not present in process environment.

## [2.1.0] - 2026-06-03

### Added
- **External Ticket Creation API**: Created a new programmatic route `/api/external/tickets` for third-party systems to submit incidents, with API Key authentication via `X-API-Key` headers and auto-assignment.
- **Ticket Dropdown Status Expansion**: Added all 9 valid ticket statuses to the Ticket Detail page select list so they display correctly.

### Security
- **API Status & Priority Validation**: Implemented strict validation checks on status and priority in `/api/tickets/[id]` (PATCH) and `/api/tickets` (POST) routes, returning a 400 Bad Request if an invalid value is sent.

## [2.0.0] - 2026-06-02

### Added
- **Sky View & Tab Switcher**: Refactored the main dashboard (`/dashboard`) into a stateful client wrapper `<DashboardClient />` featuring an elegant Tab Switcher for Admin, Manager, and Superadmin roles.
  - **My Workspace**: Focuses on personal workflows including individual shifts, assigned tickets, and local metrics.
  - **Sky View**: Renders global operational analytics:
    - *NOC Global Health KPIs*: Tracks total active outages, critical SLA pings, global MTTR, and total active tickets.
    - *NOC Staff Workload Heatmap*: Displays load capacity and active ticket counts per engineer.
    - *Customer Outage Impact Matrix*: Aggregates active outages and high priority incidents by commercial customer/client name with total downtime durations.
    - *SLA early warning radar*: Displays a priority-ordered list of active tickets closest to breaching their SLA deadline.

## [1.8.0] - 2026-06-02

### Added
- **Resolved Tickets Default Hiding & Toggle**: Modified the Live Operations Board to hide resolved tickets by default. Added a "Tampilkan Resolved" checkbox toggle to the filter bar (aligned beautifully to the right) to easily display resolved tickets when needed. If the status dropdown is explicitly set to "Resolved", the resolved tickets will also show.

## [1.7.0] - 2026-06-02

### Fixed
- **PIC / Assignee Search Reset**: Fixed a bug in `SearchableSelect` where the dropdown options were overly filtered by the currently selected value when re-opening/focusing. The input search text is now cleared on focus to display all options, and reverts to the selected value upon clicking outside without choosing a new one.

### Added
- **Searchable Badged Multi-Select for Impacting Services**: Replaced the long, vertically scrollable checkbox checklist of services in the new ticket form with a searchable multi-select tag input. Selected services are rendered as clearable badges (with a `ÃƒÂ¢Ã…â€œÃ¢â‚¬Â¢` button to remove them) and search allows filtering by customer name, service name, or service ID.

## [1.6.0] - 2026-06-02

### Added
- **Granular Ticket & Admin Capabilities Checklists**
  - Split `modify_tickets` permission into distinct granular capabilities: `change_ticket_status` (open/resolve/priority status toggles), `assign_tickets` (assigning to staff/tim), and `change_job_category` (selecting job categories/performance points).
  - Split `manage_users` permission into `manage_users` (managing NOC staff registry accounts) and `manage_roles` (accessing security role checklists and updating capabilities).
  - Refactored ticket details page (`page.js`) and client client component (`TicketDetailClient.js`) to disable or enable status, assignment, and job category selectors independently based on granular capabilities.
  - Implemented server-side validation checks in `api/tickets/[id]` PATCH/DELETE, `api/users`, and `api/roles` endpoints to reject unauthorized attempts to update status, assignments, categories, staff accounts, or role mappings.
  - Aligned database seed config (`seed-permissions.js`) to automatically assign all 13 granular permissions to Admin and 9 to Manager roles.

## [1.5.0] - 2026-06-02

### Added
- **Database-Driven Roles & Permissions System**
  - Migrated the application's access control (RBAC) checks from hardcoded role comparisons (e.g. `role === 'Admin'`) to dynamic, database-driven capability checks (e.g. `permissions.includes('...')`).
  - Added `permissions` (JSON array) field to the `Role` model in the database schema.
  - Implemented initial migration & seeding script (`seed-permissions.js`) to set up capabilities for default Admin and Manager roles.
  - Attached permissions dynamically to the user session securely inside NextAuth JWT and session callbacks.
  - Added a premium, dynamic checklist UI in Team Management for editing and toggling specific capabilities on user roles dynamically.
  - Refactored 20+ files across Reports, Roster Schedules, Meetings, Knowledge Base, and Customer Assets/Topology components to enforce the dynamic permissions model.

## [1.4.0] - 2026-06-02

### Added
- **Dynamic Dashboard Configuration per Department**
  - Integrated "Dashboard Settings" tab in Helpdesk settings page, enabling Admin users to configure widgets, monitored job categories, and default ticket scopes per department.
  - Dynamically controls visibility of dashboard widgets (KPI Cards, Job Category Monitor, Live Operations Board, My Follow-Ups, Weekly Shifts, Analytics Trends) based on user department settings.
  - Enforced department-specific Job Category filtering on all dashboard stats, charts, and metrics.
  - Enforced department-specific Default Scope overrides (Global, Dept, Me) on dashboard loading and secured URLs scope transitions.

## [1.3.5] - 2026-06-02

### Fixed
- **Descriptive Error Alert for Ticket Status Updates**
  - Updated `TicketDetailClient.js` to parse and display specific backend API error responses (`res.json().error`) on status changes instead of showing a generic "Failed to auto-update ticket property." error message.
  - This informs the user of actual business rules, such as the system's same-day re-open restriction for resolved tickets: *"Cannot Re-Open or Modify a Ticket that was designated 'Resolved' on the exact same chronological Date..."*

## [1.3.4] - 2026-06-02

### Added
- **Job Category Dropdown in Advanced Filters**
  - Integrated a new "Job Category" dropdown filter selector in the advanced filter panel on the tickets page (`TicketAdvancedFilter.js`).
  - Added dynamic state synchronization in advanced filters using a `useEffect` watching search parameters to keep checkboxes and dropdowns in sync with client-side URL changes.

### Fixed
- **Dashboard Category Monitor Card Links**
  - Fixed Job Category Monitor card links in `page.js` to correctly append `&jobCategory=...` to the URL. This resolved the issue where clicking "Installasi" or other category cards listed unrelated categories on the tickets page.

## [1.3.3] - 2026-06-02

### Fixed
- **Authentication & Login Redirect Loop (Sign out/Sign in Issue)**
  - Fixed Next.js client-side router cache staleness loops by replacing client-side `router.push("/")` with a full-page window redirect (`window.location.href = "/"`) on successful login.
  - Replaced manual sign-out redirection in `Navbar.js` with NextAuth's native `signOut({ callbackUrl: '/login' })` method to ensure cookies and local states are cleared cleanly and synchronously.
- **Credentials Password Support (Bcrypt & Plain-text)**
  - Updated NextAuth credentials authorization logic to support both bcrypt-hashed passwords (used for imported Hesk users) and plain-text passwords (used for seeded/manually created users), preventing login failures due to password hashing mismatches.

## [1.3.2] - 2026-06-02

### Added
- **Global vs Department Dashboard Scope Toggle**
  - Integrated a premium, modern pill-styled Toggle on the dashboard header for CS, Admin, and Manager users to control the query context.
  - Users with global access can switch between the **Global** scope (viewing all tickets across the system) and the **Dept** scope (viewing only tickets assigned to them or their department).
  - Non-global staff (technicians, engineers, etc.) are restricted strictly to their assigned tickets with no toggle available.
  - Linked selected scope to the Live Operations Board widget, ensuring dynamic table re-fetching on toggle state change.

## [1.3.1] - 2026-06-02

### Added
- **App Version Display**
  - Integrated current package version information (`v1.3.x`) directly into the global navigation bar (`Navbar`).

### Fixed
- **Ticket Deletion Failure (Relation Constraints & Caching & API Permissions)**
  - Fixed ticket delete backend endpoint to gracefully set `linkedTicketId` to `null` for any related `ActionItems`, preventing foreign key constraint errors (500) during database purge.
  - Aligned backend API permissions for DELETE tickets to authorize CS department operators (matching frontend `canModifyTicket` check), and added alert popup on delete failures.
  - Fixed client-side ticket deletion routing cache issue by checking `fetch` status and forcing a full reload (`window.location.href = '/tickets'`) instead of a client-side navigation (`router.push`). This guarantees the deleted ticket immediately disappears from the listing page.
- **User/Team Management Session Staleness**
  - Updated User Management API endpoints (`POST /api/users`, `PATCH /api/users/[id]`, `DELETE /api/users/[id]`) and Admin pages (`/team`, `/settings`) to verify the user's role directly from the database rather than relying on the cached Next-Auth JWT token. This ensures role promotions/overrides (e.g. promoting a user to Admin to manage the team and edit passwords) take effect immediately without requiring the user to log out and log back in.

## [1.3.0] - 2026-06-02

### Added
- **Internal Notes & Activity Log System (Phase 1)**
  - Added `TicketNote` model to database schema (`prisma/schema.prisma`).
  - Added new REST API endpoint for managing internal notes: `POST /api/tickets/[id]/notes` and `GET /api/tickets/[id]/notes`.
  - Added interactive **Activity Timeline** sidebar in Ticket Detail UI.
- **Job Category Monitoring Panel (Phase 2)**
  - Added dashboard support for fetching and displaying active/today/resolved tickets per category.
  - Added job category breakdown charts (stacked bar and donut charts) in `DashboardCharts.js`.
- **CS Live Operations Board (Phase 3)**
  - Added live dashboard tracker (`LiveOpsBoard.js`) mimicking spreadsheet structure.
  - Added real-time filtering (Category, Status, PIC), sorting, and inline note-adding features.
  - Added export to CSV capability.
  - Added API route `GET /api/dashboard/live-ops` to serve board dataset.

### Changed
- **Dashboard Layout Redesign (Phase 4)**
  - Revamped layout to modern, dark-themed UI with glassmorphism effects.
  - Upgraded KPI cards to show *In Progress*, *Resolved Today*, and *Average Time-To-Resolution (TTR)* metrics.
  - Enhanced *Today's Pulse* widget to display aggregate operations.
- **Ticket List & Search (Phase 5)**
  - Added Job Category column in the tickets listing page.
  - Added Job Category multi-select filters and Date Range picker in advanced filters.
  - Added query parameter parsing (`?jobCategory=X`) for seamless click-throughs from dashboard panels.

### Fixed
- **Next.js Build Process**
  - Added `getServerSession` security verification on `/meetings/new` page to force dynamic rendering and resolve local build connection issues caused by database queries on static paths.

[Unreleased]: https://github.com/hendrax5/noc-manager2/compare/v3.24.1...HEAD
[3.24.1]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.24.1
[3.24.0]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.24.0
[3.21.0]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.21.0
[3.20.4]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.20.4
[3.20.3]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.20.3
[3.20.2]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.20.2
[3.20.1]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.20.1
[3.20.0]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.20.0
[3.19.0]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.19.0
[3.18.0]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.18.0
[3.17.1]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.17.1
[3.17.0]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.17.0
[3.16.0]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.16.0
[3.15.0]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.15.0
[3.14.2]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.14.2
[3.14.1]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.14.1
[3.14.0]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.14.0
[3.13.1]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.13.1
[3.13.0]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.13.0
[3.12.2]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.12.2
[3.12.1]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.12.1
[3.12.0]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.12.0
[3.11.1]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.11.1
[3.11.0]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.11.0
[3.10.2]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.10.2
[3.10.1]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.10.1
[3.10.0]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.10.0
[3.9.2]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.9.2
[3.9.1]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.9.1
[3.9.0]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.9.0
[3.8.0]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.8.0
[3.7.1]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.7.1
[3.7.0]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.7.0
[3.6.3]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.6.3
[3.6.2]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.6.2
[3.6.1]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.6.1
[3.6.0]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.6.0
[3.5.1]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.5.1
[3.5.0]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.5.0
[3.4.0]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.4.0
[3.3.0]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.3.0
[3.2.0]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.2.0
[3.1.1]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.1.1
[3.1.0]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.1.0
[3.0.0]: https://github.com/hendrax5/noc-manager2/releases/tag/v3.0.0
[2.5.1]: https://github.com/hendrax5/noc-manager2/releases/tag/v2.5.1
[2.5.0]: https://github.com/hendrax5/noc-manager2/releases/tag/v2.5.0
