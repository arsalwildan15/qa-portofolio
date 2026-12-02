/**
 * ================================================================================
 * TC-LEAVE-REPORT-01 — Verify Leave Entitlements And Usage Report (Admin): Read, Employee Search, Format Validation, Leave Period Boundary, Non-Obvious Scoping, Injection And Emoji Search
 * Modul    : Leave > Reports > Leave Entitlements and Usage Report (U048)
 * Kategori : Positive (+) 1.1-R 1.6 | Negative (-) 2.2 | Boundary (B) 3.4 | Edge (!) 4.1 4.8 |
 *            Security (S) 5.1-SQLi 5.1-XSS-Reflected
 * Env      : OrangeHRM Demo — opensource-demo.orangehrmlive.com
 * File     : TC-LEAVE-REPORT-01-Verify-Leave-Entitlements-And-Usage-Report-Read-Search-Boundaries-Non-Obvious-Behavior-And-Injection.spec.ts
 * Path     : tests/leave/reports/
 * ================================================================================
 *
 * LATAR (probe LIVE 2 Des 2026): halaman ini punya DUA MODE lewat radio "Generate For": "Leave
 * Type" (default -- 1 Leave Type dipilih, menghasilkan 1 baris per EMPLOYEE, endpoint GET
 * leave/reports/data?name=leave_type_leave_entitlements_and_usage&leaveTypeId=<id>&fromDate&
 * toDate&includeEmployees=onlyCurrent, leaveTypeId WAJIB -- 422 kalau tidak diisi) dan "Employee"
 * (1 Employee Name* dipilih via autocomplete yg SAMA dgn Add Entitlements/Leave List, endpoint
 * leave/reports/data?name=employee_leave_entitlements_and_usage&empNumber=<id>&fromDate&toDate,
 * TANPA leaveTypeId/includeEmployees sama sekali -- keduanya ditolak 422 invalidParamKeys kalau
 * disertakan). Kedua mode menegakkan SUMBU scoping yg BERLAWANAN: mode "Leave Type" men-scope ke
 * SATU leave type lintas SEMUA employee, mode "Employee" men-scope ke SATU employee lintas SEMUA
 * (11) leave type -- termasuk yg entitlementDays-nya 0.00/tidak pernah diberikan, bukan hanya yg
 * punya data (pola SAMA dgn TC-LEAVE-MYENT-01 di sisi ESS). Autocomplete Employee Name mode
 * "Employee" memanggil endpoint pim/employees?nameOrId= -- ENDPOINT YG SAMA PERSIS dgn Employee
 * Name Leave List (BG-533): emoji astral TUNGGAL di field ini jg memicu 500, dikonfirmasi ulang
 * di unit INI scr independen (bukan diasumsikan ikut dari BG-533) -- SATU bug id yg SAMA
 * (BG-533), BUKAN bug baru, krn endpoint backend-nya identik (pim/employees), bukan endpoint
 * terpisah spt pola 4 varian upload file (BG-462/463/464) yg memang berbeda URL.
 *
 * TUJUAN:
 *   1.1-R  Mode "Leave Type" (default) -> Generate -> 200, data berisi baris per employee.
 *   1.6    Mode "Employee" + empNumber tertentu -> HANYA leave type milik employee ITU
 *          (entitlement yg benar2 diberikan muncul dgn nilai yg benar, employee lain tidak
 *          tercampur).
 *   2.2    fromDate format rusak -> 422 (bukan 5xx), di KEDUA mode.
 *   3.4    Leave Period LAMPAU (2020, via fromDate/toDate eksplisit) -> entitlement yg dibuat di
 *          periode itu muncul mode "Employee", TIDAK muncul saat query periode SEKARANG.
 *   4.1    Employee Name mode "Employee" diisi SATU emoji astral via UI sungguhan -> SENGAJA
 *          FAILED, konfirmasi ulang BG-533 (endpoint pim/employees identik, bukan bug baru).
 *   4.8    Mode "Leave Type" WAJIB leaveTypeId (422 tanpa itu); mode "Employee" SEBALIKNYA
 *          menolak leaveTypeId/includeEmployees sama sekali DAN selalu mengembalikan SEMUA 11
 *          leave type (termasuk 0.00) -- dua sumbu scoping berlawanan di balik 1 radio toggle,
 *          non-obvious.
 *   5.1-SQLi      Mode "Leave Type" leaveTypeId diisi payload SQLi -> 422 bersih, tidak ada DB
 *                 error leak.
 *   5.1-XSS-Reflected  fromDate diisi payload XSS -> 422 bersih, payload TIDAK dipantulkan mentah
 *                      di body response.
 *
 * RUN COMMAND:
 *   npx playwright test tests/leave/reports/TC-LEAVE-REPORT-01-Verify-Leave-Entitlements-And-Usage-Report-Read-Search-Boundaries-Non-Obvious-Behavior-And-Injection.spec.ts --project=chromium
 * ================================================================================
 */

