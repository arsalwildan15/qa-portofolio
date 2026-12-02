/**
 * ================================================================================
 * TC-LEAVE-LIST-04 — Verify Leave List: Format Validation, Date Boundaries, Reject Without Reason, Race Condition, Non-Obvious Behavior, Injection And Emoji Search
 * Modul    : Leave > Leave List (U003)
 * Kategori : Negative (-) 2.2 2.8 | Boundary (B) 3.4 | Edge (!) 4.1 4.4 4.8 |
 *            Security (S) 5.1-SQLi 5.1-XSS-Reflected
 * Env      : OrangeHRM Demo — opensource-demo.orangehrmlive.com
 * File     : TC-LEAVE-LIST-04-Verify-Format-Boundaries-Unusual-Input-Race-And-Injection.spec.ts
 * Path     : tests/leave/leave-list/
 * ================================================================================
 *
 * LATAR (probe LIVE 2 Des 2026): Leave List (viewLeaveList) adalah form SEARCH Admin-side
 * (From Date/To Date/Show Leave with Status* wajib/Leave Type/Employee Name autocomplete/Sub
 * Unit/Include Past Employees), panel collapsed by default. Endpoint GET
 * leave/employees/leave-requests?limit&offset&fromDate&toDate&empNumber&statuses[]&includeEmployees
 * -- statuses[] valid HANYA {-1,0,1,2,3} (dikonfirmasi probe langsung: -1=Rejected, 0=Cancelled,
 * 1=Pending Approval, 2=Scheduled, 3=Taken; nilai lain mis. 4 -> 422 invalidParamKeys). TANPA
 * statuses[] sama sekali -> 200 TAPI data=[] (meta.total=0), BUKAN "semua status" spt diduga
 * semula -- param ini WAJIB diisi server-side meski tidak ditandai "required" scr validasi 422,
 * kontras dgn UI yg selalu mengirim minimal 1 status (chip default). Kebab menu baris
 * menampilkan "Add Comment / View Leave Details / View PIM Info / Cancel Leave" utk request
 * milik DIRI SENDIRI Admin; utk request yg DIAJUKAN OLEH ESS (via loginAs sungguhan,
 * createEssLeaveRequest), baris menampilkan tombol inline Approve/Reject (R4, sudah
 * terdokumentasi) via PUT leave/employees/leave-requests/<id> {action}. Reject TIDAK memiliki
 * field alasan/comment APA PUN di form manapun (tidak ada dialog konfirmasi), dan GET by id
 * TUNGGAL (leave/employees/leave-requests/<id>) hanya mengembalikan {id,leaveType,dateApplied}
 * (TANPA status) -- status sesungguhnya harus dibaca via list endpoint dgn statuses[] yg
 * BERSANGKUTAN, ditemukan via probe langsung sblm menulis check final.
 *
 * TEMUAN BUG (ditemukan via eksplorasi live, diverifikasi 2x sequential tanpa jeda lewat
 * page.request SEBELUM dihitung sbg bug): Employee Name autocomplete (endpoint
 * GET pim/employees?nameOrId=<query>&includeEmployees=onlyCurrent) menerima teks Arab & CJK
 * (BMP) dgn aman (200) TAPI emoji astral TUNGGAL ("🎉", 4-byte UTF-8) -> 500 "Unexpected Error
 * Occurred" & frontend melempar uncaught exception ("fe", chunk-vendors.js), autocomplete macet
 * permanen di "Searching....". INSTANS KE-8 pola charset kolom DB utf8 (bukan utf8mb4) yg SAMA
 * dgn BG-494/496/501/505/506/523/530 -- endpoint BARU (pim/employees?nameOrId=, dipakai Leave
 * List Employee Name) & unit BARU (U003), bug id baru sesuai konvensi project (1 bug id per
 * modul/unit meski root cause sama).
 *
 * TUJUAN:
 *   2.2  GET dgn fromDate format rusak ("not-a-date") -> 4xx (bukan 5xx).
 *   2.8  PUT action=REJECT TANPA field alasan/comment apa pun -> diterima (200) dan status
 *        akhir benar2 "Rejected" (dibaca via list statuses[]=-1) -- konsisten dgn tidak adanya
 *        form/field alasan Reject di UI manapun.
 *   3.4  Rentang tanggal PERSIS 1 hari (fromDate=toDate=tanggal request) -> record muncul;
 *        rentang TERBALIK (fromDate > toDate) -> ditangani aman (bukan 500).
 *   4.1  Employee Name diisi Arab/CJK (BMP) via UI sungguhan -> aman ("No Records Found", bukan
 *        exception); emoji astral TUNGGAL -> SENGAJA FAILED, lihat TEMUAN BUG di atas.
 *   4.4  2 aksi mutually-exclusive (APPROVE & REJECT) ditembak PARALEL pd record Pending yg SAMA
 *        -> TEPAT SATU 200, status akhir deterministik tunggal (dibaca via list statuses[]
 *        yg sesuai, tidak korup/dobel efek).
 *   4.8  GET admin list TANPA filter statuses[] sama sekali -> 200 TAPI data KOSONG (bukan
 *        "semua status" spt diduga) -- non-obvious, didokumentasikan sbg finding.
 *   5.1-SQLi      Employee Name diisi payload SQLi via UI -> request aman, tidak ada DB error
 *                 leak, tidak ada bypass ("No Records Found").
 *   5.1-XSS-Reflected  Employee Name diisi payload XSS via UI -> payload terkirim mentah sbg query
 *                      param (page.on('request') nyata), TIDAK pernah dieksekusi di DOM/alert.
 *
 * RUN COMMAND:
 *   npx playwright test tests/leave/leave-list/TC-LEAVE-LIST-04-Verify-Format-Boundaries-Unusual-Input-Race-And-Injection.spec.ts --project=chromium
 * ================================================================================
 */

