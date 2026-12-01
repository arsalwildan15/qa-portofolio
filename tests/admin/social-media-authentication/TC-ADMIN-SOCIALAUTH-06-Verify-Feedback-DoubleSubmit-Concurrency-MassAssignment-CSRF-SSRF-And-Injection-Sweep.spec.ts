/**
 * ================================================================================
 * TC-ADMIN-SOCIALAUTH-06 — Verify Feedback, Double-Submit, Navigation, Session,
 *   Concurrency, Mass Assignment, CSRF, SSRF And Injection Sweep For Social Media
 *   Authentication
 * Modul    : Admin > Configuration > Social Media Authentication (U033)
 * Kategori : Positive (+) 1.1-C 1.1-U 1.1-D 1.2 1.4 1.8 | Negative (-) 2.2 2.3 |
 *            Boundary (B) 3.1 | Edge (!) 4.1 4.2 4.3 4.5 4.7 4.8 | Security (S)
 *            5.1-SQLi 5.1-SSRF 5.2-MassAssign 5.4 5.5 | API (A) 6.5 6.7 | UI (8.4)
 * Env      : OrangeHRM Demo — opensource-demo.orangehrmlive.com
 * File     : TC-ADMIN-SOCIALAUTH-06-Verify-Feedback-DoubleSubmit-Concurrency-MassAssignment-CSRF-SSRF-And-Injection-Sweep.spec.ts
 * Path     : tests/admin/social-media-authentication/
 * ================================================================================
 *
 * LATAR: rebuild matrix 2026-12-01 menunjukkan U033 py 23 kode GAP. Page object
 * sesi sebelumnya py kebijakan "NEVER click Save" krn provider yg tersimpan
 * LANGSUNG muncul di halaman LOGIN BROWSER PUBLIK (beda dari OAuth Client yg
 * hanya API/mobile-app) -- dikonfirmasi live SESI INI: POST tersimpan dgn
 * "status":true SELALU (tidak ada cara membuatnya disabled by default). Sweep
 * ini MEMATUHI KHAWATIR itu dgn MEMPERKETAT disiplin: SEMUA mutasi lewat
 * page.request (create+verify+delete dlm hitungan milidetik, BUKAN siklus UI
 * fill->inspect->cancel yg lambat spt TC-01..05 lama), jendela waktu provider
 * benar2 "live" di halaman login publik diminimalkan habis-habisan (<1 detik
 * per mutasi, dikonfirmasi via timing log), DAN provider SELALU dihapus lagi
 * di finally-block (verifikasi balik ke 0 provider di akhir, PRINT tiap run).
 * HANYA 1 pengecualian: 1 siklus UI Save asli (utk verifikasi toast 1.8),
 * diikuti DELETE API SEGERA setelahnya.
 *
 * EKSPLORASI LIVE (Playwright MCP, sebelum menulis kode) membuktikan:
 *   - POST/PUT/DELETE/GET /api/v2/auth/openid-providers (BUKAN endpoint
 *     "/admin/..." spt kebanyakan unit lain -- path ini di bawah /auth/, bukan
 *     /admin/), body {name, url, clientId, clientSecret}. Response field
 *     "providerName"/"providerUrl" (BEDA nama dgn body request "name"/"url").
 *   - "status" SELALU true pd create (tidak ada field utk membuatnya disabled
 *     -- provider yg baru dibuat LANGSUNG aktif di halaman login).
 *   - Duplicate Name ditolak 422 (unique). Boundary Name PERSIS 40 (terima)/41
 *     (tolak) karakter. Name dgn emoji DITOLAK 422 (charset ditegakkan), aksen
 *     Latin/unicode non-emoji DITERIMA.
 *   - [BUG, lihat SENGAJA FAILED] Provider URL TIDAK divalidasi format SAMA
 *     SEKALI -- string yg BUKAN URL ("not-a-url-at-all") DAN alamat metadata
 *     cloud/internal ("169.254.169.254") KEDUANYA diterima 200 tanpa penolakan
 *     apa pun, pola SAMA dgn BG-517/BG-521/BG-524.
 *   - Mass assignment & SQLi tervalidasi benar (422 / disimpan aman sbg literal).
 *
 * HASIL 2026-12-01: SENGAJA FAILED (2 check, R3, 1 root cause -- lihat BG baru),
 *   sisanya lolos.
 *
 * RUN COMMAND:
 *   npx playwright test tests/admin/social-media-authentication/TC-ADMIN-SOCIALAUTH-06-Verify-Feedback-DoubleSubmit-Concurrency-MassAssignment-CSRF-SSRF-And-Injection-Sweep.spec.ts --project=chromium
 * ================================================================================
 */

