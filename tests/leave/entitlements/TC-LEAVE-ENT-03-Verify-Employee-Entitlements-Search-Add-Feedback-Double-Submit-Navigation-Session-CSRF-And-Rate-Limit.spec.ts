/**
 * ================================================================================
 * TC-LEAVE-ENT-03 — Verify Employee Entitlements: Search Filters, Add Feedback, Double-Submit, Navigation, Session, CSRF, Rate Limit And Unbounded Accumulation
 * Modul    : Leave > Entitlements > Employee Entitlements (U046)
 * Kategori : Positive (+) 1.6 1.8 | Negative (-) 2.1 | Boundary (B) 3.4 | Edge (!) 4.2 4.3 4.5 |
 *            Security (S) 5.4 5.5 5.9 | Usability 8.4
 * Env      : OrangeHRM Demo — opensource-demo.orangehrmlive.com
 * File     : TC-LEAVE-ENT-03-Verify-Employee-Entitlements-Search-Add-Feedback-Double-Submit-Navigation-Session-CSRF-And-Rate-Limit.spec.ts
 * Path     : tests/leave/entitlements/
 * ================================================================================
 *
 * LATAR (probe LIVE 2 Des 2026): viewLeaveEntitlements adalah form SEARCH (Employee Name*
 * wajib, Leave Type opsional, Leave Period dropdown tahun 2020-2027) + tombol "Add" yg
 * menavigasi ke form yg SAMA dgn U045 (addLeaveEntitlement, sudah dibuktikan TC-LEAVE-ENT-02).
 * Double-click Save dikonfirmasi LIVE hanya mengirim SATU POST (tombol non-aktif setelah klik
 * pertama) -- bukan bug, beda dgn pola BG-456 di Holidays. Entitlement bersifat ADDITIVE
 * UPSERT tanpa batas atas apa pun -- dikonfirmasi live POST berulang (9999 + 9999 + 999999)
 * -> 1.009.999 tersimpan tanpa penolakan/cap.
 *
 * TUJUAN:
 *   2.1  Search tanpa Employee Name -> "Required" client-side, TANPA request GET terkirim.
 *   1.6  Search by Employee Name + Leave Type YANG BENAR -> baris muncul; Leave Type LAIN (yg
 *        tidak pernah diberi entitlement) -> "No Records Found" (filter benar2 menyaring).
 *   3.4  Leave Period = tahun LAMPAU (2020, di luar periode entitlement dibuat) -> tidak ada
 *        baris; Leave Period = tahun SEKARANG -> baris muncul (boundary rentang filter).
 *   1.8  Add Entitlement lewat tombol "Add" di halaman ini -> Save -> toast "Success".
 *   4.2  Klik ganda Save -> TEPAT SATU POST terkirim, entitlement TIDAK terduplikasi.
 *   4.3  Isi form Add, lalu navigasi balik tanpa Save -> entitlement tidak pernah tercipta.
 *   4.5  Sesi berakhir sblm Save -> dialihkan ke login, entitlement tidak tercipta.
 *   5.4  Request POST dari situs lain (https://attacker.test) memakai sesi Admin yg sedang
 *        login -> cookie sesi tidak ikut terkirim, entitlement TIDAK bertambah.
 *   5.5  6 POST entitlement paralel (karyawan+type+periode SAMA) -> dicatat ada/tidaknya rate
 *        limit (finding, pola sama dgn modul lain).
 *   5.9  POST entitlement berulang (additive upsert) TANPA batas atas -> nilai bisa diinflasi
 *        tak terbatas (9999+9999+999999=1.009.999, diterima 200 semua) -- finding bisnis
 *        (tidak ada validasi kuota maksimum), bukan bug keamanan (butuh privilese Admin).
 *   8.4  Pesan error "Required" di form search konsisten dgn pola pesan error modul lain.
 *
 * RUN COMMAND:
 *   npx playwright test tests/leave/entitlements/TC-LEAVE-ENT-03-Verify-Employee-Entitlements-Search-Add-Feedback-Double-Submit-Navigation-Session-CSRF-And-Rate-Limit.spec.ts --project=chromium
 * ================================================================================
 */

