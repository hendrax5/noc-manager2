# Panduan CLI PAT (`scripts/noc-api.mjs`)

Helper Node.js tanpa dependensi tambahan untuk menjalankan alur kerja **EWO2/SLA** melalui **Token Akses Pribadi (PAT)** tanpa browser atau Playwright.

## Persiapan Environment

1. Buat PAT di halaman **Profil** NOC Manager (misalnya preset **EWO2 / SLA Agent**, prefix `nocu_...`).
2. Simpan URL dan token di environment shell Anda (jangan pernah commit token ke Git):

```powershell
# PowerShell
$env:NOC_BASE_URL = "https://noc.example.com"
$env:NOC_USER_TOKEN = "nocu_..."
```

```bash
# Bash / zsh
export NOC_BASE_URL="https://noc.example.com"
export NOC_USER_TOKEN="nocu_..."
```

> Catatan keamanan:
> - Script mewajibkan `https://` untuk `NOC_BASE_URL` non-loopback. Alamat loopback (`localhost`, `127.0.0.1`, `::1`) diizinkan memakai `http://`. Gunakan `--allow-insecure-http` hanya jika HTTP non-TLS benar-benar disengaja.
> - Script selalu mengirim header `Authorization: Bearer <token>` dan `Accept: application/json`.
> - Script tidak pernah mencetak token ke stdout, stderr, maupun pesan error (kemunculan token otomatis disensor menjadi `[REDACTED]`).
> - Token `nocu_...` dibatasi oleh irisan cakupan (scope) token dan izin akun pemiliknya; bila token dicabut atau akun dinonaktifkan, request langsung ditolak (`401`).

## Format Output & Resolusi Tiket

- Output default adalah **JSON terstruktur** ke `stdout` (cocok untuk skrip/`jq`).
- Tambahkan `--pretty` untuk ringkasan yang mudah dibaca manusia.
- Semua perintah tiket menerima **ID numerik** maupun **`trackingId` (`HSK-...`)**. Untuk perintah mutasi dan sub-resource, `trackingId` akan di-resolve otomatis ke ID numerik melalui `GET /api/tickets/<trackingId>`.
- Error HTTP `4xx/5xx` atau argumen tidak valid ditulis ke `stderr` dengan exit code non-zero (`1` untuk error runtime/API, `2` untuk salah pemakaian).

## Daftar Perintah

| Perintah | Endpoint | Contoh |
| --- | --- | --- |
| `help` | — | `node scripts/noc-api.mjs --help` |
| `sla` | `GET /api/reports/sla` | `node scripts/noc-api.mjs sla --startDate 2026-12-01 --endDate 2026-12-31 --customer "PT Maju" --pretty` |
| `sla-alerts` | `GET /api/tickets/sla-alert` | `node scripts/noc-api.mjs sla-alerts --pretty` |
| `outages` | `GET /api/reports/outages` | `node scripts/noc-api.mjs outages --startDate 2026-12-01 --endDate 2026-12-29 --durationOperator gte --durationHours 1 --outageStatus finished --pretty` |
| `live-ops` | `GET /api/dashboard/live-ops` | `node scripts/noc-api.mjs live-ops --scope all --date week --workType ServiceWork --pretty` |
| `tickets` | `GET /api/tickets` | `node scripts/noc-api.mjs tickets --q EWO2 --status "Open,In Progress" --limit 20 --pretty` |
| `ticket` | `GET /api/tickets/<id\|trackingId>` | `node scripts/noc-api.mjs ticket HSK-EWO2-0088 --pretty` |
| `assets` | `GET /api/assets/portfolio` (default) atau `GET /api/assets/services?customerId=...` | `node scripts/noc-api.mjs assets --cid CID-9988 --status Active --pretty` |
| `comment` | `POST /api/tickets/<id>/comments` | `node scripts/noc-api.mjs comment HSK-EWO2-0088 --text "Progres pengecekan" --internal` |
| `note` | `POST /api/tickets/<id>/notes` | `node scripts/noc-api.mjs note HSK-EWO2-0088 --text "Eskalasi vendor" --type follow_up` |
| `sla-follow-up` | `POST /api/tickets/<id>/sla-follow-up` | `node scripts/noc-api.mjs sla-follow-up HSK-EWO2-0088` |
| `snooze` | `POST /api/tickets/<id>/sla/snooze` | `node scripts/noc-api.mjs snooze HSK-EWO2-0088 --minutes 30` |
| `workflow` | `GET /api/tickets/<id>/workflow` | `node scripts/noc-api.mjs workflow HSK-EWO2-0088 --pretty` |
| `workflow-complete` | `POST /api/tickets/<id>/workflow` | `node scripts/noc-api.mjs workflow-complete HSK-EWO2-0088 --executionId 301 --evidence "Port up 1Gbps"` |
| `resolve` | `PATCH /api/tickets/<id>` | `node scripts/noc-api.mjs resolve HSK-EWO2-0088 --json '{"completion":{"finishedAt":"2026-12-29T13:00:00+07:00","evidence":"OK"}}'` |

## Catatan Flag Penting

- **`assets`**: bila `--customerId` diisi, otomatis memanggil `GET /api/assets/services?customerId=<ID>`. Selain itu memanggil `GET /api/assets/portfolio` (nilai `--cid` dikirim sebagai `q` jika `--q` tidak diisi).
- **`comment`**: wajib menyertakan salah satu dari `--public` atau `--internal` (tidak ada default, mencegah catatan internal terkirim sebagai publik secara tidak sengaja). Opsional `--actionType finish`.
- **`note`**: nilai `--type` yang didukung: `internal` (default), `follow_up`, `escalation`, `customer_update`.
- **`workflow-complete`**: `--idempotencyKey` (8–120 karakter) dibuat otomatis dengan UUID bila tidak diisi; sertakan secara eksplisit saat mengulang request yang sama. Jika memakai `--overrideCategoryId`, flag `--reason` wajib diisi.
- **`resolve`**: default `--status Resolved`. Payload `--json` harus berupa JSON object dan akan digabung dengan `status`.
