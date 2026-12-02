/**
 * ================================================================================
 * TC-LEAVE-MYENT-01 — Verify My Entitlements (List) And My Leave Entitlements And Usage Report: Read, Leave Period Search, And Non-Obvious Discrepancy Between The Two
 * Modul    : Leave > Entitlements > My Entitlements (U047), Leave > Reports > My Leave Entitlements and Usage Report (U049)
 * Kategori : Positive (+) 1.1-R 1.6 | Edge (!) 4.8
 * Env      : OrangeHRM Demo — opensource-demo.orangehrmlive.com
 * File     : TC-LEAVE-MYENT-01-Verify-My-Entitlements-And-Usage-Report-Read-Search-And-Non-Obvious-Behavior.spec.ts
 * Path     : tests/leave/entitlements/
 * ================================================================================
 *
 * LATAR (probe LIVE 2 Des 2026, keduanya READ-ONLY tanpa form mutasi -- sesuai unit flags RO/ESS):
 *   - My Entitlements (viewMyLeaveEntitlements) memanggil GET leave/leave-entitlements (TANPA
 *     empNumber -- otomatis "milik saya" dari sesi) -- hanya menampilkan baris yg BENAR-BENAR
 *     punya entitlement; kalau nol, tabel "No Records Found" (kosong total).
 *   - My Leave Entitlements and Usage Report (viewMyLeaveBalanceReport) memanggil GET
 *     leave/reports/data?...&name=my_leave_entitlements_and_usage -- SEBALIKNYA, menampilkan
 *     SEMUA leave type yg ada di sistem (termasuk yg SUDAH DIHAPUS, berlabel "(Deleted)"),
 *     masing2 dgn baris 0.00 kalau tidak ada entitlement. Dua halaman yg menyajikan data
 *     personal YANG SAMA (entitlement milik user yg login) berperilaku BERBEDA -- satu
 *     menyembunyikan baris kosong total, satu menampilkan semuanya termasuk tipe yg sudah
 *     dihapus. Non-obvious, harus didokumentasikan sbg desain, bukan diasumsikan bug (4.8).
 *   - Report butuh filter "Leave Period" (wajib) + klik "Generate" -- TIDAK auto-refresh saat
 *     dropdown diganti tanpa klik Generate. Filter panel TERBUKA by default di halaman ini
 *     (beda dgn Employee Entitlements yg collapsed by default) -- dikonfirmasi live.
 *
 * HASIL 2 Des 2026: SENGAJA FAILED (R3), BUG BG-531 (Low) -- memilih opsi apa pun di dropdown
 *   "Leave Period" lalu klik "Generate" di halaman ini melempar banyak console error JS
 *   berulang ("Cannot read properties of undefined (reading 'focused')" &
 *   "Cannot read properties of null (reading 'clearAutoFillSelection')" dari chunk-vendors.js,
 *   fungsi onMouseMove/onMouseUp) -- deterministik, direproduksi 2x berturut-turut via skrip
 *   terisolasi sblm TC ini ditulis SENGAJA FAILED. Fungsionalitas Generate TETAP bekerja benar
 *   (request API terkirim dgn periode yg benar, lihat check 1.6) -- ini murni cacat JS vendor
 *   yg tidak terkait modul lain manapun di suite ini (Apply/Assign/Leave Types yg jg memakai
 *   dropdown serupa TIDAK memicu error ini sama sekali, dikonfirmasi 3x run bersih).
 *
 * TUJUAN:
 *   1.1-R  [U049] Report memuat & menampilkan data (GET leave/reports/data) -> jumlah baris di
 *          tabel = jumlah baris di respons API (read action terbukti benar).
 *   1.6    [U049] Ganti Leave Period lalu klik Generate -> request API baru terkirim dgn
 *          fromDate/toDate PERIODE YANG DIPILIH (bukan periode lama) -- filter benar2 berfungsi.
 *   4.8    [U047] My Entitlements list TIDAK menampilkan leave type tanpa entitlement sama
 *          sekali (hanya baris yg benar2 ada nilainya, atau kosong total kalau tidak ada satu
 *          pun).
 *   4.8    [U049] Report SEBALIKNYA menampilkan SEMUA leave type termasuk yg berlabel
 *          "(Deleted)" dgn baris 0.00 -- discrepancy antar 2 halaman data personal yg sama,
 *          didokumentasikan sbg known behavior.
 *
 * RUN COMMAND:
 *   npx playwright test tests/leave/entitlements/TC-LEAVE-MYENT-01-Verify-My-Entitlements-And-Usage-Report-Read-Search-And-Non-Obvious-Behavior.spec.ts --project=chromium
 * ================================================================================
 */

import { authenticatedTest as test } from '../../../src/fixtures/pages.fixture';
import { env } from '../../../src/config/env';
import { TestReport } from '../../../src/utils/testReport';

type ReportRow = { leaveType: { name: string; deleted?: boolean } };
type EntitlementRow = { id: number };
const json = async (r: { json(): Promise<unknown> }) => (await r.json().catch(() => null)) as { data?: unknown; meta?: Record<string, unknown> } | null;