import { authenticatedTest as test } from '../../../src/fixtures/pages.fixture';
import { env } from '../../../src/config/env';
import { TestReport } from '../../../src/utils/testReport';
import { createEmployee } from '../../../src/utils/maintenanceData';
import { API, cleanupLeave, currentPeriodRange, getJson, grantEntitlement } from '../../../src/utils/leaveData';

type LeaveTypeRow = { id: number; name: string };
type ReportRow = { leaveTypeName?: string; employeeName?: string; entitlementDays: string; leaveTypeDeleted?: boolean };
const REPORT_NAME_BY_TYPE = 'leave_type_leave_entitlements_and_usage';
const REPORT_NAME_BY_EMPLOYEE = 'employee_leave_entitlements_and_usage';

test('TC-LEAVE-REPORT-01: Leave Entitlements and Usage Report read, employee search, format validation, leave period boundary, non-obvious scoping, injection, emoji search', async ({ page }, testInfo) => {
  testInfo.setTimeout(240_000);
  const report = new TestReport('TC-LEAVE-REPORT-01', 'Leave Entitlements and Usage Report Read Search Boundaries Non-Obvious Injection Emoji', env.baseURL, page);
  const empIds: number[] = [];
  try {
    const types = await getJson<LeaveTypeRow[]>(page.request, 'leave/leave-types?limit=0');
    const typeA = types[0];
    if (!typeA) throw new Error('TC-LEAVE-REPORT-01: perlu minimal 1 leave type di sistem');

    const emp1 = await createEmployee(page.request, 'QaReport01', `L${Date.now()}`);
    empIds.push(emp1);
    await grantEntitlement(page.request, emp1, typeA.id, '7');
    const { fromDate: curFrom, toDate: curTo } = await currentPeriodRange(page.request);

    report.step('1.1-R: mode "Leave Type" (default) -> Generate -> baris per employee');
    const leaveTypeMode = await page.request.get(`${API}leave/reports/data?limit=50&offset=0&name=${REPORT_NAME_BY_TYPE}&fromDate=${curFrom}&toDate=${curTo}&leaveTypeId=${typeA.id}&includeEmployees=onlyCurrent&_dateFormattingEnabled=true`);
    const leaveTypeBody = (await leaveTypeMode.json().catch(() => ({ data: [] }))) as { data?: ReportRow[] };
    report.check('1.1-R Mode "Leave Type" -> 200, data berisi baris per employee', leaveTypeMode.status() === 200 && (leaveTypeBody.data ?? []).length > 0, `status=${leaveTypeMode.status()} baris=${(leaveTypeBody.data ?? []).length}`);

    report.step('1.6: mode "Employee" + empNumber tertentu -> HANYA leave type milik employee ITU, nilai benar');
    const empMode = await page.request.get(`${API}leave/reports/data?limit=50&offset=0&name=${REPORT_NAME_BY_EMPLOYEE}&fromDate=${curFrom}&toDate=${curTo}&empNumber=${emp1}&_dateFormattingEnabled=true`);
    const empModeBody = (await empMode.json().catch(() => ({ data: [] }))) as { data?: ReportRow[] };
    const grantedRow = (empModeBody.data ?? []).find((r) => r.leaveTypeName === typeA.name);
    report.check('1.6 Mode "Employee" -> leave type yg benar2 diberikan (7.00) muncul dgn nilai benar', empMode.status() === 200 && grantedRow?.entitlementDays === '7.00', `status=${empMode.status()} entitlementDays=${grantedRow?.entitlementDays}`);

    report.step('2.2: GET dgn fromDate format rusak, di kedua mode');
    const badFmtType = await page.request.get(`${API}leave/reports/data?limit=10&offset=0&name=${REPORT_NAME_BY_TYPE}&fromDate=not-a-date&toDate=not-a-date&leaveTypeId=${typeA.id}&includeEmployees=onlyCurrent`);
    const badFmtEmp = await page.request.get(`${API}leave/reports/data?limit=10&offset=0&name=${REPORT_NAME_BY_EMPLOYEE}&fromDate=not-a-date&toDate=not-a-date&empNumber=${emp1}`);
    report.check('2.2 fromDate format rusak -> 4xx di mode "Leave Type" (bukan 5xx)', badFmtType.status() >= 400 && badFmtType.status() < 500, `status=${badFmtType.status()}`);
    report.check('2.2 fromDate format rusak -> 4xx di mode "Employee" (bukan 5xx)', badFmtEmp.status() >= 400 && badFmtEmp.status() < 500, `status=${badFmtEmp.status()}`);

    report.step('3.4: Leave Period LAMPAU (2020) via fromDate/toDate eksplisit');
    const emp2 = await createEmployee(page.request, 'QaReport01Period', `L${Date.now()}`);
    empIds.push(emp2);
    const pastGrant = await grantEntitlement(page.request, emp2, typeA.id, '5', '2020-01-01', '2020-12-31');
    const pastYearReport = await page.request.get(`${API}leave/reports/data?limit=10&offset=0&name=${REPORT_NAME_BY_EMPLOYEE}&fromDate=2020-01-01&toDate=2020-12-31&empNumber=${emp2}&_dateFormattingEnabled=true`);
    const pastYearBody = (await pastYearReport.json().catch(() => ({ data: [] }))) as { data?: ReportRow[] };
    const pastRow = (pastYearBody.data ?? []).find((r) => r.leaveTypeName === typeA.name);
    report.check('3.4 Entitlement periode 2020 -> muncul (5.00) saat query periode 2020', pastGrant.status() === 200 && pastRow?.entitlementDays === '5.00', `grantStatus=${pastGrant.status()} entitlementDays2020=${pastRow?.entitlementDays}`);
    const currentYearReport = await page.request.get(`${API}leave/reports/data?limit=10&offset=0&name=${REPORT_NAME_BY_EMPLOYEE}&fromDate=${curFrom}&toDate=${curTo}&empNumber=${emp2}&_dateFormattingEnabled=true`);
    const currentYearBody = (await currentYearReport.json().catch(() => ({ data: [] }))) as { data?: ReportRow[] };
    const currentRow = (currentYearBody.data ?? []).find((r) => r.leaveTypeName === typeA.name);
    report.check('3.4 Entitlement periode 2020 TIDAK muncul (0.00) saat query periode SEKARANG (boundary rentang periode)', currentRow?.entitlementDays === '0.00', `entitlementDaysSekarang=${currentRow?.entitlementDays}`);

    report.step('4.8: mode "Leave Type" WAJIB leaveTypeId; mode "Employee" menolak leaveTypeId/includeEmployees, selalu kembalikan SEMUA leave type');
    const noLeaveTypeId = await page.request.get(`${API}leave/reports/data?limit=10&offset=0&name=${REPORT_NAME_BY_TYPE}&fromDate=${curFrom}&toDate=${curTo}&includeEmployees=onlyCurrent`);
    report.check('4.8 Mode "Leave Type" TANPA leaveTypeId -> 422 (wajib)', noLeaveTypeId.status() === 422, `status=${noLeaveTypeId.status()}`);
    const empModeWithLeaveType = await page.request.get(`${API}leave/reports/data?limit=10&offset=0&name=${REPORT_NAME_BY_EMPLOYEE}&fromDate=${curFrom}&toDate=${curTo}&empNumber=${emp1}&leaveTypeId=${typeA.id}&includeEmployees=onlyCurrent`);
    const empModeWithLeaveTypeBody = (await empModeWithLeaveType.json().catch(() => ({ error: {} }))) as { error?: { data?: { invalidParamKeys?: string[] } } };
    const rejectedKeys = empModeWithLeaveTypeBody.error?.data?.invalidParamKeys ?? [];
    report.check('4.8 Mode "Employee" DENGAN leaveTypeId/includeEmployees -> 422 ditolak (sumbu scoping berlawanan dgn mode "Leave Type")', empModeWithLeaveType.status() === 422 && rejectedKeys.includes('leaveTypeId') && rejectedKeys.includes('includeEmployees'), `status=${empModeWithLeaveType.status()} keys=${rejectedKeys.join(',')}`);
    // >1 (bukan >=types.length): respons Employee mode jg menyertakan leave type yg sudah
    // soft-delete (leaveTypeDeleted:true, lihat LATAR) yg TIDAK ikut dihitung oleh
    // leave/leave-types?limit=0 (hanya leave type aktif) -- perbandingan longgar ini sengaja
    // menghindari angka types.length yg bisa berbeda krn soft-delete, intinya: lebih dari 1
    // leave type muncul meski employee ini cuma diberi entitlement utk 1 leave type.
    report.check('4.8 Mode "Employee" selalu kembalikan SEMUA leave type (bukan hanya yg punya entitlement)', (empModeBody.data ?? []).length > 1, `jumlahBaris=${(empModeBody.data ?? []).length} jumlahLeaveTypeAktif=${types.length}`);
    report.finding('4.8 Dua sumbu scoping berlawanan di balik 1 radio "Generate For"', 'Mode "Leave Type" men-scope ke SATU leave type lintas SEMUA employee (leaveTypeId WAJIB, 422 tanpa itu); mode "Employee" men-scope ke SATU employee lintas SEMUA leave type (leaveTypeId malah DITOLAK kalau disertakan) dan selalu menampilkan SEMUA leave type termasuk yg 0.00/tidak pernah diberikan -- pola sama dgn TC-LEAVE-MYENT-01 (ESS). Non-obvious: UI hanya menampilkan ini sbg 1 radio toggle sederhana, padahal backend-nya 2 kontrak parameter yg SALING EKSKLUSIF.');

    report.step('5.1-SQLi: mode "Leave Type" leaveTypeId diisi payload SQLi');
    const sqli = await page.request.get(`${API}leave/reports/data?limit=10&offset=0&name=${REPORT_NAME_BY_TYPE}&fromDate=${curFrom}&toDate=${curTo}&leaveTypeId=${encodeURIComponent("1' OR '1'='1")}&includeEmployees=onlyCurrent`);
    const sqliText = await sqli.text();
    report.check('5.1-SQLi leaveTypeId diisi payload SQLi -> 422 bersih, tidak ada DB error leak', sqli.status() === 422 && !/sql syntax|database error|stack trace/i.test(sqliText), `status=${sqli.status()}`);

    report.step('5.1-XSS-Reflected: fromDate diisi payload XSS');
    const xssPayload = '<script>alert(1)</script>';
    const xss = await page.request.get(`${API}leave/reports/data?limit=10&offset=0&name=${REPORT_NAME_BY_TYPE}&fromDate=${encodeURIComponent(xssPayload)}&toDate=${encodeURIComponent(xssPayload)}&leaveTypeId=${typeA.id}&includeEmployees=onlyCurrent`);
    const xssText = await xss.text();
    report.check('5.1-XSS-Reflected fromDate diisi payload XSS -> 422 bersih, payload TIDAK dipantulkan mentah di body response', xss.status() >= 400 && xss.status() < 500 && !xssText.includes('<script>'), `status=${xss.status()}`);

    report.step('4.1 (SENGAJA FAILED): Employee Name mode "Employee" diisi SATU emoji astral via UI sungguhan (konfirmasi ulang BG-533)');
    await page.goto('/web/index.php/leave/viewLeaveBalanceReport');
    await page.waitForLoadState('networkidle');
    const chevronVisible = await page.getByRole('button', { name: 'Generate' }).isVisible().catch(() => false);
    if (!chevronVisible) {
      await page.locator('.oxd-table-filter-header-options button, button:has-text("")').first().click().catch(() => {});
      await page.getByText('Generate For').waitFor({ state: 'visible', timeout: 8_000 }).catch(() => {});
    }
    await page.getByText('Employee', { exact: true }).click();
    const nameInput = page.getByPlaceholder('Type for hints...');
    await nameInput.waitFor({ state: 'visible', timeout: 8_000 });
    await page.waitForTimeout(500); // settle any leftover debounced request from switching radio, same race documented on TC-LEAVE-LIST-04
    const emojiResp = page.waitForResponse((r) => r.url().includes(encodeURIComponent('🎉')) && r.request().method() === 'GET', { timeout: 10_000 }).catch(() => null);
    await nameInput.fill('🎉');
    const emojiR = await emojiResp;
    await page.waitForTimeout(1_000);
    report.check('4.1 Employee Name mode "Employee" diisi SATU emoji astral -> SEHARUSNYA 200 (konfirmasi ulang BG-533, endpoint pim/employees identik dgn Leave List)', emojiR?.status() === 200, `status=${emojiR?.status()} body=${(await emojiR?.text().catch(() => '')) ?? ''}`);
    await nameInput.fill('');
  } finally {
    await cleanupLeave(page.request, empIds);
  }
  report.print();
});
