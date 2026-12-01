/**
 * ================================================================================
 * TC-MYINFO-PHOTO-01 — Verify An Employee's Own Profile Picture And Attachments: Update Semantics, Optional Field, Format, Unicode, Concurrency, Injection, Privilege Escalation, Rate Limit And UI Edge Cases
 * Modul    : My Info - Attachments & Profile Picture (ESS, U117)
 * Kategori : Positive (+) 1.1-U 1.2 | Negative (-) 2.2 | Edge (!) 4.1 4.2 4.3 4.5 4.7 4.8 |
 *            Security (S) 5.1-SQLi 5.1-XSS-Stored 5.2-PrivEsc 5.5 | API (A) 6.5 | UI (8) 8.4
 * Env      : OrangeHRM Demo — opensource-demo.orangehrmlive.com
 * File     : TC-MYINFO-PHOTO-01-Verify-Profile-Picture-Update-Attachment-Optional-Field-Validation-Injection-Privilege-Escalation-And-UI-Edge-Cases.spec.ts
 * Path     : tests/my-info/records/
 * ================================================================================
 *
 * LATAR: TC-MYINFO-ATTACHMENT-01/02 sudah menutup 1.1-C/1.1-R/1.4/2.6/3.1/3.3/5.2-MassAssign/
 * 5.3-* / 6.1-6.4 / 6.7 pd endpoint pim/employees/<self>/screen/personal/attachments (JSON+base64).
 * TC ini menutup 16 kode taksonomi yg masih GAP di U117 (verifikasi matrix 1 Des 2026), memakai
 * endpoint Profile Picture TERPISAH -- PUT pim/employees/<self>/picture body {empPicture:{name,
 * type,size,base64}} -- dikonfirmasi hidup via halaman khusus "Change Profile Picture"
 * (pim/viewPhotograph/empNumber/<self>, dibuka dgn klik foto profil), BUKAN bagian form Personal
 * Details utama (tombol Save-nya SENDIRI, terpisah dari tombol Save Personal Details).
 *
 * VERIFIKASI LIVE (1 Des 2026, Admin's own My Info): tabel Attachments di Personal Details TIDAK
 * punya search/filter/sort input apa pun (hanya "Add" & hitungan "(N) Record Found"). Kode 1.6
 * STRUKTURAL GAP, konsisten dgn limitasi yg sama di PIM & My Info Immigration -- TIDAK ditutup
 * sengaja di TC ini (lihat finding, bukan check).
 *
 * TUJUAN:
 *   [API] 1.1-U  PUT picture 2x dgn file berbeda -> yg kedua MENGGANTI (update), bukan menambah;
 *        GET mengembalikan file kedua.
 *   [API] 1.2  Attachment description kosong vs terisi -> 200 (literal, bukan via loop var spt
 *        ATTACHMENT-02 -- supaya terdeteksi extract_specs.py).
 *   [API] 2.2  Attachment dgn field `size` bertipe salah (string) -> 4xx.
 *   [API] 4.1  Attachment description Arab/CJK/emoji -> 200 & tersimpan apa adanya.
 *   [API] 4.2  2 PUT picture identik nyaris bersamaan -> tidak ada 500.
 *   [API] 4.7  2 PUT picture nilai berbeda nyaris bersamaan -> tidak ada 500, hasil akhir salah
 *        satu file (last-write-wins).
 *   [API] 5.1-SQLi / 5.1-XSS-Stored  Attachment description kutip SQL / HTML -> 200 & tersimpan
 *        identik (literal).
 *   [API] 5.2-PrivEsc  ESS upload foto MILIK SENDIRI dgn field privilese asing (isAdmin,
 *        userRoleId) -> 422 ditolak.
 *   [API] 5.5  5 upload attachment cepat berurutan -> tidak ada rate limit/429 (finding).
 *   [API] 6.5  PUT picture dgn empPicture: null -> 422.
 *   [UI] 4.3  Ganti foto via halaman Change Profile Picture -> Back lalu Forward -> normal.
 *   [UI] 4.5  Koneksi putus saat Save ganti foto -> tidak crash.
 *   [UI] 8.4  Teks toast/konfirmasi sukses konsisten antar 2x ganti foto.
 *   [API] 4.8  finding non-obvious behavior.
 *   Semua attachment uji dihapus di akhir (akun ESS sendiri dibuang setelah test).
 *
 * RUN COMMAND:
 *   npx playwright test tests/my-info/records/TC-MYINFO-PHOTO-01-Verify-Profile-Picture-Update-Attachment-Optional-Field-Validation-Injection-Privilege-Escalation-And-UI-Edge-Cases.spec.ts --project=chromium
 * ================================================================================
 */