import { authenticatedTest as test } from '../../../src/fixtures/pages.fixture';
import { env } from '../../../src/config/env';
import { TestReport } from '../../../src/utils/testReport';
import { createEssLeaveRequest } from '../../../src/utils/createEssLeaveRequest';
import { API } from '../../../src/utils/leaveData';

type Row = { id: number };

test('TC-LEAVE-LIST-04: format validation, date boundaries, reject without reason, race condition, non-obvious behavior, injection, emoji search', async ({
  page, browser, addEmployeePage,
}, testInfo) => {
  testInfo.setTimeout(240_000);
  const report = new TestReport(
    'TC-LEAVE-LIST-04',
    'Format Boundaries Reject Race Non-Obvious Injection Emoji',
    env.baseURL,
    page,
  );
  let close1: (() => Promise<void>) | undefined;
  let close2: (() => Promise<void>) | undefined;

  /** Reads this record's status by probing the admin list with each valid status id (-1,0,1,2,3). */
  const statusOf = async (empNumber: number, date: string, id: number): Promise<string | null> => {
    const names: Record<number, string> = { [-1]: 'Rejected', 0: 'Cancelled', 1: 'Pending Approval', 2: 'Scheduled', 3: 'Taken' };
    for (const st of [-1, 0, 1, 2, 3]) {
      const r = await page.request.get(`${API}leave/employees/leave-requests?limit=10&fromDate=${date}&toDate=${date}&empNumber=${empNumber}&includeEmployees=onlyCurrent&statuses%5B%5D=${st}`);
      const body = (await r.json().catch(() => ({ data: [] }))) as { data?: Row[] };
      if ((body.data ?? []).some((row) => row.id === id)) return names[st] ?? null;
    }
    return null;
  };

  try {
    report.step('Setup: 2 request Pending diajukan oleh 2 akun ESS BERBEDA (bukan Admin sendiri)');
    const req1 = await createEssLeaveRequest(page, browser, addEmployeePage, 'QaListFmt', { daysFromNow: 12 });
    close1 = req1.close;
    const id1 = req1.leaveRequestId as number;
    const req2 = await createEssLeaveRequest(page, browser, addEmployeePage, 'QaListRace', { daysFromNow: 14 });
    close2 = req2.close;
    const id2 = req2.leaveRequestId as number;

    report.step('2.2: GET dgn fromDate format rusak');
    const badFmt = await page.request.get(`${API}leave/employees/leave-requests?limit=10&fromDate=not-a-date&toDate=not-a-date&includeEmployees=onlyCurrent&statuses%5B%5D=1`);
    report.check('2.2 fromDate format rusak ("not-a-date") -> 4xx (bukan 5xx)', badFmt.status() >= 400 && badFmt.status() < 500, `status=${badFmt.status()}`);

    report.step('3.4: rentang tanggal persis 1 hari & rentang terbalik');
    const exactDay = await page.request.get(`${API}leave/employees/leave-requests?limit=10&fromDate=${req1.date}&toDate=${req1.date}&empNumber=${req1.ess.empNumber}&includeEmployees=onlyCurrent&statuses%5B%5D=1`);
    const exactDayBody = (await exactDay.json().catch(() => ({ data: [] }))) as { data?: Row[] };
    report.check('3.4 Rentang tanggal PERSIS 1 hari (fromDate=toDate=tanggal request) -> record muncul', exactDay.status() === 200 && (exactDayBody.data ?? []).some((r) => r.id === id1), `status=${exactDay.status()} found=${(exactDayBody.data ?? []).map((r) => r.id).join(',')}`);
    const reversed = await page.request.get(`${API}leave/employees/leave-requests?limit=10&fromDate=2026-12-31&toDate=2026-01-01&empNumber=${req1.ess.empNumber}&includeEmployees=onlyCurrent&statuses%5B%5D=1`);
    report.check('3.4 Rentang tanggal TERBALIK (fromDate > toDate) -> ditangani aman (bukan 500)', reversed.status() < 500, `status=${reversed.status()}`);

    report.step('4.1 (sebagian) / 5.1-SQLi / 5.1-XSS-Reflected: Employee Name diisi Arab/CJK, SQLi, XSS via UI sungguhan');
    await page.goto('/web/index.php/leave/viewLeaveList');
    await page.waitForLoadState('networkidle');
    const searchBtnVisible = await page.getByRole('button', { name: 'Search' }).isVisible().catch(() => false);
    if (!searchBtnVisible) {
      await page.locator('.oxd-table-filter-header-options button').click();
      await page.getByRole('button', { name: 'Search' }).waitFor({ state: 'visible', timeout: 8_000 });
    }
    const nameInput = page.getByPlaceholder('Type for hints...');
    const waitAutocomplete = async (text: string) => {
      await nameInput.fill('');
      const resp = page.waitForResponse((r) => r.url().includes('pim/employees') && r.request().method() === 'GET', { timeout: 10_000 }).catch(() => null);
      await nameInput.fill(text);
      await resp;
      await page.getByText('Searching....').waitFor({ state: 'hidden', timeout: 8_000 }).catch(() => {});
      await page.waitForTimeout(500);
    };

    await waitAutocomplete('مرحبا 你好');
    const bmpText = (await page.locator('.oxd-autocomplete-option').first().textContent().catch(() => null)) ?? '';
    report.check('4.1 Employee Name diisi Arab/CJK (BMP) via UI -> aman ("No Records Found", bukan exception)', bmpText === 'No Records Found', `text=${bmpText}`);

    const sqliResp = page.waitForResponse((r) => r.url().includes('pim/employees') && r.request().method() === 'GET', { timeout: 10_000 }).catch(() => null);
    await nameInput.fill('');
    await nameInput.fill("' OR '1'='1");
    const sqliR = await sqliResp;
    const sqliReqSeen = !!sqliR;
    await page.getByText('Searching....').waitFor({ state: 'hidden', timeout: 8_000 }).catch(() => {});
    const sqliText = (await page.locator('.oxd-autocomplete-option').first().textContent().catch(() => null)) ?? '';
    report.check('5.1-SQLi Employee Name diisi payload SQLi via UI -> request aman (200), tidak ada DB error leak, tidak ada bypass', sqliR?.status() === 200 && sqliText === 'No Records Found', `requestTerlihat=${sqliReqSeen} status=${sqliR?.status()} text=${sqliText}`);

    const xssPayload = '<script>window.__xssFired=true</script>';
    let xssReqUrl = '';
    const onXssReq = (r: { url(): string }) => { if (decodeURIComponent(r.url()).includes(xssPayload)) xssReqUrl = r.url(); };
    page.on('request', onXssReq);
    await nameInput.fill('');
    await nameInput.fill(xssPayload);
    await page.waitForTimeout(1_500);
    page.off('request', onXssReq);
    const xssFired = await page.evaluate(() => (window as unknown as { __xssFired?: boolean }).__xssFired === true).catch(() => false);
    report.check('5.1-XSS-Reflected Employee Name diisi payload XSS -> terkirim mentah sbg query param (request nyata), TIDAK pernah dieksekusi (no script jalan)', xssReqUrl !== '' && !xssFired, `requestTerlihat=${xssReqUrl !== ''} xssFired=${xssFired}`);

    report.step('4.1 (SENGAJA FAILED): Employee Name diisi SATU emoji astral via UI sungguhan');
    // Match STRICTLY by the emoji's own percent-encoded bytes (%F0%9F%8E%89) -- a loose match on
    // just "pim/employees" risks capturing a LEFTOVER debounced response from the previous
    // SQLi/XSS step that resolves late, misattributing its (200) status to this step instead
    // (confirmed live: a first attempt using the loose predicate captured a stray 200 here even
    // though the console-error listener still recorded the real 500 from the emoji request itself).
    await page.waitForTimeout(1_000); // let any still-in-flight request from the previous step settle first
    const emojiResp = page.waitForResponse((r) => r.url().includes(encodeURIComponent('🎉')) && r.request().method() === 'GET', { timeout: 10_000 }).catch(() => null);
    await nameInput.fill('');
    await nameInput.fill('🎉');
    const emojiR = await emojiResp;
    await page.waitForTimeout(1_000);
    const stuckSearching = await page.getByText('Searching....').isVisible().catch(() => false);
    report.check('4.1 Employee Name diisi SATU emoji astral -> SEHARUSNYA 200 (konsisten dgn Arab/CJK yg aman di field yg sama)', emojiR?.status() === 200, `status=${emojiR?.status()} body=${(await emojiR?.text().catch(() => '')) ?? ''} macetDiSearching=${stuckSearching}`);
    await nameInput.fill('');
    await page.waitForTimeout(300);

    report.step('2.8: PUT action=REJECT TANPA field alasan/comment apa pun');
    const reject = await page.request.put(`${API}leave/employees/leave-requests/${id1}`, { data: { action: 'REJECT' } });
    const statusAfterReject = await statusOf(req1.ess.empNumber, req1.date, id1);
    report.check('2.8 PUT REJECT tanpa field alasan apa pun -> diterima (200), status akhir "Rejected" (konsisten dgn tidak adanya form alasan Reject di UI manapun)', reject.status() === 200 && statusAfterReject === 'Rejected', `status=${reject.status()} akhir=${statusAfterReject}`);
    report.finding('2.8 Reject tanpa alasan', 'Tidak ada field/dialog "alasan" utk Reject di UI manapun (beda dgn beberapa sistem lain yg mewajibkan reason) -- API pun tidak menegakkan field apapun utk REJECT, konsisten dgn desain UI, bukan bypass validasi.');

    report.step('4.4: race APPROVE vs REJECT paralel pada record Pending yg SAMA');
    const [approveRace, rejectRace] = await Promise.all([
      page.request.put(`${API}leave/employees/leave-requests/${id2}`, { data: { action: 'APPROVE' } }),
      page.request.put(`${API}leave/employees/leave-requests/${id2}`, { data: { action: 'REJECT' } }),
    ]);
    const raceStatuses = [approveRace.status(), rejectRace.status()];
    const exactlyOneWon = raceStatuses.filter((s) => s === 200).length === 1;
    const finalStatus = await statusOf(req2.ess.empNumber, req2.date, id2);
    report.check('4.4 APPROVE & REJECT paralel pd record Pending yg sama -> TEPAT SATU 200', exactlyOneWon, `statuses=${raceStatuses.join(',')} finalStatus=${finalStatus}`);
    report.check('4.4 Status akhir deterministik tunggal (Scheduled ATAU Rejected, bukan korup/dobel efek)', finalStatus === 'Scheduled' || finalStatus === 'Rejected', `finalStatus=${finalStatus}`);

    report.step('4.8: GET admin list TANPA filter statuses[] sama sekali');
    const noStatusFilter = await page.request.get(`${API}leave/employees/leave-requests?limit=10&fromDate=${req2.date}&toDate=${req2.date}&empNumber=${req2.ess.empNumber}&includeEmployees=onlyCurrent`);
    const noStatusBody = (await noStatusFilter.json().catch(() => ({ data: [] as Row[] }))) as { data?: Row[] };
    report.check('4.8 GET tanpa statuses[] sama sekali -> 200 TAPI data KOSONG (bukan 500, bukan "semua status")', noStatusFilter.status() === 200 && (noStatusBody.data ?? []).length === 0, `status=${noStatusFilter.status()} jumlah=${(noStatusBody.data ?? []).length}`);
    report.finding('4.8 statuses[] kosong = hasil kosong, bukan "semua status"', `UI Leave List selalu mengirim minimal 1 status (chip default "Pending Approval", sticky) sehingga kasus ini TIDAK PERNAH terjadi lewat UI biasa -- tapi lewat API langsung, request TANPA statuses[] sama sekali mengembalikan 200 dgn data=[] (meta.total=0), BUKAN "mengembalikan semua status" spt kesan yg diberi UI. Non-obvious: param ini berperilaku sbg filter WAJIB scr efektif meski tidak ditandai required oleh validasi 422.`);
  } finally {
    await close1?.();
    await close2?.();
  }
  report.print();
});
