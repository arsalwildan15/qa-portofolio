/**
 * ================================================================================
 * TC-LEAVE-HOLIDAY-02 — Verify Two Different Admin Sessions Editing The Same Holiday Concurrently
 * Modul    : Leave > Configure > Holidays (U053)
 * Kategori : Edge (!) 4.7
 * Env      : OrangeHRM Demo — opensource-demo.orangehrmlive.com
 * File     : TC-LEAVE-HOLIDAY-02-Verify-Two-Admin-Sessions-Editing-The-Same-Holiday-Concurrently.spec.ts
 * Path     : tests/leave/configure/
 * ================================================================================
 *
 * LATAR: satu-satunya kode taksonomi yg masih GAP di U053 setelah TC-LEAVE-HOLIDAY-01 +
 * TC-LEAVE-MUT-01 + TC-LEAVE-SECURITY-01 (4.4 paralel SATU sesi sudah dibuktikan di
 * TC-LEAVE-SECURITY-01) adalah 4.7 "konkurensi MULTI-USER" -- dua sesi Admin BERBEDA (login
 * terpisah, bukan satu sesi yg mengirim 2 request), pola yg SAMA dgn TC-ADMIN-USER-13.
 *
 * TUJUAN (LIVE 2 Des 2026):
 *   4.7  2 sesi Admin BERBEDA PUT holiday yg SAMA secara paralel dgn Name BERBEDA -> keduanya
 *        200, state akhir SATU nilai deterministik dari salah satu sesi (last-write-wins),
 *        tidak korup/campur -- didokumentasikan sbg finding (bukan bug, app ini tidak
 *        diekspektasikan punya optimistic locking).
 *
 * RUN COMMAND:
 *   npx playwright test tests/leave/configure/TC-LEAVE-HOLIDAY-02-Verify-Two-Admin-Sessions-Editing-The-Same-Holiday-Concurrently.spec.ts --project=chromium
 * ================================================================================
 */

import { authenticatedTest as test } from '../../../src/fixtures/pages.fixture';
import { env } from '../../../src/config/env';
import { TestReport } from '../../../src/utils/testReport';
import { createSecondAdmin } from '../../../src/utils/createSecondAdmin';
import { loginAs } from '../../../src/utils/loginAs';
import { API, createHoliday, deleteHolidays, getJson } from '../../../src/utils/leaveData';

type HolidayDetail = { id: number; name: string; date: string };

test('TC-LEAVE-HOLIDAY-02: two different Admin sessions editing the same holiday concurrently', async ({ page, browser, addEmployeePage, adminUsersPage }, testInfo) => {
  testInfo.setTimeout(180_000);
  const report = new TestReport('TC-LEAVE-HOLIDAY-02', 'Two Admin Sessions Editing The Same Holiday Concurrently', env.baseURL);
  const s = `${Date.now() % 100000}`;
  const holidayIds: number[] = [];
  let admin2EmpNumber: number | undefined;
  let closeAdmin2: (() => Promise<void>) | undefined;
  try {
    const baseDate = '2026-10-21';
    const holidayId = await createHoliday(page.request, `QaHolConc${s}`, baseDate);
    holidayIds.push(holidayId);

    report.step('4.7: dua sesi Admin BERBEDA PUT holiday yang sama scr paralel');
    const admin2 = await createSecondAdmin(page, addEmployeePage, adminUsersPage, 'QaHolSecAdm');
    admin2EmpNumber = admin2.empNumber;
    const second = await loginAs(browser, admin2.username, admin2.password);
    closeAdmin2 = second.close;

    const nameA = `QaHolFromMain${s}`;
    const nameB = `QaHolFromAdmin2${s}`;
    const [fromMain, fromAdmin2] = await Promise.all([
      page.request.put(`${API}leave/holidays/${holidayId}`, { data: { name: nameA, date: baseDate, length: 0, recurring: false } }),
      second.page.request.put(`${API}leave/holidays/${holidayId}`, { data: { name: nameB, date: baseDate, length: 0, recurring: false } }),
    ]);
    const final = await getJson<HolidayDetail>(page.request, `leave/holidays/${holidayId}`);
    const finalIsOneOfTheTwo = final?.name === nameA || final?.name === nameB;
    report.check(
      '4.7 Kedua PUT dari 2 sesi Admin BERBEDA atas holiday yg SAMA -> keduanya 200 (tidak ada lock/conflict error)',
      fromMain.status() === 200 && fromAdmin2.status() === 200,
      `main=${fromMain.status()}, admin2=${fromAdmin2.status()}`,
    );
    report.check(
      '4.7 State akhir SATU nilai deterministik dari salah satu sesi (last-write-wins, bukan korup/campur)',
      finalIsOneOfTheTwo,
      `final=${JSON.stringify(final)}`,
    );
    report.finding(
      'Tidak ada conflict detection/optimistic locking saat 2 Admin edit holiday yang sama bersamaan',
      'Last-write-wins murni berdasar urutan server menerima request -- bukan bug (tidak ada ekspektasi app ini mendukung optimistic locking di modul mana pun, konsisten dgn TC-ADMIN-USER-13), didokumentasikan sesuai definisi taksonomi 4.7.',
    );
  } finally {
    if (closeAdmin2) await closeAdmin2();
    if (admin2EmpNumber) await page.request.delete(`${API}pim/employees`, { data: { ids: [admin2EmpNumber] } }).catch(() => null);
    await deleteHolidays(page.request, holidayIds);
  }
  report.print();
});
