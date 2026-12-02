/**
 * ================================================================================
 * TC-LEAVE-TYPES-01 — Verify Leave Types: Valid Variations, Relation To Apply/Entitlement, Format Validation, Soft-Delete Behavior, And Stored XSS
 * Modul    : Leave > Configure > Leave Types (U051)
 * Kategori : Positive (+) 1.2 1.4 | Negative (-) 2.2 | Edge (!) 4.8 | Security (S) 5.1-XSS-Stored
 * Env      : OrangeHRM Demo — opensource-demo.orangehrmlive.com
 * File     : TC-LEAVE-TYPES-01-Verify-Valid-Variations-Entitlement-Relation-Format-Validation-Soft-Delete-And-Stored-XSS.spec.ts
 * Path     : tests/leave/configure/
 * ================================================================================
 *
 * LATAR (probe LIVE 2 Des 2026): Add Leave Type (leave/defineLeaveType) hanya punya 2 field --
 * Name* dan radio "Is Entitlement Situational?" (Yes/No). POST/PUT/DELETE leave/leave-types
 * body {name, situational}. Leave Type names tampil ke SEMUA role (Apply/Assign Leave dropdown,
 * Add/Employee Entitlement dropdown) -- prioritas tinggi utk stored XSS krn kontennya dilihat
 * banyak user, bukan hanya pembuatnya (lihat kategori taksonomi 5.1-XSS-Stored).
 *
 * TUJUAN:
 *   1.2  situational=true DAN situational=false lewat UI (radio Yes/No) -> keduanya 200 &
 *        tersimpan sesuai pilihan.
 *   1.4  Leave Type baru LANGSUNG muncul di GET leave-types (sumber data dropdown Apply Leave,
 *        Assign Leave, dan Add/Employee Entitlement) -- relasi lintas-unit, bukan terisolasi.
 *   2.2  situational dikirim sbg STRING ("yes") & sbg angka (1) langsung via API (bypass radio
 *        UI) -> server tidak 5xx; nilai non-boolean ditolak/dikoersi konsisten.
 *   4.8  DELETE leave type -> hilang dari GET list (limit=0), TAPI detail GET by id masih bisa
 *        dibaca dgn deleted:true -- SOFT delete, bukan hard delete; perilaku non-obvious yg
 *        harus didokumentasikan sbg desain, bukan diasumsikan bug.
 *   5.1-XSS-Stored  Nama berisi payload XSS -> tersimpan sbg teks, tampil sbg teks polos (bukan
 *        elemen tersuntik) di daftar Leave Types (UI), tanpa dialog ter-trigger.
 *
 * RUN COMMAND:
 *   npx playwright test tests/leave/configure/TC-LEAVE-TYPES-01-Verify-Valid-Variations-Entitlement-Relation-Format-Validation-Soft-Delete-And-Stored-XSS.spec.ts --project=chromium
 * ================================================================================
 */

import { authenticatedTest as test } from '../../../src/fixtures/pages.fixture';
import { env } from '../../../src/config/env';
import { TestReport } from '../../../src/utils/testReport';

const API = '/web/index.php/api/v2/';
type LeaveType = { id: number; name: string; situational?: boolean; deleted?: boolean };
const json = async (r: { json(): Promise<unknown> }) => (await r.json().catch(() => null)) as { data?: LeaveType | LeaveType[] } | null;

