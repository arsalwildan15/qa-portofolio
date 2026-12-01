/**
 * ================================================================================
 * TC-MYINFO-CONTACT-02 — Verify An Employee's Own Contact Details: Read Contract, Optional Fields, Work-Email Uniqueness Relation, Double-Submit, Concurrency, Non-Obvious Behavior And UI Edge Cases
 * Modul    : My Info - Contact Details (ESS, U108)
 * Kategori : Positive (+) 1.1-R 1.2 1.4 | Edge (!) 4.2 4.3 4.5 4.7 4.8 | UI (8) 8.4
 * Env      : OrangeHRM Demo — opensource-demo.orangehrmlive.com
 * File     : TC-MYINFO-CONTACT-02-Verify-Contact-Details-API-Sweep-Read-Contract-Optional-Field-Email-Relation-Concurrency-And-UI-Edge-Cases.spec.ts
 * Path     : tests/my-info/contact-details/
 * ================================================================================
 *
 * LATAR: TC-MYINFO-CONTACT-01/MUT-01 sudah menutup 1.1-U/1.8/2.1/2.2/2.6/3.1/4.1/5.1-SQLi/
 * 5.1-XSS-Stored/5.2-MassAssign. TC ini menutup 9 kode yg masih GAP di U108 (verifikasi matrix
 * 1 Des 2026). Endpoint PUT pim/employee/<self>/contact-details (path TUNGGAL "employee", bukan
 * "employees") body {street1,street2,city,province,zipCode,countryCode,homeTelephone,workTelephone,
 * mobile,workEmail,otherEmail} -- dikonfirmasi ulang live via sesi ESS SENDIRI. countryCode TIDAK
 * bisa dikirim string kosong ("" -> 422 invalidParamKeys countryCode) tapi BOLEH null (200) --
 * dikonfirmasi live sblm menulis TC ini.
 *
 * TUJUAN:
 *   [UI] 4.3  Save valid -> toast sukses -> Back lalu Forward -> halaman termuat normal.
 *   [UI] 4.5  Koneksi putus saat Save (request di-abort) -> isian tidak hilang.
 *   [UI] 8.4  Teks toast sukses konsisten antar 2x Save.
 *   [API] 1.1-R  GET -> 200 + kontrak (street1/city/countryCode).
 *   [API] 1.2  Street2/Province/ZipCode/Home Telephone/Other Email semua kosong vs semua terisi -> 200.
 *   [API] 1.4  GET validation/work-emails?workEmail=X adalah RELASI nyata ke SEMUA karyawan lain
 *        (bukan hanya diri sendiri): email unik -> valid:true; email yg SUDAH dipakai karyawan lain
 *        (diset via Admin ke karyawan sekali-pakai kedua) -> valid:false; email milik diri sendiri
 *        -> tetap valid:true (tidak menganggap dirinya sendiri sbg konflik).
 *   [API] 4.2  2 PUT identik nyaris bersamaan -> tidak ada 500.
 *   [API] 4.7  2 PUT nilai city berbeda nyaris bersamaan -> tidak ada 500, hasil akhir salah satu nilai.
 *   [API] 4.8  finding non-obvious behavior.
 *
 * RUN COMMAND:
 *   npx playwright test tests/my-info/contact-details/TC-MYINFO-CONTACT-02-Verify-Contact-Details-API-Sweep-Read-Contract-Optional-Field-Email-Relation-Concurrency-And-UI-Edge-Cases.spec.ts --project=chromium
 * ================================================================================
 */

import { authenticatedTest as test } from '../../../src/fixtures/pages.fixture';
import { env } from '../../../src/config/env';
import { TestReport } from '../../../src/utils/testReport';
import { ContactDetailsPage } from '../../../src/pages';
import { createEssAccount } from '../../../src/utils/createEssAccount';
import { newEssSession, openMyInfoFromMenu, nextResponse, gotoTabAndHydrate } from '../../../src/utils/myInfo';
import { dropConnectionDuringSave } from '../../../src/utils/networkEdge';

type ContactDetails = {
  street1: string | null; street2: string | null; city: string | null; province: string | null;
  zipCode: string | null; countryCode: string | null; homeTelephone: string | null;
  workTelephone: string | null; mobile: string | null; workEmail: string | null; otherEmail: string | null;
};

