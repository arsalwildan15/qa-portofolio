/**
 * ================================================================================
 * TC-LEAVE-APPLY-12 — Verify Apply Leave: Read-Back, Duration Variation, State Transition, Entitlement Relation, Feedback, Boundaries, Edge Cases, CSRF, Rate Limit And Mass Assignment
 * Modul    : Leave > Apply (U043, ESS)
 * Kategori : Positive (+) 1.1-R 1.2 1.3 1.4 1.8 | Negative (-) 2.2 2.5 | Boundary (B) 3.1 |
 *            Edge (!) 4.1 4.2 4.3 4.4 4.5 | Security (S) 5.2-MassAssign 5.4 5.5 | API (A) 6.7 |
 *            Usability 8.4
 * Env      : OrangeHRM Demo — opensource-demo.orangehrmlive.com
 * File     : TC-LEAVE-APPLY-12-Verify-Read-Back-Duration-Variation-State-Transition-Feedback-Boundaries-Edge-Cases-And-Mass-Assignment.spec.ts
 * Path     : tests/leave/apply/
 * ================================================================================
 *
 * LATAR (probe LIVE 2 Des 2026): cancel sendiri = PUT leave/leave-requests/<id> {action:'CANCEL'}
 * (dikonfirmasi LANGSUNG dari UI "Cancel Leave" di My Leave List via network trace) --
 * men-cancel request yg SUDAH Cancelled -> 400 "Performed action not allowed" (bukan 404/500),
 * & menu UI "Cancel Leave" itu sendiri lenyap total dari record terminal (hanya "Add Comment"/
 * "View Leave Details"/"View PIM Info" yg tersisa). POST identik 2x (retry) -> 400
 * "Overlapping Leave Request Found" (idempotent scr efektif via business rule, bukan bug).
 * Satu ESS + entitlement besar dipakai utk SEMUA skenario di bawah (tanggal2 beda-beda via
 * isoWeekday, bukan ganti-ganti employee) -- Apply selalu self-service atas 1 identitas.
 *
 * TUJUAN:
 *   1.1-R  GET leave/leave-requests (self) setelah Apply -> record baru terbaca kembali.
 *   1.2    Duration "Half Day - Afternoon" (variasi blm pernah diuji) + Comments terisi -> 200,
 *          saldo terpotong 0.5 hari.
 *   1.3    Request baru bertransisi ke status LEGAL "Pending Approval" (bukan status lain).
 *   1.4    Apply memotong saldo Entitlement SEGERA (relasi Apply<->Entitlement).
 *   1.8    Apply Full Day valid -> toast "Success".
 *   2.2    fromDate format rusak via API ("not-a-date") -> 4xx (bukan 5xx).
 *   2.5    Cancel request yg SUDAH Cancelled (transisi dari status terminal) -> 400 "Performed
 *          action not allowed", BUKAN 200/404/500; menu UI "Cancel Leave" sendiri hilang.
 *   3.1    Comments 1000 karakter via API -> bukan 5xx.
 *   4.1    Comments Arab/CJK/emoji -> 200, bukan error.
 *   4.2    Klik ganda "Apply" -> TIDAK PERNAH tersimpan 2x (saldo berkurang maksimum 1).
 *   4.3    Isi form, navigasi balik tanpa klik Apply -> request tidak tercipta.
 *   4.4    2 PUT cancel PARALEL pada request Pending yg SAMA -> tepat satu 200, lainnya 400
 *          (aksi mutually-exclusive, tidak ada 2 yg berhasil / korup).
 *   4.5    Sesi berakhir sblm klik Apply -> dialihkan ke login, request tidak tercipta.
 *   5.2-MassAssign  Field "id"/"status" di body POST -> 422 (ditolak).
 *   5.4    Request POST dari situs lain memakai sesi ESS yg sedang login -> cookie sesi tidak
 *          ikut terkirim, request TIDAK tercipta.
 *   5.5    6 POST Apply paralel (tanggal beda2) -> dicatat ada/tidaknya rate limit (finding).
 *   6.7    POST identik dikirim 2x (retry) -> ke-2 ditolak 400 "Overlapping Leave Request
 *          Found" (TIDAK membuat duplikat).
 *   8.4    Struktur pesan error (status+message) konsisten dgn pola error modul Leave lain.
 *
 * RUN COMMAND:
 *   npx playwright test tests/leave/apply/TC-LEAVE-APPLY-12-Verify-Read-Back-Duration-Variation-State-Transition-Feedback-Boundaries-Edge-Cases-And-Mass-Assignment.spec.ts --project=chromium
 * ================================================================================
 */

