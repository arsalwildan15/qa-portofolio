# Taxonomy Coverage Matrix

Scope: the 12 sidebar modules (Admin, PIM, Leave, Time, Recruitment, My Info, Performance, Dashboard, Directory, Maintenance, Claim, Buzz) plus the sidebar Search box -- 109 menu units taken from a live click-through. Login and header items are outside this matrix (their existing TCs still run). Full cell-level detail (TC ids per cell, N/A reasons) lives in `docs/Taxonomy-Coverage-Matrix.xlsx`.

| Module | COVERED | GAP | N/A | Coverage of applicable |
|---|---:|---:|---:|---:|
| Admin | 1094 | 2 | 608 | 99.8% |
| Buzz | 58 | 0 | 13 | 100.0% |
| Claim | 310 | 0 | 187 | 100.0% |
| Dashboard | 36 | 0 | 106 | 100.0% |
| Directory | 26 | 0 | 45 | 100.0% |
| Leave | 465 | 34 | 424 | 93.2% |
| Maintenance | 86 | 11 | 116 | 88.7% |
| My Info | 458 | 4 | 319 | 99.1% |
| PIM | 904 | 22 | 494 | 97.6% |
| Performance | 413 | 8 | 289 | 98.1% |
| Recruitment | 216 | 0 | 68 | 100.0% |
| Sidebar | 17 | 0 | 54 | 100.0% |
| Time | 482 | 0 | 370 | 100.0% |
| **Total** | **4565** | **81** | **3093** | **98.3%** |

Weak TCs (not counted as coverage): 23 -- see the xlsx sheet "Weak TCs".

## Gap backlog by taxonomy item

| Item | Taxonomy | Units with GAP |
|---|---|---:|
| 1.1-R | Read / list | 1 |
| 1.2 | Variasi input valid (opsional diisi/kosong) | 3 |
| 1.3 | State transition valid | 1 |
| 1.4 | Relasi antar-entity | 3 |
| 1.6 | Search/filter/sort valid | 15 |
| 1.8 | Notifikasi/feedback UI | 1 |
| 2.1 | Required field kosong | 1 |
| 2.2 | Format salah | 3 |
| 2.5 | State transition invalid | 1 |
| 2.8 | Reject/cancel tanpa alasan | 1 |
| 3.1 | Panjang karakter field | 3 |
| 3.4 | Tanggal | 4 |
| 4.1 | Karakter tidak biasa (unicode/emoji/RTL/whitespace) | 6 |
| 4.2 | Aksi ganda/cepat (double submit) | 3 |
| 4.3 | Navigasi tidak biasa (back/refresh/tab baru) | 1 |
| 4.4 | Race condition | 3 |
| 4.5 | Session/koneksi terputus | 3 |
| 4.8 | Behavior non-obvious terdokumentasi | 3 |
| 5.1-SQLi | SQL Injection | 8 |
| 5.1-XSS-Stored | Stored XSS | 3 |
| 5.1-XSS-Reflected | Reflected XSS | 6 |
| 5.1-SSRF | SSRF | 1 |
| 5.4 | CSRF | 3 |
| 5.5 | Rate limit / brute force / spam | 1 |
| 6.3 | Request method salah (405) | 1 |
| 6.5 | Parameter negatif (tipe salah/extra/null) | 1 |
| 8.4 | Konsistensi pesan | 1 |
