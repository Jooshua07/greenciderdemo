import { expect, test } from '@playwright/test';
import Excel from 'exceljs';
import { readFile } from 'node:fs/promises';

const nav = page => page.getByRole('navigation', { name: 'Pages', exact: true });
const roles = page => page.getByRole('navigation', { name: 'Demo role' });
const dialog = page => page.getByRole('dialog');
const rows = (page, text) => page.getByRole('row').filter({ hasText: text });
const chooseRole = (page, name) => roles(page).getByRole('link', { name, exact: true }).click();
const label = (page, name) => dialog(page).getByLabel(name, { exact: true });
const press = (page, name) => dialog(page).getByRole('button', { name, exact: true }).click();
const saved = page => expect(dialog(page)).not.toBeVisible();

async function downloadedBytes(page, download) {
  if (!(await download.failure())) return readFile(await download.path());
  // Managed browser environments can cancel the disk write after starting a download.
  const bytes = await page.evaluate(async () => Array.from(new Uint8Array(await window.lastDownloadBlob.arrayBuffer())));
  return Buffer.from(bytes);
}

test('split payment, stock release, shared metrics and persistence', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/#\/desk\/sales/);
  await expect(roles(page).getByRole('link')).toHaveText(['Owner Portal', 'Administration', 'Daily Sales Desk']);
  await page.getByRole('button', { name: 'New sale' }).click();
  await label(page, 'Linked catalogue product (optional)').selectOption('P0');
  await label(page, 'Shop').fill('05');
  await label(page, 'Name (attendant)').fill('Mika Banda');
  await label(page, 'Initial payment (optional, K)').fill('10000');
  await label(page, 'Sale note').fill('Pitch split payment test');
  await expect(dialog(page).locator('.form-summary')).toContainText('K3,200');
  await label(page, 'Initial payment (optional, K)').press('Enter');
  await saved(page);

  await page.getByRole('textbox', { name: 'Search sales' }).fill('Pitch split payment test');
  await expect(rows(page, '58-inch QLED TV')).toHaveCount(1);
  await expect(rows(page, '58-inch QLED TV')).toContainText('K3,200');
  await rows(page, '58-inch QLED TV').getByRole('button', { name: /View sale/ }).click();
  await expect(dialog(page).getByRole('button', { name: 'Record release' })).toBeDisabled();
  await press(page, 'Add payment');
  await label(page, 'Amount (K)').fill('3201');
  await label(page, 'Method').selectOption('Airtel Money');
  await press(page, 'Save payment');
  await expect(dialog(page).getByRole('alert')).toContainText('within the remaining balance');
  await label(page, 'Amount (K)').fill('3200');
  await press(page, 'Save payment');
  await expect(dialog(page)).toContainText('Fully paid. Release can be recorded separately.');
  await expect(dialog(page).getByRole('row').filter({ hasText: 'Airtel Money' })).toHaveCount(2);
  await press(page, 'Record release');
  await press(page, 'Release item');
  await expect(dialog(page)).toContainText('Released on 06 Dec 2026');
  await expect(dialog(page).getByRole('button', { name: 'Record release' })).toHaveCount(0);
  await press(page, 'Close');
  await chooseRole(page, 'Administration');
  await expect(page.getByRole('heading', { name: 'Operations Overview' })).toBeVisible();
  await nav(page).getByRole('link', { name: 'Inventory' }).click();
  const stock = rows(page, '58-inch QLED TV').filter({ hasText: 'Shop 05' }).first();
  await expect(stock.getByRole('cell').nth(2)).toHaveText('7');
  await expect(rows(page, 'Sale release')).toHaveCount(1);
  await chooseRole(page, 'Owner Portal');
  const recorded = page.locator('.stat').filter({ hasText: 'Recorded sales' });
  await expect(recorded).toContainText('18 sales booked in period');
  const value = await recorded.innerText();
  await page.reload();
  await expect(page).toHaveURL(/#\/owner\/overview/);
  await expect(recorded).toHaveText(value.replaceAll('\n', ' '), { useInnerText: true });
});

