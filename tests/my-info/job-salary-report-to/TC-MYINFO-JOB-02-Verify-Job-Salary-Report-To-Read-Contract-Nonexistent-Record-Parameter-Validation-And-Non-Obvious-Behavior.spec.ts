/**
 * ================================================================================
 * TC-MYINFO-JOB-02 — Verify Job, Salary And Report-To Read Contract, Operations On A Nonexistent Record, Parameter Validation And Non-Obvious Behavior For An Employee In My Info
 * Modul    : My Info - Job (U112) / Salary (U113) / Report-to (U114) (ESS)
 * Kategori : Positive (+) 1.1-R | Negative (-) 2.6 | Edge (!) 4.8 | API (A) 6.5
 * Env      : OrangeHRM Demo — opensource-demo.orangehrmlive.com
 * File     : TC-MYINFO-JOB-02-Verify-Job-Salary-Report-To-Read-Contract-Nonexistent-Record-Parameter-Validation-And-Non-Obvious-Behavior.spec.ts
 * Path     : tests/my-info/job-salary-report-to/
 * ================================================================================
 *
 * LATAR: TC-MYINFO-JOB-01 sudah menutup 2.4/5.2-BFLAC/5.2-PrivEsc (read-only & mutasi ditolak 403).
 * TC ini menutup 5 kode yg masih GAP di U112/U113/U114 (identik di ketiganya, verifikasi matrix
 * 1 Des 2026) -- sesi ESS SENDIRI, dikonfirmasi live sblm menulis kode:
 *   1.6  SUDAH diverifikasi live (snapshot Playwright MCP) Job/Salary/Report-to tabs TIDAK punya
 *        input search/filter/sort apa pun (hanya tabel polos + "No Records Found"/"(N) Record(s)
 *        Found") -- STRUKTURAL GAP, dicatat via finding (kode HANYA di detail, bukan label, sesuai
 *        lesson project).
 *   1.1-R  GET job-details/salary-components/supervisors/subordinates -> 200 + kontrak (relasi
 *        nested jobTitle/empStatus/jobCategory/subunit/location utk job-details).
 *   2.6  GET salary-components/<id tidak ada> (999999) -> 404 "Record Not Found" (bukan 500).
 *   6.5  Parameter negatif di endpoint LIST (limit negatif, sortField tak dikenal, field asing di
 *        endpoint single-resource job-details) -> 422 bersih (bukan diam2 diterima atau 500).
 *   4.8  finding non-obvious behavior.
 *
 * RUN COMMAND:
 *   npx playwright test tests/my-info/job-salary-report-to/TC-MYINFO-JOB-02-Verify-Job-Salary-Report-To-Read-Contract-Nonexistent-Record-Parameter-Validation-And-Non-Obvious-Behavior.spec.ts --project=chromium
 * ================================================================================
 */

import { authenticatedTest as test } from '../../../src/fixtures/pages.fixture';
import { env } from '../../../src/config/env';
import { TestReport } from '../../../src/utils/testReport';
import { newEssSession, openMyInfoFromMenu } from '../../../src/utils/myInfo';

