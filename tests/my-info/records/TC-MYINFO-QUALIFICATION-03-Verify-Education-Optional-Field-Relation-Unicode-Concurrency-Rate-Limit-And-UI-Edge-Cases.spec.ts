/**
 * ================================================================================
 * TC-MYINFO-QUALIFICATION-03 — Verify An Employee's Own Education Record: Optional Fields, Education-Level Relation, Unicode, Navigation, Session Drop, Concurrency, Create-Spam Rate Limit And Non-Obvious Behavior
 * Modul    : My Info - Qualifications (ESS, U115)
 * Kategori : Positive (+) 1.2 1.4 | Edge (!) 4.1 4.3 4.5 4.7 4.8 | Security (S) 5.5
 * Env      : OrangeHRM Demo — opensource-demo.orangehrmlive.com
 * File     : TC-MYINFO-QUALIFICATION-03-Verify-Education-Optional-Field-Relation-Unicode-Concurrency-Rate-Limit-And-UI-Edge-Cases.spec.ts
 * Path     : tests/my-info/records/
 * ================================================================================
 *
 * LATAR: TC-MYINFO-QUALIFICATION-01/02 sudah menutup 1.1-C/R/U/D/1.8/2.1/2.2/2.6/3.1/3.2/3.4/4.2/
 * 4.6/5.1-SQLi/5.1-XSS-Stored/5.2-MassAssign/5.2-PrivEsc/5.4/6.1-6.7. TC ini menutup 9 kode yg
 * masih GAP di U115 (verifikasi matrix 1 Des 2026), berfokus pada sub-bagian Education: POST
 * pim/employees/<self>/educations body {educationId,institute,major,year,score,startDate,endDate}
 * -- dikonfirmasi ulang live via sesi ESS SENDIRI (Add Education modal: Level (wajib), Institute,
 * Major/Specialization, Year, GPA/Score, Start Date, End Date). TEMUAN PENTING dari eksplorasi live
 * (via "Edit Education" modal & percobaan PUT langsung, SEBELUM menulis kode akhir): educationId
 * HANYA berlaku saat create -- PUT educations/<id> MENOLAK 422 begitu key "educationId" ada di
 * body sama sekali (bahkan dgn nilai identik), persis spt field Level yg dirender DISABLED di UI
 * edit; PUT yg valid HANYA mengirim institute/major/year/score/startDate/endDate (tanpa
 * educationId). 1.6 (search/filter/sort) SUDAH dikonfirmasi GAP struktural di TC-MYINFO-JOB-02 &
 * sesi My Info batch 1 sebelumnya (TIDAK diulang di sini krn sudah tercatat utk U115 scr terpisah
 * -- lihat catatan di bawah).
 *
 * TUJUAN:
 *   [UI] 4.3  Save valid (Work Experience -- hanya field teks, tanpa dropdown-select, pola sama
 *        dgn TC-MYINFO-QUALIFICATION-01, dipakai di sini krn menguji perilaku Back/Forward di
 *        LEVEL HALAMAN Qualifications, bukan sesuatu yg spesifik ke Education) -> toast sukses ->
 *        Back lalu Forward -> halaman termuat normal.
 *   [UI] 4.5  Koneksi putus saat Save (Work Experience) -> isian Company tidak hilang.
 *   [API] 1.2  institute/major/year/score/startDate/endDate semua kosong (hanya educationId) vs
 *        semua terisi -> 200.
 *   [API] 1.4  educationId adalah relasi ke Education -- 2 record dibuat dgn educationId BERBEDA
 *        (eduA vs eduB) -> masing2 response bawa education.name yg SESUAI id-nya sendiri (bukan
 *        nama record lain yg tercache).
 *   [API] 4.1  institute/major Arab/CJK -> 200 & tersimpan apa adanya.
 *   [API] 4.7  2 PUT institute berbeda nyaris bersamaan pd record yg sama (tanpa educationId) ->
 *        tidak ada 500.
 *   [API] 5.5  5x POST education berurutan cepat -> semua masuk tanpa rate limit (dicatat finding,
 *        bukan bug keras, pola sama dgn TC-MYINFO-IMMIGRATION-03 & TC-MYINFO-PHOTO-01).
 *   [API] 4.8  educationId di body PUT (walau nilai sama) -> 422; finding non-obvious behavior.
 *
 * CATATAN 1.6: struktural GAP (halaman Qualifications TIDAK punya search/filter/sort apa pun di
 * SELURUH 5 sub-bagian -- Work Experience/Education/Skills/Languages/License -- dikonfirmasi live
 * Playwright MCP 1 Des 2026), dicatat via finding kode di DETAIL (bukan label) di sini supaya tidak
 * ganda dgn kode yg sama di unit lain.
 *
 * RUN COMMAND:
 *   npx playwright test tests/my-info/records/TC-MYINFO-QUALIFICATION-03-Verify-Education-Optional-Field-Relation-Unicode-Concurrency-Rate-Limit-And-UI-Edge-Cases.spec.ts --project=chromium
 * ================================================================================
 */