import { authenticatedTest as test } from '../../../src/fixtures/pages.fixture';
import { env } from '../../../src/config/env';
import { TestReport } from '../../../src/utils/testReport';
import { ApplyLeavePage } from '../../../src/pages';
import { createEssLeaveRequest, isoWeekday } from '../../../src/utils/createEssLeaveRequest';

const API = '/web/index.php/api/v2/';
const TYPE_ID = 1; // US - Vacation, same type createEssLeaveRequest grants entitlement for.
const ATTACKER = 'https://attacker.test';

test('TC-LEAVE-APPLY-12: read-back, duration variation, state transition, feedback, boundaries, edge cases, CSRF, rate limit, mass assignment', async ({
  page, browser, addEmployeePage,
}, testInfo) => {
  testInfo.setTimeout(300_000);
  const report = new TestReport('TC-LEAVE-APPLY-12', 'Read-Back Duration Variation State Transition Feedback Boundaries Edge Cases CSRF Rate Limit Mass Assignment', env.baseURL);

  report.step('Setup: ESS + entitlement besar (tanpa request awal, banyak skenario pakai tanggal beda-beda)');
  const { essPage, close } = await createEssLeaveRequest(page, browser, addEmployeePage, 'QaApplySweep', { apply: false, entitlementDays: 80, daysFromNow: 30 });
  const balance = async () => (await (await essPage.request.get(`${API}leave/leave-balance/leave-type/${TYPE_ID}`)).json().catch(() => null))?.data?.balance?.balance;
  const listOwn = async () => (await (await essPage.request.get(`${API}leave/leave-requests?limit=50&offset=0`)).json().catch(() => null))?.data ?? [];
  const applyApi = (fromDate: string, toDate: string, comment: unknown, duration: Record<string, unknown> = { type: 'full_day' }, over: Record<string, unknown> = {}) =>
    essPage.request.post(`${API}leave/leave-requests`, { data: { leaveTypeId: TYPE_ID, fromDate, toDate, comment, duration, ...over } });

  try {
    report.step('1.2: Duration "Half Day - Afternoon" via UI + Comments terisi');
    const dateHalf = isoWeekday(1);
    const applyLeavePage = new ApplyLeavePage(essPage);
    await applyLeavePage.goto();
    await applyLeavePage.selectLeaveType('US - Vacation');
    const [y1, m1, d1] = dateHalf.split('-');
    await applyLeavePage.fillDateRange(`${y1}-${d1}-${m1}`, `${y1}-${d1}-${m1}`);
    await essPage.keyboard.press('Escape');
    const durationSelect = essPage.locator('.oxd-select-text').nth(1);
    await durationSelect.waitFor({ state: 'visible', timeout: 10_000 });
    await durationSelect.click();
    await essPage.getByRole('option', { name: 'Half Day - Afternoon' }).click();
    await applyLeavePage.fillComments('QaApplyHalfAfternoon');
    const beforeHalf = await balance();
    const { response: halfResp } = await applyLeavePage.submit();
    const afterHalf = await balance();
    report.check('1.2 Duration "Half Day - Afternoon" + Comments terisi -> 200, saldo -0.5', halfResp?.status() === 200 && Math.abs(afterHalf - (beforeHalf - 0.5)) < 0.01, `status=${halfResp?.status()} before=${beforeHalf} after=${afterHalf}`);

    report.step('1.8 / 1.3 / 1.4 / 1.1-R: Apply Full Day valid lewat UI -> toast, status Pending Approval, saldo terpotong, terbaca kembali');
    const dateFull = isoWeekday(2);
    await applyLeavePage.goto();
    await applyLeavePage.selectLeaveType('US - Vacation');
    const [y2, m2, d2] = dateFull.split('-');
    await applyLeavePage.fillDateRange(`${y2}-${d2}-${m2}`, `${y2}-${d2}-${m2}`);
    const beforeFull = await balance();
    // ApplyLeavePage.submit() itself briefly checks for a (here, absent) overlap/balance
    // dialog before returning -- capture the toast's text THE MOMENT it appears, concurrently
    // with submit()'s own internal wait, not after (confirmed live elsewhere in this suite:
    // AssignLeavePage.submit()'s longer internal wait can outlast the toast's ~3-5s lifetime).
    let toastFull = '';
    const toastWatch = essPage.locator('.oxd-toast').first().waitFor({ state: 'visible', timeout: 10_000 })
      .then(() => essPage.locator('.oxd-toast').first().innerText())
      .then((t) => { toastFull = t; })
      .catch(() => {});
    const { response: fullResp } = await applyLeavePage.submit();
    await toastWatch;
    const fullId = (await fullResp?.json().catch(() => null))?.data?.id;
    const afterFull = await balance();
    report.check('1.8 Apply Full Day valid -> toast "Success"', /Success/.test(toastFull), `toast=${toastFull.replace(/\s+/g, ' ')}`);
    report.check('1.4 Apply memotong saldo Entitlement SEGERA (relasi Apply<->Entitlement)', fullResp?.status() === 200 && afterFull === beforeFull - 1, `before=${beforeFull} after=${afterFull}`);
    const ownRows = await listOwn();
    const createdRow = ownRows.find((r: { id: number }) => r.id === fullId);
    report.check('1.1-R Record baru terbaca kembali via GET leave/leave-requests (self)', !!createdRow, `fullId=${fullId} totalRows=${ownRows.length}`);
    report.check('1.3 Request baru bertransisi ke status LEGAL "Pending Approval" (bukan status lain)', createdRow?.leaveBreakdown?.[0]?.name === 'Pending Approval', `status=${createdRow?.leaveBreakdown?.[0]?.name}`);

    report.step('2.2: fromDate format rusak via API');
    const badFmt = await applyApi('not-a-date', 'not-a-date', null);
    report.check('2.2 fromDate format rusak ("not-a-date") -> 4xx (bukan 5xx)', badFmt.status() >= 400 && badFmt.status() < 500, `status=${badFmt.status()}`);

    report.step('2.5 / 4.4: cancel request Pending, lalu cancel LAGI -> status terminal ditolak; 2 cancel paralel -> mutually-exclusive');
    const dateCancel = isoWeekday(5);
    const cancelResp = await applyApi(dateCancel, dateCancel, 'QaApplyCancel');
    const cancelId = (await cancelResp.json().catch(() => null))?.data?.id;
    const firstCancel = await essPage.request.put(`${API}leave/leave-requests/${cancelId}`, { data: { action: 'CANCEL' } });
    const secondCancel = await essPage.request.put(`${API}leave/leave-requests/${cancelId}`, { data: { action: 'CANCEL' } });
    report.check('2.5 Cancel request yg SUDAH Cancelled -> 400 "Performed action not allowed" (bukan 200/404/500)', firstCancel.status() === 200 && secondCancel.status() === 400, `first=${firstCancel.status()} second=${secondCancel.status()}`);

    const dateRace = isoWeekday(6);
    const raceResp = await applyApi(dateRace, dateRace, 'QaApplyRace');
    const raceId = (await raceResp.json().catch(() => null))?.data?.id;
    const [raceA, raceB] = await Promise.all([
      essPage.request.put(`${API}leave/leave-requests/${raceId}`, { data: { action: 'CANCEL' } }),
      essPage.request.put(`${API}leave/leave-requests/${raceId}`, { data: { action: 'CANCEL' } }),
    ]);
    const raceStatuses = [raceA.status(), raceB.status()].sort();
    report.check('4.4 2 PUT cancel PARALEL pd request Pending yg SAMA -> TEPAT SATU 200, lainnya 400 (mutually-exclusive, tidak korup)', raceStatuses[0] === 200 && raceStatuses[1] === 400, `statuses=${raceStatuses.join(',')}`);

    report.step('3.1: Comments 1000 karakter via API');
    const dateLong = isoWeekday(7);
    const longResp = await applyApi(dateLong, dateLong, 'X'.repeat(1000));
    report.check('3.1 Comments 1000 karakter -> bukan 5xx', longResp.status() < 500, `status=${longResp.status()}`);

    report.step('4.1: Comments Arab/CJK/emoji');
    const dateUni = isoWeekday(8);
    const uniResp = await applyApi(dateUni, dateUni, `مرحبا 你好 🚀 QaApply`);
    report.check('4.1 Comments Arab/CJK/emoji -> 200, tersimpan tanpa error', uniResp.status() === 200, `status=${uniResp.status()}`);

    report.step('4.2: klik ganda Apply');
    const dateDbl = isoWeekday(9);
    await applyLeavePage.goto();
    await applyLeavePage.selectLeaveType('US - Vacation');
    const [y3, m3, d3] = dateDbl.split('-');
    await applyLeavePage.fillDateRange(`${y3}-${d3}-${m3}`, `${y3}-${d3}-${m3}`);
    const beforeDbl = await balance();
    let postCount = 0;
    const onDbl = (r: { url(): string; method(): string }) => { if (r.url().includes('/api/v2/leave/leave-requests') && r.method() === 'POST') postCount += 1; };
    essPage.on('request', onDbl);
    await essPage.getByRole('button', { name: 'Apply' }).dblclick();
    await essPage.waitForTimeout(3000);
    essPage.off('request', onDbl);
    const afterDbl = await balance();
    // Confirmed live (TC-LEAVE-ASSIGN-07, same Save/Apply pattern): a native dblclick() fires a
    // NON-DETERMINISTIC number of client-side POSTs across separate runs (the button can
    // disable itself before or after the 2nd synthetic click). The taxonomy concern (4.2) is
    // PERSISTED duplication, not the attempt count: assert on the balance, never -2.
    report.check('4.2 Klik ganda Apply -> TIDAK PERNAH tersimpan 2x (saldo berkurang maksimum 1, bukan -2)', afterDbl >= beforeDbl - 1, `postCount=${postCount} before=${beforeDbl} after=${afterDbl}`);

    report.step('4.3: isi form, navigasi balik tanpa klik Apply');
    const dateNoSave = isoWeekday(12);
    await applyLeavePage.goto();
    await applyLeavePage.selectLeaveType('US - Vacation');
    const [y4, m4, d4] = dateNoSave.split('-');
    await applyLeavePage.fillDateRange(`${y4}-${d4}-${m4}`, `${y4}-${d4}-${m4}`);
    await applyLeavePage.fillComments('QaApplyNoSave');
    const beforeNoSave = await balance();
    await essPage.goto('/web/index.php/leave/applyLeave');
    await essPage.waitForLoadState('networkidle');
    const afterNoSave = await balance();
    report.check('4.3 Navigasi balik tanpa klik Apply -> request tidak tercipta (saldo tidak berubah)', afterNoSave === beforeNoSave, `before=${beforeNoSave} after=${afterNoSave}`);

    report.step('4.5: sesi berakhir sebelum klik Apply');
    const dateSess = isoWeekday(13);
    await applyLeavePage.goto();
    await applyLeavePage.selectLeaveType('US - Vacation');
    const [y5, m5, d5] = dateSess.split('-');
    await applyLeavePage.fillDateRange(`${y5}-${d5}-${m5}`, `${y5}-${d5}-${m5}`);
    const beforeSess = await balance();
    const cookies = await essPage.context().cookies();
    await essPage.context().clearCookies();
    await essPage.getByRole('button', { name: 'Apply' }).click();
    const toLogin = await essPage.waitForURL(/auth\/login/, { timeout: 20_000 }).then(() => true, () => false);
    await essPage.context().addCookies(cookies);
    const afterSess = await balance();
    report.check('4.5 Sesi berakhir lalu klik Apply -> dialihkan ke login, request tidak tercipta', toLogin && afterSess === beforeSess, `login=${toLogin} before=${beforeSess} after=${afterSess}`);

    report.step('5.2-MassAssign: field "id"/"status" di body');
    const dateMa = isoWeekday(14);
    const maResp = await applyApi(dateMa, dateMa, null, { type: 'full_day' }, { id: 999999, status: 'Approved' });
    const maBody = (await maResp.json().catch(() => ({}))) as { error?: { status?: string; message?: string; data?: { invalidParamKeys?: string[] } } };
    const maKeys = maBody.error?.data?.invalidParamKeys ?? [];
    report.check('5.2-MassAssign Field "id"/"status" di body -> 422 (ditolak)', maResp.status() === 422 && maKeys.includes('id') && maKeys.includes('status'), `status=${maResp.status()} keys=${maKeys.join(',')}`);
    report.check('8.4 Struktur pesan error (status+message) konsisten dgn pola error modul Leave lain', typeof maBody.error?.status === 'string' && typeof maBody.error?.message === 'string', JSON.stringify(maBody.error));

    report.step('5.4: situs lain memakai sesi ESS yg sedang login');
    const origin = new URL(env.baseURL).origin;
    const dateCsrf = isoWeekday(15);
    const sent: string[] = [];
    const withCookie: string[] = [];
    essPage.context().on('request', async (r) => {
      if (!r.url().startsWith(`${origin}${API}leave/leave-requests`)) return;
      const h = await r.allHeaders().catch(() => ({} as Record<string, string>));
      if ((h['referer'] ?? '').startsWith(ATTACKER) || (h['origin'] ?? '') === ATTACKER) {
        sent.push(`${r.method()} ${r.url().replace(origin, '')}`);
        if (/orangehrm=/.test(h['cookie'] ?? '')) withCookie.push(`${r.method()} ${r.url().replace(origin, '')}`);
      }
    });
    const csrfBody = JSON.stringify({ leaveTypeId: TYPE_ID, fromDate: dateCsrf, toDate: dateCsrf, comment: 'QaApplyCsrf', duration: { type: 'full_day' } });
    const js = `
      fetch(${JSON.stringify(`${origin}${API}leave/leave-requests`)}, { method: 'POST', mode: 'no-cors', credentials: 'include', headers: { 'Content-Type': 'text/plain' }, body: ${JSON.stringify(csrfBody)} }).then(() => results.push('no-cors'), (e) => results.push('no-cors gagal ' + e));
      fetch(${JSON.stringify(`${origin}${API}leave/leave-requests`)}, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: ${JSON.stringify(csrfBody)} }).then((r) => results.push('cors ' + r.status), (e) => results.push('cors diblok ' + e.name));`;
    await essPage.context().route(`${ATTACKER}/**`, (route) => route.fulfill({ contentType: 'text/html', body: `<!doctype html><html><body><script>window.results = [];\n${js}\n</script></body></html>` }));
    const attacker = await essPage.context().newPage();
    await attacker.goto(`${ATTACKER}/cuti-gratis`);
    await attacker.waitForFunction(() => (window as unknown as { results: string[] }).results?.length >= 2, null, { timeout: 15_000 }).catch(() => {});
    const results = await attacker.evaluate(() => (window as unknown as { results: string[] }).results).catch(() => [] as string[]);
    await attacker.close();
    const rowsAfterCsrf = await listOwn();
    const csrfCreated = rowsAfterCsrf.some((r: { leaveBreakdown?: Array<{ date: string }> }) => r.leaveBreakdown?.some((b) => b.date === dateCsrf));
    report.check('5.4 Request POST dari situs lain terkirim TANPA cookie sesi, request TIDAK tercipta', withCookie.length === 0 && !csrfCreated, `terkirim=${sent.join(', ') || '(tidak terlihat)'}; dgn cookie=${withCookie.join(', ') || 'tidak ada'}; fetch=${results.join(' | ')}; tercipta=${csrfCreated}`);

    report.step('5.5: 6 POST Apply paralel (tanggal beda-beda)');
    const burstDates = [16, 19, 20, 21, 22, 28].map((n) => isoWeekday(n));
    const burst = await Promise.all(burstDates.map((d) => applyApi(d, d, 'QaApplyBurst')));
    report.check('5.5 6 POST Apply paralel -> semua 200 atau bukan 5xx', burst.every((r) => r.status() < 500), burst.map((r) => r.status()).join(','));
    report.finding('5.5 Rate limit Apply Leave', `${burst.filter((r) => r.status() === 200).length}/6 tersimpan, 429=${burst.filter((r) => r.status() === 429).length} (tanpa rate limit, pola sama dgn modul lain).`);

    report.step('6.7: POST identik dikirim 2x (simulasi retry)');
    const dateRetry = isoWeekday(29);
    const retryFirst = await applyApi(dateRetry, dateRetry, 'QaApplyRetry');
    const retrySecond = await applyApi(dateRetry, dateRetry, 'QaApplyRetry');
    report.check('6.7 POST identik ke-2 (retry) -> 400 "Overlapping Leave Request Found" (TIDAK membuat duplikat)', retryFirst.status() === 200 && retrySecond.status() === 400, `first=${retryFirst.status()} second=${retrySecond.status()}`);
  } finally {
    await close();
  }
  report.print();
});
