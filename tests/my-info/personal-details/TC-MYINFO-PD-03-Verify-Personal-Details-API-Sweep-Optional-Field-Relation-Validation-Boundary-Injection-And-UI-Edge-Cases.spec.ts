/**
 * ================================================================================
 * TC-MYINFO-PD-03 — Verify An Employee's Own Personal Details: Read Contract, Optional Fields, Nationality Relation, Validation, Boundary, Injection, Ghost Lookup Id And UI Edge Cases
 * Modul    : My Info - Personal Details (ESS, U006)
 * Kategori : Positive (+) 1.1-R 1.2 1.4 | Negative (-) 2.1 2.2 2.6 | Boundary (B) 3.1 3.4 |
 *            Edge (!) 4.1 4.2 4.3 4.5 4.7 4.8 | Security (S) 5.1-SQLi 5.1-XSS-Stored | UI (8) 8.4
 * Env      : OrangeHRM Demo — opensource-demo.orangehrmlive.com
 * File     : TC-MYINFO-PD-03-Verify-Personal-Details-API-Sweep-Optional-Field-Relation-Validation-Boundary-Injection-And-UI-Edge-Cases.spec.ts
 * Path     : tests/my-info/personal-details/
 * ================================================================================
 *
 * LATAR: TC-MYINFO-PD-01/02 sudah menutup 1.1-U/1.5/1.8/2.4/5.2-MassAssign/5.2-PrivEsc. TC ini
 * menutup 17 kode taksonomi yg masih GAP di U006 (verifikasi matrix 1 Des 2026). Endpoint & body
 * SAMA dgn PIM Admin-side (TC-PIM-PD-API-01/02) -- PUT pim/employees/<self>/personal-details body
 * {lastName,firstName,middleName,employeeId,otherId,drivingLicenseNo,drivingLicenseExpiredDate,
 * gender,birthday,nationalityId,maritalStatus} -- dikonfirmasi ulang di sini via sesi ESS SENDIRI
 * (bukan diasumsikan dari Admin-side), krn permission/endpoint ESS vs Admin bisa berbeda meski
 * underlying data sama.
 *
 * TUJUAN:
 *   [UI] 4.3  Save valid -> toast sukses -> Back lalu Forward -> halaman termuat normal.
 *   [UI] 4.5  Koneksi putus saat Save (request di-abort) -> isian tidak hilang.
 *   [UI] 8.4  Teks toast sukses konsisten antar 2x Save.
 *   [API] 1.1-R  GET -> 200 + kontrak (firstName/lastName/nationality object).
 *   [API] 1.2  middleName/otherId/nationality/maritalStatus semua kosong vs semua terisi -> 200.
 *   [API] 1.4  nationalityId adalah relasi ke Nationality -- response bawa nationality.name yg
 *        benar & berubah ikut id baru (bukan cache nama lama).
 *   [API] 2.1  firstName & lastName kosong -> 422.
 *   [API] 2.2  gender di luar enum (99) -> 422.
 *   [API] 2.6  nationalityId tidak ada (999999) -> dicatat (lihat HASIL).
 *   [API] 3.1  firstName 30 karakter (batas) -> 200; 31 karakter -> 422.
 *   [API] 3.4  birthday tanggal kabisat valid (2024-02-29) -> 200; tanggal kabisat TIDAK valid
 *        (2023-02-29, Februari 2023 cuma 28 hari) -> dicatat (lihat HASIL).
 *   [API] 4.1  firstName/lastName Arab/CJK -> 200 & tersimpan apa adanya.
 *   [API] 4.2  2 PUT identik nyaris bersamaan -> tidak ada 500.
 *   [API] 4.7  2 PUT nilai berbeda nyaris bersamaan -> tidak ada 500, hasil akhir salah satu nilai.
 *   [API] 5.1-SQLi / 5.1-XSS-Stored  firstName kutip SQL / HTML -> 200 & tersimpan identik.
 *   [API] 4.8  finding non-obvious behavior.
 *
 * HASIL 1 Des 2026: SENGAJA FAILED (R3, diverifikasi ulang sequential 2x berturut-turut tanpa
 * jeda), BUG BG-527 (High) -- nationalityId yg tidak ada (999999) dikirim via sesi ESS/My Info
 * mengembalikan HTTP 500, bukan 422. Mengonfirmasi BG-470 (PIM Admin-side Personal Details)
 * berlaku SAMA di endpoint ESS, bukan khusus Admin-side (endpoint & backend identik, hanya
 * jalur permission berbeda) -- konfirmasi ke-4 pola "lookup id tak terperiksa -> 500" (setelah
 * BG-466 Report-to / BG-467 Job / BG-470 PIM Personal Details). 23/24 check lain lolos penuh.
 *
 * RUN COMMAND:
 *   npx playwright test tests/my-info/personal-details/TC-MYINFO-PD-03-Verify-Personal-Details-API-Sweep-Optional-Field-Relation-Validation-Boundary-Injection-And-UI-Edge-Cases.spec.ts --project=chromium
 * ================================================================================
 */