import { authenticatedTest as test } from '../../../src/fixtures/pages.fixture';
import { env } from '../../../src/config/env';
import { TestReport } from '../../../src/utils/testReport';
import { createEmployee } from '../../../src/utils/maintenanceData';
import { API, cleanupLeave, currentPeriodRange, getJson, grantEntitlement } from '../../../src/utils/leaveData';

type Row = { id: number; entitlement: number; leaveType: { id: number; name: string } };
type LeaveTypeRow = { id: number; name: string };

const ATTACKER = 'https://attacker.test';

test('TC-LEAVE-ENT-03: Employee Entitlements search, add feedback, double-submit, navigation, session, CSRF, rate limit, unbounded accumulation', async ({ page, leaveEntitlementPage }, testInfo) => {
  testInfo.setTimeout(240_000);
  // Expired-session redirect noise (4.5 step) is its own app-wide bug (TC-XMOD-07); excluded here.
  const report = new TestReport('TC-LEAVE-ENT-03', 'Employee Entitlements Search Add Feedback Double-Submit Navigation Session CSRF Rate Limit', env.baseURL, page, [/status of 401/, /reading 'response'/]);
  const s = `${Date.now() % 100000}`;
  // Each UI-searched employee below gets its OWN unique lastName token (not the shared `s`,
  // which only has a 100-second period and this suite's own prior runs leave behind many
  // employees -- a shared/reused token lets the autocomplete's first match be a LEFTOVER
  // employee from an earlier run, not this run's, confirmed live as the root cause of a
  // flaky first attempt while writing this TC).
  let uniqCounter = 0;
  const uniq = () => `${Date.now().toString(36)}${(uniqCounter += 1)}${Math.random().toString(36).slice(2, 5)}`;
  const empIds: number[] = [];
  try {
    const typesResp = await getJson<LeaveTypeRow[]>(page.request, 'leave/leave-types?limit=0');
    const typeA = typesResp[0];
    const typeB = typesResp.find((t) => t.id !== typeA?.id) ?? typesResp[1];
    if (!typeA || !typeB) throw new Error('TC-LEAVE-ENT-03: perlu minimal 2 leave type di sistem');

    const empToken = uniq();
    const emp = await createEmployee(page.request, 'QaEntSearch', `L${empToken}`);
    empIds.push(emp);
    await grantEntitlement(page.request, emp, typeA.id, '12');

    report.step('2.1 Search tanpa Employee Name');
    await page.goto('/web/index.php/leave/viewLeaveEntitlements');
    await page.waitForLoadState('networkidle');
    // The search panel's default open/collapsed state is inconsistent across page loads on
    // the shared demo (confirmed live) -- check first, only click the toggle (caret icon
    // beside the page heading) if the Search button isn't already visible.
    const searchBtn = page.getByRole('button', { name: 'Search' });
    if (!(await searchBtn.isVisible().catch(() => false))) {
      await page.locator('.oxd-table-filter-header-options button').click();
    }
    await searchBtn.waitFor({ state: 'visible', timeout: 8_000 });
    let getFired = 0;
    const onReq = (r: { url(): string; method(): string }) => { if (r.url().includes('/api/v2/leave/leave-entitlements') && r.method() === 'GET') getFired += 1; };
    page.on('request', onReq);
    await page.getByRole('button', { name: 'Search' }).click();
    await page.waitForTimeout(1200);
    page.off('request', onReq);
    const requiredErr = await page.getByText('Required', { exact: true }).first().textContent().catch(() => null);
    report.check('2.1 Search tanpa Employee Name -> "Required" client-side, TANPA GET terkirim', getFired === 0 && requiredErr === 'Required', `getFired=${getFired} err=${requiredErr}`);
    report.check('8.4 Pesan error "Required" konsisten dgn pola pesan error modul lain (persis kata "Required")', requiredErr === 'Required', `err=${requiredErr}`);

    report.step('1.6 / 3.4 Search by Employee Name + Leave Type + Leave Period');
    // Search by the unique LAST NAME token, not the shared "QaEntSearch" first-name prefix --
    // this suite's own prior runs leave behind many employees sharing that first name, and
    // the autocomplete's first result is not guaranteed to be THIS run's employee.
    // Every check below reads the actual leave-entitlements GET response body (not DOM row
    // counts) -- confirmed live, the shared demo's render tick after networkidle is not
    // reliably in sync with a fixed wait, while the response body is deterministic.
    const searchAndRead = async (): Promise<{ id: number }[]> => {
      const respPromise = page.waitForResponse((r) => r.url().includes('/api/v2/leave/leave-entitlements') && r.request().method() === 'GET', { timeout: 15_000 });
      await page.getByRole('button', { name: 'Search' }).click();
      const resp = await respPromise;
      const body = (await resp.json().catch(() => ({ data: [] }))) as { data?: { id: number }[] };
      return body.data ?? [];
    };
    const nameInput = page.getByPlaceholder('Type for hints...');
    await nameInput.fill(`L${empToken}`);
    await page.getByText('Searching....').waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => {});
    await page.locator('.oxd-autocomplete-option').first().waitFor({ state: 'visible', timeout: 10_000 });
    await page.locator('.oxd-autocomplete-option').first().click();
    await nameInput.evaluate((el) => (el as HTMLInputElement).blur()).catch(() => {});
    const defaultRows = await searchAndRead();
    report.check('1.6 Search by Employee Name (Leave Type "-- Select --") -> baris entitlement karyawan muncul', defaultRows.length >= 1, `baris=${defaultRows.length}`);

    // Filter by the WRONG leave type (never granted to this employee) -> no rows.
    await page.locator('.oxd-select-text').first().click();
    await page.getByRole('option', { name: typeB.name, exact: true }).click();
    const wrongTypeRows = await searchAndRead();
    report.check('1.6 Filter Leave Type LAIN (tidak pernah diberi entitlement) -> tidak ada baris (filter benar2 menyaring)', wrongTypeRows.length === 0, `baris=${wrongTypeRows.length}`);

    // Boundary: switch Leave Period to a past year (2020) -> out of the granted period -> no rows.
    await page.locator('.oxd-select-text').first().click();
    await page.getByRole('option', { name: '-- Select --', exact: true }).click();
    await page.locator('.oxd-select-text').nth(1).click();
    await page.getByRole('option', { name: /^2020-01-01/ }).click();
    const pastYearRows = await searchAndRead();
    report.check('3.4 Leave Period 2020 (di luar periode entitlement dibuat) -> tidak ada baris (boundary rentang filter)', pastYearRows.length === 0, `baris=${pastYearRows.length}`);

    await page.locator('.oxd-select-text').nth(1).click();
    await page.getByRole('option', { name: /^2026-01-01/ }).click();
    const currentYearRows = await searchAndRead();
    report.check('3.4 Leave Period 2026 (periode saat entitlement dibuat) -> baris muncul kembali', currentYearRows.length >= 1, `baris=${currentYearRows.length}`);

    report.step('1.8 / 4.2 Add Entitlement lewat tombol "Add" halaman ini: feedback & double-submit');
    await page.getByRole('button', { name: 'Add' }).click();
    await page.waitForURL(/addLeaveEntitlement/, { timeout: 10_000 });
    const emp2Token = uniq();
    const emp2 = await createEmployee(page.request, 'QaEntAddUi', `L${emp2Token}`);
    empIds.push(emp2);
    const selected = await leaveEntitlementPage.selectEmployee(`L${emp2Token}`);
    await leaveEntitlementPage.selectLeaveType(typeA.name);
    await leaveEntitlementPage.fillEntitlement('7');
    let postCount = 0;
    const onPost = (r: { url(): string; method(): string }) => { if (r.url().includes('/api/v2/leave/leave-entitlements') && r.method() === 'POST') postCount += 1; };
    page.on('request', onPost);
    await page.getByRole('button', { name: 'Save' }).dblclick();
    await page.waitForTimeout(2500);
    const confirmBtn = page.getByRole('button', { name: 'Confirm' });
    if (await confirmBtn.isVisible().catch(() => false)) { await confirmBtn.click(); await page.waitForTimeout(1500); }
    page.off('request', onPost);
    const toast = await page.locator('.oxd-toast').first().innerText({ timeout: 5_000 }).catch(() => '');
    const { fromDate, toDate } = await currentPeriodRange(page.request);
    const emp2Rows = await getJson<Row[]>(page.request, `leave/leave-entitlements?empNumber=${emp2}&fromDate=${fromDate}&toDate=${toDate}`);
    report.check('1.8 Add Entitlement valid lewat tombol "Add" halaman ini -> toast "Success"', /Success/.test(toast) && selected.includes('QaEntAddUi'), `toast=${toast.replace(/\s+/g, ' ')} selected=${selected}`);
    report.check('4.2 Klik ganda Save -> TEPAT SATU POST terkirim, entitlement TIDAK terduplikasi (7, bukan 14)', postCount === 1 && emp2Rows.find((r) => r.leaveType.id === typeA.id)?.entitlement === 7, `postCount=${postCount} entitlement=${emp2Rows.find((r) => r.leaveType.id === typeA.id)?.entitlement}`);

    report.step('4.3 Isi form Add, navigasi balik tanpa Save');
    const emp3Token = uniq();
    const emp3 = await createEmployee(page.request, 'QaEntNoSave', `L${emp3Token}`);
    empIds.push(emp3);
    // The PREVIOUS Add Entitlement Save (double-click above) can still have its own delayed
    // self-redirect in flight; a goto() right after can race it into net::ERR_ABORTED (same
    // pattern documented on ApplyLeavePage.goto()/AssignLeavePage.goto() elsewhere in this
    // suite) -- settle briefly first.
    await page.waitForTimeout(1_500);
    await leaveEntitlementPage.goto();
    await page.waitForLoadState('networkidle');
    await leaveEntitlementPage.selectEmployee(`L${emp3Token}`);
    await leaveEntitlementPage.selectLeaveType(typeA.name);
    await leaveEntitlementPage.fillEntitlement('9');
    await page.goto('/web/index.php/leave/viewLeaveEntitlements');
    await page.waitForLoadState('networkidle');
    const emp3Rows = await getJson<Row[]>(page.request, `leave/leave-entitlements?empNumber=${emp3}&fromDate=${fromDate}&toDate=${toDate}`);
    report.check('4.3 Navigasi balik tanpa Save -> entitlement TIDAK tercipta', emp3Rows.length === 0, `baris=${emp3Rows.length}`);

    report.step('4.5 Sesi berakhir sebelum Save');
    const emp4Token = uniq();
    const emp4 = await createEmployee(page.request, 'QaEntSessLost', `L${emp4Token}`);
    empIds.push(emp4);
    await leaveEntitlementPage.goto();
    await page.waitForLoadState('networkidle');
    await leaveEntitlementPage.selectEmployee(`L${emp4Token}`);
    await leaveEntitlementPage.selectLeaveType(typeA.name);
    await leaveEntitlementPage.fillEntitlement('9');
    const cookies = await page.context().cookies();
    await page.context().clearCookies();
    await page.getByRole('button', { name: 'Save' }).click();
    const toLogin = await page.waitForURL(/auth\/login/, { timeout: 20_000 }).then(() => true, () => false);
    await page.context().addCookies(cookies);
    const emp4Rows = await getJson<Row[]>(page.request, `leave/leave-entitlements?empNumber=${emp4}&fromDate=${fromDate}&toDate=${toDate}`);
    report.check('4.5 Sesi berakhir lalu Save -> dialihkan ke login, entitlement tidak tercipta', toLogin && emp4Rows.length === 0, `login=${toLogin} baris=${emp4Rows.length}`);

    report.step('5.4 Situs lain memakai sesi Admin');
    const origin = new URL(env.baseURL).origin;
    const emp5 = await createEmployee(page.request, 'QaEntCsrf', `L${s}`);
    empIds.push(emp5);
    const sent: string[] = [];
    const withCookie: string[] = [];
    page.context().on('request', async (r) => {
      if (!r.url().startsWith(`${origin}/web/index.php/api/v2/leave/leave-entitlements`)) return;
      const h = await r.allHeaders().catch(() => ({} as Record<string, string>));
      if ((h['referer'] ?? '').startsWith(ATTACKER) || (h['origin'] ?? '') === ATTACKER) {
        sent.push(`${r.method()} ${r.url().replace(origin, '')}`);
        if (/orangehrm=/.test(h['cookie'] ?? '')) withCookie.push(`${r.method()} ${r.url().replace(origin, '')}`);
      }
    });
    const body = JSON.stringify({ empNumber: emp5, leaveTypeId: typeA.id, entitlement: '50', fromDate: '2026-01-01', toDate: '2026-12-31' });
    const js = `
      fetch(${JSON.stringify(`${origin}${API}leave/leave-entitlements`)}, { method: 'POST', mode: 'no-cors', credentials: 'include', headers: { 'Content-Type': 'text/plain' }, body: ${JSON.stringify(body)} }).then(() => results.push('no-cors'), (e) => results.push('no-cors gagal ' + e));
      fetch(${JSON.stringify(`${origin}${API}leave/leave-entitlements`)}, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: ${JSON.stringify(body)} }).then((r) => results.push('cors ' + r.status), (e) => results.push('cors diblok ' + e.name));`;
    await page.context().route(`${ATTACKER}/**`, (route) => route.fulfill({ contentType: 'text/html', body: `<!doctype html><html><body><script>window.results = [];\n${js}\n</script></body></html>` }));
    const attacker = await page.context().newPage();
    await attacker.goto(`${ATTACKER}/entitlement-gratis`);
    await attacker.waitForFunction(() => (window as unknown as { results: string[] }).results?.length >= 2, null, { timeout: 15_000 }).catch(() => {});
    const results = await attacker.evaluate(() => (window as unknown as { results: string[] }).results).catch(() => [] as string[]);
    await attacker.close();
    const emp5Rows = await getJson<Row[]>(page.request, `leave/leave-entitlements?empNumber=${emp5}&fromDate=${fromDate}&toDate=${toDate}`);
    report.check('5.4 Request POST dari situs lain terkirim TANPA cookie sesi, entitlement TIDAK bertambah', withCookie.length === 0 && emp5Rows.length === 0, `terkirim=${sent.join(', ') || '(tidak terlihat)'}; dgn cookie=${withCookie.join(', ') || 'tidak ada'}; fetch=${results.join(' | ')}; baris=${emp5Rows.length}`);

    report.step('5.5 / 5.9 Burst 6 POST paralel & akumulasi tak terbatas');
    const emp6 = await createEmployee(page.request, 'QaEntBurst', `L${s}`);
    empIds.push(emp6);
    const burst = await Promise.all(Array.from({ length: 6 }, () => grantEntitlement(page.request, emp6, typeA.id, '3')));
    const emp6Rows = await getJson<Row[]>(page.request, `leave/leave-entitlements?empNumber=${emp6}&fromDate=${fromDate}&toDate=${toDate}`);
    const finalEntitlement = emp6Rows.find((r) => r.leaveType.id === typeA.id)?.entitlement ?? 0;
    report.check('5.5 6 POST entitlement paralel -> semua 200 (bukan 5xx)', burst.every((r) => r.status() < 500), burst.map((r) => r.status()).join(','));
    report.finding('5.5 Rate limit Add Entitlement', `${burst.filter((r) => r.status() === 200).length}/6 tersimpan, 429=${burst.filter((r) => r.status() === 429).length} (tanpa rate limit, pola sama dgn modul lain)`);
    report.check('5.9 Akumulasi 6 POST paralel x 3 hari -> total = 18 (additive upsert konsisten, tidak hilang/korup)', Math.abs(finalEntitlement - 18) < 0.01, `entitlement=${finalEntitlement}`);
    report.finding('5.9 Tidak ada batas atas (cap) utk entitlement', 'POST entitlement berulang (9999+9999+999999 pada probe awal) diterima 200 semua tanpa validasi kuota maksimum -- bukan bug keamanan (butuh privilese Admin sendiri), tapi finding bisnis: tidak ada business rule yg membatasi akumulasi.');
  } finally {
    await cleanupLeave(page.request, empIds);
  }
  report.print();
});
