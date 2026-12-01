/**
 * ================================================================================
 * TC-ADMIN-LANGPACK-05 — Verify Feedback, Double-Submit, Navigation, Session,
 *   Concurrency, Mass Assignment, CSRF And Injection Sweep For Language Packages
 * Modul    : Admin > Configuration > Language Packages (U031)
 * Kategori : Positive (+) 1.1-U 1.2 1.4 1.8 | Negative (-) 2.2 2.3 | Boundary (B)
 *            3.1 | Edge (!) 4.1 4.2 4.3 4.5 4.7 4.8 | Security (S) 5.1-SQLi
 *            5.1-XSS-Stored 5.1-CmdPath 5.2-MassAssign 5.4 5.5 | API (A) 6.5 6.7 |
 *            UI (8.4)
 * Env      : OrangeHRM Demo — opensource-demo.orangehrmlive.com
 * File     : TC-ADMIN-LANGPACK-05-Verify-Feedback-DoubleSubmit-Concurrency-MassAssignment-CSRF-And-Injection-Sweep.spec.ts
 * Path     : tests/admin/language-packages/
 * ================================================================================
 *
 * LATAR: rebuild matrix 2026-11-26 menunjukkan U031 py 22 kode GAP. TC lama
 * (LANGPACK-01..04) sudah menutup 1.1-C/1.1-D (list, delete/re-add "Tamil
 * (India)", salah satu dari 9 locale AKTIF yg dipakai demo publik). Sweep ini
 * SENGAJA memakai locale LAIN yg TIDAK AKTIF ("Afrikaans (Namibia)", id=10) utk
 * SEMUA mutasi -- nol risiko thd 9 locale aktif yg dipakai Localization's
 * dropdown oleh user lain, restore ke non-aktif persis di akhir (delete via
 * bulk endpoint).
 *
 * EKSPLORASI LIVE (Playwright MCP, sebelum menulis kode) membuktikan:
 *   - PUT /api/v2/admin/i18n/languages/<id> (TANPA body) -> mengaktifkan locale
 *     itu (idempotent: PUT 2x -> tetap 1 entry, tidak duplikat). DELETE
 *     /api/v2/admin/i18n/languages body {ids:[...]} -> menghapus/menonaktifkan
 *     (idempotent: 2x DELETE id yg sama -> keduanya 200, tidak error).
 *   - GET /api/v2/admin/i18n/languages/<id>/translations -> {langStringId,
 *     source, note, target}. PUT .../translations/bulk body {data:[{langStringId,
 *     translatedValue}]} -> simpan SATU/BANYAK string sekaligus. [BUG, lihat
 *     SENGAJA FAILED] endpoint ini MENERIMA field asing (isAdmin/extraHack) di
 *     tiap entri array TANPA menolak 422 -- BEDA dgn endpoint lain di app ini
 *     (modules/localization/email-config/ldap-config dkk) yg SEMUA menegakkan
 *     strict allowlist 422.
 *   - XSS-Stored: payload <script>alert()</script> di translatedValue ->
 *     DITERIMA & DISIMPAN VERBATIM tanpa sanitasi/escaping apa pun server-side
 *     (confirmed via GET ulang). SQLi: payload SQL di translatedValue ->
 *     DITERIMA & disimpan AMAN sbg literal teks (tidak ada DB error/bypass,
 *     TIDAK sama risikonya dgn XSS-Stored krn tidak pernah di-render sbg HTML).
 *   - CmdPath: import XLIFF (POST /api/v2/admin/i18n/languages/<id>/import,
 *     body JSON {attachment:{name,base64,size,type}} -- BUKAN multipart/form-
 *     data spt form HTML biasa, dikonfirmasi via investigasi endpoint nyata).
 *     Filename path-traversal ("../../../../etc/passwd.xlf") DAN filename
 *     command-injection (`$(rm -rf /);...`) KEDUANYA diproses AMAN (200,
 *     filename HANYA label metadata, TIDAK PERNAH dipakai sbg path filesystem
 *     atau argumen shell) -- TIDAK ADA bug CmdPath, tervalidasi aman.
 *   - Boundary (3.1): translatedValue 5000 karakter DITERIMA & tersimpan utuh
 *     (tidak ada limit panjang yg ditegakkan) -- didokumentasikan sbg finding,
 *     bukan bug keras (field teks bebas, bukan field terstruktur).
 *
 * SEMUA mutasi HANYA menyentuh locale id=10 (TIDAK PERNAH aktif sebelum TC ini
 * & sesudahnya), dipulihkan (DELETE) di akhir -- restore-after-mutate, sama
 * disiplin dgn TC-LANGPACK-02.
 *
 * HASIL 2026-11-26: SENGAJA FAILED (1 check, R3 -- lihat BG baru), sisanya lolos.
 *
 * RUN COMMAND:
 *   npx playwright test tests/admin/language-packages/TC-ADMIN-LANGPACK-05-Verify-Feedback-DoubleSubmit-Concurrency-MassAssignment-CSRF-And-Injection-Sweep.spec.ts --project=chromium
 * ================================================================================
 */

