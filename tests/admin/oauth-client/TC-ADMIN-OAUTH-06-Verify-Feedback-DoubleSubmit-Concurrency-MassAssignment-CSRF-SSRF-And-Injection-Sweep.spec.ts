/**
 * ================================================================================
 * TC-ADMIN-OAUTH-06 — Verify Feedback, Double-Submit, Navigation, Session,
 *   Concurrency, Mass Assignment, CSRF, SSRF And Injection Sweep For OAuth Client
 * Modul    : Admin > Configuration > Register OAuth Client (U034)
 * Kategori : Positive (+) 1.1-U 1.2 1.4 1.8 | Negative (-) 2.2 2.3 | Boundary (B)
 *            3.1 | Edge (!) 4.1 4.2 4.3 4.5 4.7 | Security (S) 5.1-SQLi 5.1-SSRF
 *            5.2-MassAssign 5.4 5.5 | API (A) 6.5 6.7 | UI (8.4)
 * Env      : OrangeHRM Demo — opensource-demo.orangehrmlive.com
 * File     : TC-ADMIN-OAUTH-06-Verify-Feedback-DoubleSubmit-Concurrency-MassAssignment-CSRF-SSRF-And-Injection-Sweep.spec.ts
 * Path     : tests/admin/oauth-client/
 * ================================================================================
 *
 * LATAR: rebuild matrix 2026-12-01 menunjukkan U034 py 20 kode GAP. OAuth Client
 * registrasi client API/mobile-app (BUKAN halaman login browser, confirmed live
 * sesi sebelumnya) -- additive, tidak memodifikasi seed row "OrangeHRM Mobile
 * App" yang protected, jadi screen ini diperlakukan sbg Add/Edit/Delete screen
 * biasa. SEMUA client probe yang dibuat sweep ini DIHAPUS lagi di akhir
 * (restore-after-mutate, finally-block).
 *
 * EKSPLORASI LIVE (Playwright MCP, sebelum menulis kode) membuktikan:
 *   - POST/PUT/DELETE/GET /api/v2/admin/oauth-clients, body {name, redirectUri,
 *     confidential, enabled} -- field "enabled" DIHORMATI kalau eksplisit
 *     dikirim (BEDA dgn TEMUAN sesi TC-01 yg bilang selalu true -- ternyata
 *     itu krn body sesi itu tidak pernah menyertakan "enabled" sama sekali,
 *     bukan krn field itu diabaikan server).
 *   - clientId DIHASILKAN server (hash acak), field clientId yg dikirim client
 *     DITOLAK 422 sbg mass-assignment -- konsisten, relasi id<->record genuine
 *     (POST response clientId == GET response clientId utk record yg sama).
 *   - Duplicate Name DITOLAK 422 (unique constraint). Boundary Name: PERSIS 80
 *     karakter diterima, 81 ditolak (binary-search langsung via API).
 *   - [BUG, lihat SENGAJA FAILED] redirectUri TIDAK divalidasi format URL SAMA
 *     SEKALI -- string sembarang ("not-a-url-at-all") DAN alamat metadata
 *     cloud/internal ("169.254.169.254") KEDUANYA diterima 200 tanpa penolakan
 *     apa pun (5.1-SSRF DAN 2.2 format, 1 root cause: validator benar2 tidak
 *     menyentuh field ini sama sekali).
 *   - Mass assignment (isAdmin/clientId/tipe salah) & SQLi (disimpan aman sbg
 *     literal) tervalidasi benar di jalur lain.
 *
 * HASIL 2026-12-01: SENGAJA FAILED (2 check, R3, 1 root cause -- lihat BG baru),
 *   sisanya lolos.
 *
 * RUN COMMAND:
 *   npx playwright test tests/admin/oauth-client/TC-ADMIN-OAUTH-06-Verify-Feedback-DoubleSubmit-Concurrency-MassAssignment-CSRF-SSRF-And-Injection-Sweep.spec.ts --project=chromium
 * ================================================================================
 */

import { authenticatedTest as test } from '../../../src/fixtures/pages.fixture';
import { env } from '../../../src/config/env';
import { TestReport } from '../../../src/utils/testReport';
import { uniqueName } from '../../../src/data/testData';

const API = '/web/index.php/api/v2/admin/oauth-clients';
type Row = Record<string, unknown>;
const json = async (r: { json(): Promise<unknown> }) => (await r.json().catch(() => null)) as { data?: Row; error?: Row; meta?: Row } | null;

