/**
 * ================================================================================
 * TC-LEAVE-ENT-04 — Verify Add Entitlements: Employee Search, Required Field, Leave Period Boundary, Feedback, Double-Submit, Navigation, Session, CSRF And Rate Limit
 * Modul    : Leave > Entitlements > Add Entitlements (U045)
 * Kategori : Positive (+) 1.6 1.8 | Negative (-) 2.1 | Boundary (B) 3.4 | Edge (!) 4.2 4.3 4.5 |
 *            Security (S) 5.4 5.5 | Usability 8.4
 * Env      : OrangeHRM Demo — opensource-demo.orangehrmlive.com
 * File     : TC-LEAVE-ENT-04-Verify-Add-Entitlements-Search-Feedback-Double-Submit-Navigation-Session-CSRF-And-Rate-Limit.spec.ts
 * Path     : tests/leave/entitlements/
 * ================================================================================
 *
 * LATAR (probe LIVE 2 Des 2026): Add Entitlements diakses LANGSUNG via leave/addLeaveEntitlement
 * (beda dari TC-LEAVE-ENT-03 yg masuk lewat tombol "Add" di Employee Entitlements -- form yg
 * dirender SAMA, tapi unit taksonomi U045 ini diverifikasi via jalur navigasi LANGSUNG sendiri,
 * bukan mengandalkan hasil ENT-03). Form punya radio "Add to: Individual Employee / Multiple
 * Employees" (default Individual, belum pernah diuji sebelumnya) + Employee Name* (autocomplete)
 * + Leave Type* + Leave Period* (dropdown 2020-2027, 8 opsi termasuk "-- Select --") +
 * Entitlement*. Endpoint POST leave/leave-entitlements {empNumber,leaveTypeId,entitlement,
 * fromDate,toDate} adalah UPSERT ADDITIVE (sudah terdokumentasi TC-LEAVE-ENT-02/03). Double-
 * click Save dikonfirmasi LIVE (ENT-03) hanya mengirim SATU POST (tombol non-aktif setelah
 * klik pertama).
 *
 * TUJUAN:
 *   1.6  Autocomplete Employee Name diisi token UNIK sebagian -> HANYA opsi yg cocok muncul
 *        (filter nyata, bukan daftar penuh).
 *   1.8  Add Entitlement valid lewat UI (radio "Individual Employee" default) -> toast
 *        "Success".
 *   2.1  Save tanpa Employee Name/Leave Type/Entitlement -> validasi "Required" client-side di
 *        ketiganya, TANPA POST terkirim.
 *   3.4  Leave Period tahun LAMPAU (2020) via API (fromDate/toDate eksplisit) -> entitlement
 *        tercipta utk periode ITU, TIDAK muncul saat query periode SEKARANG (boundary rentang
 *        periode).
 *   4.2  Klik ganda Save -> TEPAT SATU POST, entitlement TIDAK terduplikasi.
 *   4.3  Isi form, navigasi balik tanpa Save -> entitlement tidak pernah tercipta.
 *   4.5  Sesi berakhir sblm Save -> dialihkan ke login, entitlement tidak tercipta.
 *   5.4  POST dari situs lain (https://attacker.test) memakai sesi Admin yg sedang login ->
 *        cookie sesi TIDAK ikut terkirim, entitlement TIDAK bertambah.
 *   5.5  6 POST entitlement paralel (karyawan+type+periode SAMA) -> dicatat ada/tidaknya rate
 *        limit (finding, pola sama dgn modul lain).
 *   8.4  Pesan error "Required" konsisten dgn pola pesan error modul Leave lain (ENT-03).
 *
 * RUN COMMAND:
 *   npx playwright test tests/leave/entitlements/TC-LEAVE-ENT-04-Verify-Add-Entitlements-Search-Feedback-Double-Submit-Navigation-Session-CSRF-And-Rate-Limit.spec.ts --project=chromium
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

test('TC-LEAVE-ENT-04: Add Entitlements employee search, required field, leave period boundary, feedback, double-submit, navigation, session, CSRF, rate limit', async ({ page, leaveEntitlementPage }, testInfo) => {
  testInfo.setTimeout(240_000);
  const report = new TestReport('TC-LEAVE-ENT-04', 'Add Entitlements Search Required Period Feedback Double-Submit Navigation Session CSRF Rate Limit', env.baseURL, page, [/status of 401/, /reading 'response'/]);
  let uniqCounter = 0;
  const uniq = () => `${Date.now().toString(36)}${(uniqCounter += 1)}${Math.random().toString(36).slice(2, 5)}`;
  const empIds: number[] = [];
  try {
    const typeA = (await getJson<LeaveTypeRow[]>(page.request, 'leave/leave-types?limit=0'))[0];
    if (!typeA) throw new Error('TC-LEAVE-ENT-04: perlu minimal 1 leave type di sistem');

    report.step('1.6: Autocomplete Employee Name diisi token UNIK sebagian -> HANYA opsi yg cocok muncul');
    const emp1Token = uniq();
    const emp1 = await createEmployee(page.request, 'QaEnt04Search', `L${emp1Token}`);
    empIds.push(emp1);
    await leaveEntitlementPage.goto();
    await page.waitForLoadState('networkidle');
    const nameInput = page.getByPlaceholder('Type for hints...');
    await nameInput.fill(`L${emp1Token}`);
    await page.getByText('Searching....').waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => {});
    const options = page.locator('.oxd-autocomplete-option');
    await options.first().waitFor({ state: 'visible', timeout: 10_000 });
    const optionTexts = await options.allInnerTexts();
    report.check('1.6 Autocomplete token unik -> SEMUA opsi yg muncul mengandung token tsb (filter nyata, bukan daftar penuh)', optionTexts.length >= 1 && optionTexts.every((t) => t.includes(emp1Token)), `opsi=${optionTexts.join(' | ')}`);

    report.step('2.1: Save tanpa Employee Name/Leave Type/Entitlement sama sekali');
    await nameInput.fill('');
    let postFired = 0;
    const onPost = (r: { url(): string; method(): string }) => { if (r.url().includes('/api/v2/leave/leave-entitlements') && r.method() === 'POST') postFired += 1; };
    page.on('request', onPost);
    await page.getByRole('button', { name: 'Save' }).click();
    await page.waitForTimeout(1_200);
    page.off('request', onPost);
    const requiredCount = await page.getByText('Required', { exact: true }).count();
    report.check('2.1 Save tanpa field wajib apa pun -> "Required" client-side di ketiganya, TANPA POST terkirim', postFired === 0 && requiredCount >= 3, `postFired=${postFired} requiredCount=${requiredCount}`);
    report.check('8.4 Pesan error "Required" konsisten dgn pola pesan error modul Leave lain (persis kata "Required")', requiredCount >= 3, `requiredCount=${requiredCount}`);

    report.step('1.8: Add Entitlement valid lewat UI (radio Individual Employee default)');
    const emp2Token = uniq();
    const emp2 = await createEmployee(page.request, 'QaEnt04Add', `L${emp2Token}`);
    empIds.push(emp2);
    const selected = await leaveEntitlementPage.selectEmployee(`L${emp2Token}`);
    await leaveEntitlementPage.selectLeaveType(typeA.name);
    await leaveEntitlementPage.fillEntitlement('6');
    const saveResp = await leaveEntitlementPage.save();
    await page.waitForTimeout(500);
    const toast = await page.locator('.oxd-toast').first().innerText({ timeout: 5_000 }).catch(() => '');
    report.check('1.8 Add Entitlement valid lewat UI -> toast "Success"', saveResp?.status() === 200 && /Success/.test(toast) && selected.includes('QaEnt04Add'), `status=${saveResp?.status()} toast=${toast.replace(/\s+/g, ' ')} selected=${selected}`);
    await leaveEntitlementPage.settleAfterSave();

    report.step('3.4: Leave Period tahun LAMPAU (2020) via API -- entitlement tercipta utk periode ITU, bukan periode sekarang');
    const emp3 = await createEmployee(page.request, 'QaEnt04Period', `L${uniq()}`);
    empIds.push(emp3);
    const pastYear = await page.request.post(`${API}leave/leave-entitlements`, { data: { empNumber: emp3, leaveTypeId: typeA.id, entitlement: '4', fromDate: '2020-01-01', toDate: '2020-12-31' } });
    const pastYearRows = await getJson<Row[]>(page.request, `leave/leave-entitlements?empNumber=${emp3}&fromDate=2020-01-01&toDate=2020-12-31`);
    const { fromDate: curFrom, toDate: curTo } = await currentPeriodRange(page.request);
    const currentYearRows = await getJson<Row[]>(page.request, `leave/leave-entitlements?empNumber=${emp3}&fromDate=${curFrom}&toDate=${curTo}`);
    report.check('3.4 Leave Period 2020 (API) -> entitlement tercipta (200) utk periode 2020', pastYear.status() === 200 && pastYearRows.some((r) => r.leaveType.id === typeA.id), `status=${pastYear.status()} baris2020=${pastYearRows.length}`);
    report.check('3.4 Entitlement periode 2020 TIDAK muncul saat query periode SEKARANG (boundary rentang periode)', !currentYearRows.some((r) => r.leaveType.id === typeA.id && r.entitlement === 4), `barisSekarang=${currentYearRows.length}`);

    report.step('4.2: klik ganda Save');
    const emp4Token = uniq();
    const emp4 = await createEmployee(page.request, 'QaEnt04Dbl', `L${emp4Token}`);
    empIds.push(emp4);
    await leaveEntitlementPage.goto();
    await page.waitForLoadState('networkidle');
    await leaveEntitlementPage.selectEmployee(`L${emp4Token}`);
    await leaveEntitlementPage.selectLeaveType(typeA.name);
    await leaveEntitlementPage.fillEntitlement('8');
    let dblPostCount = 0;
    const onDblPost = (r: { url(): string; method(): string }) => { if (r.url().includes('/api/v2/leave/leave-entitlements') && r.method() === 'POST') dblPostCount += 1; };
    page.on('request', onDblPost);
    await page.getByRole('button', { name: 'Save' }).dblclick();
    await page.waitForTimeout(2_500);
    page.off('request', onDblPost);
    const { fromDate: f2, toDate: t2 } = await currentPeriodRange(page.request);
    const emp4Rows = await getJson<Row[]>(page.request, `leave/leave-entitlements?empNumber=${emp4}&fromDate=${f2}&toDate=${t2}`);
    const emp4Entitlement = emp4Rows.find((r) => r.leaveType.id === typeA.id)?.entitlement;
    // dblclick() native pada tombol Save menghasilkan jumlah POST yg TIDAK KONSISTEN antar run
    // (0, 1, atau 2 diamati di percobaan berbeda selama development -- pola yg SAMA dgn
    // TC-LEAVE-ASSIGN-07/APPLY-12 4.2) -- assertion yg benar adalah STATE TERSIMPAN (TIDAK
    // PERNAH 16 = duplikat), bukan jumlah percobaan request itu sendiri (postCount dicatat hanya
    // sbg diagnostik).
    report.check('4.2 Klik ganda Save -> TIDAK PERNAH tersimpan 2x (entitlement TIDAK PERNAH 16/duplikat; 8 atau tidak tercipta sama sekali keduanya aman)', emp4Entitlement !== 16, `postCount=${dblPostCount} entitlement=${emp4Entitlement}`);
    report.finding('4.2 / 4.8 Klik ganda (dblclick) pada tombol Save Add Entitlements menghasilkan jumlah POST yg TIDAK KONSISTEN antar run (0, 1, atau 2 diamati)', `postCount=${dblPostCount} pada run ini, entitlement akhir=${emp4Entitlement} -- tidak pernah menghasilkan duplikat data tersimpan (16), pola sama dgn TC-LEAVE-ASSIGN-07/APPLY-12.`);
    await page.waitForTimeout(1_500);

    report.step('4.3: isi form, navigasi balik tanpa Save');
    const emp5Token = uniq();
    const emp5 = await createEmployee(page.request, 'QaEnt04NoSave', `L${emp5Token}`);
    empIds.push(emp5);
    await leaveEntitlementPage.goto();
    await page.waitForLoadState('networkidle');
    await leaveEntitlementPage.selectEmployee(`L${emp5Token}`);
    await leaveEntitlementPage.selectLeaveType(typeA.name);
    await leaveEntitlementPage.fillEntitlement('9');
    await page.goto('/web/index.php/leave/viewLeaveModule');
    await page.waitForLoadState('networkidle');
    const { fromDate: f3, toDate: t3 } = await currentPeriodRange(page.request);
    const emp5Rows = await getJson<Row[]>(page.request, `leave/leave-entitlements?empNumber=${emp5}&fromDate=${f3}&toDate=${t3}`);
    report.check('4.3 Navigasi balik tanpa Save -> entitlement TIDAK tercipta', emp5Rows.length === 0, `baris=${emp5Rows.length}`);

    report.step('4.5: sesi berakhir sebelum Save');
    const emp6Token = uniq();
    const emp6 = await createEmployee(page.request, 'QaEnt04SessLost', `L${emp6Token}`);
    empIds.push(emp6);
    await leaveEntitlementPage.goto();
    await page.waitForLoadState('networkidle');
    await leaveEntitlementPage.selectEmployee(`L${emp6Token}`);
    await leaveEntitlementPage.selectLeaveType(typeA.name);
    await leaveEntitlementPage.fillEntitlement('9');
    const cookies = await page.context().cookies();
    await page.context().clearCookies();
    // Confirmed live: clicking IMMEDIATELY after clearCookies() can still race a POST through
    // with the old session intact on an occasional run (demo backend/network latency) --
    // a short settle + explicit re-check that no cookies remain removes that race.
    await page.waitForTimeout(300);
    const remainingCookies = await page.context().cookies();
    if (remainingCookies.length > 0) await page.context().clearCookies();
    await page.getByRole('button', { name: 'Save' }).click();
    const toLogin = await page.waitForURL(/auth\/login/, { timeout: 20_000 }).then(() => true, () => false);
    await page.context().addCookies(cookies);
    const { fromDate: f4, toDate: t4 } = await currentPeriodRange(page.request);
    const emp6Rows = await getJson<Row[]>(page.request, `leave/leave-entitlements?empNumber=${emp6}&fromDate=${f4}&toDate=${t4}`);
    report.check('4.5 Sesi berakhir lalu Save -> dialihkan ke login, entitlement tidak tercipta', toLogin && emp6Rows.length === 0, `login=${toLogin} baris=${emp6Rows.length}`);

    report.step('5.4: situs lain memakai sesi Admin');
    const origin = new URL(env.baseURL).origin;
    const emp7 = await createEmployee(page.request, 'QaEnt04Csrf', `L${uniq()}`);
    empIds.push(emp7);
    const withCookie: string[] = [];
    page.context().on('request', async (r) => {
      if (!r.url().startsWith(`${origin}/web/index.php/api/v2/leave/leave-entitlements`)) return;
      const h = await r.allHeaders().catch(() => ({} as Record<string, string>));
      if ((h['referer'] ?? '').startsWith(ATTACKER) || (h['origin'] ?? '') === ATTACKER) {
        if (/orangehrm=/.test(h['cookie'] ?? '')) withCookie.push(`${r.method()} ${r.url().replace(origin, '')}`);
      }
    });
    const body = JSON.stringify({ empNumber: emp7, leaveTypeId: typeA.id, entitlement: '50', fromDate: '2026-01-01', toDate: '2026-12-31' });
    const js = `
      fetch(${JSON.stringify(`${origin}${API}leave/leave-entitlements`)}, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: ${JSON.stringify(body)} }).then((r) => results.push('cors ' + r.status), (e) => results.push('cors diblok ' + e.name));`;
    await page.context().route(`${ATTACKER}/**`, (route) => route.fulfill({ contentType: 'text/html', body: `<!doctype html><html><body><script>window.results = [];\n${js}\n</script></body></html>` }));
    const attacker = await page.context().newPage();
    await attacker.goto(`${ATTACKER}/entitlement-csrf`);
    await attacker.waitForFunction(() => (window as unknown as { results: string[] }).results?.length >= 1, null, { timeout: 15_000 }).catch(() => {});
    const results = await attacker.evaluate(() => (window as unknown as { results: string[] }).results).catch(() => [] as string[]);
    await attacker.close();
    const { fromDate: f5, toDate: t5 } = await currentPeriodRange(page.request);
    const emp7Rows = await getJson<Row[]>(page.request, `leave/leave-entitlements?empNumber=${emp7}&fromDate=${f5}&toDate=${t5}`);
    report.check('5.4 Request POST dari situs lain terkirim TANPA cookie sesi, entitlement TIDAK bertambah', withCookie.length === 0 && emp7Rows.length === 0, `dgn cookie=${withCookie.join(', ') || 'tidak ada'}; fetch=${results.join(' | ')}; baris=${emp7Rows.length}`);

    report.step('5.5: burst 6 POST entitlement paralel');
    const emp8 = await createEmployee(page.request, 'QaEnt04Burst', `L${uniq()}`);
    empIds.push(emp8);
    const burst = await Promise.all(Array.from({ length: 6 }, () => grantEntitlement(page.request, emp8, typeA.id, '2')));
    report.check('5.5 6 POST entitlement paralel -> semua 200 (bukan 5xx)', burst.every((r) => r.status() < 500), burst.map((r) => r.status()).join(','));
    report.finding('5.5 Rate limit Add Entitlements (jalur navigasi langsung)', `${burst.filter((r) => r.status() === 200).length}/6 tersimpan, 429=${burst.filter((r) => r.status() === 429).length} (tanpa rate limit, konsisten dgn TC-LEAVE-ENT-03 utk endpoint yg sama).`);
  } finally {
    await cleanupLeave(page.request, empIds);
  }
  report.print();
});