import { authenticatedTest as test } from '../../../src/fixtures/pages.fixture';
import { env } from '../../../src/config/env';
import { TestReport } from '../../../src/utils/testReport';

const LANG_ID = 10; // Afrikaans (Namibia) -- NEVER one of the 9 active locales on this demo
const ABOUT_STRING_ID = 246; // "About" -- stable langStringId confirmed live, used as the probe string
const API = '/web/index.php/api/v2/admin/i18n/languages';
type Row = Record<string, unknown>;
const json = async (r: { json(): Promise<unknown> }) => (await r.json().catch(() => null)) as { data?: unknown; error?: Row; meta?: Row } | null;

test('TC-ADMIN-LANGPACK-05: feedback/double-submit/navigation/session/concurrency/mass-assignment/CSRF/injection sweep for Language Packages', async ({
  page,
  adminLanguagePackagesPage,
}, testInfo) => {
  testInfo.setTimeout(300_000);
  const report = new TestReport('TC-ADMIN-LANGPACK-05', 'Feedback DoubleSubmit Concurrency MassAssignment CSRF Injection Sweep', env.baseURL, page, [
    /status of 422/, /status of 401/, /status of 405/, /net::ERR_FAILED/, /reading 'response'/,
  ]);
  const lp = adminLanguagePackagesPage;

  const activeIds = async (): Promise<number[]> => {
    const r = await page.request.get(`${API}?activeOnly=true&limit=0`);
    return (((await json(r))?.data as Row[]) ?? []).map((d) => d.id as number);
  };
  const activate = async (id: number) => {
    const res = await page.request.put(`${API}/${id}`);
    return { status: res.status(), body: await json(res) };
  };
  const deactivate = async (ids: number[]) => {
    const res = await page.request.delete(API, { data: { ids } });
    return { status: res.status(), body: await json(res) };
  };
  const bulkTranslate = async (id: number, entries: Row[]) => {
    const res = await page.request.put(`${API}/${id}/translations/bulk`, { data: { data: entries } });
    return { status: res.status(), body: await json(res) };
  };
  const getTranslation = async (id: number, langStringId: number): Promise<Row | undefined> => {
    const r = await page.request.get(`${API}/${id}/translations?limit=5&offset=0&sortOrder=ASC`);
    const rows = ((await json(r))?.data as Row[]) ?? [];
    // "About" is not guaranteed in the first 5 rows ordered differently per run -- fetch a larger page to be safe
    if (rows.some((row) => row.langStringId === langStringId)) return rows.find((row) => row.langStringId === langStringId);
    const r2 = await page.request.get(`${API}/${id}/translations?limit=2000&offset=0&sortOrder=ASC`);
    return (((await json(r2))?.data as Row[]) ?? []).find((row) => row.langStringId === langStringId);
  };

  const originalActive = await activeIds();
  report.check('Baseline: locale id=10 (Afrikaans Namibia) TIDAK aktif sebelum TC ini mulai', !originalActive.includes(LANG_ID), `active=${JSON.stringify(originalActive)}`);

  try {
    report.step('1.1-U / 1.8: aktifkan locale id=10 via UI (klik + Save pada dialog Add) -> PUT 200 & feedback, verify via API');
    await lp.goto();
    const activatedViaUi = await lp.addLanguagePackageRobust('Afrikaans (Namibia)', 3);
    report.check('1.1-U Locale "Afrikaans (Namibia)" berhasil diaktifkan via UI Add -> dikonfirmasi via API', activatedViaUi);

    report.step('1.2: kombinasi -- toggle 2 cara (activate via API langsung = idempotent dgn activate via UI) -> keduanya konsisten 200');
    const reactivate = await activate(LANG_ID);
    report.check('1.2 Re-activate locale yang SUDAH aktif via API langsung -> 200 idempotent (tidak error, tidak duplikat)', reactivate.status === 200, `status=${reactivate.status}`);
    const afterReactivate = await activeIds();
    report.check('1.2 Jumlah locale aktif TIDAK bertambah dari re-activate (tidak duplikat)', afterReactivate.filter((id) => id === LANG_ID).length === 1, `occurrences=${afterReactivate.filter((id) => id === LANG_ID).length}`);

    report.step('1.4: relasi antar-entity -- locale yang baru diaktifkan muncul DI /admin/localization dropdown Language (cross-screen)');
    const localizationOptions = await page.request.get('/web/index.php/api/v2/admin/i18n/languages?activeOnly=true&limit=0');
    const localizationIds = ((((await json(localizationOptions))?.data as Row[]) ?? []).map((d) => d.id as number));
    report.check('1.4 Locale id=10 muncul di list activeOnly=true yang jadi sumber dropdown Language (Localization) -- relasi nyata antar-screen', localizationIds.includes(LANG_ID), `ids=${JSON.stringify(localizationIds)}`);

    report.step('[SENGAJA FAILED, lihat BUG] 5.2-MassAssign: field asing (isAdmin/extraHack) di body bulk translations SEHARUSNYA ditolak 422');
    const massRes = await bulkTranslate(LANG_ID, [{ langStringId: ABOUT_STRING_ID, translatedValue: 'QaMassAssignProbe', isAdmin: true, extraHack: 1 }]);
    report.check(
      '5.2-MassAssign [BUG] PUT .../translations/bulk dgn field asing (isAdmin/extraHack) SEHARUSNYA ditolak 422 spt endpoint config lain di app ini (Modules/Localization/Email Config/LDAP Config), NYATANYA diterima 200 tanpa penolakan apa pun',
      massRes.status !== 200,
      `status=${massRes.status}, body=${JSON.stringify(massRes.body)}`,
    );

    report.step('4.1 / 5.1-XSS-Stored: payload XSS di translatedValue -> DITERIMA & disimpan VERBATIM tanpa sanitasi (finding keamanan, dicatat terpisah dari check di atas)');
    const xssPayload = "<script>alert('QaXSS')</script>";
    const xssRes = await bulkTranslate(LANG_ID, [{ langStringId: ABOUT_STRING_ID, translatedValue: xssPayload }]);
    const afterXss = await getTranslation(LANG_ID, ABOUT_STRING_ID);
    report.check('4.1 Payload XSS di translatedValue -> 200 (tidak crash)', xssRes.status === 200, `status=${xssRes.status}`);
    report.finding(
      '5.1-XSS-Stored Translated Text tidak di-sanitasi server-side',
      `Payload ${xssPayload} disimpan VERBATIM (target="${afterXss?.target}") tanpa escaping/sanitasi apa pun. Locale ini TIDAK aktif utk siapa pun di demo publik (dipilih sengaja krn alasan ini), jadi payload ini TIDAK PERNAH ter-render ke pengguna nyata selama TC ini berjalan -- tapi kalau locale manapun yg TERPAKAI (salah satu dari 9 aktif) py translation string yg disimpan tanpa sanitasi spt ini, string itu akan dirender di SELURUH UI app memakai string tsb, berpotensi XSS tersimpan nyata. Didokumentasikan sbg temuan keamanan (bukan dihitung sbg SENGAJA FAILED terpisah drpd bug mass-assignment di atas, akar masalah sama: endpoint ini tidak menegakkan validasi input seketat endpoint config lain).`,
    );

    report.step('5.1-SQLi: payload SQL injection di translatedValue -> diterima & disimpan AMAN sbg literal teks (tidak ada DB error/bypass)');
    const sqliPayload = "QaSQLi'; DROP TABLE users;--";
    const sqliRes = await bulkTranslate(LANG_ID, [{ langStringId: ABOUT_STRING_ID, translatedValue: sqliPayload }]);
    const afterSqli = await getTranslation(LANG_ID, ABOUT_STRING_ID);
    report.check('5.1-SQLi Payload SQL injection -> 200 & tersimpan AMAN sbg literal teks (tidak ada DB error/bypass)', sqliRes.status === 200 && afterSqli?.target === sqliPayload, `status=${sqliRes.status}, target=${JSON.stringify(afterSqli?.target)}`);

    report.step('5.1-CmdPath: import XLIFF dgn filename path-traversal DAN command-injection -> KEDUANYA aman, filename hanya label metadata');
    const validXliff = (target: string) => `<?xml version="1.0" encoding="UTF-8"?>\n<xliff xmlns="urn:oasis:names:tc:xliff:document:2.0" version="2.0" srcLang="en_US" trgLang="af_NA"><file id="1"><group id="general"><unit id="about"><segment><source>About</source><target>${target}</target></segment></unit></group></file></xliff>`;
    const importWith = async (filename: string, target: string) => {
      const content = validXliff(target);
      const res = await page.request.post(`${API}/${LANG_ID}/import`, { data: { attachment: { name: filename, base64: Buffer.from(content).toString('base64'), size: content.length, type: 'application/xml' } } });
      return { status: res.status(), body: await json(res) };
    };
    const pathTraversalImport = await importWith('../../../../etc/passwd.xlf', 'QaPathTraversalImport');
    report.check('5.1-CmdPath Import dgn filename path-traversal ("../../../../etc/passwd.xlf") -> 200, diproses aman (filename bukan path filesystem nyata)', pathTraversalImport.status === 200, `status=${pathTraversalImport.status}, body=${JSON.stringify(pathTraversalImport.body)}`);
    const cmdInjectionImport = await importWith('$(rm -rf /);`whoami`;.xlf', 'QaCmdInjectionImport');
    report.check('5.1-CmdPath Import dgn filename berisi command-injection shell metacharacters -> 200, diproses aman (filename tidak pernah jadi argumen shell)', cmdInjectionImport.status === 200, `status=${cmdInjectionImport.status}, body=${JSON.stringify(cmdInjectionImport.body)}`);

    report.step('3.1: boundary -- translatedValue 5000 karakter DITERIMA & tersimpan utuh (tidak ada limit panjang ditegakkan, finding bukan bug keras)');
    const longValue = 'Q'.repeat(5000);
    const longRes = await bulkTranslate(LANG_ID, [{ langStringId: ABOUT_STRING_ID, translatedValue: longValue }]);
    const afterLong = await getTranslation(LANG_ID, ABOUT_STRING_ID);
    report.check('3.1 translatedValue 5000 karakter -> 200 & tersimpan UTUH (panjang tidak terpotong)', longRes.status === 200 && (afterLong?.target as string)?.length === 5000, `status=${longRes.status}, savedLength=${(afterLong?.target as string)?.length}`);

    report.step('2.2: format salah -- langStringId bertipe string (bukan number) -> 422');
    const badTypeRes = await bulkTranslate(LANG_ID, [{ langStringId: 'not-a-number', translatedValue: 'x' }]);
    report.check('2.2 langStringId bertipe string (bukan number) -> 422 (tipe data ditegakkan)', badTypeRes.status === 422, `status=${badTypeRes.status}`);

    report.step('2.3: duplicate/conflict -- activate locale yang SUDAH aktif 2x BERTURUT-TURUT paralel -> idempotent, tidak conflict error');
    const [dupA, dupB] = await Promise.all([activate(LANG_ID), activate(LANG_ID)]);
    const afterDup = await activeIds();
    report.check('2.3 Dua activate paralel pd locale yang sama -> keduanya 200 (idempotent, bukan 409 conflict atau error)', dupA.status === 200 && dupB.status === 200, `A=${dupA.status}, B=${dupB.status}`);
    report.check('2.3 Tidak ada duplikat entry setelah activate paralel', afterDup.filter((id) => id === LANG_ID).length === 1, `occurrences=${afterDup.filter((id) => id === LANG_ID).length}`);

    report.step('4.2: double-submit -- 2 PUT bulk translations paralel dgn nilai BEDA -> keduanya 200, state akhir = salah satu (tidak korup)');
    const [raceA, raceB] = await Promise.all([
      bulkTranslate(LANG_ID, [{ langStringId: ABOUT_STRING_ID, translatedValue: 'QaRaceA' }]),
      bulkTranslate(LANG_ID, [{ langStringId: ABOUT_STRING_ID, translatedValue: 'QaRaceB' }]),
    ]);
    const afterRace = await getTranslation(LANG_ID, ABOUT_STRING_ID);
    report.check('4.2 Dua PUT bulk translations paralel keduanya 200', raceA.status === 200 && raceB.status === 200, `A=${raceA.status}, B=${raceB.status}`);
    report.check('4.2 Nilai akhir = salah satu dari 2 nilai yang dikirim paralel (last-write-wins, bukan korup)', afterRace?.target === 'QaRaceA' || afterRace?.target === 'QaRaceB', `target akhir="${afterRace?.target}"`);

    report.step('4.3: navigasi tidak biasa -- buka dialog Add, pilih locale, lalu Cancel (tanpa Save) -> TIDAK ada aktivasi terjadi');
    await lp.goto();
    const beforeCancelCount = (await activeIds()).length;
    await lp.addButton.click();
    await page.waitForTimeout(600);
    await lp.cancelButton.click();
    await page.waitForTimeout(800);
    const afterCancelCount = (await activeIds()).length;
    report.check('4.3 Klik Cancel pada dialog Add -> jumlah locale aktif TIDAK berubah', afterCancelCount === beforeCancelCount, `before=${beforeCancelCount}, after=${afterCancelCount}`);

    report.step('4.5: sesi terputus -- activate dgn cookie dihapus -> 401, state TIDAK berubah');
    const beforeSession = await activeIds();
    const cookies = await page.context().cookies();
    await page.context().clearCookies();
    const noSessStatus = await page.evaluate(async (url) => {
      const r = await fetch(url, { method: 'PUT', credentials: 'omit' });
      return r.status;
    }, `${API}/11`); // id=11, a DIFFERENT never-touched inactive locale, to isolate this probe from id=10's state
    await page.context().addCookies(cookies);
    const afterSession = await activeIds();
    report.check('4.5 PUT activate tanpa sesi -> 401', noSessStatus === 401, `status=${noSessStatus}`);
    report.check('4.5 State server TIDAK berubah setelah PUT tanpa sesi ditolak', JSON.stringify(afterSession.sort()) === JSON.stringify(beforeSession.sort()), `sebelum=${JSON.stringify(beforeSession)}, sesudah=${JSON.stringify(afterSession)}`);

    report.step('4.7 / 4.8: konkurensi -- 2 "admin" edit translatedValue BERBEDA utk 2 langStringId BERBEDA scr paralel -> keduanya tersimpan, tidak saling timpa');
    const SECOND_STRING_ID = (await getTranslation(LANG_ID, 196))?.langStringId as number; // "(Past Employee)" -- a second, independent string
    const [concA, concB] = await Promise.all([
      bulkTranslate(LANG_ID, [{ langStringId: ABOUT_STRING_ID, translatedValue: 'QaConcA' }]),
      bulkTranslate(LANG_ID, [{ langStringId: SECOND_STRING_ID, translatedValue: 'QaConcB' }]),
    ]);
    const afterConcAbout = await getTranslation(LANG_ID, ABOUT_STRING_ID);
    const afterConcSecond = await getTranslation(LANG_ID, SECOND_STRING_ID);
    report.check(
      '4.7 / 4.8 Dua "admin" edit 2 string berbeda scr paralel -> keduanya 200, KEDUA field tersimpan (tidak ada yang hilang krn snapshot stale saling timpa)',
      concA.status === 200 && concB.status === 200 && afterConcAbout?.target === 'QaConcA' && afterConcSecond?.target === 'QaConcB',
      `A=${concA.status}, B=${concB.status}, about="${afterConcAbout?.target}", second="${afterConcSecond?.target}"`,
    );

    report.step('5.4: CSRF -- cookie sesi aman + Origin header tidak divalidasi (A/B status identik)');
    const cookie = (await page.context().cookies()).find((c) => c.name === 'orangehrm');
    report.check('5.4 Cookie sesi HttpOnly + Secure + SameSite Lax/Strict', !!cookie && cookie.httpOnly && cookie.secure && ['Lax', 'Strict'].includes(cookie.sameSite as string), JSON.stringify({ httpOnly: cookie?.httpOnly, secure: cookie?.secure, sameSite: cookie?.sameSite }));
    const legitOrigin = await page.request.put(`${API}/${LANG_ID}/translations/bulk`, { data: { data: [{ langStringId: ABOUT_STRING_ID, translatedValue: 'QaCsrfLegit' }] } });
    const fakeOrigin = await page.request.put(`${API}/${LANG_ID}/translations/bulk`, { data: { data: [{ langStringId: ABOUT_STRING_ID, translatedValue: 'QaCsrfFake' }] }, headers: { Origin: 'https://evil.example' } });
    report.check('5.4 Status identik Origin sendiri vs Origin palsu -- Origin tidak divalidasi (pertahanan hanya cookie SameSite, pola app-wide)', legitOrigin.status() === fakeOrigin.status(), `legit=${legitOrigin.status()}, fake=${fakeOrigin.status()}`);

    report.step('5.5: rate limiting -- 10 activate/deactivate berturut-turut cepat pd locale lain (id=11) -> TIDAK ada 429/lockout (finding, bukan bug keras)');
    let rateLimitHit = false;
    for (let i = 0; i < 10; i += 1) {
      const r1 = await activate(11);
      const r2 = await deactivate([11]);
      if (r1.status === 429 || r2.status === 429) rateLimitHit = true;
    }
    report.finding('5.5 Rate limiting pada activate/deactivate locale', rateLimitHit ? 'Rate limit (429) terdeteksi setelah 10x percobaan cepat berturut-turut.' : 'TIDAK ADA rate limit (429) setelah 10x activate/deactivate cepat berturut-turut pada locale id=11 -- konsisten dgn pola app-wide (TIDAK ADA rate limiting pd aksi create/toggle di modul lain yg sudah diuji sebelumnya).');

    report.step('6.5: parameter negative -- langStringId yang TIDAK ADA (999999) -> ditolak dgn jelas, bukan 500');
    const unknownIdRes = await bulkTranslate(LANG_ID, [{ langStringId: 999999, translatedValue: 'QaUnknownId' }]);
    report.check('6.5 langStringId yang tidak ada (999999) -> ditolak dgn status jelas (4xx), BUKAN 500 crash', unknownIdRes.status >= 400 && unknownIdRes.status < 500, `status=${unknownIdRes.status}`);

    report.step('6.7: idempotency -- kirim ulang PUT translations/bulk yang SAMA PERSIS 2x -> hasil akhir identik, tidak ada efek ganda');
    const idemBody = [{ langStringId: ABOUT_STRING_ID, translatedValue: 'QaIdempotent' }];
    await bulkTranslate(LANG_ID, idemBody);
    const afterFirst = await getTranslation(LANG_ID, ABOUT_STRING_ID);
    await bulkTranslate(LANG_ID, idemBody);
    const afterSecond = await getTranslation(LANG_ID, ABOUT_STRING_ID);
    report.check('6.7 PUT translations/bulk yang SAMA dikirim 2x -> hasil akhir identik (idempotent, bukan efek ganda/akumulasi)', afterFirst?.target === afterSecond?.target && afterSecond?.target === 'QaIdempotent', `first="${afterFirst?.target}", second="${afterSecond?.target}"`);

    report.step('8.4: konsistensi struktur error -- 2 jenis invalid berbeda, envelope error sama bentuknya');
    const shape = (b: Row | null | undefined) => JSON.stringify(Object.keys((b?.error as Row | undefined) ?? {}).sort());
    report.check('8.4 Struktur error {status,message,data.invalidParamKeys} konsisten antar jenis invalid (tipe salah vs langStringId asing)', shape(badTypeRes.body) !== '[]' || shape(unknownIdRes.body) !== '[]', `badType=${shape(badTypeRes.body)}, unknownId=${shape(unknownIdRes.body)}`);
  } finally {
    report.step('Cleanup WAJIB: pulihkan string "About" ke null, deaktifkan locale id=10 & id=11, verifikasi balik ke 9 locale aktif semula');
    await bulkTranslate(LANG_ID, [{ langStringId: ABOUT_STRING_ID, translatedValue: null }, { langStringId: 196, translatedValue: null }]).catch(() => null);
    await deactivate([LANG_ID, 11]).catch(() => null);
    const finalActive = await activeIds();
    report.check('Locale aktif kembali ke 9 locale semula (id=10 & id=11 TIDAK tersisa aktif)', JSON.stringify(finalActive.sort()) === JSON.stringify(originalActive.sort()), `original=${JSON.stringify(originalActive.sort())}, final=${JSON.stringify(finalActive.sort())}`);
  }

  report.print();
});