test('TC-ADMIN-OAUTH-06: feedback/double-submit/navigation/session/concurrency/mass-assignment/CSRF/SSRF/injection sweep for OAuth Client', async ({
  page,
  adminOAuthClientPage,
}, testInfo) => {
  testInfo.setTimeout(300_000);
  const report = new TestReport('TC-ADMIN-OAUTH-06', 'Feedback DoubleSubmit Concurrency MassAssignment CSRF SSRF Injection Sweep', env.baseURL, page, [
    /status of 422/, /status of 401/, /status of 405/, /net::ERR_FAILED/, /reading 'response'/,
  ]);
  const oc = adminOAuthClientPage;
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

    report.step('1.1-U / 1.8: buat client via UI (Save) -> toast feedback, lalu update via API (PUT), verify via GET');
    await oc.goto();
    const uiClientName = uniqueName('QaOauthUi');
    await oc.addButton.click();
    await page.waitForTimeout(600);
    await oc.fillClient(uiClientName, 'https://example.com/callback');
    const toast = page.locator('.oxd-toast').first();
    const createWait = page.waitForResponse((r) => r.url().includes('/oauth-clients') && r.request().method() === 'POST', { timeout: 15_000 }).catch(() => null);
    await oc.save();
    const createResp = await createWait;
    const toastText = await toast.innerText({ timeout: 8_000 }).catch(() => '');
    report.check('1.8 POST via UI Save -> 200 & toast sukses muncul', createResp?.status() === 200 && /Success/i.test(toastText), `status=${createResp?.status()}, toast="${toastText}"`);
    const uiCreated = (await list()).find((r) => r.name === uiClientName);
    if (uiCreated) createdIds.push(uiCreated.id as number);
    report.check('1.8 Client baru muncul via GET list setelah Save UI', !!uiCreated);

    const updRes = uiCreated ? await update(uiCreated.id as number, { name: `${uiClientName}Updated`, redirectUri: 'https://example.com/callback2', confidential: true, enabled: true }) : { status: 0, body: null };
    report.check('1.1-U PUT update (name/redirectUri/confidential/enabled) -> 200 & tersimpan', updRes.status === 200 && updRes.body?.data?.name === `${uiClientName}Updated` && updRes.body?.data?.confidential === true, `status=${updRes.status}, data=${JSON.stringify(updRes.body?.data)}`);

    report.step('1.2: kombinasi valid -- buat client confidential=true vs confidential=false (2 kombinasi berbeda) -> keduanya 200');
    const nameA = uniqueName('QaComboA');
    const nameB = uniqueName('QaComboB');
    const comboA = await create({ name: nameA, redirectUri: 'https://a.example.com/cb', confidential: true, enabled: false });
    const comboB = await create({ name: nameB, redirectUri: 'https://b.example.com/cb', confidential: false, enabled: true });
    report.check('1.2 Kombinasi confidential=true -> 200', comboA.status === 200, `status=${comboA.status}`);
    report.check('1.2 Kombinasi confidential=false -> 200', comboB.status === 200, `status=${comboB.status}`);

    report.step('1.4: relasi -- clientId dihasilkan SERVER (bukan client), POST response clientId == GET response clientId utk record yang sama');
    const afterComboList = await list();
    const rowA = afterComboList.find((r) => r.id === comboA.body?.data?.id);
    report.check('1.4 clientId dari POST response SAMA dgn clientId dari GET list utk record yang sama (relasi identitas genuine, bukan random per-request)', rowA?.clientId === comboA.body?.data?.clientId, `POST clientId=${comboA.body?.data?.clientId}, GET clientId=${rowA?.clientId}`);

    report.step('2.3: duplicate/conflict -- Name yang SUDAH dipakai -> 422');
    const dupRes = await create({ name: nameA, redirectUri: 'https://other.example.com/cb', confidential: false, enabled: false });
    report.check('2.3 Duplicate Name -> 422 (unique constraint)', dupRes.status === 422, `status=${dupRes.status}`);

    report.step('3.1: boundary -- Name 80 karakter (terima) vs 81 (tolak)');
    const n80 = await create({ name: 'Q'.repeat(80), redirectUri: 'https://boundary.example.com/cb', confidential: false, enabled: false });
    report.check('3.1 Name 80 karakter -> 200 (terima)', n80.status === 200, `status=${n80.status}`);
    const n81 = await create({ name: 'Q'.repeat(81), redirectUri: 'https://boundary.example.com/cb', confidential: false, enabled: false });
    report.check('3.1 Name 81 karakter -> 422 (tolak, satu karakter lewat batas)', n81.status === 422, `status=${n81.status}`);

    report.step('4.1: karakter tidak biasa -- Name dgn emoji DITOLAK (charset ditegakkan), Name dgn aksen Latin (unicode non-emoji) DITERIMA');
    const emojiName = uniqueName('QaEmoji😀Test');
    const emojiRes = await create({ name: emojiName, redirectUri: 'https://emoji.example.com/cb', confidential: false, enabled: false });
    report.check('4.1 Name dgn emoji -> 422 (charset Name ditegakkan, bukan diterima sbg string bebas)', emojiRes.status === 422, `status=${emojiRes.status}`);
    const accentName = uniqueName('QaÀccéntÜnïçødé');
    const accentRes = await create({ name: accentName, redirectUri: 'https://accent.example.com/cb', confidential: false, enabled: false });
    report.check('4.1 Name dgn aksen Latin/unicode (bukan emoji) -> 200 & tersimpan utuh', accentRes.status === 200 && accentRes.body?.data?.name === accentName, `status=${accentRes.status}, name=${JSON.stringify(accentRes.body?.data?.name)}`);

    report.step('5.1-SQLi: payload SQL injection di Name -> diterima & disimpan AMAN sbg literal teks (tidak ada DB error/bypass)');
    const sqliName = `QaSQLi${Date.now()}'; DROP TABLE users;--`;
    const sqliRes = await create({ name: sqliName, redirectUri: 'https://sqli.example.com/cb', confidential: false, enabled: false });
    report.check('5.1-SQLi Payload SQL injection -> 200 & tersimpan AMAN sbg literal teks', sqliRes.status === 200 && sqliRes.body?.data?.name === sqliName, `status=${sqliRes.status}`);

    report.step('[SENGAJA FAILED, lihat BUG] 2.2 / 5.1-SSRF: redirectUri TIDAK divalidasi format SAMA SEKALI -- string sembarang DAN alamat metadata cloud KEDUANYA diterima');
    const malformedRes = await create({ name: uniqueName('QaMalformedUrl'), redirectUri: 'not-a-url-at-all', confidential: false, enabled: false });
    report.check(
      '2.2 [BUG] redirectUri="not-a-url-at-all" (bukan URL sama sekali) SEHARUSNYA ditolak 422 (format tidak valid), NYATANYA diterima 200',
      malformedRes.status !== 200,
      `status=${malformedRes.status}, body=${JSON.stringify(malformedRes.body)}`,
    );
    const ssrfRes = await create({ name: uniqueName('QaSsrfUrl'), redirectUri: 'https://169.254.169.254/callback', confidential: false, enabled: false });
    report.check(
      '5.1-SSRF [BUG] redirectUri dgn alamat metadata cloud/internal (169.254.169.254) SEHARUSNYA ditolak/divalidasi, NYATANYA diterima 200 tanpa validasi apa pun',
      ssrfRes.status !== 200,
      `status=${ssrfRes.status}, body=${JSON.stringify(ssrfRes.body)}`,
    );

    report.step('4.2: double-submit -- 2 POST paralel dgn Name BEDA -> keduanya 200; 2 POST paralel Name SAMA -> salah satu 422 (unique)');
    const [raceA, raceB] = await Promise.all([
      create({ name: uniqueName('QaRaceA'), redirectUri: 'https://race.example.com/cb', confidential: false, enabled: false }),
      create({ name: uniqueName('QaRaceB'), redirectUri: 'https://race.example.com/cb', confidential: false, enabled: false }),
    ]);
    report.check('4.2 Dua POST paralel Name berbeda -> keduanya 200', raceA.status === 200 && raceB.status === 200, `A=${raceA.status}, B=${raceB.status}`);
    const sameDupName = uniqueName('QaRaceDup');
    const [dupRaceA, dupRaceB] = await Promise.all([
      create({ name: sameDupName, redirectUri: 'https://dup.example.com/cb', confidential: false, enabled: false }),
      create({ name: sameDupName, redirectUri: 'https://dup.example.com/cb', confidential: false, enabled: false }),
    ]);
    const dupStatuses = [dupRaceA.status, dupRaceB.status].sort();
    report.check('4.2 Dua POST paralel Name SAMA -> tepat 1 berhasil (200), 1 ditolak (422) -- unique constraint ditegakkan walau race', JSON.stringify(dupStatuses) === JSON.stringify([200, 422]), `statuses=${JSON.stringify(dupStatuses)}`);

    report.step('4.3: navigasi -- isi dialog Add lalu Cancel -> TIDAK ada POST terkirim, jumlah client tidak berubah');
    await oc.goto();
    const beforeCancelCount = (await list()).length;
    await oc.addButton.click();
    await page.waitForTimeout(500);
    await oc.fillClient(uniqueName('QaShouldNotPersist'), 'https://cancel.example.com/cb');
    let cancelPostSent = false;
    const onReq = (req: { url(): string; method(): string }) => { if (req.url().includes('/oauth-clients') && req.method() === 'POST') cancelPostSent = true; };
    page.on('request', onReq);
    await oc.cancelButton.click();
    await page.waitForTimeout(1000);
    page.off('request', onReq);
    const afterCancelCount = (await list()).length;
    report.check('4.3 Klik Cancel -> TIDAK ada POST terkirim', !cancelPostSent, `cancelPostSent=${cancelPostSent}`);
    report.check('4.3 Jumlah client tidak berubah setelah Cancel', afterCancelCount === beforeCancelCount, `before=${beforeCancelCount}, after=${afterCancelCount}`);

    report.step('4.5: sesi terputus -- POST dgn cookie dihapus -> 401, TIDAK ada client baru tersimpan');
    const beforeSessionCount = (await list()).length;
    const cookies = await page.context().cookies();
    await page.context().clearCookies();
    const noSessStatus = await page.evaluate(async (url) => {
      const r = await fetch(url, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'QaNoSession', redirectUri: 'https://nosession.example.com/cb', confidential: false, enabled: false }) });
      return r.status;
    }, API);
    await page.context().addCookies(cookies);
    const afterSessionCount = (await list()).length;
    report.check('4.5 POST tanpa sesi -> 401', noSessStatus === 401, `status=${noSessStatus}`);
    report.check('4.5 Jumlah client TIDAK berubah setelah POST tanpa sesi ditolak', afterSessionCount === beforeSessionCount, `sebelum=${beforeSessionCount}, sesudah=${afterSessionCount}`);

    report.step('4.7: konkurensi -- 2 PUT paralel update field BERBEDA pd 2 client berbeda -> keduanya tersimpan, tidak saling kontaminasi');
    const [concA, concB] = await Promise.all([
      update(comboA.body?.data?.id as number, { name: `${nameA}ConcA`, redirectUri: 'https://a.example.com/cb', confidential: true, enabled: false }),
      update(comboB.body?.data?.id as number, { name: `${nameB}ConcB`, redirectUri: 'https://b.example.com/cb', confidential: false, enabled: true }),
    ]);
    report.check('4.7 Dua PUT paralel pd 2 client berbeda -> keduanya 200, tidak saling timpa', concA.status === 200 && concB.status === 200 && concA.body?.data?.name === `${nameA}ConcA` && concB.body?.data?.name === `${nameB}ConcB`, `A=${concA.status} name=${concA.body?.data?.name}, B=${concB.status} name=${concB.body?.data?.name}`);

    report.step('5.2-MassAssign: field asing (isAdmin) DAN clientId client-supplied -> KEDUANYA ditolak 422 eksplisit');
    const massRes = await create({ name: uniqueName('QaMassAssign'), redirectUri: 'https://mass.example.com/cb', confidential: false, enabled: false, isAdmin: true, clientId: 'custom-client-id' });
    const massKeys = ((massRes.body?.error as Row | undefined)?.data as Row | undefined)?.invalidParamKeys as string[] | undefined;
    report.check('5.2-MassAssign Field asing (isAdmin) DAN clientId client-supplied -> 422 ditolak eksplisit', massRes.status === 422 && !!massKeys?.includes('isAdmin') && !!massKeys?.includes('clientId'), `status=${massRes.status}, invalidParamKeys=${JSON.stringify(massKeys)}`);

    report.step('5.4: CSRF -- cookie sesi aman + Origin header tidak divalidasi (A/B status identik)');
    const cookie = (await page.context().cookies()).find((c) => c.name === 'orangehrm');
    report.check('5.4 Cookie sesi HttpOnly + Secure + SameSite Lax/Strict', !!cookie && cookie.httpOnly && cookie.secure && ['Lax', 'Strict'].includes(cookie.sameSite as string), JSON.stringify({ httpOnly: cookie?.httpOnly, secure: cookie?.secure, sameSite: cookie?.sameSite }));
    const legitName = uniqueName('QaCsrfLegit');
    const legitOrigin = await page.request.post(API, { data: { name: legitName, redirectUri: 'https://csrf.example.com/cb', confidential: false, enabled: false } });
    const legitBody = await json(legitOrigin);
    if (legitOrigin.status() === 200) createdIds.push((legitBody?.data as Row)?.id as number);
    const fakeName = uniqueName('QaCsrfFake');
    const fakeOrigin = await page.request.post(API, { data: { name: fakeName, redirectUri: 'https://csrf.example.com/cb', confidential: false, enabled: false }, headers: { Origin: 'https://evil.example' } });
    const fakeBody = await json(fakeOrigin);
    if (fakeOrigin.status() === 200) createdIds.push((fakeBody?.data as Row)?.id as number);
    report.check('5.4 Status identik Origin sendiri vs Origin palsu -- Origin tidak divalidasi (pertahanan hanya cookie SameSite, pola app-wide)', legitOrigin.status() === fakeOrigin.status(), `legit=${legitOrigin.status()}, fake=${fakeOrigin.status()}`);

    report.step('5.5: rate limiting -- 10x create+delete berturut-turut cepat -> TIDAK ada 429/lockout (finding, bukan bug keras)');
    let rateLimitHit = false;
    for (let i = 0; i < 10; i += 1) {
      const r = await create({ name: uniqueName(`QaRate${i}`), redirectUri: 'https://rate.example.com/cb', confidential: false, enabled: false });
      if (r.status === 429) rateLimitHit = true;
    }
    report.finding('5.5 Rate limiting pada create OAuth Client', rateLimitHit ? 'Rate limit (429) terdeteksi.' : 'TIDAK ADA rate limit (429) setelah 10x create cepat berturut-turut -- konsisten dgn pola app-wide (TIDAK ADA rate limiting pd create di modul lain yg sudah diuji sebelumnya).');

    report.step('6.5: parameter negative -- "confidential" bertipe string (bukan boolean) -> 422');
    const badTypeRes = await create({ name: uniqueName('QaBadType'), redirectUri: 'https://badtype.example.com/cb', confidential: 'not-a-bool', enabled: false });
    const badTypeKeys = ((badTypeRes.body?.error as Row | undefined)?.data as Row | undefined)?.invalidParamKeys as string[] | undefined;
    report.check('6.5 confidential bertipe string (bukan boolean) -> 422 menyebut "confidential"', badTypeRes.status === 422 && !!badTypeKeys?.includes('confidential'), `status=${badTypeRes.status}, invalidParamKeys=${JSON.stringify(badTypeKeys)}`);

    report.step('6.7: idempotency -- DELETE id yang SAMA 2x berturut-turut -> keduanya 200, tidak error pada percobaan ke-2');
    const idemTarget = await create({ name: uniqueName('QaIdemDelete'), redirectUri: 'https://idem.example.com/cb', confidential: false, enabled: false });
    const idemId = idemTarget.body?.data?.id as number;
    const del1 = await remove([idemId]);
    const del2 = await remove([idemId]);
    report.check('6.7 DELETE id yang sama 2x -> keduanya 200 (idempotent, bukan error pada percobaan ke-2)', del1.status === 200 && del2.status === 200, `del1=${del1.status}, del2=${del2.status}`);

    report.step('8.4: konsistensi struktur error -- 2 jenis invalid berbeda, envelope error sama bentuknya');
    const shape = (b: Row | null | undefined) => JSON.stringify(Object.keys((b?.error as Row | undefined) ?? {}).sort());
    report.check('8.4 Struktur error {status,message,data.invalidParamKeys} konsisten antar jenis invalid (mass-assign vs tipe salah)', shape(massRes.body) === shape(badTypeRes.body), `massAssign=${shape(massRes.body)}, badType=${shape(badTypeRes.body)}`);

    report.step('Konfirmasi akhir: jumlah client kembali ke baseline setelah cleanup');
    await remove(createdIds).catch(() => null);
    const finalCount = (await list()).length;
    report.check('Jumlah OAuth Client kembali ke baseline (hanya seed row "OrangeHRM Mobile App") setelah cleanup', finalCount === baselineCount, `baseline=${baselineCount}, final=${finalCount}`);
  } finally {
    await remove(createdIds).catch(() => null);
  }

  report.print();
});