test('TC-LEAVE-TYPES-01: valid variations, entitlement relation, format validation, soft-delete, stored XSS', async ({ page }, testInfo) => {
  testInfo.setTimeout(180_000);
  const report = new TestReport('TC-LEAVE-TYPES-01', 'Valid Variations Entitlement Relation Format Validation Soft Delete Stored XSS', env.baseURL, page);
  const dialogs: string[] = [];
  page.on('dialog', async (d) => { dialogs.push(d.message()); await d.dismiss(); });
  const s = `${Date.now() % 100000}`;
  const ids: number[] = [];
  const create = (name: string, over: Record<string, unknown> = {}) => page.request.post(`${API}leave/leave-types`, { data: { name, situational: false, ...over } });
  const read = async (id: number) => json(await page.request.get(`${API}leave/leave-types/${id}`));
  try {
    report.step('1.2: variasi situational Yes/No');
    const nameYes = `QaLtYes${s}`;
    const rYes = await create(nameYes, { situational: true });
    const gYes = await read(((await rYes.json()) as { data: LeaveType }).data.id);
    ids.push((gYes?.data as LeaveType)?.id);
    report.check('1.2 situational=true -> 200 & tersimpan true', rYes.status() === 200 && (gYes?.data as LeaveType)?.situational === true, `status=${rYes.status()} situational=${(gYes?.data as LeaveType)?.situational}`);

    const nameNo = `QaLtNo${s}`;
    const rNo = await create(nameNo, { situational: false });
    const gNo = await read(((await rNo.json()) as { data: LeaveType }).data.id);
    ids.push((gNo?.data as LeaveType)?.id);
    report.check('1.2 situational=false -> 200 & tersimpan false', rNo.status() === 200 && (gNo?.data as LeaveType)?.situational === false, `status=${rNo.status()} situational=${(gNo?.data as LeaveType)?.situational}`);

    report.step('1.4: Leave Type baru muncul di sumber data dropdown Apply/Assign/Entitlement');
    const list = await json(await page.request.get(`${API}leave/leave-types?limit=0`));
    const foundInList = Array.isArray(list?.data) && (list?.data as LeaveType[]).some((t) => t.name === nameYes);
    report.check('1.4 Leave Type baru tampil di GET leave-types (data sumber dropdown lintas-modul)', foundInList, `ditemukan=${foundInList}`);

    report.step('2.2: situational dikirim bertipe salah via API (bypass radio UI)');
    const asString = await create(`QaLtStr${s}`, { situational: 'yes' });
    const gAsString = asString.status() === 200 ? await read(((await asString.json()) as { data: LeaveType }).data.id) : null;
    if ((gAsString?.data as LeaveType)?.id) ids.push((gAsString?.data as LeaveType).id);
    report.check(
      '2.2 situational sbg string "yes" -> bukan 5xx (ditolak 4xx ATAU dikoersi ke boolean, konsisten)',
      asString.status() < 500,
      `status=${asString.status()} situational=${JSON.stringify((gAsString?.data as LeaveType)?.situational)}`,
    );
    const asNumber = await create(`QaLtNum${s}`, { situational: 1 });
    const gAsNumber = asNumber.status() === 200 ? await read(((await asNumber.json()) as { data: LeaveType }).data.id) : null;
    if ((gAsNumber?.data as LeaveType)?.id) ids.push((gAsNumber?.data as LeaveType).id);
    report.check(
      '2.2 situational sbg angka (1) -> bukan 5xx',
      asNumber.status() < 500,
      `status=${asNumber.status()} situational=${JSON.stringify((gAsNumber?.data as LeaveType)?.situational)}`,
    );

    report.step('4.8: DELETE adalah SOFT delete (hilang dari list, tapi detail masih terbaca)');
    const toDelete = `QaLtSoftDel${s}`;
    const rDel = await create(toDelete);
    const delId = ((await rDel.json()) as { data: LeaveType }).data.id;
    const del = await page.request.delete(`${API}leave/leave-types`, { data: { ids: [delId] } });
    const listAfter = await json(await page.request.get(`${API}leave/leave-types?limit=0`));
    const stillInList = Array.isArray(listAfter?.data) && (listAfter?.data as LeaveType[]).some((t) => t.id === delId);
    const detailAfter = await read(delId);
    report.check(
      '4.8 DELETE -> 200, hilang dari GET list, TAPI detail GET by id masih terbaca dgn deleted:true (SOFT delete, bukan bug)',
      del.status() === 200 && !stillInList && (detailAfter?.data as LeaveType)?.deleted === true,
      `delStatus=${del.status()} stillInList=${stillInList} detail=${JSON.stringify(detailAfter?.data)}`,
    );
    report.finding('Leave Types DELETE adalah soft-delete', 'record tetap ada di DB dgn flag deleted:true & tetap terbaca via GET by id walau sudah hilang dari list -- desain yg sama dgn Job Titles/Customers (lihat TC-SWEEP-MUT-01), bukan bug.');

    report.step('5.1-XSS-Stored: nama berisi payload XSS tampil sbg teks di daftar UI');
    const xssName = `<img src=x onerror=alert(1)> QaLtXss${s}`;
    const rXss = await create(xssName);
    const xssId = ((await rXss.json()) as { data: LeaveType }).data.id;
    ids.push(xssId);
    await page.goto('/web/index.php/leave/leaveTypeList');
    await page.waitForLoadState('networkidle');
    const row = page.locator('.oxd-table-card').filter({ hasText: `QaLtXss${s}` });
    const rendered = (await row.count()) === 1;
    const imgInjected = (await page.locator('img[src="x"]').count()) > 0;
    report.check(
      '5.1-XSS-Stored Nama XSS tersimpan & tampil sbg teks di daftar, TANPA elemen tersuntik/dialog',
      rXss.status() === 200 && rendered && !imgInjected && dialogs.length === 0,
      `status=${rXss.status()} rendered=${rendered} imgInjected=${imgInjected} dialog=${dialogs.length}`,
    );
  } finally {
    await page.request.delete(`${API}leave/leave-types`, { data: { ids: ids.filter((x) => typeof x === 'number') } }).catch(() => null);
  }
  report.print();
});
