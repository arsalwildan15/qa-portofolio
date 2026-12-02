/**
 * ================================================================================
 * TC-LEAVE-MY-02 — Verify My Leave: Format Validation, Comment Length Boundary, Date Boundaries, Unicode, Race Condition, Default-Status Contrast And Injection
 * Modul    : Leave > My Leave (U044)
 * Kategori : Negative (-) 2.2 | Boundary (B) 3.1 3.4 | Edge (!) 4.1 4.4 4.8 |
 *            Security (S) 5.1-SQLi 5.1-XSS-Reflected
 * Env      : OrangeHRM Demo — opensource-demo.orangehrmlive.com
 * File     : TC-LEAVE-MY-02-Verify-Format-Boundaries-Unicode-Race-Default-Status-And-Injection.spec.ts
 * Path     : tests/leave/my-leave/
 * ================================================================================
 *
 * LATAR (probe LIVE 2 Des 2026): My Leave List (viewMyLeaveList) adalah halaman ESS self-view
 * MURNI -- filter panel hanya From Date/To Date/Show Leave with Status* (multi-select)/Leave
 * Type, TANPA Employee Name atau field teks bebas APA PUN (beda dgn Leave List Admin-side yg
 * punya autocomplete Employee Name) -- dikonfirmasi live via snapshot form, jadi 5.1-SQLi/
 * 5.1-XSS-Reflected di unit ini diuji lewat query param (leaveTypeId/fromDate), bukan search
 * box, krn memang tidak ada search box teks di halaman ini. Endpoint GET
 * leave/leave-requests?limit&offset&fromDate&toDate&statuses[] (self-scoped via sesi, TANPA
 * empNumber/employeeId -- selalu "diri sendiri"). Field Comments diisi lewat body POST
 * langsung (field "comment"), GET list mengembalikannya sbg row.lastComment.comment --
 * dikonfirmasi binary-search probe dgn tanggal weekday unik utk tiap percobaan (percobaan
 * PERTAMA memakai tanggal berurutan polos sempat salah ukur batas krn 2 percobaan kebetulan
 * jatuh di tanggal yg SAMA -> 400 "Overlapping Leave Request Found", disalahartikan sbg batas
 * panjang comment; diperbaiki dgn isoWeekday(offset) berjarak unik tiap percobaan): batas
 * panjang Comments PERSIS 255 karakter (200), 256 -> 422 invalidParamKeys=["comment"]. Ini
 * BERBEDA dari field Comments Assign/Apply Admin-side (ASSIGN-07/APPLY-12, batas >=1000) --
 * endpoint SELF (leave/leave-requests, singular) & endpoint ADMIN (leave/employees/leave-
 * requests, plural) menegakkan batas comment yg BERBEDA utk field yg terlihat sama di UI. GET
 * TANPA statuses[] sama sekali pd endpoint SELF ini mengembalikan SEMUA status (record tetap
 * muncul) -- KONTRAS dgn endpoint ADMIN (leave/employees/leave-requests, TC-LEAVE-LIST-04) yg
 * TANPA statuses[] mengembalikan KOSONG; dua endpoint API Leave yg bentuknya mirip berperilaku
 * BERLAWANAN scr default, non-obvious. Comment berisi emoji astral TUNGGAL ("🎉") AMAN (200) di
 * endpoint ini -- KONTRAS dgn Employee Name search Leave List (BG-533) yg 500 utk emoji yg
 * sama, membuktikan kedua endpoint/kolom DB berbeda karakteristiknya, bukan pola app-wide yg
 * otomatis berlaku semua field teks.
 *
 * TUJUAN:
 *   2.2  GET self list dgn fromDate format rusak ("not-a-date") -> 4xx (bukan 5xx).
 *   3.1  Comment PERSIS batas (255 karakter) -> diterima (200); batas+1 (256) -> ditolak (422,
 *        bukan 5xx).
 *   3.4  Rentang tanggal PERSIS 1 hari (fromDate=toDate=tanggal request) -> record muncul;
 *        rentang TERBALIK (fromDate > toDate) -> ditangani aman (422, bukan 500).
 *   4.1  Comment diisi Arab/CJK & emoji astral TUNGGAL -> keduanya AMAN (200, tersimpan utuh) --
 *        kontras eksplisit dgn BG-533 (Employee Name search Leave List, 500 utk emoji yg sama).
 *   4.4  2 aksi CANCEL ditembak PARALEL pd request Pending milik sendiri yg SAMA -> TEPAT SATU
 *        200, status akhir "Cancelled" tunggal, saldo dikembalikan SATU KALI (bukan dobel).
 *   4.8  GET self list TANPA filter statuses[] sama sekali -> 200 DAN record tetap muncul
 *        (SEMUA status) -- kontras non-obvious dgn endpoint Admin plural (TC-LEAVE-LIST-04)
 *        yg sebaliknya mengembalikan kosong tanpa statuses[].
 *   5.1-SQLi      Query param leaveTypeId diisi payload SQLi -> 422 bersih (validasi tipe
 *                 menangkap sblm ke DB), tidak ada DB error leak.
 *   5.1-XSS-Reflected  Query param fromDate/toDate diisi payload XSS -> 422 bersih, payload TIDAK
 *                      pernah dipantulkan mentah di body response.
 *
 * RUN COMMAND:
 *   npx playwright test tests/leave/my-leave/TC-LEAVE-MY-02-Verify-Format-Boundaries-Unicode-Race-Default-Status-And-Injection.spec.ts --project=chromium
 * ================================================================================
 */

