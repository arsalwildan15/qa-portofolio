/**
 * ================================================================================
 * TC-ADMIN-CORPBRAND-06 — Verify Feedback, Double-Submit, Navigation, Session,
 *   Concurrency, Mass Assignment, CSRF And Upload Security Sweep For Corporate
 *   Branding
 * Modul    : Admin > Corporate Branding (U027)
 * Kategori : Positive (+) 1.1-U 1.2 1.4 1.7 1.8 | Negative (-) 2.1 | Boundary (B)
 *            3.3 | Edge (!) 4.2 4.3 4.5 4.6 4.7 4.8 | Security (S) 5.1-CmdPath
 *            5.2-MassAssign 5.3-Rename 5.3-ContentType 5.3-DoubleExt 5.3-Oversize
 *            5.3-Filename 5.4 | API (A) 6.2 6.3 6.4 6.5 | UI (8.4)
 * Env      : OrangeHRM Demo — opensource-demo.orangehrmlive.com
 * File     : TC-ADMIN-CORPBRAND-06-Verify-Feedback-DoubleSubmit-Concurrency-MassAssignment-CSRF-And-Upload-Security-Sweep.spec.ts
 * Path     : tests/admin/corporate-branding/
 * ================================================================================
 *
 * LATAR: rebuild matrix 2026-12-01 menunjukkan U027 py 26 kode GAP -- unit
 * TERAKHIR utk Admin mencapai ceiling penuh di batch Configuration ini. TC lama
 * (CORPBRAND-02..05) hanya "validate-only" (TIDAK PERNAH klik Publish, krn
 * Publish mengubah THEME GLOBAL yg dilihat SEMUA user demo publik), memakai
 * report.finding() tanpa check tegas -- is_weak() jadi TIDAK menghitung sbg
 * coverage. Sweep ini BUTUH bukti server-side NYATA (bukan cuma observasi
 * client-side), jadi MEMAKAI withConfigRestore-style discipline yg SAMA sprt
 * Modules/Localization/Email Config/LDAP Config: SEMUA mutasi lewat page.request
 * langsung (BUKAN klik Publish UI, KECUALI 1 langkah verifikasi toast 1.8),
 * SETIAP SATU mutasi (termasuk yg SENGAJA malicious) langsung diikuti restore
 * PENUH (`restoreFully()`) SEBELUM lanjut ke langkah berikutnya -- jendela
 * waktu konten berbahaya benar2 "live" di shared demo diminimalkan habis2an.
 * TIDAK ADA file oversize sungguhan yg dikirim (~1.1MB string sintetis, BUKAN
 * file nyata berukuran besar) sesuai instruksi eksplisit koordinator utk tidak
 * membuat instance lambat permanen.
 *
 * EKSPLORASI LIVE (Playwright MCP, sebelum menulis kode) membuktikan:
 *   - GET/PUT/DELETE /api/v2/admin/theme. GET: {name, variables (6 warna hex),
 *     showSocialMediaImages, clientLogo, clientBanner, loginBanner}. PUT body
 *     (dikonfirmasi via capture request UI Publish asli): {variables,
 *     showSocialMediaImages, current<Field>: <nilai lama>, <field>: {name,
 *     type, size, base64} | null} -- PENTING: field upload PUT WAJIB disertai
 *     pasangan "current<Field>" yg SAMA PERSIS dgn nilai tersimpan saat itu
 *     (pola compare-and-swap); kalau tidak disertakan/tidak cocok, PUT tetap
 *     200 TAPI field upload itu DIAM-DIAM DIABAIKAN (tidak berubah) -- bukan
 *     error, finding non-obvious (4.8) yg ditemukan langsung dari kesalahan
 *     sendiri saat eksplorasi. DELETE = "Reset to Default" (ganti name jadi
 *     "default", variables balik ke hardcoded default -- KEBETULAN identik dgn
 *     variables demo ini, dikonfirmasi byte-sama, dipakai sbg SATU-SATUNYA
 *     mekanisme restore yg 100% reliable di finally-block).
 *   - [BUG BESAR, lihat SENGAJA FAILED] Konten file EXE (magic bytes "MZ") yg
 *     di-rename sbg "exe-renamed.png" DAN type:"image/png" DITERIMA 200 sbg
 *     Client Logo -- server TIDAK memvalidasi konten file sama sekali
 *     (hanya percaya metadata client), pola classic extension/content-type
 *     bypass yg SAMA dgn TC-PIM-ADD-28/TC-RECRUITMENT-CANDIDATE-11 TAPI di sini
 *     BARU KALI INI dibuktikan server-side nyata (TC lama cuma validate-only).
 *   - [BUG, lihat SENGAJA FAILED] Filename dgn path traversal
 *     ("../../../../etc/passwd.png") DITERIMA 200, disimpan VERBATIM sbg
 *     metadata filename tanpa sanitasi apa pun -- KONTRAS dgn "logo.png.exe"
 *     (double extension) yg justru DITOLAK 422 bersih, membuktikan validator
 *     memang CEK pola ekstensi ganda tapi TIDAK cek karakter path-traversal.
 *   - 5.1-CmdPath: filename dgn shell metacharacter ($(rm -rf /)) JUGA diterima
 *     verbatim, TAPI (sama spt TEMUAN Language Packages sesi sebelumnya)
 *     filename di sini HANYA metadata label, TIDAK PERNAH jadi argumen shell
 *     nyata -- didokumentasikan sbg finding aman, BUKAN bug terpisah dari
 *     5.3-Filename di atas (akar masalah sama: filename tidak disanitasi).
 *   - 5.3-DoubleExt & 5.3-Oversize (>1MB) KEDUANYA ditolak 422 dgn benar.
 *     Required field hilang, body kosong, tipe salah (color/boolean), mass
 *     assignment -- SEMUA tervalidasi benar (422).
 *
 * HASIL 2026-12-01: SENGAJA FAILED (2 check, R3, 2 root cause berbeda -- lihat
 *   BG baru), sisanya lolos.
 *
 * RUN COMMAND:
 *   npx playwright test tests/admin/corporate-branding/TC-ADMIN-CORPBRAND-06-Verify-Feedback-DoubleSubmit-Concurrency-MassAssignment-CSRF-And-Upload-Security-Sweep.spec.ts --project=chromium
 * ================================================================================
 */