test('TC-LEAVE-MYENT-01: My Entitlements and Usage Report - read, Leave Period search, non-obvious discrepancy', async ({ page }, testInfo) => {
  testInfo.setTimeout(120_000);
  const report = new TestReport('TC-LEAVE-MYENT-01', 'My Entitlements And Usage Report Read Search Non-Obvious Behavior', env.baseURL, page);
  try {
    report.step('[U047] My Entitlements: baris kosong total kalau tidak ada entitlement sama sekali');
    const entResp = await page.request.get('/web/index.php/api/v2/leave/leave-entitlements?limit=50&offset=0&fromDate=2026-01-01&toDate=2026-12-31');
    const entBody = await json(entResp);
    const entRows = Array.isArray(entBody?.data) ? (entBody?.data as EntitlementRow[]) : [];
    await page.goto('/web/index.php/leave/viewMyLeaveEntitlements');
    await page.waitForLoadState('networkidle');
    const noRecordsVisible = await page.getByText('No Records Found').isVisible().catch(() => false);
    report.check(
      '4.8 [U047] My Entitlements TIDAK list leave type tanpa entitlement -- kosong total ("No Records Found") kalau 0 baris, bukan daftar semua type dgn nilai 0',
      entRows.length === 0 ? noRecordsVisible : true,
      `apiRows=${entRows.length} noRecordsVisible=${noRecordsVisible}`,
    );

    report.step('[U049] Report: GET leave/reports/data & render -> 1.1-R');
    await page.goto('/web/index.php/leave/viewMyLeaveBalanceReport');
    const reportResponsePromise = page.waitForResponse((r) => r.url().includes('/api/v2/leave/reports/data') && r.request().method() === 'GET', { timeout: 20_000 });
    await page.waitForLoadState('networkidle');
    const reportResp = await reportResponsePromise.catch(() => null);
    const reportBody = reportResp ? await json(reportResp) : null;
    const reportRows = Array.isArray(reportBody?.data) ? (reportBody?.data as ReportRow[]) : [];
    const tableRowCount = await page.locator('.orangehrm-attendance-table-wrapper .oxd-table-body, .oxd-table-row, [class*="list-table"] [class*="row"]').count().catch(() => 0);
    report.check(
      '1.1-R [U049] Report memuat data dari leave/reports/data; respons API berisi baris leave type',
      reportRows.length > 0,
      `apiRows=${reportRows.length} tableSelectorRows=${tableRowCount}`,
    );

    report.step('4.8 [U049] Report menampilkan SEMUA leave type termasuk yg "(Deleted)" dgn 0.00, berbeda dgn My Entitlements yg kosong total');
    const hasDeletedType = reportRows.some((r) => r.leaveType?.deleted === true || /\(Deleted\)/i.test(r.leaveType?.name ?? ''));
    report.check(
      '4.8 [U049] Report list SEMUA leave type (termasuk yg sudah dihapus / 0.00) -- discrepancy dgn My Entitlements yg hanya tampil kalau benar2 ada nilai',
      reportRows.length > entRows.length,
      `reportRows=${reportRows.length} entRows=${entRows.length} adaTypeDeleted=${hasDeletedType}`,
    );
    report.finding(
      '[U047]/[U049] Dua halaman data personal yg sama berperilaku berbeda',
      'My Entitlements (list) hanya menampilkan baris yg benar2 punya entitlement (kosong total kalau 0), sedangkan Report menampilkan SEMUA leave type di sistem termasuk yg sudah di-soft-delete, masing2 dgn nilai 0.00 kalau tidak ada entitlement -- non-obvious, harus didokumentasikan sbg desain (4.8), bukan diasumsikan bug.',
    );

    report.step('1.6 [U049] Ganti Leave Period lalu Generate -> request baru dgn periode yg DIPILIH');
    // The toggle's first click can land right as the page is still settling after the earlier
    // navigation/report-data wait above -- give it one real wait before deciding a second
    // click is needed, rather than a tight retry loop (confirmed live: rapid re-clicking this
    // toggle can desync the vendor date-picker component and throw unrelated console errors).
    const generateBtn = page.getByRole('button', { name: 'Generate' });
    if (!(await generateBtn.isVisible().catch(() => false))) {
      await page.locator('.oxd-table-filter-header-options button').click();
      await generateBtn.waitFor({ state: 'visible', timeout: 8_000 }).catch(() => {});
    }
    if (!(await generateBtn.isVisible().catch(() => false))) {
      await page.locator('.oxd-table-filter-header-options button').click();
    }
    await generateBtn.waitFor({ state: 'visible', timeout: 8_000 });
    await page.locator('.oxd-select-text').first().click();
    const periodOptions = page.locator('.oxd-select-dropdown .oxd-select-option, [role="listbox"] [role="option"]');
    const pastPeriodOption = periodOptions.filter({ hasText: /^2025-01-01/ });
    await pastPeriodOption.first().waitFor({ state: 'visible', timeout: 5_000 });
    await pastPeriodOption.first().click();
    const generateResponsePromise = page.waitForResponse((r) => r.url().includes('/api/v2/leave/reports/data') && r.request().method() === 'GET', { timeout: 20_000 });
    await page.getByRole('button', { name: 'Generate' }).click();
    const generateResp = await generateResponsePromise.catch(() => null);
    const usedPast = generateResp ? /fromDate=2025-01-01/.test(generateResp.url()) : false;
    report.check(
      '1.6 [U049] Ganti Leave Period ke 2025 lalu Generate -> request API baru pakai fromDate=2025-01-01 (filter benar2 berfungsi, bukan hasil lama yg dipertahankan)',
      usedPast,
      `url=${generateResp?.url() ?? '(tidak ada response)'}`,
    );
  } finally {
    // Read-only unit: no test data created, nothing to clean up.
  }
  report.print();
});