test('grouping isolates Shop 05 and keeps sale and receipt dates distinct', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'All dates' }).click();
  await page.getByLabel('Shop', { exact: true }).selectOption('shop05');
  await page.getByRole('button', { name: 'By shop' }).click();
  const nov5 = page.locator('.day-group').filter({ has: page.getByRole('heading', { name: '05 Nov 2026', exact: true }) });
  const nov4 = page.locator('.day-group').filter({ has: page.getByRole('heading', { name: '04 Nov 2026', exact: true }) });
  await expect(nov5).toContainText('K7,500');
  await expect(nov5).toContainText('K6,000');
  await expect(nov5).toContainText('K1,500');
  await expect(nov5.locator('.group-metrics div').filter({ hasText: 'Collected on this day' })).toContainText('K4,000');
  await expect(nov4).toContainText('K5,700');
  await expect(nov5.getByRole('row')).toHaveCount(3);
  await chooseRole(page, 'Owner Portal');
  await nav(page).getByRole('link', { name: 'Sales Performance' }).click();
  await page.getByLabel('Period', { exact: true }).selectOption('last-month');
  await page.getByLabel('Group by', { exact: true }).selectOption('attendant');
  await expect(rows(page, 'Mika Banda')).toContainText('Active');
  await page.getByLabel('Group by', { exact: true }).selectOption('month');
  await expect(rows(page, 'Nov 2026')).not.toHaveCount(0);
});

test('lay-by adds completed-month penalties and allocates payments to principal', async ({ page }) => {
  await page.goto('/#/admin/layby');
  const account = rows(page, 'R. Juniper');
  await expect(account).toContainText('K600');
  await expect(account).toContainText('K4,600');
  await page.getByRole('button', { name: /Business date/ }).click();
  await label(page, 'Date mode').selectOption('Choose a date');
  await label(page, 'Business date').fill('2026-11-06');
  await press(page, 'Apply date');
  await expect(account).toContainText('K4,000');
  await page.getByRole('button', { name: /Business date/ }).click();
  await label(page, 'Business date').fill('2027-01-06');
  await press(page, 'Apply date');
  await expect(account).toContainText('K1,200');
  await account.getByRole('button', { name: 'View', exact: true }).click();
  await press(page, 'Add instalment');
  await label(page, 'Amount (K)').fill('500');
  await press(page, 'Save instalment');
  await expect(dialog(page)).toContainText('K2,500');
  await expect(dialog(page)).toContainText('K4,700');
  await expect(dialog(page)).toContainText('K1,200');
});

test('returns, dispatch snapshot, partial receipt and independent customer outcome', async ({ page }) => {
  await page.addInitScript(() => { window.print = () => { window.printed = document.querySelector('#print-area').innerText; }; });
  await page.goto('/#/admin/returns');
  for (const [item, source] of [['Test kettle customer', 'Customer'], ['Test kettle warehouse', 'Warehouse']]) {
    await page.getByRole('button', { name: 'New return' }).click();
    await label(page, 'Item description').fill(item);
    await label(page, 'Quantity').fill('2');
    await label(page, 'Source').selectOption(source);
    await label(page, 'Supplier').selectOption('SUP0');
    await label(page, 'Reported fault').fill('Thermostat cuts out');
    await press(page, 'Record return');
    await saved(page);
  }
  await page.getByRole('button', { name: 'Create dispatch' }).click();
  await label(page, 'Supplier').selectOption('SUP0');
  await rows(dialog(page), 'Test kettle customer').getByRole('checkbox').check();
  await rows(dialog(page), 'Test kettle warehouse').getByRole('checkbox').check();
  await press(page, 'Create dispatch');
  await press(page, 'Print handover');
  const printed = await page.evaluate(() => window.printed);
  for (const text of ['GREEN CIDER INVESTMENTS', 'STOCK RETURN TO NORTHLINE APPLIANCES', 'Test kettle customer', 'Test kettle warehouse', 'Received by:', 'Sign:']) expect(printed).toContain(text);
  await rows(dialog(page), 'Test kettle customer').getByRole('button', { name: 'Record receipt' }).click();
  await label(page, 'Outcome / notes').fill('One item returned');
  await press(page, 'Save receipt');
  await expect(rows(dialog(page), 'Test kettle customer').getByRole('cell').nth(3)).toHaveText('1');
  await press(page, 'Close');
  await rows(page, 'Test kettle customer').getByRole('button', { name: 'View', exact: true }).click();
  await press(page, 'Update customer outcome');
  await label(page, 'Customer status').selectOption('Replaced');
  await press(page, 'Save outcome');
  await expect(dialog(page)).toContainText('Partially returned');
  await expect(dialog(page)).toContainText('Replaced');
  await dialog(page).getByRole('button', { name: /^DSP-/ }).click();
  await press(page, 'Print handover');
  expect(await page.evaluate(() => window.printed)).toBe(printed);
});