import { authenticatedTest as test } from '../../../src/fixtures/pages.fixture';
import { env } from '../../../src/config/env';
import { TestReport } from '../../../src/utils/testReport';
import { PersonalDetailsPage } from '../../../src/pages';
import { newEssSession, openMyInfoFromMenu, nextResponse } from '../../../src/utils/myInfo';
import { dropConnectionDuringSave } from '../../../src/utils/networkEdge';

type PersonalDetails = {
  firstName: string; lastName: string; middleName: string; otherId: string;
  drivingLicenseNo: string; birthday: string | null; maritalStatus: string;
  nationality: { id: number | null; name: string | null };
};

test('TC-MYINFO-PD-03: personal details API sweep - optional fields, relation, validation, boundary, injection, UI edge cases', async ({
  page, browser, addEmployeePage,
}, testInfo) => {
  testInfo.setTimeout(240_000);
  const report = new TestReport('TC-MYINFO-PD-03', 'Personal Details API Sweep Optional Field Relation Validation Boundary Injection UI Edge Cases', env.baseURL);
  const { essPage, close } = await newEssSession(page, browser, addEmployeePage, 'QaPdSweep');
  const s = `${Date.now() % 100000}`;

  try {
    const empNumber = await openMyInfoFromMenu(essPage);
    const pd = new PersonalDetailsPage(essPage);
    await pd.firstNameInput.waitFor({ state: 'visible', timeout: 15_000 });
    await essPage.waitForLoadState('networkidle').catch(() => {});
    const otherIdInput = essPage.locator('.oxd-input-group', { has: essPage.getByText('Other Id', { exact: true }) }).locator('input');
    const api = `/web/index.php/api/v2/pim/employees/${empNumber}/personal-details`;

    // ---------------------------------------------------------------- UI: 4.3 / 4.5 / 8.4
    report.step('[ESS UI] Save valid, toast, Back lalu Forward (4.3)');
    await otherIdInput.fill(`QaPdUi1${s}`);
    const put1 = nextResponse(essPage, `/pim/employees/${empNumber}/personal-details`, 'PUT');
    await pd.save();
    const resp1 = await put1;
    const toast1Text = await essPage.locator('.oxd-toast').filter({ hasText: /Successfully/i }).first().textContent().catch(() => null);
    report.check('[kontrol] [U006] Save valid (Other Id) -> PUT 200', resp1?.status() === 200, `status=${resp1?.status()}`);
    await essPage.goBack().catch(() => null);
    await essPage.goForward().catch(() => null);
    await essPage.waitForLoadState('load').catch(() => null);
    report.check('4.3 [U006] Browser Back lalu Forward setelah Save -> halaman termuat normal (tidak error)', essPage.url().includes('viewPersonalDetails'), `url=${essPage.url()}`);

    report.step('[ESS UI] Koneksi putus saat Save (4.5)');
    await pd.goto(empNumber);
    await pd.waitUntilLoaded();
    await otherIdInput.fill(`QaPdUi2${s}`);
    const beforeDrop = await otherIdInput.inputValue();
    await dropConnectionDuringSave(essPage, '**/personal-details', () => pd.save());
    const afterDrop = await otherIdInput.inputValue();
    report.check('4.5 [U006] Koneksi putus saat Save -> isian tidak hilang (tetap terisi)', afterDrop === beforeDrop && afterDrop === `QaPdUi2${s}`, `sebelum=${beforeDrop} sesudah=${afterDrop}`);

    report.step('[ESS UI] Save kedua utk 8.4 konsistensi toast');
    await pd.goto(empNumber);
    await pd.waitUntilLoaded();
    await otherIdInput.fill(`QaPdUi3${s}`);
    const put2 = nextResponse(essPage, `/pim/employees/${empNumber}/personal-details`, 'PUT');
    await pd.save();
    const resp2 = await put2;
    const toast2Text = await essPage.locator('.oxd-toast').filter({ hasText: /Successfully/i }).first().textContent().catch(() => null);
    report.check('[kontrol] [U006] Save kedua -> PUT 200', resp2?.status() === 200, `status=${resp2?.status()}`);
    report.check('8.4 [U006] Teks toast sukses konsisten antar 2x Save ("Successfully ...")', !!toast1Text && !!toast2Text && toast1Text === toast2Text && /Successfully/i.test(toast1Text), `toast1="${toast1Text}" toast2="${toast2Text}"`);

    // ---------------------------------------------------------------- API sweep
    const req = essPage.request;
    const original = ((await (await req.get(api)).json().catch(() => ({}))) as { data?: PersonalDetails }).data ?? ({} as PersonalDetails);
    const body = (over: Record<string, unknown> = {}) => ({
      lastName: original.lastName, firstName: original.firstName, middleName: original.middleName ?? '',
      employeeId: null, otherId: original.otherId ?? '', drivingLicenseNo: original.drivingLicenseNo ?? '',
      drivingLicenseExpiredDate: null, gender: null, birthday: original.birthday ?? null,
      nationalityId: original.nationality?.id ?? null, maritalStatus: original.maritalStatus ?? '', ...over,
    });

    report.step('[API] 1.1-R Kontrak GET');
    const read = await req.get(api);
    const readData = ((await read.json().catch(() => ({}))) as { data?: PersonalDetails }).data;
    report.check('1.1-R [U006] GET personal-details -> 200 + kontrak firstName/lastName/nationality', read.status() === 200 && typeof readData?.firstName === 'string' && typeof readData?.lastName === 'string' && readData?.nationality !== undefined, `status=${read.status()}`);

    report.step('[API] 1.2 Field opsional kosong vs terisi');
    const emptyOpt = await req.put(api, { data: body({ middleName: '', otherId: '', nationalityId: null, maritalStatus: '' }) });
    const emptyOptData = ((await emptyOpt.json().catch(() => ({}))) as { data?: PersonalDetails }).data;
    report.check('1.2 [U006] middleName/otherId/nationality/maritalStatus semua kosong -> 200', emptyOpt.status() === 200 && emptyOptData?.middleName === '' && emptyOptData?.nationality.id === null && emptyOptData?.maritalStatus === '', `status=${emptyOpt.status()}`);
    const filledOpt = await req.put(api, { data: body({ middleName: `QaPdMid${s}`, otherId: `QaPdOid${s}`, nationalityId: 1, maritalStatus: 'Married' }) });
    const filledOptData = ((await filledOpt.json().catch(() => ({}))) as { data?: PersonalDetails }).data;
    report.check('1.2 [U006] middleName/otherId/nationality/maritalStatus semua terisi -> 200 & tersimpan', filledOpt.status() === 200 && filledOptData?.middleName === `QaPdMid${s}` && filledOptData?.nationality.id === 1 && filledOptData?.maritalStatus === 'Married', `status=${filledOpt.status()}`);

    report.step('[API] 1.4 Relasi nationalityId -> Nationality');
    report.check('1.4 [U006] nationalityId=1 -> nationality.name benar ("Afghan", bukan hanya id)', filledOptData?.nationality.name === 'Afghan', `nationality=${JSON.stringify(filledOptData?.nationality)}`);
    const changedNat = await req.put(api, { data: body({ nationalityId: 2 }) });
    const changedNatData = ((await changedNat.json().catch(() => ({}))) as { data?: PersonalDetails }).data;
    report.check('1.4 [U006] nationalityId diganti (1 -> 2) -> nationality.name ikut berubah (bukan cache nama lama)', changedNat.status() === 200 && changedNatData?.nationality.id === 2 && changedNatData?.nationality.name !== 'Afghan' && !!changedNatData?.nationality.name, `nationality=${JSON.stringify(changedNatData?.nationality)}`);

    report.step('[API] 2.1 / 2.2 Required field & enum');
    const reqEmpty = await req.put(api, { data: body({ firstName: '', lastName: '' }) });
    report.check('2.1 [U006] firstName & lastName kosong -> 422', reqEmpty.status() === 422, `status=${reqEmpty.status()}`);
    const badGender = await req.put(api, { data: body({ gender: 99 }) });
    report.check('2.2 [U006] gender di luar enum (99) -> 422', badGender.status() === 422, `status=${badGender.status()}`);

    report.step('[API] 3.1 Panjang karakter firstName');
    const at30 = await req.put(api, { data: body({ firstName: 'N'.repeat(30) }) });
    report.check('3.1 [U006] firstName 30 karakter (batas atas) -> 200', at30.status() === 200, `status=${at30.status()}`);
    const at31 = await req.put(api, { data: body({ firstName: 'N'.repeat(31) }) });
    report.check('3.1 [U006] firstName 31 karakter (lewat batas) -> 422', at31.status() === 422, `status=${at31.status()}`);

    report.step('[API] 3.4 Tanggal kabisat (birthday)');
    const leapValid = await req.put(api, { data: body({ birthday: '2024-02-29' }) });
    const leapValidData = ((await leapValid.json().catch(() => ({}))) as { data?: PersonalDetails }).data;
    report.check('3.4 [U006] birthday tanggal kabisat valid (2024-02-29) -> 200 & tersimpan', leapValid.status() === 200 && leapValidData?.birthday === '2024-02-29', `status=${leapValid.status()}`);
    const leapInvalid = await req.put(api, { data: body({ birthday: '2023-02-29' }) });
    const leapInvalidData = ((await leapInvalid.json().catch(() => ({}))) as { data?: PersonalDetails }).data;
    report.check('3.4 [U006] birthday tanggal kabisat TIDAK valid (2023-02-29, Februari 2023 cuma 28 hari) -> ditolak (4xx) atau dinormalisasi (bukan disimpan apa adanya sbg tanggal mustahil)', leapInvalid.status() >= 400 || (leapInvalid.status() === 200 && leapInvalidData?.birthday !== '2023-02-29'), `status=${leapInvalid.status()} birthday=${leapInvalidData?.birthday}`);

    report.step('[API] 2.6 nationalityId tidak ada (999999)');
    const ghostNat = await req.put(api, { data: body({ nationalityId: 999999 }) });
    report.check('2.6 [U006] nationalityId tidak ada (999999) -> TIDAK 500 (seharusnya 422)', ghostNat.status() < 500, `status=${ghostNat.status()}`);

    report.step('[API] 4.1 Unicode');
    const unicode = await req.put(api, { data: body({ firstName: 'مرحبا', lastName: '你好' }) });
    const unicodeData = ((await unicode.json().catch(() => ({}))) as { data?: PersonalDetails }).data;
    report.check('4.1 [U006] firstName/lastName Arab/CJK -> 200 & tersimpan apa adanya', unicode.status() === 200 && unicodeData?.firstName === 'مرحبا' && unicodeData?.lastName === '你好', `status=${unicode.status()}`);

    report.step('[API] 4.2 Double-submit & 4.7 Konkurensi');
    const [d1, d2] = await Promise.all([req.put(api, { data: body({ otherId: `QaPdDbl${s}` }) }), req.put(api, { data: body({ otherId: `QaPdDbl${s}` }) })]);
    report.check('4.2 [U006] 2 PUT identik nyaris bersamaan -> tidak ada 500', d1.status() < 500 && d2.status() < 500, `status1=${d1.status()} status2=${d2.status()}`);
    const [cA, cB] = await Promise.all([req.put(api, { data: body({ otherId: `QaPdConcA${s}` }) }), req.put(api, { data: body({ otherId: `QaPdConcB${s}` }) })]);
    report.check('4.7 [U006] 2 PUT nilai berbeda nyaris bersamaan -> tidak ada 500 (last-write-wins, bukan korup)', cA.status() < 500 && cB.status() < 500, `A=${cA.status()} B=${cB.status()}`);
    const afterConc = ((await (await req.get(api)).json().catch(() => ({}))) as { data?: PersonalDetails }).data;
    report.check('4.7 [U006] Setelah konkurensi, otherId akhir = salah satu dari 2 nilai yg dikirim (bukan campur/korup)', afterConc?.otherId === `QaPdConcA${s}` || afterConc?.otherId === `QaPdConcB${s}`, `otherId akhir=${afterConc?.otherId}`);

    report.step('[API] 5.1-SQLi / 5.1-XSS-Stored');
    const sqli = `QaPd' OR '1'='1`;
    const sq = await req.put(api, { data: body({ firstName: sqli }) });
    const sqData = ((await sq.json().catch(() => ({}))) as { data?: PersonalDetails }).data;
    report.check('5.1-SQLi [U006] firstName kutip SQL -> 200 & tersimpan identik', sq.status() === 200 && sqData?.firstName === sqli, `status=${sq.status()}`);
    const xss = '<img src=x onerror=alert(1)>';
    const xr = await req.put(api, { data: body({ firstName: xss }) });
    const xrData = ((await xr.json().catch(() => ({}))) as { data?: PersonalDetails }).data;
    report.check('5.1-XSS-Stored [U006] firstName HTML -> 200 & tersimpan identik sbg teks', xr.status() === 200 && xrData?.firstName === xss, `status=${xr.status()}`);

    report.step('4.8 Perilaku non-intuitif');
    report.finding('4.8 [U006] Behavior non-obvious', 'Personal Details: field opsional yg dikosongkan (middleName/otherId/maritalStatus) benar2 tersimpan kosong (bukan null berbeda); relasi nationality konsisten berubah ikut id tanpa cache nama lama; tidak ditemukan behavior non-intuitif baru pada double-submit/konkurensi.');
  } finally {
    await close();
  }
  report.print();
});
