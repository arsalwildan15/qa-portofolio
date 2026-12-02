/**
 * ================================================================================
 * TC-DIRECTORY-01 — Verify Directory Search: Negative Param, Injection, Unusual
 * Characters And Non-Obvious Limit Behavior
 * Modul    : Directory (U009, directory/viewDirectory)
 * Kategori : Edge (!) 4.1 4.8 | Security (S) 5.1-SQLi 5.1-XSS-Reflected | API (A) 6.5
 * Env      : OrangeHRM Demo — opensource-demo.orangehrmlive.com
 * File     : TC-DIRECTORY-01-Verify-Search-Negative-Param-Injection-And-Non-Obvious-Limit-Behavior.spec.ts
 * Path     : tests/directory/search/
 * ================================================================================
 *
 * LATAR: menutup 5 kode GAP TERAKHIR U009 Directory -- halaman PENCARIAN MURNI
 * (read-only, tanpa aksi create/edit/delete apa pun, dikonfirmasi traits unitRegistry
 * trash=0/pencil=0), sama pola dgn U011 Employee Claims/U075 My Claims sebelumnya.
 * Endpoint tunggal GET /api/v2/directory/employees (unitApiRegistry.ts), filter UI:
 * Employee Name (autocomplete, param nameOrId), Job Title (select, jobTitleId),
 * Location (select, locationId). Dibuktikan LIVE via Playwright MCP 2 Des 2026
 * (login Admin, buka Directory, baca page.on('request') nyata -- bukan ditebak):
 *   - Param asing/sortField tak dikenal/tipe salah (limit="abc") -> 422 konsisten (6.5).
 *   - nameOrId berisi payload SQLi -> 200, data kosong wajar, tidak ada DB error/bypass
 *     (5.1-SQLi).
 *   - [4.8] limit=0 TIDAK mengembalikan 0 record -- server memperlakukan limit=0 sbg
 *     "tanpa batas" (mengembalikan SELURUH record, meta.total ikut match), BEDA dari
 *     limit=14 (benar2 dibatasi 14 record) -- perilaku non-obvious tapi konsisten di
 *     2 call berturut-turut, didokumentasikan sbg known behavior (bukan bug, tidak
 *     crash, tidak ada risiko keamanan).
 *   - nameOrId unicode Arab/CJK (BMP) & wildcard SQL ("%_*") -> 200, tidak crash,
 *     wildcard TIDAK dieksekusi sbg wildcard DB (4.1).
 *   - [BUG, lihat SENGAJA FAILED] nameOrId berisi emoji astral (4-byte UTF-8, mis.
 *     "🎉") -> 500 "Unexpected Error Occurred", BUKAN 200 -- instans KE-SEKIAN pola
 *     charset kolom DB utf8 (bukan utf8mb4) yg sama dgn BG-494/496/501/505/506/523,
 *     kini terkonfirmasi juga di endpoint directory/employees. Arab/CJK (BMP) AMAN,
 *     HANYA karakter astral (emoji) yg crash -- dibuktikan 2x call berturut-turut
 *     identik sebelum ditulis sbg bug.
 *   - Payload XSS (<img onerror>) diketik LANGSUNG ke search box Employee Name via UI
 *     sungguhan lalu klik Search (bukan hanya query param) -> request nyata yg terkirim
 *     adalah GET directory/employees?nameOrId=<payload mentah> (dikonfirmasi dari
 *     page.on('request')), tidak pernah tereksekusi sbg script, tidak ada elemen
 *     tersuntik ke DOM (5.1-XSS-Reflected).
 *
 * CATATAN UI: panel filter (Employee Name/Job Title/Location) tersembunyi di balik
 * tombol chevron (.oxd-table-filter-header-options button) sampai di-klik -- pada
 * percobaan pertama, klik langsung setelah goto() kadang tidak ter-registrasi (race
 * hidrasi Vue, tombol ada di DOM tapi listener belum terpasang), input tetap hidden
 * sampai test timeout. Diperbaiki dgn retry-click (klik ulang kalau input belum
 * visible dalam ~500ms), bukan mengandalkan 1x klik + waitFor panjang.
 *
 * HASIL 2 Des 2026: SENGAJA FAILED (R3, diverifikasi 2x call sequential sebelum
 * ditulis) -- BUG BARU BG-530 (Medium) utk emoji astral di nameOrId -> 500. Check
 * lain lolos penuh. MENUTUP U009 Directory SEPENUHNYA (0 GAP).
 *
 * RUN COMMAND:
 *   npx playwright test tests/directory/search/TC-DIRECTORY-01-Verify-Search-Negative-Param-Injection-And-Non-Obvious-Limit-Behavior.spec.ts --project=chromium
 * ================================================================================
 */