test('compliance renewal is shared and inventory moves against verified stock', async ({ page }) => {
  await page.goto('/#/admin/compliance');
  await page.getByRole('button', { name: 'Add certificate' }).click();
  await label(page, 'Certificate title').fill('Test inspection');
  await label(page, 'Issuing body').fill('Illustrative office');
  await label(page, 'Expiry date').fill('2026-12-16');
  await press(page, 'Save certificate');
  await expect(rows(page, 'Test inspection')).toContainText('Expiring soon');
  await chooseRole(page, 'Owner Portal');
  await nav(page).getByRole('link', { name: 'Compliance' }).click();
  await expect(rows(page, 'Test inspection')).toContainText('Expiring soon');
  await chooseRole(page, 'Administration');
  await nav(page).getByRole('link', { name: 'Compliance' }).click();
  await rows(page, 'Test inspection').getByRole('button', { name: 'View' }).click();
  await press(page, 'Renew certificate');
  await label(page, 'Expiry date').fill('2027-12-16');
  await press(page, 'Save renewal');
  await expect(dialog(page)).toContainText('Valid');
  await expect(rows(dialog(page), '16 Dec 2026')).toHaveCount(1);
  await press(page, 'Close');

  await nav(page).getByRole('link', { name: 'Inventory' }).click();
  await page.getByLabel('Location', { exact: true }).selectOption('online');
  const count = rows(page, '58-inch QLED TV').first();
  await expect(count).toContainText('Unknown');
  await count.getByRole('button', { name: 'Verify' }).click();
  await label(page, 'Verification').selectOption('yes');
  await label(page, 'Available units').fill('6');
  await label(page, 'Reserved units').fill('1');
  await label(page, 'Damaged units').fill('2');
  await label(page, 'Count reference / reason').fill('Test stocktake');
  await press(page, 'Save count');
  await expect(count.getByRole('cell').nth(5)).toHaveText('9');
  await page.getByRole('button', { name: 'Stock movement' }).click();
  await label(page, 'Tracked product').selectOption('P0');
  await label(page, 'Movement type').selectOption('Transfer');
  await label(page, 'Location').selectOption('online');
  await label(page, 'Transfer destination').selectOption('shop05');
  await label(page, 'Quantity').fill('2');
  await label(page, 'Reason / document reference').fill('Test transfer');
  await press(page, 'Save movement');
  await saved(page);
  await expect(count.getByRole('cell').nth(2)).toHaveText('4');
  await page.getByRole('main').getByLabel('Location', { exact: true }).selectOption('');
  await expect(rows(page, 'Test transfer')).toHaveCount(2);
});

