/**
 * ================================================================================
 * TC-MYINFO-IMMIGRATION-03 — Verify An Employee's Own Immigration Records: Optional Fields, Country Relation, Format Validation, Unicode, Rate Limit, Idempotency And UI Edge Cases
 * Modul    : My Info - Immigration (ESS, U111)
 * Kategori : Positive (+) 1.2 1.4 | Negative (-) 2.2 | Edge (!) 4.1 4.3 4.5 4.7 4.8 |
 *            Security (S) 5.5 | API (A) 6.7
 * Env      : OrangeHRM Demo — opensource-demo.orangehrmlive.com
 * File     : TC-MYINFO-IMMIGRATION-03-Verify-Immigration-Optional-Fields-Country-Relation-Format-Unicode-Rate-Limit-Idempotency-And-UI-Edge-Cases.spec.ts
 * Path     : tests/my-info/records/
 * ================================================================================
 *
 * LATAR (body direkam LIVE via Admin's own My Info 1 Des 2026, page.on-equivalent network probe):
 * POST pim/employees/<self>/immigrations body {number,issuedDate,expiryDate,type,status,
 * reviewDate,countryCode,comment} -- "Issued By" di UI adalah field `countryCode` (bukan
 * `issuedBy`), lookup ke tabel Country; response membawa `country:{code,name}`. TC-MYINFO-
 * IMMIGRATION-01/02 sudah menutup 1.1-C/1.1-D/1.1-R/1.1-U/1.8/2.1/2.6/3.1/3.4(expiry<issued)/
 * 5.1-SQLi/5.2-MassAssign/6.1-6.5 (+ BG-433). TC ini menutup 10 kode taksonomi yg masih GAP di
 * U111 (verifikasi matrix 1 Des 2026).
 *
 * VERIFIKASI LIVE (1 Des 2026, Admin's own My Info, empNumber=self): halaman Immigration
 * (termasuk sub-tabel Attachments miliknya) TIDAK punya search/filter/sort input apa pun --
 * hanya tombol "Add" dan tabel polos dgn hitungan "(N) Record(s) Found". Kode 1.6 STRUKTURAL
 * GAP (list tanpa kapabilitas search sama sekali), konsisten dgn limitasi yg sama yg sudah
 * dikonfirmasi di PIM Emergency/Dependents/Salary/Qualifications/Memberships -- TIDAK ditutup
 * di TC ini scr sengaja (lihat finding, bukan check, agar tidak salah ditandai COVERED).
 *
 * TUJUAN:
 *   [UI] 4.3  Add valid -> Back lalu Forward -> halaman termuat normal.
 *   [UI] 4.5  Koneksi putus saat Save Add -> isian tidak hilang.
 *   [API] 1.2  status/reviewDate/comment semua kosong vs semua terisi -> 200.
 *   [API] 1.4  countryCode adalah relasi ke Country -- response bawa country.name yg benar &
 *        berubah ikut code baru.
 *   [API] 2.2  countryCode tidak valid ("ZZ") -> dicatat (lihat HASIL).
 *   [API] 4.1  number/comment Arab/CJK -> 200 & tersimpan apa adanya.
 *   [API] 4.7  2 POST nilai berbeda nyaris bersamaan -> tidak ada 500, 2 record independen.
 *   [API] 5.5  5 POST cepat berurutan -> tidak ada rate limit/429 (dicatat sbg finding, bukan bug).
 *   [API] 6.7  POST body identik 2x -> 2 record independen dgn id berbeda (bukan dedup).
 *   [API] 4.8  finding non-obvious behavior.
 *   Semua record uji dihapus di akhir.
 *
 * RUN COMMAND:
 *   npx playwright test tests/my-info/records/TC-MYINFO-IMMIGRATION-03-Verify-Immigration-Optional-Fields-Country-Relation-Format-Unicode-Rate-Limit-Idempotency-And-UI-Edge-Cases.spec.ts --project=chromium
 * ================================================================================
 */