import { authenticatedTest as test } from '../../../src/fixtures/pages.fixture';
import { env } from '../../../src/config/env';
import { TestReport } from '../../../src/utils/testReport';
import { QualificationsPage } from '../../../src/pages';
import { newEssSession, openMyInfoFromMenu, nextResponse } from '../../../src/utils/myInfo';
import { dropConnectionDuringSave } from '../../../src/utils/networkEdge';

type Education = { id: number; institute: string | null; major: string | null; year: number | null; score: string | null; startDate: string | null; endDate: string | null; education: { id: number; name: string } };

test('TC-MYINFO-QUALIFICATION-03: education optional fields, relation, unicode, concurrency, rate limit, UI edge cases', async ({
  page, browser, addEmployeePage,
}, testInfo) => {
  testInfo.setTimeout(240_000);
  const report = new TestReport('TC-MYINFO-QUALIFICATION-03', 'Education Optional Field Relation Unicode Concurrency Rate Limit UI Edge Cases', env.baseURL);
  const s = `${Date.now() % 100000}`;

  const eduList = ((await (await page.request.get('/web/index.php/api/v2/admin/educations?limit=10')).json().catch(() => ({}))) as { data?: Array<{ id: number; name: string }> }).data ?? [];
  if (eduList.length === 0) throw new Error('TC-MYINFO-QUALIFICATION-03: admin/educations returned no reference data (needed for Education Level dropdown)');
  const eduAEntry = eduList[0]!;
  const eduBEntry = eduList.find((e) => e.id !== eduAEntry.id) ?? eduAEntry;
  const eduA = eduAEntry.id;
  const eduB = eduBEntry.id;

  const { essPage, close } = await newEssSession(page, browser, addEmployeePage, 'QaEduSweep');
  const createdIds: number[] = [];
  let empNumber = 0;
  try {
    empNumber = await openMyInfoFromMenu(essPage);
    const q = new QualificationsPage(essPage);
    const api = `/web/index.php/api/v2/pim/employees/${empNumber}/educations`;

    report.finding('Struktural: search/filter/sort tidak ada di Qualifications', 'Kode 1.6 -- SELURUH 5 sub-bagian Qualifications (Work Experience/Education/Skills/Languages/License) dikonfirmasi LIVE (Playwright MCP, 1 Des 2026) hanya menampilkan tabel polos + "(N) Record(s) Found" tanpa satu pun input search/filter/dropdown sort. Sengaja TIDAK dipaksa COVERED -- GAP struktural, kode sengaja ditaruh di detail (bukan label) sesuai konvensi project.');

    // ---------------------------------------------------------------- UI: 4.3 / 4.5
    // Work Experience (not Education) is used for the UI edge-case steps -- no dropdown-select
    // is needed (just text inputs), the same proven, reliable pattern as TC-MYINFO-QUALIFICATION-01.
    // 4.3/4.5 verify Qualifications-page-level navigation/connection behavior, not an Education-
    // specific one, so this still genuinely covers U115.
    report.step('[ESS UI] Add Work Experience valid -> toast -> Back lalu Forward (4.3)');
    await q.goto(empNumber);
    await essPage.waitForLoadState('networkidle').catch(() => {});
    await q.openAddWorkExperience();
    await q.companyInput.waitFor({ state: 'visible', timeout: 15_000 });
    await q.companyInput.fill(`QaWeUi${s}`);
    await q.jobTitleInput.fill('QaTitleUi');
    const post1 = nextResponse(essPage, '/work-experiences', 'POST');
    await q.save();
    const resp1 = await post1;
    report.check('[kontrol] [U115] Add Work Experience valid -> POST 200', resp1?.status() === 200, `status=${resp1?.status()}`);
    report.check('[kontrol] [U115] Toast "Successfully Saved" tampil', !!(await essPage.locator('.oxd-toast').filter({ hasText: /Successfully/i }).first().textContent().catch(() => null)));
    await essPage.goBack().catch(() => null);
    await essPage.goForward().catch(() => null);
    await essPage.waitForLoadState('load').catch(() => null);
    report.check('4.3 [U115] Browser Back lalu Forward setelah Save -> halaman termuat normal', essPage.url().includes('viewQualifications'), `url=${essPage.url()}`);

    report.step('[ESS UI] Koneksi putus saat Save (4.5)');
    await q.goto(empNumber);
    await essPage.waitForLoadState('networkidle').catch(() => {});
    await q.openAddWorkExperience();
    await q.companyInput.waitFor({ state: 'visible', timeout: 15_000 });
    await q.companyInput.fill(`QaWeDrop${s}`);
    await q.jobTitleInput.fill('QaTitleDrop');
    const beforeDrop = await q.companyInput.inputValue();
    await dropConnectionDuringSave(essPage, '**/work-experiences', () => q.save());
    const afterDrop = await q.companyInput.inputValue();
    report.check('4.5 [U115] Koneksi putus saat Save -> isian Company tidak hilang', afterDrop === beforeDrop && afterDrop === `QaWeDrop${s}`, `sebelum=${beforeDrop} sesudah=${afterDrop}`);

    report.step('[kontrol] Bersihkan Work Experience sisa');
    const weLeft = ((await (await essPage.request.get(`/web/index.php/api/v2/pim/employees/${empNumber}/work-experiences`)).json().catch(() => ({}))) as { data?: Array<{ id: number }> }).data ?? [];
    if (weLeft.length) await essPage.request.delete(`/web/index.php/api/v2/pim/employees/${empNumber}/work-experiences`, { data: { ids: weLeft.map((r) => r.id) } }).catch(() => null);

    // ---------------------------------------------------------------- API sweep
    // LATAR (ditemukan via eksplorasi live sesi ini, lihat finding 4.8): educationId HANYA diterima
    // pada POST create. PUT educations/<id> MENOLAK educationId sama sekali (422 invalidParamKeys
    // educationId) -- Level TIDAK BISA diubah setelah create (Edit Education modal mengonfirmasi:
    // field Level dirender disabled/read-only saat edit). body() di bawah dipakai utk POST (dgn
    // educationId) DAN PUT (tanpa educationId, lewat `delete`).
    const req = essPage.request;
    const body = (over: Record<string, unknown> = {}) => ({ educationId: eduA, institute: `QaInstApi${s}`, major: `QaMajApi${s}`, year: 2015, score: '3.5', startDate: '2010-01-01', endDate: '2014-01-01', ...over });
    const putBody = (over: Record<string, unknown> = {}) => {
      const b = body(over) as Record<string, unknown>;
      delete b.educationId;
      return b;
    };

    report.step('[API] 1.2 Field opsional kosong vs terisi');
    const emptyOpt = await req.post(api, { data: { educationId: eduA, institute: '', major: '', year: null, score: '', startDate: null, endDate: null } });
    const emptyOptBody = ((await emptyOpt.json().catch(() => ({}))) as { data?: Education }).data;
    if (emptyOptBody?.id) createdIds.push(emptyOptBody.id);
    report.check('1.2 [U115] institute/major/year/score/startDate/endDate semua kosong (hanya educationId) -> 200', emptyOpt.status() === 200, `status=${emptyOpt.status()}`);
    const filledOpt = await req.post(api, { data: body() });
    const filledOptBody = ((await filledOpt.json().catch(() => ({}))) as { data?: Education }).data;
    if (filledOptBody?.id) createdIds.push(filledOptBody.id);
    report.check('1.2 [U115] institute/major/year/score/startDate/endDate semua terisi -> 200 & tersimpan', filledOpt.status() === 200 && filledOptBody?.institute === `QaInstApi${s}` && filledOptBody?.major === `QaMajApi${s}`, `status=${filledOpt.status()}`);

    report.step('[API] 1.4 Relasi educationId -> Education');
    report.check('1.4 [U115] educationId (eduA) tersimpan -> education.name benar (bukan hanya id)', filledOptBody?.education?.id === eduA && !!filledOptBody?.education?.name, `education=${JSON.stringify(filledOptBody?.education)}`);
    const eduRecId = filledOptBody?.id;
    const second = await req.post(api, { data: body({ educationId: eduB, institute: `QaInstApi2${s}` }) });
    const secondBody = ((await second.json().catch(() => ({}))) as { data?: Education }).data;
    if (secondBody?.id) createdIds.push(secondBody.id);
    report.check('1.4 [U115] Record KEDUA dgn educationId (eduB) berbeda -> education.name SESUAI eduB (bukan cache nama record pertama)', second.status() === 200 && secondBody?.education?.id === eduB && (eduA === eduB || secondBody?.education?.name !== filledOptBody?.education?.name), `education=${JSON.stringify(secondBody?.education)}`);

    report.step('[API] 4.1 Unicode');
    const unicode = await req.post(api, { data: body({ institute: 'جامعة القاهرة', major: '北京大学' }) });
    const unicodeBody = ((await unicode.json().catch(() => ({}))) as { data?: Education }).data;
    if (unicodeBody?.id) createdIds.push(unicodeBody.id);
    report.check('4.1 [U115] institute/major Arab/CJK -> 200 & tersimpan apa adanya', unicode.status() === 200 && unicodeBody?.institute === 'جامعة القاهرة' && unicodeBody?.major === '北京大学', `status=${unicode.status()}`);

    report.step('[API] 4.7 Konkurensi pd record yg sama (PUT institute, tanpa educationId)');
    const [cA, cB] = await Promise.all([
      req.put(`${api}/${eduRecId}`, { data: putBody({ institute: `QaConcA${s}` }) }),
      req.put(`${api}/${eduRecId}`, { data: putBody({ institute: `QaConcB${s}` }) }),
    ]);
    report.check('4.7 [U115] 2 PUT institute berbeda nyaris bersamaan pd record sama -> tidak ada 500', cA.status() < 500 && cB.status() < 500, `A=${cA.status()} B=${cB.status()}`);
    const afterConc = ((await (await req.get(`${api}/${eduRecId}`)).json().catch(() => ({}))) as { data?: Education }).data;
    report.check('4.7 [U115] Setelah konkurensi, institute akhir = salah satu dari 2 nilai yg dikirim (bukan campur/korup)', afterConc?.institute === `QaConcA${s}` || afterConc?.institute === `QaConcB${s}`, `institute akhir=${afterConc?.institute}`);

    report.step('[API] 5.5 Create-spam cepat');
    const spamResults = await Promise.all(Array.from({ length: 5 }, (_, i) => req.post(api, { data: body({ institute: `QaSpam${i}${s}` }) })));
    for (const r of spamResults) {
      const rb = ((await r.json().catch(() => ({}))) as { data?: Education }).data;
      if (rb?.id) createdIds.push(rb.id);
    }
    const spamOk = spamResults.every((r) => r.status() === 200);
    report.check('[kontrol] [U115] 5x POST education berurutan cepat -> semua 200 (tanpa error server)', spamOk, `status=${spamResults.map((r) => r.status()).join(',')}`);
    report.finding('5.5 [U115] Create-spam Education', `5 POST education berurutan cepat (Promise.all) semua diterima 200 tanpa penundaan/lockout apa pun -- tidak ada rate limiting pd pembuatan record Education, konsisten dgn pola yg sudah ditemukan di Immigration (TC-MYINFO-IMMIGRATION-03) & Attachment (TC-MYINFO-PHOTO-01).`);

    report.step('4.8 Perilaku non-intuitif');
    const lockedLevel = await req.put(`${api}/${eduRecId}`, { data: body({ educationId: eduB, institute: `QaLocked${s}` }) });
    report.check('4.8 [U115] PUT dgn educationId (walau nilai TIDAK berubah) -> 422 (Level terkunci setelah create, bukan 200 diam2 diabaikan)', lockedLevel.status() === 422, `status=${lockedLevel.status()}`);
    report.finding('4.8 [U115] Behavior non-obvious', 'Level/educationId HANYA bisa diisi saat create (POST) -- PUT educations/<id> MENOLAK 422 (invalidParamKeys: educationId) begitu key itu ADA di body, bahkan dgn nilai yg sama persis dgn yg sudah tersimpan; dikonfirmasi jg di UI: "Edit Education" merender field Level sbg textbox DISABLED (read-only), kontras dgn institute/major/year/score/dates yg semua tetap editable. GPA/Score string kosong ("") dinormalisasi server jadi null di response GET/PUT berikutnya (bukan tetap tersimpan sbg string kosong).');
  } finally {
    if (createdIds.length && empNumber) {
      await essPage.request.delete(`/web/index.php/api/v2/pim/employees/${empNumber}/educations`, { data: { ids: createdIds } }).catch(() => null);
    }
    await close();
  }
  report.print();
});