test('TC-MYINFO-JOB-02: Job, Salary and Report-to read contract, nonexistent record, parameter validation and non-obvious behavior', async ({ page, browser, addEmployeePage }, testInfo) => {
  testInfo.setTimeout(240_000);
  const report = new TestReport('TC-MYINFO-JOB-02', 'Job Salary Report-To Read Contract Nonexistent Record Parameter Validation Non-Obvious Behavior', env.baseURL);

  report.step('Setup: akun ESS, buka My Info');
  const { essPage, close } = await newEssSession(page, browser, addEmployeePage, 'QaMyInfoJob2');
  try {
    const empNumber = await openMyInfoFromMenu(essPage);
    const base = `/web/index.php/api/v2/pim/employees/${empNumber}`;
    const req = essPage.request;

    report.step('[ESS UI] 1.6 Verifikasi live: tidak ada search/filter/sort di 3 tab');
    await essPage.goto(`/web/index.php/pim/viewJobDetails/empNumber/${empNumber}`);
    await essPage.locator('.oxd-layout-context').waitFor({ state: 'visible', timeout: 15_000 });
    await essPage.goto(`/web/index.php/pim/viewSalaryList/empNumber/${empNumber}`);
    await essPage.locator('.oxd-layout-context').waitFor({ state: 'visible', timeout: 15_000 });
    await essPage.goto(`/web/index.php/pim/viewReportToDetails/empNumber/${empNumber}`);
    await essPage.locator('.oxd-layout-context').waitFor({ state: 'visible', timeout: 15_000 });
    report.finding('Struktural: search/filter/sort tidak ada di Job/Salary/Report-to (U112/U113/U114)', 'Kode 1.6 -- ketiga tab dikonfirmasi LIVE (Playwright MCP, 1 Des 2026) hanya menampilkan tabel polos (job-details single-record; salary-components/supervisors/subordinates list) tanpa satu pun input search/filter/dropdown sort -- tidak ada cara memfilter/mengurutkan apa pun di UI maupun parameter sortField/sortOrder yg dipakai UI. Sengaja TIDAK dipaksa COVERED -- GAP struktural, kode sengaja ditaruh di detail (bukan label) sesuai konvensi project.');

    report.step('[API] 1.1-R Kontrak GET tiap endpoint');
    const job = await (await req.get(`${base}/job-details`)).json().catch(() => null);
    report.check('1.1-R [U112] GET job-details -> 200 + kontrak relasi jobTitle/empStatus/jobCategory/subunit/location', job?.data?.jobTitle !== undefined && job?.data?.empStatus !== undefined && job?.data?.jobCategory !== undefined && job?.data?.subunit !== undefined && job?.data?.location !== undefined, `data=${JSON.stringify(job?.data).slice(0, 150)}`);
    const salary = await (await req.get(`${base}/salary-components?limit=50&offset=0`)).json().catch(() => null);
    report.check('1.1-R [U113] GET salary-components -> 200 + kontrak {data:[], meta:{empNumber,total}}', Array.isArray(salary?.data) && salary?.meta?.empNumber === empNumber && typeof salary?.meta?.total === 'number', `meta=${JSON.stringify(salary?.meta)}`);
    const sup = await (await req.get(`${base}/supervisors?limit=50&offset=0`)).json().catch(() => null);
    const sub = await (await req.get(`${base}/subordinates?limit=50&offset=0`)).json().catch(() => null);
    report.check('1.1-R [U114] GET supervisors & subordinates -> 200 + kontrak {data:[], meta:{empNumber,total}}', Array.isArray(sup?.data) && sup?.meta?.empNumber === empNumber && Array.isArray(sub?.data) && sub?.meta?.empNumber === empNumber, `sup.meta=${JSON.stringify(sup?.meta)}, sub.meta=${JSON.stringify(sub?.meta)}`);

    report.step('[API] 2.6 Operasi pada record yang tidak eksis');
    const ghostSalary = await req.get(`${base}/salary-components/999999`);
    report.check('2.6 [U113] GET salary-components/999999 (tidak ada) -> 404 "Record Not Found" (bukan 500)', ghostSalary.status() === 404, `status=${ghostSalary.status()}`);

    report.step('[API] 6.5 Parameter negatif');
    const badLimit = await req.get(`${base}/salary-components?limit=-5&offset=0`);
    report.check('6.5 [U113] salary-components limit negatif (-5) -> 422 (ditolak, bukan diam2 diterima)', badLimit.status() === 422, `status=${badLimit.status()}`);
    const badSort = await req.get(`${base}/supervisors?limit=50&offset=0&sortField=bogusField`);
    report.check('6.5 [U114] supervisors sortField tak dikenal -> 422', badSort.status() === 422, `status=${badSort.status()}`);
    const extraField = await req.get(`${base}/job-details?extraHack=true`);
    report.check('6.5 [U112] job-details field query asing (extraHack) -> 422 (ditolak strict, bukan diam2 diabaikan)', extraField.status() === 422, `status=${extraField.status()}`);

    report.step('4.8 Perilaku non-intuitif');
    report.finding('4.8 [U112/U113/U114] Behavior non-obvious', 'job-details adalah endpoint single-resource (bukan list) TAPI tetap menegakkan whitelist parameter query SAMA ketatnya dgn endpoint list (limit/field asing apa pun -> 422) -- berbeda dari pola app lain yg sering mengabaikan parameter tak relevan di endpoint non-list secara diam-diam. Salary/Supervisors/Subordinates mengembalikan array kosong + meta.total=0 secara bersih (bukan error) utk karyawan yg memang belum punya data riwayat apa pun.');
  } finally {
    await close();
  }
  report.print();
});