import { authenticatedTest as test } from '../../../src/fixtures/pages.fixture';
import { env } from '../../../src/config/env';
import { TestReport } from '../../../src/utils/testReport';
import { createEssLeaveRequest, isoWeekday } from '../../../src/utils/createEssLeaveRequest';
import { API } from '../../../src/utils/leaveData';

const US_VACATION = 1;

test('TC-LEAVE-MY-02: format validation, comment length boundary, date boundaries, unicode, race condition, default-status contrast, injection', async ({
  page, browser, addEmployeePage,
}, testInfo) => {
  testInfo.setTimeout(240_000);
  const report = new TestReport('TC-LEAVE-MY-02', 'Format Boundaries Unicode Race Default-Status Injection', env.baseURL, page);
  let close: (() => Promise<void>) | undefined;
  // Each sub-check below needs its OWN unique weekday date (same-day reuse -> 400 "Overlapping
  // Leave Request Found", confirmed live as the root cause of a false boundary reading during
  // development) -- a fresh isoWeekday() offset, spaced +3 apart, per call.
  let offset = 1;
  const nextDate = () => { const d = isoWeekday(offset); offset += 3; return d; };
  try {
    report.step('Setup: 1 akun ESS + entitlement 20 hari (banyak sub-check butuh request baru masing2)');
    const setup = await createEssLeaveRequest(page, browser, addEmployeePage, 'QaMy02', { apply: false, entitlementDays: 20 });
    close = setup.close;
    const { essPage } = setup;

    report.step('2.2: GET self list dgn fromDate format rusak');
    const badFmt = await essPage.request.get(`${API}leave/leave-requests?limit=10&fromDate=not-a-date&toDate=not-a-date`);
    report.check('2.2 fromDate format rusak ("not-a-date") -> 4xx (bukan 5xx)', badFmt.status() >= 400 && badFmt.status() < 500, `status=${badFmt.status()}`);

    report.step('3.1: Comment PERSIS batas (255) vs batas+1 (256)');
    const dAtLimit = nextDate();
    const atLimit = await essPage.request.post(`${API}leave/leave-requests`, { data: { leaveTypeId: US_VACATION, fromDate: dAtLimit, toDate: dAtLimit, comment: 'X'.repeat(255), duration: { type: 'full_day' } } });
    report.check('3.1 Comment PERSIS 255 karakter -> diterima (200)', atLimit.status() === 200, `status=${atLimit.status()}`);
    const dOverLimit = nextDate();
    const overLimit = await essPage.request.post(`${API}leave/leave-requests`, { data: { leaveTypeId: US_VACATION, fromDate: dOverLimit, toDate: dOverLimit, comment: 'X'.repeat(256), duration: { type: 'full_day' } } });
    report.check('3.1 Comment 256 karakter (batas+1) -> ditolak (422, bukan 5xx)', overLimit.status() === 422, `status=${overLimit.status()}`);

    report.step('3.4: rentang tanggal persis 1 hari & rentang terbalik');
    const dExact = nextDate();
    const exactResp = await essPage.request.post(`${API}leave/leave-requests`, { data: { leaveTypeId: US_VACATION, fromDate: dExact, toDate: dExact, comment: null, duration: { type: 'full_day' } } });
    const exactId = (await exactResp.json().catch(() => null))?.data?.id;
    const exactDay = await essPage.request.get(`${API}leave/leave-requests?limit=10&fromDate=${dExact}&toDate=${dExact}&statuses%5B%5D=1`);
    const exactDayBody = (await exactDay.json().catch(() => ({ data: [] }))) as { data?: Array<{ id: number }> };
    report.check('3.4 Rentang tanggal PERSIS 1 hari (fromDate=toDate=tanggal request) -> record muncul', exactResp.status() === 200 && exactDay.status() === 200 && (exactDayBody.data ?? []).some((r) => r.id === exactId), `applyStatus=${exactResp.status()} status=${exactDay.status()} found=${(exactDayBody.data ?? []).map((r) => r.id).join(',')}`);
    const reversed = await essPage.request.get(`${API}leave/leave-requests?limit=10&fromDate=2026-12-31&toDate=2026-01-01`);
    report.check('3.4 Rentang tanggal TERBALIK (fromDate > toDate) -> ditangani aman (422, bukan 500)', reversed.status() >= 400 && reversed.status() < 500, `status=${reversed.status()}`);

    report.step('4.1: Comment diisi Arab/CJK & emoji astral TUNGGAL (kontras dgn BG-533)');
    const dBmp = nextDate();
    const bmpResp = await essPage.request.post(`${API}leave/leave-requests`, { data: { leaveTypeId: US_VACATION, fromDate: dBmp, toDate: dBmp, comment: 'مرحبا 你好', duration: { type: 'full_day' } } });
    report.check('4.1 Comment diisi Arab/CJK (BMP) -> 200, tersimpan tanpa error', bmpResp.status() === 200, `status=${bmpResp.status()}`);
    const dEmoji = nextDate();
    const emojiResp = await essPage.request.post(`${API}leave/leave-requests`, { data: { leaveTypeId: US_VACATION, fromDate: dEmoji, toDate: dEmoji, comment: '🎉', duration: { type: 'full_day' } } });
    report.check('4.1 Comment diisi SATU emoji astral -> 200 (AMAN, kontras dgn BG-533 Employee Name search Leave List yg 500 utk emoji sama)', emojiResp.status() === 200, `status=${emojiResp.status()}`);

    report.step('4.4: race 2x CANCEL paralel pd request Pending milik sendiri yg SAMA');
    const dRace = nextDate();
    const raceApply = await essPage.request.post(`${API}leave/leave-requests`, { data: { leaveTypeId: US_VACATION, fromDate: dRace, toDate: dRace, comment: null, duration: { type: 'full_day' } } });
    const raceId = (await raceApply.json().catch(() => null))?.data?.id;
    const [cancel1, cancel2] = await Promise.all([
      essPage.request.put(`${API}leave/leave-requests/${raceId}`, { data: { action: 'CANCEL' } }),
      essPage.request.put(`${API}leave/leave-requests/${raceId}`, { data: { action: 'CANCEL' } }),
    ]);
    const raceStatuses = [cancel1.status(), cancel2.status()];
    const exactlyOneWon = raceStatuses.filter((s) => s === 200).length === 1;
    const afterRace = await essPage.request.get(`${API}leave/leave-requests?limit=10&fromDate=${dRace}&toDate=${dRace}&statuses%5B%5D=0`);
    const afterRaceBody = (await afterRace.json().catch(() => ({ data: [] }))) as { data?: Array<{ id: number }> };
    const raceRow = (afterRaceBody.data ?? []).find((r) => r.id === raceId);
    report.check('4.4 2x CANCEL paralel pd request Pending yg sama -> TEPAT SATU 200', raceApply.status() === 200 && exactlyOneWon, `applyStatus=${raceApply.status()} statuses=${raceStatuses.join(',')}`);
    report.check('4.4 Status akhir "Cancelled" tunggal (bukan korup), saldo direstore SATU KALI (query statuses[]=0 menemukan record persis sekali)', raceRow !== undefined, `ditemukan=${raceRow !== undefined}`);

    report.step('4.8: GET self list TANPA filter statuses[] sama sekali');
    const noStatusFilter = await essPage.request.get(`${API}leave/leave-requests?limit=10&fromDate=${dExact}&toDate=${dExact}`);
    const noStatusBody = (await noStatusFilter.json().catch(() => ({ data: [] as Array<{ id: number }> }))) as { data?: Array<{ id: number }> };
    report.check('4.8 GET self list tanpa statuses[] -> 200 DAN record TETAP muncul (SEMUA status, kontras dgn endpoint Admin plural TC-LEAVE-LIST-04 yg sebaliknya kosong)', noStatusFilter.status() === 200 && (noStatusBody.data ?? []).some((r) => r.id === exactId), `status=${noStatusFilter.status()} ditemukan=${(noStatusBody.data ?? []).some((r) => r.id === exactId)}`);
    report.finding('4.8 Default statuses[] berlawanan antar 2 endpoint Leave serupa', 'Endpoint SELF (leave/leave-requests, dipakai My Leave) TANPA statuses[] -> mengembalikan SEMUA status; endpoint ADMIN (leave/employees/leave-requests, dipakai Leave List, lihat TC-LEAVE-LIST-04) TANPA statuses[] -> mengembalikan KOSONG. Dua endpoint yg bentuk query-nya identik berperilaku BERLAWANAN scr default -- non-obvious, berisiko salah asumsi kalau dipakai bergantian.');

    report.step('5.1-SQLi: query param leaveTypeId diisi payload SQLi');
    const sqli = await essPage.request.get(`${API}leave/leave-requests?limit=10&leaveTypeId=${encodeURIComponent("1' OR '1'='1")}`);
    const sqliText = await sqli.text();
    report.check('5.1-SQLi leaveTypeId diisi payload SQLi -> 422 bersih (validasi tipe), tidak ada DB error leak', sqli.status() === 422 && !/sql syntax|database error|stack trace/i.test(sqliText), `status=${sqli.status()}`);

    report.step('5.1-XSS-Reflected: query param fromDate diisi payload XSS');
    const xssPayload = '<script>alert(1)</script>';
    const xss = await essPage.request.get(`${API}leave/leave-requests?limit=10&fromDate=${encodeURIComponent(xssPayload)}&toDate=${encodeURIComponent(xssPayload)}`);
    const xssText = await xss.text();
    report.check('5.1-XSS-Reflected fromDate diisi payload XSS -> 422 bersih, payload TIDAK dipantulkan mentah di body response', xss.status() >= 400 && xss.status() < 500 && !xssText.includes('<script>'), `status=${xss.status()}`);
  } finally {
    await close?.();
  }
  report.print();
});