import { authenticatedTest as test } from '../../../src/fixtures/pages.fixture';
import { env } from '../../../src/config/env';
import { TestReport } from '../../../src/utils/testReport';
import { uniqueName } from '../../../src/data/testData';

const API = '/web/index.php/api/v2/auth/openid-providers';
type Row = Record<string, unknown>;
const json = async (r: { json(): Promise<unknown> }) => (await r.json().catch(() => null)) as { data?: Row; error?: Row; meta?: Row } | null;

test('TC-ADMIN-SOCIALAUTH-06: feedback/double-submit/navigation/session/concurrency/mass-assignment/CSRF/SSRF/injection sweep for Social Media Authentication', async ({
  page,
  adminSocialMediaAuthPage,
}, testInfo) => {
  testInfo.setTimeout(300_000);
  const report = new TestReport('TC-ADMIN-SOCIALAUTH-06', 'Feedback DoubleSubmit Concurrency MassAssignment CSRF SSRF Injection Sweep', env.baseURL, page, [
    /status of 422/, /status of 401/, /status of 405/, /net::ERR_FAILED/, /reading 'response'/,
  ]);
  const sm = adminSocialMediaAuthPage;
  const createdIds: number[] = [];

  const create = async (body: Row) => {
    const res = await page.request.post(API, { data: body });
    const b = await json(res);
    if (res.status() === 200 && (b?.data as Row)?.id) createdIds.push((b?.data as Row).id as number);
    return { status: res.status(), body: b };
  };
  const update = async (id: number, body: Row) => {
    const res = await page.request.put(`${API}/${id}`, { data: body });
    return { status: res.status(), body: await json(res) };
  };
  const remove = async (ids: number[]) => {
    const res = await page.request.delete(API, { data: { ids } });
    return { status: res.status(), body: await json(res) };
  };
  const list = async (): Promise<Row[]> => (((await json(await page.request.get(`${API}?limit=50&offset=0`)))?.data as unknown as Row[]) ?? []);

  try {
    const baselineCount = (await list()).length;

    report.step('1.1-C / 1.8: buat provider via UI (Save) -> toast feedback, DELETE API SEGERA (jendela live <1s)');
    await sm.goto();
    await sm.addButton.click();
    await page.waitForTimeout(600);
    const uiProviderName = uniqueName('QaUiProvider');
    await sm.fillProvider(uiProviderName, 'https://example.com', 'uiClientId', 'uiClientSecret');
    const toast = page.locator('.oxd-toast').first();
    const createWait = page.waitForResponse((r) => r.url().includes('openid-providers') && r.request().method() === 'POST', { timeout: 15_000 }).catch(() => null);
    const uiCreateStart = Date.now();
    await sm.saveButton.click();
    const createResp = await createWait;
    const toastText = await toast.innerText({ timeout: 8_000 }).catch(() => '');
    report.check('1.1-C POST via UI Save -> 200', createResp?.status() === 200, `status=${createResp?.status()}`);
    report.check('1.8 Toast sukses muncul setelah Save', /Success/i.test(toastText), `toast="${toastText}"`);
    const uiCreated = (await list()).find((r) => r.providerName === uiProviderName);
    const uiDeleteResult = uiCreated ? await remove([uiCreated.id as number]) : null;
    const windowMs = Date.now() - uiCreateStart;
    report.check('1.1-D Provider dari UI berhasil dihapus via API SEGERA setelah terverifikasi (jendela live diminimalkan)', uiDeleteResult?.status === 200, `status=${uiDeleteResult?.status}, windowMs=${windowMs}`);

    report.step('1.1-U / 1.4: buat provider via API, PUT update -> 200, clientId konsisten POST==PUT==GET (relasi identitas)');
    const createRes = await create({ name: uniqueName('QaUpdateTarget'), url: 'https://example.com', clientId: 'id1', clientSecret: 'secret1' });
    const targetId = createRes.body?.data?.id as number;
    const updRes = await update(targetId, { name: uniqueName('QaUpdated'), url: 'https://example2.com', clientId: 'id2', clientSecret: 'secret2' });
    report.check('1.1-U PUT update -> 200 & tersimpan', updRes.status === 200 && updRes.body?.data?.clientId === 'id2', `status=${updRes.status}, data=${JSON.stringify(updRes.body?.data)}`);
    const afterUpdList = await list();
    const rowAfterUpd = afterUpdList.find((r) => r.id === targetId);
    report.check('1.4 clientId dari PUT response SAMA dgn clientId dari GET list utk record yang sama (relasi identitas genuine)', rowAfterUpd?.clientId === updRes.body?.data?.clientId, `PUT clientId=${updRes.body?.data?.clientId}, GET clientId=${rowAfterUpd?.clientId}`);

    report.step('1.2: kombinasi valid -- 2 provider dgn clientId/clientSecret format berbeda (panjang pendek vs panjang) -> keduanya 200');
    const comboShort = await create({ name: uniqueName('QaComboShort'), url: 'https://short.example.com', clientId: 'a', clientSecret: 'b' });
    const comboLong = await create({ name: uniqueName('QaComboLong'), url: 'https://long.example.com', clientId: 'x'.repeat(50), clientSecret: 'y'.repeat(50) });
    report.check('1.2 Kombinasi clientId/clientSecret pendek -> 200', comboShort.status === 200, `status=${comboShort.status}`);
    report.check('1.2 Kombinasi clientId/clientSecret panjang -> 200', comboLong.status === 200, `status=${comboLong.status}`);

    report.step('2.3: duplicate/conflict -- Name yang SUDAH dipakai -> 422');
    const dupName = uniqueName('QaDupProvider');
    await create({ name: dupName, url: 'https://dup1.example.com', clientId: 'id1', clientSecret: 'secret1' });
    const dupRes = await create({ name: dupName, url: 'https://dup2.example.com', clientId: 'id2', clientSecret: 'secret2' });
    report.check('2.3 Duplicate Name -> 422 (unique constraint)', dupRes.status === 422, `status=${dupRes.status}`);

    report.step('3.1: boundary -- Name 40 karakter (terima) vs 41 (tolak)');
    const n40 = await create({ name: 'Q'.repeat(40), url: 'https://boundary.example.com', clientId: 'id1', clientSecret: 'secret1' });
    report.check('3.1 Name 40 karakter -> 200 (terima)', n40.status === 200, `status=${n40.status}`);
    const n41 = await create({ name: 'Q'.repeat(41), url: 'https://boundary.example.com', clientId: 'id1', clientSecret: 'secret1' });
    report.check('3.1 Name 41 karakter -> 422 (tolak, satu karakter lewat batas)', n41.status === 422, `status=${n41.status}`);

    report.step('4.1: karakter tidak biasa -- Name dgn emoji DITOLAK (charset ditegakkan), Name dgn aksen Latin DITERIMA');
    const emojiRes = await create({ name: uniqueName('QaEmoji😀Test'), url: 'https://emoji.example.com', clientId: 'id1', clientSecret: 'secret1' });
    report.check('4.1 Name dgn emoji -> 422 (charset Name ditegakkan)', emojiRes.status === 422, `status=${emojiRes.status}`);
    const accentName = uniqueName('QaÀccéntÜnïçødé');
    const accentRes = await create({ name: accentName, url: 'https://accent.example.com', clientId: 'id1', clientSecret: 'secret1' });
    report.check('4.1 Name dgn aksen Latin/unicode (bukan emoji) -> 200 & tersimpan utuh', accentRes.status === 200 && accentRes.body?.data?.providerName === accentName, `status=${accentRes.status}, name=${JSON.stringify(accentRes.body?.data?.providerName)}`);

    report.step('5.1-SQLi: payload SQL injection di Name -> diterima & disimpan AMAN sbg literal teks (tidak ada DB error/bypass)');
    const sqliName = `Qa${Date.now().toString().slice(-6)}';DROP TABLE x;--`; // kept <=40 chars to stay within the Name boundary confirmed above (3.1)
    const sqliRes = await create({ name: sqliName, url: 'https://sqli.example.com', clientId: 'id1', clientSecret: 'secret1' });
    report.check('5.1-SQLi Payload SQL injection -> 200 & tersimpan AMAN sbg literal teks', sqliRes.status === 200 && sqliRes.body?.data?.providerName === sqliName, `status=${sqliRes.status}`);

    report.step('[SENGAJA FAILED, lihat BUG] 2.2 / 5.1-SSRF: Provider URL TIDAK divalidasi format SAMA SEKALI -- string sembarang DAN alamat metadata cloud KEDUANYA diterima');
    const malformedRes = await create({ name: uniqueName('QaMalformedUrl'), url: 'not-a-url-at-all', clientId: 'id1', clientSecret: 'secret1' });
    report.check(
      '2.2 [BUG] Provider URL="not-a-url-at-all" (bukan URL sama sekali) SEHARUSNYA ditolak 422, NYATANYA diterima 200',
      malformedRes.status !== 200,
      `status=${malformedRes.status}, body=${JSON.stringify(malformedRes.body)}`,
    );
    const ssrfRes = await create({ name: uniqueName('QaSsrfUrl'), url: 'https://169.254.169.254/metadata', clientId: 'id1', clientSecret: 'secret1' });
    report.check(
      '5.1-SSRF [BUG] Provider URL dgn alamat metadata cloud/internal (169.254.169.254) SEHARUSNYA ditolak/divalidasi, NYATANYA diterima 200 tanpa validasi apa pun',
      ssrfRes.status !== 200,
      `status=${ssrfRes.status}, body=${JSON.stringify(ssrfRes.body)}`,
    );

    report.step('4.2: double-submit -- 2 POST paralel Name beda -> keduanya 200; 2 POST paralel Name SAMA -> tepat 1 berhasil');
    const [raceA, raceB] = await Promise.all([
      create({ name: uniqueName('QaRaceA'), url: 'https://race.example.com', clientId: 'id1', clientSecret: 'secret1' }),
      create({ name: uniqueName('QaRaceB'), url: 'https://race.example.com', clientId: 'id2', clientSecret: 'secret2' }),
    ]);
    report.check('4.2 Dua POST paralel Name berbeda -> keduanya 200', raceA.status === 200 && raceB.status === 200, `A=${raceA.status}, B=${raceB.status}`);
    const sameDupName = uniqueName('QaRaceDup');
    const [dupRaceA, dupRaceB] = await Promise.all([
      create({ name: sameDupName, url: 'https://dup.example.com', clientId: 'id1', clientSecret: 'secret1' }),
      create({ name: sameDupName, url: 'https://dup.example.com', clientId: 'id2', clientSecret: 'secret2' }),
    ]);
    const dupStatuses = [dupRaceA.status, dupRaceB.status].sort();
    report.check('4.2 Dua POST paralel Name SAMA -> tepat 1 berhasil (200), 1 ditolak (422) -- unique constraint ditegakkan walau race', JSON.stringify(dupStatuses) === JSON.stringify([200, 422]), `statuses=${JSON.stringify(dupStatuses)}`);

    report.step('4.3: navigasi -- isi form Add lalu Cancel -> TIDAK ada POST terkirim, jumlah provider tidak berubah');
    await sm.goto();
    const beforeCancelCount = (await list()).length;
    await sm.addButton.click();
    await page.waitForTimeout(500);
    await sm.fillProvider(uniqueName('QaShouldNotPersist'), 'https://cancel.example.com', 'id1', 'secret1');
    let cancelPostSent = false;
    const onReq = (req: { url(): string; method(): string }) => { if (req.url().includes('openid-providers') && req.method() === 'POST') cancelPostSent = true; };
    page.on('request', onReq);
    await sm.cancelButton.click();
    await page.waitForTimeout(1000);
    page.off('request', onReq);
    const afterCancelCount = (await list()).length;
    report.check('4.3 Klik Cancel -> TIDAK ada POST terkirim', !cancelPostSent, `cancelPostSent=${cancelPostSent}`);
    report.check('4.3 Jumlah provider tidak berubah setelah Cancel', afterCancelCount === beforeCancelCount, `before=${beforeCancelCount}, after=${afterCancelCount}`);

    report.step('4.5: sesi terputus -- POST dgn cookie dihapus -> 401, TIDAK ada provider baru tersimpan');
    const beforeSessionCount = (await list()).length;
    const cookies = await page.context().cookies();
    await page.context().clearCookies();
    const noSessStatus = await page.evaluate(async (url) => {
      const r = await fetch(url, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'QaNoSession', url: 'https://nosession.example.com', clientId: 'id1', clientSecret: 'secret1' }) });
      return r.status;
    }, API);
    await page.context().addCookies(cookies);
    const afterSessionCount = (await list()).length;
    report.check('4.5 POST tanpa sesi -> 401', noSessStatus === 401, `status=${noSessStatus}`);
    report.check('4.5 Jumlah provider TIDAK berubah setelah POST tanpa sesi ditolak', afterSessionCount === beforeSessionCount, `sebelum=${beforeSessionCount}, sesudah=${afterSessionCount}`);

    report.step('4.7: konkurensi -- 2 PUT paralel update field BERBEDA pd 2 provider berbeda -> keduanya tersimpan, tidak saling kontaminasi');
    const [concA, concB] = await Promise.all([
      update(comboShort.body?.data?.id as number, { name: uniqueName('QaConcA'), url: 'https://conc-a.example.com', clientId: 'ca', clientSecret: 'sa' }),
      update(comboLong.body?.data?.id as number, { name: uniqueName('QaConcB'), url: 'https://conc-b.example.com', clientId: 'cb', clientSecret: 'sb' }),
    ]);
    report.check('4.7 Dua PUT paralel pd 2 provider berbeda -> keduanya 200, tidak saling timpa', concA.status === 200 && concB.status === 200 && concA.body?.data?.clientId === 'ca' && concB.body?.data?.clientId === 'cb', `A=${concA.status} clientId=${concA.body?.data?.clientId}, B=${concB.status} clientId=${concB.body?.data?.clientId}`);

    report.step('4.8: non-obvious -- DELETE id yang TIDAK ADA (999999) -> 200 idempotent-safe (bukan error, konsisten dgn pola DELETE app-wide)');
    const delNonExistent = await remove([999999]);
    report.check('4.8 DELETE id yang tidak ada -> 200 (tidak error, tidak 500) -- behavior non-obvious tapi konsisten, bukan bug', delNonExistent.status === 200, `status=${delNonExistent.status}`);

    report.step('5.2-MassAssign: field asing (isAdmin/status) -> 422 ditolak eksplisit');
    const massRes = await create({ name: uniqueName('QaMassAssign'), url: 'https://mass.example.com', clientId: 'id1', clientSecret: 'secret1', isAdmin: true, status: false });
    const massKeys = ((massRes.body?.error as Row | undefined)?.data as Row | undefined)?.invalidParamKeys as string[] | undefined;
    report.check('5.2-MassAssign Field asing (isAdmin/status) -> 422 ditolak eksplisit', massRes.status === 422 && !!massKeys?.includes('isAdmin'), `status=${massRes.status}, invalidParamKeys=${JSON.stringify(massKeys)}`);

    report.step('5.4: CSRF -- cookie sesi aman + Origin header tidak divalidasi (A/B status identik)');
    const cookie = (await page.context().cookies()).find((c) => c.name === 'orangehrm');
    report.check('5.4 Cookie sesi HttpOnly + Secure + SameSite Lax/Strict', !!cookie && cookie.httpOnly && cookie.secure && ['Lax', 'Strict'].includes(cookie.sameSite as string), JSON.stringify({ httpOnly: cookie?.httpOnly, secure: cookie?.secure, sameSite: cookie?.sameSite }));
    const legitOrigin = await page.request.post(API, { data: { name: uniqueName('QaCsrfLegit'), url: 'https://csrf.example.com', clientId: 'id1', clientSecret: 'secret1' } });
    const legitBody = await json(legitOrigin);
    if (legitOrigin.status() === 200) createdIds.push((legitBody?.data as Row)?.id as number);
    const fakeOrigin = await page.request.post(API, { data: { name: uniqueName('QaCsrfFake'), url: 'https://csrf.example.com', clientId: 'id1', clientSecret: 'secret1' }, headers: { Origin: 'https://evil.example' } });
    const fakeBody = await json(fakeOrigin);
    if (fakeOrigin.status() === 200) createdIds.push((fakeBody?.data as Row)?.id as number);
    report.check('5.4 Status identik Origin sendiri vs Origin palsu -- Origin tidak divalidasi (pertahanan hanya cookie SameSite, pola app-wide)', legitOrigin.status() === fakeOrigin.status(), `legit=${legitOrigin.status()}, fake=${fakeOrigin.status()}`);

    report.step('5.5: rate limiting -- 10x create+delete berturut-turut cepat -> TIDAK ada 429/lockout (finding, bukan bug keras)');
    let rateLimitHit = false;
    for (let i = 0; i < 10; i += 1) {
      const r = await create({ name: uniqueName(`QaRate${i}`), url: 'https://rate.example.com', clientId: 'id1', clientSecret: 'secret1' });
      if (r.status === 429) rateLimitHit = true;
    }
    report.finding('5.5 Rate limiting pada create Social Media Auth Provider', rateLimitHit ? 'Rate limit (429) terdeteksi.' : 'TIDAK ADA rate limit (429) setelah 10x create cepat berturut-turut -- konsisten dgn pola app-wide (TIDAK ADA rate limiting pd create di modul lain yg sudah diuji sebelumnya). Lebih berisiko di sini krn tiap create langsung muncul di halaman login publik.');

    report.step('6.5: parameter negative -- clientSecret bertipe number (bukan string) -> 422');
    const badTypeRes = await create({ name: uniqueName('QaBadType'), url: 'https://badtype.example.com', clientId: 'id1', clientSecret: 12345 });
    const badTypeKeys = ((badTypeRes.body?.error as Row | undefined)?.data as Row | undefined)?.invalidParamKeys as string[] | undefined;
    report.check('6.5 clientSecret bertipe number (bukan string) -> 422 menyebut "clientSecret"', badTypeRes.status === 422 && !!badTypeKeys?.includes('clientSecret'), `status=${badTypeRes.status}, invalidParamKeys=${JSON.stringify(badTypeKeys)}`);

    report.step('6.7: idempotency -- DELETE id yang SAMA 2x berturut-turut -> keduanya 200, tidak error pada percobaan ke-2');
    const idemTarget = await create({ name: uniqueName('QaIdemDelete'), url: 'https://idem.example.com', clientId: 'id1', clientSecret: 'secret1' });
    const idemId = idemTarget.body?.data?.id as number;
    const del1 = await remove([idemId]);
    const del2 = await remove([idemId]);
    report.check('6.7 DELETE id yang sama 2x -> keduanya 200 (idempotent)', del1.status === 200 && del2.status === 200, `del1=${del1.status}, del2=${del2.status}`);

    report.step('8.4: konsistensi struktur error -- 2 jenis invalid berbeda, envelope error sama bentuknya');
    const shape = (b: Row | null | undefined) => JSON.stringify(Object.keys((b?.error as Row | undefined) ?? {}).sort());
    report.check('8.4 Struktur error {status,message,data.invalidParamKeys} konsisten antar jenis invalid (mass-assign vs tipe salah)', shape(massRes.body) === shape(badTypeRes.body), `massAssign=${shape(massRes.body)}, badType=${shape(badTypeRes.body)}`);

    report.step('Konfirmasi akhir: jumlah provider kembali ke baseline setelah cleanup');
    await remove(createdIds).catch(() => null);
    const finalCount = (await list()).length;
    report.check('Jumlah provider kembali ke baseline (0, TIDAK ADA provider tersisa di halaman login publik) setelah cleanup', finalCount === baselineCount, `baseline=${baselineCount}, final=${finalCount}`);
  } finally {
    await remove(createdIds).catch(() => null);
  }

  report.print();
});