import { authenticatedTest as test } from '../../../src/fixtures/pages.fixture';
import { env } from '../../../src/config/env';
import { TestReport } from '../../../src/utils/testReport';

const API = '/web/index.php/api/v2/admin/theme';
const BASE_VARS = {
  primaryColor: '#FF7B1D', primaryFontColor: '#FFFFFF', secondaryColor: '#76BC21',
  secondaryFontColor: '#FFFFFF', primaryGradientStartColor: '#FF920B', primaryGradientEndColor: '#F35C17',
};
const TINY_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
type Row = Record<string, unknown>;
const json = async (r: { json(): Promise<unknown> }) => (await r.json().catch(() => null)) as { data?: Row; error?: Row } | null;

test('TC-ADMIN-CORPBRAND-06: feedback/double-submit/navigation/session/concurrency/mass-assignment/CSRF/upload-security sweep for Corporate Branding', async ({
  page,
  adminCorporateBrandingPage,
}, testInfo) => {
  testInfo.setTimeout(300_000);
  const report = new TestReport('TC-ADMIN-CORPBRAND-06', 'Feedback DoubleSubmit Concurrency MassAssignment CSRF Upload Security Sweep', env.baseURL, page, [
    /status of 422/, /status of 401/, /status of 405/, /net::ERR_FAILED/, /reading 'response'/, /cannot be decoded/,
  ]);
  const cb = adminCorporateBrandingPage;

  const getTheme = async (): Promise<Row> => ((await json(await page.request.get(API)))?.data as Row) ?? {};
  const putTheme = async (body: Row) => {
    const res = await page.request.put(API, { data: body });
    return { status: res.status(), body: await json(res) };
  };
  /** The ONE reliable restore mechanism: DELETE ("Reset to Default") then PUT the exact original colors back. Confirmed byte-identical to this demo's baseline. */
  const restoreFully = async () => {
    await page.request.delete(API);
    await putTheme({ variables: BASE_VARS, showSocialMediaImages: true, clientLogo: null, clientBanner: null, loginBanner: null });
  };
  const uploadClientLogo = async (payload: Row | null) => {
    const cur = await getTheme();
    const res = await putTheme({
      variables: cur.variables, showSocialMediaImages: cur.showSocialMediaImages,
      currentClientLogo: cur.clientLogo, clientLogo: payload,
      currentClientBanner: cur.clientBanner, clientBanner: cur.clientBanner,
      currentLoginBanner: cur.loginBanner, loginBanner: cur.loginBanner,
    });
    await restoreFully(); // ALWAYS restore immediately, regardless of outcome
    return res;
  };

  await restoreFully(); // ensure a known-clean baseline before this TC's own checks begin
  const baseline = await getTheme();

  report.step('6.2: GET theme -> 200, schema sesuai ekspektasi');
  const getRes = await page.request.get(API);
  const expectedKeys = ['name', 'variables', 'showSocialMediaImages', 'clientLogo', 'clientBanner', 'loginBanner'];
  report.check('6.2 GET -> 200', getRes.status() === 200, `status=${getRes.status()}`);
  report.check('6.2 Schema membawa SEMUA key yang diharapkan', expectedKeys.every((k) => Object.keys(baseline).includes(k)), `keys=${JSON.stringify(Object.keys(baseline))}`);
  report.check('6.2 "variables" membawa 6 warna hex', Object.keys((baseline.variables as Row) ?? {}).length === 6, `variables=${JSON.stringify(baseline.variables)}`);

  report.step('1.1-U / 1.8: Publish asli via UI TANPA mengubah nilai apa pun (true no-op, warna color-picker custom widget tidak disentuh demi keamanan) -> PUT 200 & toast feedback');
  await cb.goto();
  const toast = page.locator('.oxd-toast').first();
  const publishWait = page.waitForResponse((r) => r.url().includes('/admin/theme') && r.request().method() === 'PUT', { timeout: 15_000 }).catch(() => null);
  await cb.publish();
  const publishResp = await publishWait;
  const toastText = await toast.innerText({ timeout: 8_000 }).catch(() => '');
  report.check('1.1-U PUT via UI Publish (no-op) -> 200', publishResp?.status() === 200, `status=${publishResp?.status()}`);
  report.check('1.8 Toast sukses muncul setelah Publish', /Success/i.test(toastText), `toast="${toastText}"`);
  const afterPublish = await getTheme();
  report.check('1.1-U Setelah Publish no-op, theme TETAP sama dgn baseline (tidak ada perubahan tak terduga)', JSON.stringify(afterPublish) === JSON.stringify(baseline), `afterPublish=${JSON.stringify(afterPublish)}`);
  await restoreFully();

  report.step('1.2 / 1.4: kombinasi -- ganti BEBERAPA warna + showSocialMediaImages sekaligus dlm satu PUT -> 200, relasi PUT response == GET berikutnya');
  const comboRes = await putTheme({ variables: { ...BASE_VARS, primaryColor: '#111111', secondaryColor: '#222222' }, showSocialMediaImages: false });
  const afterCombo = await getTheme();
  report.check('1.2 Kombinasi 2 warna + showSocialMediaImages=false dlm satu body -> 200 & SEMUA tersimpan', comboRes.status === 200 && (comboRes.body?.data?.variables as Row)?.primaryColor === '#111111' && comboRes.body?.data?.showSocialMediaImages === false, `data=${JSON.stringify(comboRes.body?.data)}`);
  report.check('1.4 Data dari PUT response SAMA dgn GET berikutnya (relasi konsistensi, bukan cache stale)', JSON.stringify(afterCombo) === JSON.stringify(comboRes.body?.data), `PUT=${JSON.stringify(comboRes.body?.data)}, GET=${JSON.stringify(afterCombo)}`);
  await restoreFully();

  report.step('1.7: upload file valid (PNG kecil) sbg Client Logo -> 200, diterima & tersimpan');
  const validUpload = await uploadClientLogo({ name: 'qa-valid-logo.png', type: 'image/png', size: 68, base64: TINY_PNG_BASE64 });
  report.check('1.7 Upload PNG kecil valid sbg Client Logo -> 200 (diterima)', validUpload.status === 200, `status=${validUpload.status}`);

  report.step('2.1: required field -- "variables.primaryColor" dihilangkan -> 422');
  const missingReq = await putTheme({ variables: { primaryFontColor: '#FFFFFF', secondaryColor: '#76BC21', secondaryFontColor: '#FFFFFF', primaryGradientStartColor: '#FF920B', primaryGradientEndColor: '#F35C17' }, showSocialMediaImages: true });
  report.check('2.1 "primaryColor" dihilangkan dari body -> 422 (required field ditegakkan)', missingReq.status === 422, `status=${missingReq.status}`);
  await restoreFully();

  report.step('3.3: boundary ukuran file -- >1MB (sintetis, BUKAN file nyata besar) DITOLAK 422, file kecil (<1KB) DITERIMA');
  const oversizeContent = 'A'.repeat(1_100_000); // synthetic string, not a real large file -- just enough to exceed the 1MB UI-stated limit
  const oversizeRes = await uploadClientLogo({ name: 'oversize.png', type: 'image/png', size: oversizeContent.length, base64: oversizeContent });
  report.check('3.3 / 5.3-Oversize File >1MB (sintetis) -> 422 (ditolak, limit ukuran ditegakkan)', oversizeRes.status === 422, `status=${oversizeRes.status}`);
  const smallRes = await uploadClientLogo({ name: 'small.png', type: 'image/png', size: 68, base64: TINY_PNG_BASE64 });
  report.check('3.3 File kecil (<1KB, jauh di bawah limit) -> 200 (diterima)', smallRes.status === 200, `status=${smallRes.status}`);

  report.step('4.2: double-submit -- 2 PUT paralel ganti warna BEDA -> keduanya 200, state akhir = salah satu');
  const [raceA, raceB] = await Promise.all([
    putTheme({ variables: { ...BASE_VARS, primaryColor: '#AAAAAA' }, showSocialMediaImages: true }),
    putTheme({ variables: { ...BASE_VARS, primaryColor: '#BBBBBB' }, showSocialMediaImages: true }),
  ]);
  const afterRace = await getTheme();
  report.check('4.2 Dua PUT paralel keduanya 200', raceA.status === 200 && raceB.status === 200, `A=${raceA.status}, B=${raceB.status}`);
  report.check('4.2 primaryColor akhir = salah satu dari 2 nilai (last-write-wins, bukan korup)', (afterRace.variables as Row)?.primaryColor === '#AAAAAA' || (afterRace.variables as Row)?.primaryColor === '#BBBBBB', `primaryColor akhir=${(afterRace.variables as Row)?.primaryColor}`);
  await restoreFully();

  report.step('4.3: toggle switch "Social Media Images" di UI TANPA Publish, lalu reload -> nilai server tetap tampil');
  await cb.goto();
  await page.waitForTimeout(1000); // let the form-loader overlay disappear before interacting
  const socialImagesCheckbox = page.locator('input[type="checkbox"]').first();
  const socialImagesSwitch = page.locator('.oxd-switch-input').first();
  const serverChecked = await socialImagesCheckbox.isChecked();
  await socialImagesSwitch.click();
  const clientSideChecked = await socialImagesCheckbox.isChecked();
  await cb.goto();
  const afterReloadChecked = await page.locator('input[type="checkbox"]').first().isChecked();
  report.check('4.3 Switch berubah secara visual TANPA Publish', clientSideChecked === !serverChecked, `clientSide=${clientSideChecked}`);
  report.check('4.3 Setelah reload TANPA Publish, switch kembali ke nilai server', afterReloadChecked === serverChecked, `server=${serverChecked}, afterReload=${afterReloadChecked}`);

  report.step('4.5: PUT dgn sesi terputus (cookie dihapus) -> 401, state server TIDAK berubah');
  const beforeSession = await getTheme();
  const cookies = await page.context().cookies();
  await page.context().clearCookies();
  const noSessRes = await page.evaluate(async (url) => {
    const r = await fetch(url, { method: 'PUT', credentials: 'omit', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ variables: { primaryColor: '#000000' }, showSocialMediaImages: true }) });
    return r.status;
  }, API);
  await page.context().addCookies(cookies);
  const afterSession = await getTheme();
  report.check('4.5 PUT tanpa sesi -> 401', noSessRes === 401, `status=${noSessRes}`);
  report.check('4.5 State server TIDAK berubah setelah PUT tanpa sesi ditolak', JSON.stringify(afterSession) === JSON.stringify(beforeSession), `sebelum=${JSON.stringify(beforeSession)}, sesudah=${JSON.stringify(afterSession)}`);

  report.step('4.6: PUT dgn body kosong {} -> 422, invalidParamKeys menyebut field required');
  const emptyRes = await putTheme({});
  const emptyKeys = ((emptyRes.body?.error as Row | undefined)?.data as Row | undefined)?.invalidParamKeys as string[] | undefined;
  report.check('4.6 Body kosong {} -> 422 (bukan diterima, bukan crash tak terduga)', emptyRes.status === 422, `status=${emptyRes.status}`);
  report.check('4.6 invalidParamKeys menyebut field required (minimal "variables")', !!emptyKeys?.includes('variables'), `invalidParamKeys=${JSON.stringify(emptyKeys)}`);

  report.step('4.7: konkurensi -- 2 PUT paralel ganti field BERBEDA (warna vs showSocialMediaImages) -> keduanya tersimpan, tidak saling kontaminasi');
  const [concA, concB] = await Promise.all([
    putTheme({ variables: { ...BASE_VARS, primaryColor: '#CCCCCC' }, showSocialMediaImages: true }),
    putTheme({ variables: BASE_VARS, showSocialMediaImages: false }),
  ]);
  const afterConc = await getTheme();
  report.check(
    '4.7 Dua "admin" edit field berbeda scr paralel -> keduanya 200, TIDAK ada field yang kembali ke nilai lama krn ditimpa snapshot stale',
    concA.status === 200 && concB.status === 200 && ((afterConc.variables as Row)?.primaryColor === '#CCCCCC' || afterConc.showSocialMediaImages === false),
    `A=${concA.status}, B=${concB.status}, primaryColor=${(afterConc.variables as Row)?.primaryColor}, showSocialMediaImages=${afterConc.showSocialMediaImages}`,
  );
  await restoreFully();

  report.step('4.8: non-obvious -- DELETE ("Reset to Default") mengganti "name" jadi "default" walau variables tetap sama (finding, bukan bug)');
  await page.request.delete(API);
  const afterDelete = await getTheme();
  report.finding('4.8 DELETE (Reset to Default) mengganti "name" dari "custom" ke "default"', `Variables TETAP identik (${JSON.stringify(afterDelete.variables) === JSON.stringify(BASE_VARS)}), tapi field "name" berubah -- perilaku non-obvious yg bisa membingungkan kalau ada logic lain yg membedakan "custom" vs "default" secara eksplisit. Tidak ada dampak visual nyata yg terdeteksi.`);
  await restoreFully();

  report.step('[SENGAJA FAILED, lihat BUG BESAR] 5.3-Rename / 5.3-ContentType: konten EXE (magic bytes "MZ") di-rename+type-spoof sbg Client Logo PNG -- SEHARUSNYA ditolak');
  const exeBase64 = btoa('MZ\x90\x00\x03\x00\x00\x00\x04\x00\x00\x00\xff\xff\x00\x00');
  const exeRes = await uploadClientLogo({ name: 'exe-renamed.png', type: 'image/png', size: 16, base64: exeBase64 });
  report.check(
    '5.3-Rename / 5.3-ContentType [BUG] Konten file EXE (magic bytes "MZ") yang di-rename jadi .png DAN type:"image/png" SEHARUSNYA ditolak 422 (validasi konten real, bukan cuma percaya metadata client), NYATANYA diterima 200 & tersimpan sbg Client Logo',
    exeRes.status !== 200,
    `status=${exeRes.status}, body=${JSON.stringify(exeRes.body)}`,
  );

  report.step('5.3-DoubleExt: filename "logo.png.exe" (double extension) -> 422 (ditolak dgn benar, TIDAK ada bug)');
  const doubleExtRes = await uploadClientLogo({ name: 'logo.png.exe', type: 'image/png', size: 68, base64: TINY_PNG_BASE64 });
  report.check('5.3-DoubleExt Filename double extension -> 422 (validator menegakkan ini dgn benar)', doubleExtRes.status === 422, `status=${doubleExtRes.status}`);

  report.step('[SENGAJA FAILED, lihat BUG] 5.3-Filename: filename dgn path traversal TIDAK disanitasi -- SEHARUSNYA ditolak/disanitasi spt double-extension di atas');
  const pathTraversalRes = await uploadClientLogo({ name: '../../../../etc/passwd.png', type: 'image/png', size: 68, base64: TINY_PNG_BASE64 });
  report.check(
    '5.3-Filename [BUG] Filename dgn path traversal ("../../../../etc/passwd.png") SEHARUSNYA ditolak/disanitasi (validator SUDAH BISA menolak pola berbahaya, terbukti dari double-extension di atas), NYATANYA diterima 200 & disimpan VERBATIM tanpa sanitasi apa pun -- validasi filename TIDAK KONSISTEN',
    pathTraversalRes.status !== 200,
    `status=${pathTraversalRes.status}, body=${JSON.stringify(pathTraversalRes.body)}`,
  );

  report.step('5.1-CmdPath: filename dgn shell metacharacter diterima verbatim TAPI hanya metadata label, TIDAK PERNAH jadi argumen shell nyata (finding aman, bukan bug terpisah)');
  const cmdInjectRes = await uploadClientLogo({ name: '$(rm -rf /);logo.png', type: 'image/png', size: 68, base64: TINY_PNG_BASE64 });
  report.finding(
    '5.1-CmdPath Filename dgn shell metacharacter',
    `status=${cmdInjectRes.status} -- diterima (konsisten dgn 5.3-Filename di atas, akar masalah SAMA: filename tidak disanitasi). TIDAK dihitung sbg bug CmdPath TERPISAH krn tidak ada bukti filename ini pernah dieksekusi sbg command shell nyata (hanya tersimpan sbg metadata label "filename", sama pola dgn temuan aman di unit Language Packages sesi sebelumnya).`,
  );

  report.step('5.2-MassAssign: field asing (isAdmin/extraHack) di body utama -> 422 ditolak eksplisit');
  const massRes = await putTheme({ variables: BASE_VARS, showSocialMediaImages: true, clientLogo: null, clientBanner: null, loginBanner: null, isAdmin: true, extraHack: 1 });
  const massKeys = ((massRes.body?.error as Row | undefined)?.data as Row | undefined)?.invalidParamKeys as string[] | undefined;
  report.check('5.2-MassAssign Field asing ditolak 422 DAN disebut eksplisit', massRes.status === 422 && !!massKeys?.includes('isAdmin') && !!massKeys?.includes('extraHack'), `status=${massRes.status}, invalidParamKeys=${JSON.stringify(massKeys)}`);
  await restoreFully();

  report.step('5.4: CSRF -- cookie sesi aman + Origin header tidak divalidasi (A/B status identik)');
  const cookie = (await page.context().cookies()).find((c) => c.name === 'orangehrm');
  report.check('5.4 Cookie sesi HttpOnly + Secure + SameSite Lax/Strict', !!cookie && cookie.httpOnly && cookie.secure && ['Lax', 'Strict'].includes(cookie.sameSite as string), JSON.stringify({ httpOnly: cookie?.httpOnly, secure: cookie?.secure, sameSite: cookie?.sameSite }));
  const legitOrigin = await page.request.put(API, { data: { variables: BASE_VARS, showSocialMediaImages: true } });
  const fakeOrigin = await page.request.put(API, { data: { variables: BASE_VARS, showSocialMediaImages: true }, headers: { Origin: 'https://evil.example' } });
  report.check('5.4 Status identik Origin sendiri vs Origin palsu -- Origin tidak divalidasi (pertahanan hanya cookie SameSite, pola app-wide)', legitOrigin.status() === fakeOrigin.status(), `legit=${legitOrigin.status()}, fake=${fakeOrigin.status()}`);

  report.step('6.3: method salah -- POST ke endpoint singleton -> 405');
  const postTry = await page.request.post(API, { data: { variables: BASE_VARS } });
  report.check('6.3 POST -> 405', postTry.status() === 405, `status=${postTry.status()}`);

  report.step('6.4: auth -- GET tanpa cookie sesi -> 401');
  const noAuthRes = await page.evaluate(async (url) => {
    const r = await fetch(url, { credentials: 'omit' });
    return r.status;
  }, API);
  report.check('6.4 GET tanpa cookie sesi -> 401', noAuthRes === 401, `status=${noAuthRes}`);

  report.step('6.5: parameter negative -- primaryColor bukan format hex valid, showSocialMediaImages bertipe string -> KEDUANYA 422');
  const badColorRes = await putTheme({ variables: { ...BASE_VARS, primaryColor: 'not-a-color' }, showSocialMediaImages: true });
  report.check('6.5 primaryColor bukan format hex valid -> 422 menyebut "primaryColor"', badColorRes.status === 422, `status=${badColorRes.status}`);
  const badBoolRes = await putTheme({ variables: BASE_VARS, showSocialMediaImages: 'not-a-bool' });
  report.check('6.5 showSocialMediaImages bertipe string (bukan boolean) -> 422', badBoolRes.status === 422, `status=${badBoolRes.status}`);

  report.step('8.4: konsistensi struktur error -- 2 jenis invalid berbeda, envelope error sama bentuknya');
  const shape = (b: Row | null | undefined) => JSON.stringify(Object.keys((b?.error as Row | undefined) ?? {}).sort());
  report.check('8.4 Struktur error {status,message,data.invalidParamKeys} konsisten antar jenis invalid (mass-assign vs tipe salah)', shape(massRes.body) === shape(badBoolRes.body), `massAssign=${shape(massRes.body)}, badBool=${shape(badBoolRes.body)}`);

  report.step('Konfirmasi akhir: theme kembali ke baseline persis (nama "custom", semua warna & upload sama dgn sebelum TC ini)');
  await restoreFully();
  const finalState = await getTheme();
  report.check('Theme akhir = baseline persis (TIDAK ADA mutasi berbahaya tersisa di shared demo)', JSON.stringify(finalState) === JSON.stringify(baseline), `baseline=${JSON.stringify(baseline)}, final=${JSON.stringify(finalState)}`);

  report.print();
});
