/**
 * ================================================================================
 * TC-MYINFO-MEMBERSHIP-02 — Verify An Employee's Own Membership API Enforces Business Rules: Negative Subscription Fee And Renewal Date Before Commence Date
 * Modul    : My Info - Memberships (ESS, U116)
 * Kategori : Security (S) 5.9
 * Env      : OrangeHRM Demo — opensource-demo.orangehrmlive.com
 * File     : TC-MYINFO-MEMBERSHIP-02-Verify-Membership-Business-Rule-Negative-Subscription-Fee-And-Renewal-Before-Commence.spec.ts
 * Path     : tests/my-info/records/
 * ================================================================================
 *
 * LATAR: TC-MYINFO-MEMBERSHIP-01/MUT-01 sudah menutup 1.1-C/R/U/D/1.8/2.1/2.2/2.6/3.1/5.1-SQLi/
 * 5.1-XSS-Stored/5.2-MassAssign/6.1-6.7 di U116. Satu kode tersisa (5.9, verifikasi matrix 1 Des
 * 2026): "Business Logic Abuse" -- Subscription Amount adalah nilai NOMINAL yg seharusnya hanya
 * ditegakkan server-side (bukan client), sama persis dgn yg sudah dibuktikan di PIM Admin-side
 * (TC-PIM-MEMBERSHIP-API-01 -- endpoint & body IDENTIK: POST pim/employees/<self>/memberships
 * {membershipId,subscriptionFee,subscriptionCommenceDate,subscriptionRenewalDate}) -- dikonfirmasi
 * ULANG di sini via sesi ESS/My Info SENDIRI (bukan diasumsikan dari Admin-side, sesuai lesson
 * project: endpoint/permission ESS harus diverifikasi live sendiri).
 *
 * TUJUAN:
 *   5.9  subscriptionFee NEGATIF (-500) dikirim via API (bypass validasi form UI) -> 422
 *        (ditegakkan server-side, bukan hanya client).
 *   5.9  subscriptionRenewalDate SEBELUM subscriptionCommenceDate dikirim via API -> 422.
 *   Kontrol positif: subscriptionFee valid (100) & tanggal berurutan benar -> 200.
 *   Semua membership uji dihapus di akhir; akun ESS sekali-pakai dibuang via close().
 *
 * RUN COMMAND:
 *   npx playwright test tests/my-info/records/TC-MYINFO-MEMBERSHIP-02-Verify-Membership-Business-Rule-Negative-Subscription-Fee-And-Renewal-Before-Commence.spec.ts --project=chromium
 * ================================================================================
 */

import { authenticatedTest as test } from '../../../src/fixtures/pages.fixture';
import { env } from '../../../src/config/env';
import { TestReport } from '../../../src/utils/testReport';
import { newEssSession, openMyInfoFromMenu } from '../../../src/utils/myInfo';

type Membership = { id: number; membership: { id: number; name: string }; subscriptionFee: string | null };

test('TC-MYINFO-MEMBERSHIP-02: membership API enforces business rules - negative fee and renewal before commence', async ({
  page, browser, addEmployeePage,
}, testInfo) => {
  testInfo.setTimeout(180_000);
  const report = new TestReport('TC-MYINFO-MEMBERSHIP-02', 'Membership Business Rule Negative Subscription Fee And Renewal Before Commence', env.baseURL);

  const membershipId = ((await (await page.request.get('/web/index.php/api/v2/admin/membership?limit=1')).json().catch(() => ({}))) as { data?: Array<{ id: number }> }).data?.[0]?.id ?? 1;
  const { essPage, close } = await newEssSession(page, browser, addEmployeePage, 'QaMemBiz');
  const createdIds: number[] = [];

  try {
    const empNumber = await openMyInfoFromMenu(essPage);
    const api = `/web/index.php/api/v2/pim/employees/${empNumber}/memberships`;
    const req = essPage.request;
    const body = (over: Record<string, unknown> = {}) => ({ membershipId, subscriptionFee: 100, subscriptionCommenceDate: '2024-01-01', subscriptionRenewalDate: '2024-12-31', ...over });

    report.step('[kontrol] POST membership valid');
    const ok = await req.post(api, { data: body() });
    const okData = ((await ok.json().catch(() => ({}))) as { data?: Membership }).data;
    if (okData?.id) createdIds.push(okData.id);
    report.check('[kontrol] [U116] POST valid (fee 100, tanggal berurutan) -> 200', ok.status() === 200 && !!okData?.id, `status=${ok.status()}`);

    report.step('[API] 5.9 subscriptionFee negatif');
    const negativeFee = await req.post(api, { data: body({ subscriptionFee: -500 }) });
    const negativeFeeData = ((await negativeFee.json().catch(() => ({}))) as { data?: Membership }).data;
    if (negativeFeeData?.id) createdIds.push(negativeFeeData.id);
    report.check('5.9 [U116] subscriptionFee negatif (-500) dikirim via API (bypass form UI) -> 422 (ditegakkan server-side)', negativeFee.status() === 422, `status=${negativeFee.status()}`);

    report.step('[API] 5.9 subscriptionRenewalDate sebelum subscriptionCommenceDate');
    const renewalBeforeCommence = await req.post(api, { data: body({ subscriptionCommenceDate: '2024-06-01', subscriptionRenewalDate: '2024-01-01' }) });
    const renewalData = ((await renewalBeforeCommence.json().catch(() => ({}))) as { data?: Membership }).data;
    if (renewalData?.id) createdIds.push(renewalData.id);
    report.check('5.9 [U116] subscriptionRenewalDate sebelum subscriptionCommenceDate dikirim via API -> 422 (ditegakkan server-side)', renewalBeforeCommence.status() === 422, `status=${renewalBeforeCommence.status()}`);

    if (createdIds.length) await req.delete(api, { data: { ids: createdIds } }).catch(() => null);
  } finally {
    await close();
  }
  report.print();
});