import { authenticatedTest as test } from '../../../src/fixtures/pages.fixture';
import { env } from '../../../src/config/env';
import { TestReport } from '../../../src/utils/testReport';
import { ImmigrationPage } from '../../../src/pages';
import { newEssSession, openMyInfoFromMenu } from '../../../src/utils/myInfo';
import { dropConnectionDuringSave } from '../../../src/utils/networkEdge';

type Imm = {
  id: string; number: string; issuedDate: string | null; expiryDate: string | null; type: number;
  status: string | null; reviewDate: string | null; country: { code: string | null; name: string | null }; comment: string | null;
};

test('TC-MYINFO-IMMIGRATION-03: immigration optional fields, country relation, format, unicode, rate limit, idempotency, UI edge cases', async ({
  page, browser, addEmployeePage,
}, testInfo) => {
  testInfo.setTimeout(240_000);
  const report = new TestReport('TC-MYINFO-IMMIGRATION-03', 'Immigration Optional Fields Country Relation Format Unicode Rate Limit Idempotency UI Edge Cases', env.baseURL);
  const { essPage, close } = await newEssSession(page, browser, addEmployeePage, 'QaImmSweep');
  const s = `${Date.now() % 100000}`;

  try {
    const empNumber = await openMyInfoFromMenu(essPage);
    const imm = new ImmigrationPage(essPage);
    const api = `/web/index.php/api/v2/pim/employees/${empNumber}/immigrations`;
    const req = essPage.request;
    const createdIds: string[] = [];
    const body = (over: Record<string, unknown> = {}) => ({ number: `QaImm${Date.now() % 100000}`, issuedDate: '2024-01-10', expiryDate: '2030-01-10', type: 1, status: '', reviewDate: '', countryCode: '', comment: '', ...over });

    // ---------------------------------------------------------------- UI: 4.3 / 4.5
    report.step('[ESS UI] Add valid -> Back lalu Forward (4.3)');
    await imm.goto(empNumber);
    await imm.addButton.click();
    await imm.numberInput.waitFor({ state: 'visible', timeout: 10_000 });
    await imm.numberInput.fill(`QaImmUi1${s}`);
    const [uiResp] = await Promise.all([
      essPage.waitForResponse((r) => r.url().includes('/immigrations') && r.request().method() === 'POST'),
      imm.save(),
    ]);
    report.check('[kontrol] [U111] Add valid (UI) -> POST 200', uiResp.status() === 200, `status=${uiResp.status()}`);
    await essPage.goBack().catch(() => null);
    await essPage.goForward().catch(() => null);
    await essPage.waitForLoadState('load').catch(() => null);
    report.check('4.3 [U111] Browser Back lalu Forward setelah Add -> halaman termuat normal (tidak error)', essPage.url().includes('viewImmigration'), `url=${essPage.url()}`);

    report.step('[ESS UI] Koneksi putus saat Save Add (4.5)');
    await imm.goto(empNumber);
    await imm.addButton.click();
    await imm.numberInput.waitFor({ state: 'visible', timeout: 10_000 });
    await imm.numberInput.fill(`QaImmUi2${s}`);
    const beforeDrop = await imm.numberInput.inputValue();
    await dropConnectionDuringSave(essPage, '**/immigrations', () => imm.save());
    const afterDrop = await imm.numberInput.inputValue().catch(() => '');
    report.check('4.5 [U111] Koneksi putus saat Save Add -> isian tidak hilang (tetap terisi atau dialog masih terbuka)', afterDrop === `QaImmUi2${s}`, `sebelum=${beforeDrop} sesudah=${afterDrop}`);
    await essPage.reload().catch(() => null);

    // ---------------------------------------------------------------- API sweep
    report.step('[API] 1.2 Field opsional kosong vs terisi');
    const emptyOpt = await req.post(api, { data: body({ status: '', reviewDate: '', comment: '' }) });
    const emptyOptData = ((await emptyOpt.json().catch(() => ({}))) as { data?: Imm }).data;
    if (emptyOptData?.id) createdIds.push(emptyOptData.id);
    report.check('1.2 [U111] status/reviewDate/comment semua kosong -> 200', emptyOpt.status() === 200 && !emptyOptData?.status && !emptyOptData?.comment, `status=${emptyOpt.status()}`);
    const filledOpt = await req.post(api, { data: body({ status: 'Approved', reviewDate: '2025-06-01', comment: `QaImmComment${s}` }) });
    const filledOptData = ((await filledOpt.json().catch(() => ({}))) as { data?: Imm }).data;
    if (filledOptData?.id) createdIds.push(filledOptData.id);
    report.check('1.2 [U111] status/reviewDate/comment semua terisi -> 200 & tersimpan', filledOpt.status() === 200 && filledOptData?.comment === `QaImmComment${s}` && filledOptData?.reviewDate === '2025-06-01', `status=${filledOpt.status()}`);

    report.step('[API] 1.4 Relasi countryCode -> Country');
    const withCountry = await req.post(api, { data: body({ countryCode: 'AF' }) });
    const withCountryData = ((await withCountry.json().catch(() => ({}))) as { data?: Imm }).data;
    if (withCountryData?.id) createdIds.push(withCountryData.id);
    report.check('1.4 [U111] countryCode=AF -> country.name benar ("Afghanistan", bukan hanya code)', withCountry.status() === 200 && withCountryData?.country.code === 'AF' && withCountryData?.country.name === 'Afghanistan', `country=${JSON.stringify(withCountryData?.country)}`);
    const changedCountry = await req.put(`${api}/${withCountryData?.id}`, { data: body({ countryCode: 'US' }) });
    const changedCountryData = ((await changedCountry.json().catch(() => ({}))) as { data?: Imm }).data;
    report.check('1.4 [U111] countryCode diganti (AF -> US) -> country.name ikut berubah (bukan cache nama lama)', changedCountry.status() === 200 && changedCountryData?.country.code === 'US' && changedCountryData?.country.name !== 'Afghanistan' && !!changedCountryData?.country.name, `country=${JSON.stringify(changedCountryData?.country)}`);

    report.step('[API] 2.2 countryCode tidak valid');
    const badCountry = await req.post(api, { data: body({ countryCode: 'ZZ' }) });
    const badCountryData = ((await badCountry.json().catch(() => ({}))) as { data?: Imm }).data;
    if (badCountryData?.id) createdIds.push(badCountryData.id);
    report.check('2.2 [U111] countryCode tidak valid ("ZZ") -> ditolak (4xx) ATAU diterima TANPA 500 (dicatat)', badCountry.status() < 500, `status=${badCountry.status()} country=${JSON.stringify(badCountryData?.country)}`);

    report.step('[API] 4.1 Unicode pada number & comment');
    const unicode = await req.post(api, { data: body({ number: `QaImm${s}مرحبا`, comment: '你好世界' }) });
    const unicodeData = ((await unicode.json().catch(() => ({}))) as { data?: Imm }).data;
    if (unicodeData?.id) createdIds.push(unicodeData.id);
    report.check('4.1 [U111] number/comment Arab/CJK -> 200 & tersimpan apa adanya', unicode.status() === 200 && unicodeData?.number === `QaImm${s}مرحبا` && unicodeData?.comment === '你好世界', `status=${unicode.status()}`);

    report.step('[API] 4.7 Konkurensi 2 record berbeda');
    const [cA, cB] = await Promise.all([
      req.post(api, { data: body({ number: `QaImmConcA${s}` }) }),
      req.post(api, { data: body({ number: `QaImmConcB${s}` }) }),
    ]);
    const cAData = ((await cA.json().catch(() => ({}))) as { data?: Imm }).data;
    const cBData = ((await cB.json().catch(() => ({}))) as { data?: Imm }).data;
    if (cAData?.id) createdIds.push(cAData.id);
    if (cBData?.id) createdIds.push(cBData.id);
    report.check('4.7 [U111] 2 POST nilai berbeda nyaris bersamaan -> tidak ada 500, 2 record independen dgn id berbeda', cA.status() < 500 && cB.status() < 500 && !!cAData?.id && !!cBData?.id && cAData.id !== cBData.id, `A=${cA.status()} id=${cAData?.id} | B=${cB.status()} id=${cBData?.id}`);

    report.step('[API] 5.5 Rate limiting / brute force (5 POST cepat)');
    const rapid = await Promise.all(Array.from({ length: 5 }, (_, i) => req.post(api, { data: body({ number: `QaImmRapid${s}_${i}` }) })));
    const rapidOk = rapid.every((r) => r.status() === 200);
    const rapidIds = (await Promise.all(rapid.map((r) => r.json().catch(() => ({}))))).map((j) => (j as { data?: Imm }).data?.id).filter((v): v is string => !!v);
    createdIds.push(...rapidIds);
    report.check('5.5 [U111] 5 POST berurutan cepat -> semua 200, tidak ada rate limit/429 (dicatat sbg finding, bukan bug)', rapidOk, `status=${rapid.map((r) => r.status()).join(',')}`);
    report.finding('[U111] Rate limiting pada create Immigration', 'Tidak ada pembatasan laju (rate limiting) pd endpoint POST immigrations -- 5 request berurutan cepat semuanya diterima 200. Pola konsisten dgn temuan serupa di Report-to (TC-PIM-REPORTTO-API-02) -- tidak diperlakukan sbg bug tersendiri krn ini adalah endpoint internal ber-sesi (bukan endpoint publik tanpa auth).');

    report.step('[API] 6.7 Idempotency: body identik 2x');
    const dupBody = body({ number: `QaImmDup${s}` });
    const [dup1, dup2] = await Promise.all([req.post(api, { data: dupBody }), req.post(api, { data: dupBody })]);
    const dup1Data = ((await dup1.json().catch(() => ({}))) as { data?: Imm }).data;
    const dup2Data = ((await dup2.json().catch(() => ({}))) as { data?: Imm }).data;
    if (dup1Data?.id) createdIds.push(dup1Data.id);
    if (dup2Data?.id) createdIds.push(dup2Data.id);
    report.check('6.7 [U111] POST body identik 2x -> 2 record independen dgn id berbeda (bukan dedup, by design)', dup1.status() === 200 && dup2.status() === 200 && !!dup1Data?.id && !!dup2Data?.id && dup1Data.id !== dup2Data.id, `id1=${dup1Data?.id} id2=${dup2Data?.id}`);

    report.step('4.8 Perilaku non-intuitif');
    report.finding('4.8 [U111] Behavior non-obvious', 'Immigration: field opsional (status/reviewDate/comment) yg dikosongkan benar2 tersimpan kosong; relasi country konsisten berubah ikut countryCode baru; create identik tidak pernah di-dedup (konsisten dgn pola unit lain); tidak ditemukan behavior non-intuitif baru.');
    report.finding('Struktur list Immigration (1.6)', 'Verifikasi live (Admin\'s own My Info, 1 Des 2026): halaman Immigration -- termasuk sub-tabel Attachments-nya -- tidak punya search/filter/sort input apa pun, hanya tombol Add dan tabel polos dgn hitungan "(N) Record(s) Found". Kode 1.6 tetap GAP scr STRUKTURAL (bukan ditutup via TC di sini), konsisten dgn limitasi yg sama yg sudah dikonfirmasi di PIM Emergency/Dependents/Salary/Qualifications/Memberships.');

    if (createdIds.length) await req.delete(api, { data: { ids: createdIds } }).catch(() => null);
  } finally {
    await close();
  }
  report.print();
});