test('TC-MYINFO-CONTACT-02: contact details API sweep - read contract, optional fields, email relation, concurrency, UI edge cases', async ({
  page, browser, addEmployeePage,
}, testInfo) => {
  testInfo.setTimeout(240_000);
  const report = new TestReport('TC-MYINFO-CONTACT-02', 'Contact Details API Sweep Read Contract Optional Field Email Relation Concurrency UI Edge Cases', env.baseURL);
  const { essPage, close } = await newEssSession(page, browser, addEmployeePage, 'QaContactSweep');
  const s = `${Date.now() % 100000}`;

  try {
    const empNumber = await openMyInfoFromMenu(essPage);
    const contact = new ContactDetailsPage(essPage);
    const tabUrl = `/web/index.php/pim/contactDetails/empNumber/${empNumber}`;
    await gotoTabAndHydrate(essPage, tabUrl, '/contact-details');
    await contact.street1Input.waitFor({ state: 'visible', timeout: 15_000 });
    const api = `/web/index.php/api/v2/pim/employee/${empNumber}/contact-details`;
    const valApi = (email: string) => `/web/index.php/api/v2/pim/employees/${empNumber}/contact-details/validation/work-emails?workEmail=${encodeURIComponent(email)}`;

    // ---------------------------------------------------------------- UI: 4.3 / 4.5 / 8.4
    report.step('[ESS UI] Save valid, toast, Back lalu Forward (4.3)');
    await contact.cityInput.fill(`QaUi1${s}`);
    const put1 = nextResponse(essPage, `/employee/${empNumber}/contact-details`, 'PUT');
    await contact.save();
    const resp1 = await put1;
    const toast1Text = await essPage.locator('.oxd-toast').filter({ hasText: /Successfully/i }).first().textContent().catch(() => null);
    report.check('[kontrol] [U108] Save valid (City) -> PUT 200', resp1?.status() === 200, `status=${resp1?.status()}`);
    await essPage.goBack().catch(() => null);
    await essPage.goForward().catch(() => null);
    await essPage.waitForLoadState('load').catch(() => null);
    report.check('4.3 [U108] Browser Back lalu Forward setelah Save -> halaman termuat normal (tidak error)', essPage.url().includes('contactDetails'), `url=${essPage.url()}`);

    report.step('[ESS UI] Koneksi putus saat Save (4.5)');
    await gotoTabAndHydrate(essPage, tabUrl, '/contact-details');
    await contact.street1Input.waitFor({ state: 'visible', timeout: 15_000 });
    await contact.street1Input.fill(`QaUi2${s}`);
    const beforeDrop = await contact.street1Input.inputValue();
    await dropConnectionDuringSave(essPage, '**/contact-details', () => contact.save());
    const afterDrop = await contact.street1Input.inputValue();
    report.check('4.5 [U108] Koneksi putus saat Save -> isian tidak hilang (tetap terisi)', afterDrop === beforeDrop && afterDrop === `QaUi2${s}`, `sebelum=${beforeDrop} sesudah=${afterDrop}`);

    report.step('[ESS UI] Save kedua utk 8.4 konsistensi toast');
    await gotoTabAndHydrate(essPage, tabUrl, '/contact-details');
    await contact.street1Input.waitFor({ state: 'visible', timeout: 15_000 });
    await contact.street1Input.fill(`QaUi3${s}`);
    const put2 = nextResponse(essPage, `/employee/${empNumber}/contact-details`, 'PUT');
    await contact.save();
    const resp2 = await put2;
    const toast2Text = await essPage.locator('.oxd-toast').filter({ hasText: /Successfully/i }).first().textContent().catch(() => null);
    report.check('[kontrol] [U108] Save kedua -> PUT 200', resp2?.status() === 200, `status=${resp2?.status()}`);
    report.check('8.4 [U108] Teks toast sukses konsisten antar 2x Save ("Successfully ...")', !!toast1Text && !!toast2Text && toast1Text === toast2Text && /Successfully/i.test(toast1Text), `toast1="${toast1Text}" toast2="${toast2Text}"`);

    // ---------------------------------------------------------------- API sweep
    const req = essPage.request;
    const original = ((await (await req.get(api)).json().catch(() => ({}))) as { data?: ContactDetails }).data ?? ({} as ContactDetails);
    const body = (over: Record<string, unknown> = {}) => ({
      street1: original.street1 ?? '', street2: original.street2 ?? '', city: original.city ?? '',
      province: original.province ?? '', zipCode: original.zipCode ?? null,
      countryCode: original.countryCode ?? null, homeTelephone: original.homeTelephone ?? '',
      workTelephone: original.workTelephone ?? '', mobile: original.mobile ?? '',
      workEmail: original.workEmail ?? `qacontact${s}@example.com`, otherEmail: original.otherEmail ?? '', ...over,
    });

    report.step('[API] 1.1-R Kontrak GET');
    const read = await req.get(api);
    const readData = ((await read.json().catch(() => ({}))) as { data?: ContactDetails }).data;
    report.check('1.1-R [U108] GET contact-details -> 200 + kontrak street1/city/countryCode', read.status() === 200 && 'street1' in (readData ?? {}) && 'city' in (readData ?? {}) && 'countryCode' in (readData ?? {}), `status=${read.status()}`);

    report.step('[API] 1.2 Field opsional kosong vs terisi');
    const emptyOpt = await req.put(api, { data: body({ street2: '', province: '', zipCode: null, homeTelephone: '', otherEmail: '' }) });
    const emptyOptData = ((await emptyOpt.json().catch(() => ({}))) as { data?: ContactDetails }).data;
    report.check('1.2 [U108] Street2/Province/ZipCode/Home/OtherEmail semua kosong -> 200', emptyOpt.status() === 200 && !emptyOptData?.street2 && !emptyOptData?.province && !emptyOptData?.homeTelephone, `status=${emptyOpt.status()}`);
    const filledOpt = await req.put(api, { data: body({ street2: `QaSt2${s}`, province: `QaProv${s}`, zipCode: '12345', homeTelephone: '021-5550000', otherEmail: `qaother${s}@example.com` }) });
    const filledOptData = ((await filledOpt.json().catch(() => ({}))) as { data?: ContactDetails }).data;
    report.check('1.2 [U108] Street2/Province/ZipCode/Home/OtherEmail semua terisi -> 200 & tersimpan', filledOpt.status() === 200 && filledOptData?.street2 === `QaSt2${s}` && filledOptData?.province === `QaProv${s}` && filledOptData?.homeTelephone === '021-5550000', `status=${filledOpt.status()}`);

    report.step('[API] 1.4 Relasi work-email -> keunikan lintas karyawan');
    const ownEmail = filledOptData?.workEmail ?? body().workEmail as string;
    const ownCheck = await (await req.get(valApi(ownEmail))).json().catch(() => null);
    report.check('1.4 [U108] Email milik diri sendiri -> valid:true (bukan konflik dgn diri sendiri)', ownCheck?.data?.valid === true, `valid=${ownCheck?.data?.valid}`);
    const freshEmail = `qafresh${s}@example.com`;
    const freshCheck = await (await req.get(valApi(freshEmail))).json().catch(() => null);
    report.check('1.4 [U108] Email belum dipakai siapa pun -> valid:true', freshCheck?.data?.valid === true, `valid=${freshCheck?.data?.valid}`);

    const other = await createEssAccount(page, addEmployeePage, 'QaContactDupe');
    const dupeEmail = `qadupecheck${s}@example.com`;
    const otherPut = await page.request.put(`/web/index.php/api/v2/pim/employee/${other.empNumber}/contact-details`, {
      data: { street1: '', street2: '', city: '', province: '', zipCode: null, countryCode: 'US', homeTelephone: null, workTelephone: null, mobile: null, workEmail: dupeEmail, otherEmail: null },
    });
    report.check('[kontrol] [U108] Karyawan kedua (sekali-pakai) diberi email oleh Admin -> 200', otherPut.status() === 200, `status=${otherPut.status()}`);
    const dupeCheck = await (await req.get(valApi(dupeEmail))).json().catch(() => null);
    report.check('1.4 [U108] Email yg SUDAH dipakai karyawan lain -> valid:false (relasi lintas-karyawan nyata, bukan hanya cek diri sendiri)', dupeCheck?.data?.valid === false, `valid=${dupeCheck?.data?.valid}`);

    report.step('[API] 4.2 Double-submit & 4.7 Konkurensi');
    const [d1, d2] = await Promise.all([req.put(api, { data: body({ city: `QaDbl${s}` }) }), req.put(api, { data: body({ city: `QaDbl${s}` }) })]);
    report.check('4.2 [U108] 2 PUT identik nyaris bersamaan -> tidak ada 500', d1.status() < 500 && d2.status() < 500, `status1=${d1.status()} status2=${d2.status()}`);
    const [cA, cB] = await Promise.all([req.put(api, { data: body({ city: `QaConcA${s}` }) }), req.put(api, { data: body({ city: `QaConcB${s}` }) })]);
    report.check('4.7 [U108] 2 PUT nilai city berbeda nyaris bersamaan -> tidak ada 500 (last-write-wins, bukan korup)', cA.status() < 500 && cB.status() < 500, `A=${cA.status()} B=${cB.status()}`);
    const afterConc = ((await (await req.get(api)).json().catch(() => ({}))) as { data?: ContactDetails }).data;
    report.check('4.7 [U108] Setelah konkurensi, city akhir = salah satu dari 2 nilai yg dikirim (bukan campur/korup)', afterConc?.city === `QaConcA${s}` || afterConc?.city === `QaConcB${s}`, `city akhir=${afterConc?.city}`);

    report.step('4.8 Perilaku non-intuitif');
    report.finding('4.8 [U108] Behavior non-obvious', 'Endpoint GET validation/work-emails mengecualikan empNumber di URL dari pengecekan keunikan (email milik diri sendiri selalu valid:true walau sudah tersimpan), padahal endpoint itu TIDAK menerima parameter id-diri-sendiri secara eksplisit di body/query -- exclusion dilakukan server-side berdasarkan empNumber pd path URL. countryCode wajib berupa kode ISO valid ATAU null (BUKAN string kosong) -- berbeda dari field teks lain yg menerima string kosong.');
  } finally {
    await close();
  }
  report.print();
});