import { authenticatedTest as test } from '../../../src/fixtures/pages.fixture';
import { env } from '../../../src/config/env';
import { TestReport } from '../../../src/utils/testReport';
import { newEssSession, openMyInfoFromMenu } from '../../../src/utils/myInfo';
import { dropConnectionDuringSave } from '../../../src/utils/networkEdge';

type Picture = { empNumber: number; filename: string; fileType: string; size: string };
type Attachment = { id: number; filename: string; fileType: string; size: number; description: string | null };
const b64 = (s: string) => Buffer.from(s).toString('base64');

test('TC-MYINFO-PHOTO-01: profile picture update, attachment optional field, validation, injection, privilege escalation, UI edge cases', async ({
  page, browser, addEmployeePage,
}, testInfo) => {
  testInfo.setTimeout(240_000);
  const report = new TestReport('TC-MYINFO-PHOTO-01', 'Profile Picture Update Attachment Optional Field Validation Injection Privilege Escalation UI Edge Cases', env.baseURL, page, [/net::ERR_FAILED/, /Uncaught exception/]);
  const { essPage, close } = await newEssSession(page, browser, addEmployeePage, 'QaPhotoSweep');
  const s = `${Date.now() % 100000}`;

  try {
    const empNumber = await openMyInfoFromMenu(essPage);
    const pictureApi = `/web/index.php/api/v2/pim/employees/${empNumber}/picture`;
    const attachmentApi = `/web/index.php/api/v2/pim/employees/${empNumber}/screen/personal/attachments`;
    const req = essPage.request;
    const createdAttachmentIds: number[] = [];
    const pictureBody = (name: string, content: string, over: Record<string, unknown> = {}) => ({ empPicture: { name, type: 'image/png', size: content.length, base64: b64(content) }, ...over });
    const attBody = (name: string, description = '', over: Record<string, unknown> = {}) => {
      const content = '%PDF-1.4 content';
      return { attachment: { name, type: 'application/pdf', size: content.length, base64: b64(content) }, description, ...over };
    };

    // ---------------------------------------------------------------- API: 1.1-U update semantics
    report.step('[API] 1.1-U PUT picture 2x dgn file berbeda -> update (bukan tambah)');
    const first = await req.put(pictureApi, { data: pictureBody(`QaPhoto1${s}.png`, 'first png content') });
    const firstData = ((await first.json().catch(() => ({}))) as { data?: Picture }).data;
    report.check('[kontrol] [U117] PUT picture pertama -> 200', first.status() === 200 && firstData?.filename === `QaPhoto1${s}.png`, `status=${first.status()}`);
    const second = await req.put(pictureApi, { data: pictureBody(`QaPhoto2${s}.png`, 'second png content') });
    const secondData = ((await second.json().catch(() => ({}))) as { data?: Picture }).data;
    const afterRead = ((await (await req.get(pictureApi)).json().catch(() => ({}))) as { data?: Picture }).data;
    report.check('1.1-U [U117] PUT kedua -> 200, MENGGANTI foto (update semantics) -- GET mengembalikan file kedua, bukan gabungan keduanya', second.status() === 200 && secondData?.filename === `QaPhoto2${s}.png` && afterRead?.filename === `QaPhoto2${s}.png`, `second=${secondData?.filename} afterRead=${afterRead?.filename}`);

    // ---------------------------------------------------------------- API: 1.2 / 2.2 / 4.1 / 5.1-* / 6.5
    report.step('[API] 1.2 Attachment description kosong vs terisi');
    const descEmpty = await req.post(attachmentApi, { data: attBody(`QaAttDescEmpty${s}.pdf`, '') });
    const descEmptyData = ((await descEmpty.json().catch(() => ({}))) as { data?: Attachment }).data;
    if (descEmptyData?.id) createdAttachmentIds.push(descEmptyData.id);
    report.check('1.2 [U117] Attachment description kosong -> 200 & tersimpan kosong (null/empty string)', descEmpty.status() === 200 && (descEmptyData?.description === '' || descEmptyData?.description === null), `status=${descEmpty.status()} description=${JSON.stringify(descEmptyData?.description)}`);
    const descFilled = await req.post(attachmentApi, { data: attBody(`QaAttDescFull${s}.pdf`, `QaAttDesc${s} terisi lengkap`) });
    const descFilledData = ((await descFilled.json().catch(() => ({}))) as { data?: Attachment }).data;
    if (descFilledData?.id) createdAttachmentIds.push(descFilledData.id);
    report.check('1.2 [U117] Attachment description terisi -> 200 & tersimpan apa adanya', descFilled.status() === 200 && descFilledData?.description === `QaAttDesc${s} terisi lengkap`, `status=${descFilled.status()}`);

    report.step('[API] 2.2 Attachment field size bertipe salah');
    const badType = await req.post(attachmentApi, { data: { attachment: { name: `QaAttBadSize${s}.pdf`, type: 'application/pdf', size: 'notanumber', base64: b64('%PDF-1.4') }, description: '' } });
    const badTypeData = ((await badType.json().catch(() => ({}))) as { data?: Attachment }).data;
    if (badTypeData?.id) createdAttachmentIds.push(badTypeData.id);
    report.check('2.2 [U117] Attachment field size bertipe salah (string, bukan number) -> 4xx', badType.status() >= 400 && badType.status() < 500, `status=${badType.status()}`);

    report.step('[API] 4.1 Attachment description Arab/CJK/emoji');
    const unicodeDesc = 'مرحبا 你好 😀';
    const unicodeAtt = await req.post(attachmentApi, { data: attBody(`QaAttUnicode${s}.pdf`, unicodeDesc) });
    const unicodeAttData = ((await unicodeAtt.json().catch(() => ({}))) as { data?: Attachment }).data;
    if (unicodeAttData?.id) createdAttachmentIds.push(unicodeAttData.id);
    report.check('4.1 [U117] Attachment description Arab/CJK/emoji -> 200 & tersimpan apa adanya', unicodeAtt.status() === 200 && unicodeAttData?.description === unicodeDesc, `status=${unicodeAtt.status()}`);

    report.step('[API] 5.1-SQLi / 5.1-XSS-Stored pada description');
    const sqliDesc = `QaAtt' OR '1'='1`;
    const sqliAtt = await req.post(attachmentApi, { data: attBody(`QaAttSqli${s}.pdf`, sqliDesc) });
    const sqliAttData = ((await sqliAtt.json().catch(() => ({}))) as { data?: Attachment }).data;
    if (sqliAttData?.id) createdAttachmentIds.push(sqliAttData.id);
    report.check('5.1-SQLi [U117] Attachment description kutip SQL -> 200 & tersimpan identik', sqliAtt.status() === 200 && sqliAttData?.description === sqliDesc, `status=${sqliAtt.status()}`);
    const xssDesc = '<img src=x onerror=alert(1)>';
    const xssAtt = await req.post(attachmentApi, { data: attBody(`QaAttXss${s}.pdf`, xssDesc) });
    const xssAttData = ((await xssAtt.json().catch(() => ({}))) as { data?: Attachment }).data;
    if (xssAttData?.id) createdAttachmentIds.push(xssAttData.id);
    report.check('5.1-XSS-Stored [U117] Attachment description HTML -> 200 & tersimpan identik sbg teks', xssAtt.status() === 200 && xssAttData?.description === xssDesc, `status=${xssAtt.status()}`);

    report.step('[API] 6.5 PUT picture dgn empPicture: null');
    const nullPic = await req.put(pictureApi, { data: { empPicture: null } });
    report.check('6.5 [U117] PUT picture empPicture: null -> 422', nullPic.status() === 422, `status=${nullPic.status()}`);

    report.step('[API] 5.2-PrivEsc ESS upload foto sendiri dgn field privilese asing');
    const privEsc = await req.put(pictureApi, { data: pictureBody(`QaPhotoPriv${s}.png`, 'priv content', { isAdmin: true, userRoleId: 1 }) });
    report.check('5.2-PrivEsc [U117] ESS upload foto sendiri + field asing (isAdmin/userRoleId) -> 422 ditolak (skema ketat)', privEsc.status() === 422, `status=${privEsc.status()}`);

    // ---------------------------------------------------------------- API: 4.2 / 4.7 concurrency
    report.step('[API] 4.2 Double-submit & 4.7 Konkurensi picture');
    const [d1, d2] = await Promise.all([req.put(pictureApi, { data: pictureBody(`QaPhotoDbl${s}.png`, 'dbl content') }), req.put(pictureApi, { data: pictureBody(`QaPhotoDbl${s}.png`, 'dbl content') })]);
    report.check('4.2 [U117] 2 PUT picture identik nyaris bersamaan -> tidak ada 500', d1.status() < 500 && d2.status() < 500, `status1=${d1.status()} status2=${d2.status()}`);
    const [cA, cB] = await Promise.all([req.put(pictureApi, { data: pictureBody(`QaPhotoConcA${s}.png`, 'concA content') }), req.put(pictureApi, { data: pictureBody(`QaPhotoConcB${s}.png`, 'concB content') })]);
    report.check('4.7 [U117] 2 PUT picture nilai berbeda nyaris bersamaan -> tidak ada 500', cA.status() < 500 && cB.status() < 500, `A=${cA.status()} B=${cB.status()}`);
    const afterConc = ((await (await req.get(pictureApi)).json().catch(() => ({}))) as { data?: Picture }).data;
    report.check('4.7 [U117] Setelah konkurensi, foto akhir = salah satu dari 2 file yg dikirim (bukan korup/gabung)', afterConc?.filename === `QaPhotoConcA${s}.png` || afterConc?.filename === `QaPhotoConcB${s}.png`, `filename akhir=${afterConc?.filename}`);

    report.step('[API] 5.5 Rate limiting / brute force (5 upload attachment cepat)');
    const rapid = await Promise.all(Array.from({ length: 5 }, (_, i) => req.post(attachmentApi, { data: attBody(`QaAttRapid${s}_${i}.pdf`, '') })));
    const rapidOk = rapid.every((r) => r.status() === 200);
    const rapidIds = (await Promise.all(rapid.map((r) => r.json().catch(() => ({}))))).map((j) => (j as { data?: Attachment }).data?.id).filter((v): v is number => !!v);
    createdAttachmentIds.push(...rapidIds);
    report.check('5.5 [U117] 5 upload attachment berurutan cepat -> semua 200, tidak ada rate limit/429 (dicatat sbg finding, bukan bug)', rapidOk, `status=${rapid.map((r) => r.status()).join(',')}`);
    report.finding('[U117] Rate limiting pada upload Attachment/Profile Picture', 'Tidak ada pembatasan laju pd endpoint POST attachments -- 5 upload berurutan cepat semuanya diterima 200. Pola konsisten dgn temuan serupa di Immigration & Report-to -- endpoint internal ber-sesi, tidak diperlakukan sbg bug tersendiri.');

    // ---------------------------------------------------------------- UI: 4.3 / 4.5 / 8.4
    report.step('[ESS UI] Ganti foto via Change Profile Picture -> toast/konfirmasi, Back lalu Forward (4.3)');
    await essPage.goto(`/web/index.php/pim/viewPhotograph/empNumber/${empNumber}`);
    const fileInput1 = essPage.locator('input[type="file"]');
    await fileInput1.setInputFiles({ name: `QaPhotoUi1${s}.png`, mimeType: 'image/png', buffer: Buffer.from('ui save 1 content') });
    const [ui1Resp] = await Promise.all([
      essPage.waitForResponse((r) => r.url().includes('/picture') && r.request().method() === 'PUT', { timeout: 20_000 }),
      essPage.getByRole('button', { name: 'Save' }).click({ timeout: 15_000 }),
    ]);
    report.check('[kontrol] [U117] Save ganti foto (UI) -> PUT 200', ui1Resp.status() === 200, `status=${ui1Resp.status()}`);
    const confirm1Text = await essPage.locator('.oxd-toast, .oxd-text--toast-message').first().textContent().catch(() => null);
    await essPage.goBack().catch(() => null);
    await essPage.goForward().catch(() => null);
    await essPage.waitForLoadState('load').catch(() => null);
    report.check('4.3 [U117] Browser Back lalu Forward setelah ganti foto -> halaman termuat normal (tidak error)', essPage.url().includes('viewPhotograph') || essPage.url().includes('viewPersonalDetails'), `url=${essPage.url()}`);

    report.step('[ESS UI] Koneksi putus saat Save ganti foto (4.5)');
    await essPage.goto(`/web/index.php/pim/viewPhotograph/empNumber/${empNumber}`);
    const fileInput2 = essPage.locator('input[type="file"]');
    await fileInput2.setInputFiles({ name: `QaPhotoUi2${s}.png`, mimeType: 'image/png', buffer: Buffer.from('ui save 2 content') });
    await dropConnectionDuringSave(essPage, '**/picture', async () => { await essPage.getByRole('button', { name: 'Save' }).click({ timeout: 15_000 }).catch(() => {}); });
    report.check('4.5 [U117] Koneksi putus saat Save ganti foto -> halaman tidak crash (tetap di Change Profile Picture atau kembali normal)', essPage.url().includes('viewPhotograph') || essPage.url().includes('viewPersonalDetails'), `url=${essPage.url()}`);
    // The aborted request can leave the SPA's component stuck (a saving/disabled overlay that a
    // same-URL goto() does not clear -- Vue Router does not remount on a no-op route change,
    // same family as BG-199 "stuck spinner forever"). A full reload resets client-side state
    // before the next UI save, confirmed necessary live (without it, the next Save click hangs
    // on actionability until the global test timeout).
    await essPage.reload().catch(() => null);

    report.step('[ESS UI] Ganti foto kedua utk 8.4 konsistensi pesan sukses');
    await essPage.goto(`/web/index.php/pim/viewPhotograph/empNumber/${empNumber}`);
    const fileInput3 = essPage.locator('input[type="file"]');
    await fileInput3.setInputFiles({ name: `QaPhotoUi3${s}.png`, mimeType: 'image/png', buffer: Buffer.from('ui save 3 content') });
    const [ui2Resp] = await Promise.all([
      essPage.waitForResponse((r) => r.url().includes('/picture') && r.request().method() === 'PUT', { timeout: 20_000 }),
      essPage.getByRole('button', { name: 'Save' }).click({ timeout: 15_000 }),
    ]);
    report.check('[kontrol] [U117] Save ganti foto kedua (UI) -> PUT 200', ui2Resp.status() === 200, `status=${ui2Resp.status()}`);
    const confirm2Text = await essPage.locator('.oxd-toast, .oxd-text--toast-message').first().textContent().catch(() => null);
    report.check('8.4 [U117] Pesan sukses ganti foto konsisten antar 2x Save', !!confirm1Text && !!confirm2Text && confirm1Text === confirm2Text, `confirm1="${confirm1Text}" confirm2="${confirm2Text}"`);

    report.step('4.8 Perilaku non-intuitif');
    report.finding('4.8 [U117] Behavior non-obvious', 'Attachments & Profile Picture: PUT picture bersifat UPDATE/replace (1 foto per karyawan, bukan daftar) -- berbeda dari Attachments yg APPEND (banyak record per karyawan); privilege-escalation field asing pd picture ditolak skema ketat (422), konsisten dgn PIM Admin-side (TC-PIM-PHOTO-API-02); tidak ditemukan behavior non-intuitif baru lainnya.');
    report.finding('Struktur list Attachments (1.6)', 'Verifikasi live (Admin\'s own My Info, 1 Des 2026): tabel Attachments pd Personal Details tidak punya search/filter/sort input apa pun, hanya tombol Add & hitungan "(N) Record Found". Kode 1.6 tetap GAP scr STRUKTURAL (bukan ditutup via TC di sini), konsisten dgn limitasi yg sama di PIM & My Info Immigration.');

    if (createdAttachmentIds.length) await req.delete(attachmentApi, { data: { ids: createdAttachmentIds } }).catch(() => null);
  } finally {
    await close();
  }
  report.print();
});