import { authenticatedTest as test } from '../../../src/fixtures/pages.fixture';
import { env } from '../../../src/config/env';
import { TestReport } from '../../../src/utils/testReport';

const API = '/web/index.php/api/v2/';

test('TC-DIRECTORY-01: Directory search negative param, injection, unusual char, limit behavior', async ({ page }, testInfo) => {
  testInfo.setTimeout(90_000);
  const report = new TestReport('TC-DIRECTORY-01', 'Directory Search Negative Param Injection Limit Behavior', env.baseURL, page);

  report.step('6.5 Parameter negative -- param asing, sortField tak dikenal, tipe salah');
  const bogusParam = await page.request.get(`${API}directory/employees?bogusParam=1`);
  const badSort = await page.request.get(`${API}directory/employees?sortField=bogus&sortOrder=ASC&limit=14&offset=0`);
  const badLimitType = await page.request.get(`${API}directory/employees?limit=abc&offset=0`);
  report.check('6.5 [U009] GET directory/employees dgn param asing (bogusParam) -> 422 ditolak', bogusParam.status() === 422, `status=${bogusParam.status()}`);
  report.check('6.5 [U009] GET directory/employees dgn sortField tak dikenal -> 422 ditolak', badSort.status() === 422, `status=${badSort.status()}`);
  report.check('6.5 [U009] GET directory/employees dgn limit bertipe string non-numerik ("abc") -> 422 ditolak', badLimitType.status() === 422, `status=${badLimitType.status()}`);

  report.step('5.1-SQLi nameOrId berisi payload SQL');
  const sqli = await page.request.get(`${API}directory/employees?nameOrId=${encodeURIComponent("' OR '1'='1")}`);
  const sqliBody = (await sqli.json().catch(() => null)) as { data?: unknown[] } | null;
  report.check(
    "5.1-SQLi [U009] nameOrId=' OR '1'='1 -> 200, hasil kosong wajar, tidak ada DB error/bypass",
    sqli.status() === 200 && Array.isArray(sqliBody?.data) && sqliBody.data.length === 0,
    `status=${sqli.status()} count=${sqliBody?.data?.length}`,
  );

  report.step('4.8 limit=0 -- behavior non-obvious tapi konsisten (2x call berturut-turut)');
  const limitZeroFirst = await page.request.get(`${API}directory/employees?limit=0&offset=0`);
  const limitZeroFirstBody = (await limitZeroFirst.json().catch(() => null)) as { data?: unknown[]; meta?: { total?: number } } | null;
  const limitZeroSecond = await page.request.get(`${API}directory/employees?limit=0&offset=0`);
  const limitZeroSecondBody = (await limitZeroSecond.json().catch(() => null)) as { data?: unknown[]; meta?: { total?: number } } | null;
  const limitFourteen = await page.request.get(`${API}directory/employees?limit=14&offset=0`);
  const limitFourteenBody = (await limitFourteen.json().catch(() => null)) as { data?: unknown[] } | null;
  // NOTE: demo publik dipakai banyak orang bersamaan -- total employee BISA bergeser
  // 1-2 record antar call (bukan flaky script), jadi tiap call diverifikasi SENDIRI2
  // (data.length === meta.total call itu sendiri), BUKAN mensyaratkan count call#1 ==
  // count call#2 persis sama.
  report.check(
    '4.8 [U009] GET directory/employees?limit=0 (call #1) -> MENGEMBALIKAN SEMUA record (count === meta.total), BUKAN 0 record -- limit=0 diperlakukan server sbg "tanpa batas", bukan literal nol',
    limitZeroFirst.status() === 200 && Array.isArray(limitZeroFirstBody?.data) && limitZeroFirstBody.data.length > 0 && limitZeroFirstBody.data.length === limitZeroFirstBody?.meta?.total,
    `limit=0 call#1 count=${limitZeroFirstBody?.data?.length} total=${limitZeroFirstBody?.meta?.total}`,
  );
  report.check(
    '4.8 [U009] GET directory/employees?limit=0 (call #2, berturut-turut) -> SAMA (count === meta.total) -- perilaku non-obvious tapi konsisten, bukan kebetulan 1x',
    limitZeroSecond.status() === 200 && Array.isArray(limitZeroSecondBody?.data) && limitZeroSecondBody.data.length > 0 && limitZeroSecondBody.data.length === limitZeroSecondBody?.meta?.total,
    `limit=0 call#2 count=${limitZeroSecondBody?.data?.length} total=${limitZeroSecondBody?.meta?.total}`,
  );
  report.check(
    '4.8 [U009] Kontras: limit=14 (bukan 0) -> benar2 dibatasi 14 record, membuktikan limit=0 BUKAN bug/diabaikan sepenuhnya, hanya nilai 0 spesifik yg berarti "tanpa batas"',
    limitFourteen.status() === 200 && Array.isArray(limitFourteenBody?.data) && limitFourteenBody.data.length === 14,
    `limit=14 count=${limitFourteenBody?.data?.length}`,
  );

  report.step('4.1 nameOrId unicode (Arab/CJK aman) & wildcard SQL -- tidak crash');
  const arabicRes = await page.request.get(`${API}directory/employees?nameOrId=${encodeURIComponent('مرحبا')}`);
  const cjkRes = await page.request.get(`${API}directory/employees?nameOrId=${encodeURIComponent('你好')}`);
  const wildcardRes = await page.request.get(`${API}directory/employees?nameOrId=${encodeURIComponent('%_*')}`);
  const wildcardBody = (await wildcardRes.json().catch(() => null)) as { data?: unknown[] } | null;
  report.check('4.1 [U009] nameOrId unicode Arab (BMP) -> 200, tidak crash', arabicRes.status() === 200, `status=${arabicRes.status()}`);
  report.check('4.1 [U009] nameOrId unicode CJK (BMP) -> 200, tidak crash', cjkRes.status() === 200, `status=${cjkRes.status()}`);
  report.check(
    '4.1 [U009] nameOrId wildcard SQL ("%_*") -> 200, TIDAK dieksekusi sbg wildcard DB (hasil kosong/wajar, bukan mengembalikan semua data)',
    wildcardRes.status() === 200 && Array.isArray(wildcardBody?.data) && wildcardBody.data.length === 0,
    `status=${wildcardRes.status()} count=${wildcardBody?.data?.length}`,
  );

  report.step('4.1 [SENGAJA FAILED, BG-530] nameOrId emoji astral -- diverifikasi 2x call sequential sebelum ditulis');
  const emojiFirst = await page.request.get(`${API}directory/employees?nameOrId=${encodeURIComponent('🎉')}`);
  const emojiSecond = await page.request.get(`${API}directory/employees?nameOrId=${encodeURIComponent('🎉')}`);
  report.check(
    '4.1 [U009] nameOrId berisi emoji astral ("🎉") -> SEHARUSNYA 200 (konsisten dgn Arab/CJK di atas). STATUS AKTUAL: 500 "Unexpected Error Occurred" (BUG BG-530, instans pola charset DB utf8/utf8mb4 yg sama dgn BG-494/496/501/505/506/523, 2x call berturut-turut identik)',
    emojiFirst.status() === 200 && emojiSecond.status() === 200,
    `call1 status=${emojiFirst.status()} call2 status=${emojiSecond.status()}`,
  );

  report.step('5.1-XSS-Reflected / 4.1 Employee Name search box via UI sungguhan (bukan hanya query param)');
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('directory/employees') && r.request().method() === 'GET', { timeout: 20_000 }).catch(() => null),
    page.goto('/web/index.php/directory/viewDirectory'),
  ]);
  const toggleBtn = page.locator('.oxd-table-filter-header-options button');
  await toggleBtn.waitFor({ state: 'visible', timeout: 20_000 });
  const nameInput = page.getByPlaceholder('Type for hints...');
  // Retry-click: pada percobaan pertama, klik langsung setelah goto() kadang tidak
  // ter-registrasi (race hidrasi Vue -- tombol ada di DOM tapi listener belum
  // terpasang). Klik ulang sampai input filter benar2 visible, bukan 1x klik + wait panjang.
  for (let attempt = 0; attempt < 6 && !(await nameInput.isVisible().catch(() => false)); attempt++) {
    await toggleBtn.click();
    await page.waitForTimeout(500);
  }
  await nameInput.waitFor({ state: 'visible', timeout: 15_000 });

  const xssPayload = '<img src=x onerror="window.__u009Xss=1">';
  await nameInput.fill(xssPayload);
  const searchBtn = page.getByRole('button', { name: /search/i }).first();
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('directory/employees') && r.request().method() === 'GET', { timeout: 10_000 }).catch(() => null),
    searchBtn.click(),
  ]);
  await page.waitForTimeout(1000);
  const executed = await page.evaluate(() => (window as unknown as { __u009Xss?: number }).__u009Xss);
  report.check('5.1-XSS-Reflected [U009] Payload XSS di Employee Name search box (UI sungguhan) -> TIDAK tereksekusi', executed === undefined, `executed=${executed}`);
  report.check('5.1-XSS-Reflected [U009] Tidak ada <img src="x"> tersuntik ke DOM', (await page.locator('img[src="x"]').count()) === 0);

  await nameInput.fill('مرحبا 你好​');
  await page.waitForTimeout(500);
  report.check('4.1 [U009] Employee Name search box (UI) menerima unicode/zero-width-space tanpa crash', await page.locator('body').isVisible(), 'body masih visible');

  report.print();
});