test('Excel template, reviewed import, typed export and JSON reset/restore', async ({ page }) => {
  await page.addInitScript(() => {
    const createObjectURL = URL.createObjectURL;
    URL.createObjectURL = function (blob) {
      window.lastDownloadBlob = blob;
      return createObjectURL.call(URL, blob);
    };
  });
  await page.goto('/#/admin/reports');
  await page.getByRole('button', { name: 'Import Excel' }).click();
  const templatePromise = page.waitForEvent('download', { timeout: 20000 });
  await press(page, 'Download template');
  const template = await templatePromise;
  const book = new Excel.Workbook();
  expect(template.suggestedFilename()).toBe('Green-Cider-Sales-Template.xlsx');
  await book.xlsx.load(await downloadedBytes(page, template));
  const sheet = book.getWorksheet('Sales');
  expect(sheet.getRow(1).getCell(3).value).toBe('Shop Code');
  sheet.addRow(['2026-11-31', 'Test invalid sale', '05', 'Mika Banda', 1, 250]);
  sheet.addRow(sheet.getRow(2).values.slice(1));
  sheet.addRow([new Date('2026-12-06T00:00:00Z'), '=Test text', '05', 'Mika Banda', 1, 75]);
  await label(page, 'Excel workbook (.xlsx)').setInputFiles({
    name: 'Test-Sales.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(await book.xlsx.writeBuffer())
  });
  await press(page, 'Choose sheet');
  await press(page, 'Map columns');
  await press(page, 'Preview rows');
  await expect(dialog(page)).toContainText('2 ready · 2 skipped');
  await expect(dialog(page)).toContainText('Possible duplicate');
  await expect(dialog(page)).toContainText('valid date');
  await press(page, 'Import 2 ready rows');
  await saved(page);

  const exportPromise = page.waitForEvent('download', { timeout: 20000 });
  await page.getByRole('button', { name: 'Export Excel' }).click();
  const downloaded = await exportPromise;
  const exported = new Excel.Workbook();
  expect(downloaded.suggestedFilename()).toBe('Green-Cider-Operations-2026-12-06.xlsx');
  await exported.xlsx.load(await downloadedBytes(page, downloaded));
  expect(exported.worksheets.map(row => row.name)).toEqual(expect.arrayContaining([
    'Summary', 'Sales', 'Sale Payments', 'Lay-by', 'Lay-by Payments', 'Returns', 'Supplier Dispatches', 'Supplier Receipts', 'Inventory', 'Compliance'
  ]));
  const values = exported.getWorksheet('Sales').getRows(2, 40).map(row => row.values);
  const imported = values.find(value => value[3] === '=Test text');
  expect(imported[4]).toBe('05');
  expect(imported[2]).toBeInstanceOf(Date);
  expect(imported[10]).toBe(75);
  expect(imported[11]).toBe(0);
  expect(exported.getWorksheet('Summary').getCell('B2').value).toBe(values.reduce((total, row) => total + (row[10] || 0), 0));

  await nav(page).getByRole('link', { name: 'Settings' }).click();
  await expect(rows(page, 'Sales').filter({ hasText: '2' })).not.toHaveCount(0);
  const backupPromise = page.waitForEvent('download', { timeout: 20000 });
  await page.getByRole('button', { name: 'Download backup' }).click();
  const backup = await backupPromise;
  await page.getByRole('button', { name: 'Reset demo' }).click();
  await press(page, 'Cancel');
  await expect(page.getByText('No Excel imports have been committed.')).toHaveCount(0);
  await page.getByRole('button', { name: 'Reset demo' }).click();
  await press(page, 'Reset demo');
  await expect(page.getByText('No Excel imports have been committed.')).toBeVisible();
  await page.getByRole('button', { name: 'Restore backup' }).click();
  await label(page, 'JSON backup').setInputFiles({ name: backup.suggestedFilename(), mimeType: 'application/json',
    buffer: await downloadedBytes(page, backup) });
  await press(page, 'Validate backup');
  await press(page, 'Replace data');
  await saved(page);
  await expect(page.getByText('No Excel imports have been committed.')).toHaveCount(0);
});

test('owner mobile navigation and responsive tables, with no page errors', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/owner/overview');
  await expect(page.getByRole('heading', { name: 'Owner Overview' })).toBeVisible();
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await expect(roles(page).getByRole('link', { name: 'Daily Sales Desk' })).toBeVisible();
  await nav(page).getByRole('link', { name: 'Returns & Suppliers' }).click();
  await expect(page.getByRole('heading', { name: 'Returns & Suppliers' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'New return' })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const sections = ['inventory', 'layby', 'compliance', 'reports', 'performance'];
  for (const section of sections) {
    await page.goto('/#/owner/' + section);
    await expect(page.locator('main h1')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  }
  expect(errors).toEqual([]);
});
