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
const chooseDates = page => page.getByRole('button', { name: 'Choose dates', exact: true }).click();
async function setSalesDates(page, from, to) {
  await chooseDates(page);
  await label(page, 'Start date').fill(from);
  await label(page, 'End date').fill(to);
  await press(page, 'Apply dates');
  await saved(page);
}

function trackDownload(page) {
  return page.addInitScript(() => {
    const createObjectURL = URL.createObjectURL;
    URL.createObjectURL = function (blob) {
      window.lastDownloadBlob = blob;
      return createObjectURL.call(URL, blob);
    };
  });
}
async function downloadedBytes(page, download) {
  if (!(await download.failure())) return readFile(await download.path());
  // Managed browser environments can cancel the disk write after starting a download.
  const bytes = await page.evaluate(async () => Array.from(new Uint8Array(await window.lastDownloadBlob.arrayBuffer())));
  return Buffer.from(bytes);
}

test('split payment, item collection, shared metrics and persistence', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/#\/desk\/sales/);
  await expect(rows(page, '6 kg washing machine')).not.toContainText('SL-0107');
  await expect(roles(page).getByRole('link')).toHaveText(['Owner Portal', 'Administration', 'Daily Sales Desk']);
  await page.getByRole('button', { name: 'New sale' }).click();
  await label(page, 'Linked catalogue product (optional)').selectOption('P0');
  await label(page, 'Shop').fill('05');
  await label(page, 'Name (attendant)').fill('Mika Banda');
  await label(page, 'Initial payment (optional, K)').fill('10000');
  await label(page, 'Receipt number (optional)').fill('000735');
  await expect(dialog(page).locator('.form-summary')).toContainText('K3,200');
  await label(page, 'Initial payment (optional, K)').press('Enter');
  await saved(page);

  await page.getByRole('textbox', { name: 'Search sales' }).fill('000735');
  await expect(rows(page, '58-inch QLED TV')).toHaveCount(1);
  await expect(rows(page, '58-inch QLED TV')).toContainText('K3,200');
  await rows(page, '58-inch QLED TV').getByRole('button', { name: /View sale/ }).click();
  await expect(dialog(page)).toContainText('Receipt 000735');
  await expect(dialog(page)).not.toContainText(/SL-[A-Z0-9]+/);
  await expect(dialog(page).getByRole('button', { name: 'Record collection' })).toHaveCount(0);
  await press(page, 'Add payment');
  await label(page, 'Amount (K)').fill('3201');
  await label(page, 'Method').selectOption('Airtel Money');
  await press(page, 'Save payment');
  await expect(dialog(page).getByRole('alert')).toContainText('within the remaining balance');
  await label(page, 'Amount (K)').fill('3200');
  await press(page, 'Save payment');
  await expect(dialog(page)).toContainText('Not collected');
  await expect(dialog(page).getByRole('row').filter({ hasText: 'Airtel Money' })).toHaveCount(2);
  await press(page, 'Record collection');
  await press(page, 'Confirm collection');
  await expect(dialog(page)).toContainText('Collected on 06 Dec 2026');
  await expect(dialog(page).getByRole('button', { name: 'Record collection' })).toHaveCount(0);
  await press(page, 'Close');
  await chooseRole(page, 'Administration');
  await expect(page.getByRole('heading', { name: 'Operations Overview' })).toBeVisible();
  await nav(page).getByRole('link', { name: 'Inventory' }).click();
  const stock = rows(page, '58-inch QLED TV').filter({ hasText: 'Shop 05' }).first();
  await expect(stock.getByRole('cell').nth(2)).toHaveText('7');
  await expect(rows(page, 'Sale collection')).toHaveCount(1);
  await chooseRole(page, 'Owner Portal');
  const recorded = page.locator('.stat').filter({ hasText: 'Recorded sales' });
  await expect(recorded).toContainText('18 sales booked this month');
  await expect(page.locator('.stat').filter({ hasText: 'Not collected' })).toBeVisible();
  const value = await recorded.innerText();
  await page.reload();
  await expect(page).toHaveURL(/#\/owner\/overview/);
  await expect(recorded).toHaveText(value.replaceAll('\n', ' '), { useInnerText: true });
});

test('new sales capture receipt numbers and only offer collection at zero balance', async ({ page }) => {
  await trackDownload(page);
  await page.goto('/#/desk/release');
  const queueCard = page.locator('.stat');
  await expect(queueCard).toHaveCount(1);
  await expect(queueCard).toContainText('Items not collected');
  await expect(page.getByRole('heading', { name: 'Items Awaiting Pickup' })).toBeVisible();
  const startingCount = Number(await queueCard.locator('strong').innerText());
  await nav(page).getByRole('link', { name: 'Daily Sales' }).click();

  async function newSale(item, receipt, qty, initial) {
    await page.getByRole('button', { name: 'New sale' }).click();
    await label(page, 'Item description').fill(item);
    await label(page, 'Shop').fill('05');
    await label(page, 'Name (attendant)').fill('Mika Banda');
    await label(page, 'Receipt number (optional)').fill(receipt);
    await label(page, 'Quantity').fill(qty);
    await label(page, 'Unit price (K)').fill('100');
    await expect(dialog(page).getByRole('group', { name: 'Item collection' })).toBeHidden();
    await label(page, 'Initial payment (optional, K)').fill(initial);
  }

  await newSale('Counter pickup example', '000081', '2', '200');
  const collected = dialog(page).getByRole('radio', { name: 'Collected', exact: true });
  const notCollected = dialog(page).getByRole('radio', { name: 'Not collected', exact: true });
  await expect(notCollected).toBeChecked();
  await collected.check();
  await label(page, 'Initial payment (optional, K)').fill('199');
  await expect(collected).toBeHidden();
  await label(page, 'Initial payment (optional, K)').fill('200');
  await expect(notCollected).toBeChecked();
  await collected.check();
  await press(page, 'Save sale');
  await saved(page);
  await expect(rows(page, 'Counter pickup example').getByText('Collected', { exact: true })).toBeVisible();

  await newSale('Pickup later example', '000082', '3', '300');
  await expect(notCollected).toBeChecked();
  await press(page, 'Save sale');
  await saved(page);
  const downloadEvent = page.waitForEvent('download', { timeout: 15000 });
  await page.getByRole('button', { name: 'Export transactions' }).click();
  const workbook = new Excel.Workbook();
  await workbook.xlsx.load(await downloadedBytes(page, await downloadEvent));
  const transactionRows = workbook.getWorksheet('Transactions').getSheetValues().slice(2);
  expect(transactionRows.filter(row => row[18] === '000082').map(row => row[2])).toEqual(['Sale', 'Payment']);

  await nav(page).getByRole('link', { name: 'Not collected', exact: true }).click();
  await expect(queueCard.locator('strong')).toHaveText(String(startingCount + 3));
  await page.getByRole('textbox', { name: 'Search sales' }).fill('000082');
  await expect(queueCard.locator('strong')).toHaveText('3');
  await expect(rows(page, 'Pickup later example')).toContainText('Receipt 000082');
  await expect(rows(page, 'Counter pickup example')).toHaveCount(0);
});

test('grouping isolates Shop 05 and keeps sale and receipt dates distinct', async ({ page }) => {
  await page.goto('/');
  await chooseDates(page);
  await press(page, 'All dates');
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

test('daily sales resets to today and exports transactions using the active register filters', async ({ page }) => {
  await trackDownload(page);
  await page.goto('/');
  const title = page.locator('.heading');
  await expect(title).toContainText('Today · 6 Dec 2026');
  await expect(page.getByRole('heading', { name: 'Sales Register', exact: true })).toBeVisible();
  await expect(page.getByRole('main').locator('input[type=date]')).toHaveCount(0);
  await setSalesDates(page, '2026-12-01', '2026-12-06');
  await expect(title).toContainText('Period 01 Dec – 06 Dec');
  const exportPeriod = async () => {
    const downloadEvent = page.waitForEvent('download', { timeout: 15000 });
    await page.getByRole('button', { name: 'Export transactions' }).click();
    const download = await downloadEvent;
    const workbook = new Excel.Workbook();
    await workbook.xlsx.load(await downloadedBytes(page, download));
    expect(workbook.worksheets.map(sheet => sheet.name)).toEqual(['Transactions']);
    return workbook.worksheets[0].getSheetValues().slice(2);
  };
  const december = await exportPeriod();
  const split = december.filter(row => row[4] === 'SL-0101');
  expect(split.map(row => row[2])).toEqual(['Sale', 'Payment', 'Payment']);
  expect(split.map(row => row[13]).filter(Boolean)).toEqual([10000, 3200]);
  expect(december.filter(row => row[2] === 'Sale')).toHaveLength(17);
  expect(new Set(december.map(row => row[7])).size).toBeGreaterThan(1);

  await setSalesDates(page, '2026-12-01', '2026-12-03');
  await page.getByRole('button', { name: /^Outstanding\b/ }).click();
  const status = page.getByLabel('Status', { exact: true });
  await expect(status).toHaveValue('Outstanding');
  await expect(rows(page, '32-inch LED TV')).toBeVisible();
  await expect(rows(page, '240 L chest freezer')).toHaveCount(0);
  await page.getByRole('button', { name: /^Not collected\b/ }).click();
  await expect(status).toHaveValue('Not collected');
  await expect(rows(page, '240 L chest freezer')).toBeVisible();
  const pendingPickup = await exportPeriod();
  expect(pendingPickup.map(row => [row[4], row[17]])).toEqual([
    ['SL-0118', 'Not collected'], ['SL-0118', 'Not collected']
  ]);
  await page.getByLabel('Shop', { exact: true }).selectOption('shop03');
  await page.getByLabel('Attendant', { exact: true }).selectOption('A0');
  await status.selectOption('');
  const shopAndAttendant = await exportPeriod();
  expect(shopAndAttendant.length).toBeGreaterThan(0);
  expect(shopAndAttendant.every(row => row[7] === '03' && row[9] === 'Mika Banda')).toBe(true);
  await page.getByLabel('Shop', { exact: true }).selectOption('');
  await page.getByLabel('Attendant', { exact: true }).selectOption('');

  await setSalesDates(page, '2026-11-06', '2026-11-06');
  const november = await exportPeriod();
  const earlierSalePayment = november.find(row => row[4] === 'SL-0110');
  expect(earlierSalePayment[2]).toBe('Payment');
  expect(earlierSalePayment[1].toISOString().slice(0, 10)).toBe('2026-11-06');
  expect(earlierSalePayment[5].toISOString().slice(0, 10)).toBe('2026-11-05');
  expect(earlierSalePayment[13]).toBe(2000);
  await nav(page).getByRole('link', { name: 'Outstanding Payments' }).click();
  await nav(page).getByRole('link', { name: 'Daily Sales' }).click();
  await expect(title).toContainText('Today · 6 Dec 2026');
});

test('Outstanding Payments shows the count and balance for its payment status filter', async ({ page }) => {
  await trackDownload(page);
  await page.goto('/#/desk/outstanding');
  await expect(page.getByRole('heading', { name: 'Outstanding Balances', exact: true })).toBeVisible();
  const cards = page.locator('.stats .stat');
  await expect(cards).toHaveCount(2);
  const count = cards.filter({ hasText: 'Sales with a balance' }).locator('strong');
  const amount = cards.filter({ hasText: 'Total outstanding' }).locator('strong');
  const status = page.getByLabel('Status', { exact: true });
  await expect(status.locator('option')).toHaveText(['All outstanding', 'Unpaid', 'Partially paid']);
  await expect(page.getByRole('button', { name: 'By day', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await setSalesDates(page, '2026-12-06', '2026-12-06');
  await expect(count).toHaveText('3');
  await expect(amount).toHaveText('K8,600');
  const dayMetrics = page.locator('.day-group .group-metrics');
  await expect(dayMetrics.locator('small')).toHaveText(['Sales with a balance', 'Outstanding balance']);
  await expect(dayMetrics.locator('b')).toHaveText(['3', 'K8,600']);
  await status.selectOption('Unpaid');
  await expect(count).toHaveText('1');
  await expect(amount).toHaveText('K3,500');
  await status.selectOption({ label: 'Partially paid' });
  await expect(count).toHaveText('2');
  await expect(amount).toHaveText('K5,100');
  await expect(dayMetrics.locator('b')).toHaveText(['2', 'K5,100']);
  await expect(rows(page, 'Partially paid')).toHaveCount(2);
  await expect(rows(page, 'Unpaid')).toHaveCount(0);

  const downloadEvent = page.waitForEvent('download', { timeout: 15000 });
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const workbook = new Excel.Workbook();
  await workbook.xlsx.load(await downloadedBytes(page, await downloadEvent));
  expect(workbook.getWorksheet('Sales').rowCount).toBe(3);
  expect(workbook.getWorksheet('Summary').getCell('B4').value).toBe(5100);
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
  await expect(dialog(page).getByRole('button', { name: 'Record collection' })).toBeDisabled();
  await press(page, 'Add instalment');
  await label(page, 'Amount (K)').fill('500');
  await press(page, 'Save instalment');
  await expect(dialog(page)).toContainText('K2,500');
  await expect(dialog(page)).toContainText('K4,700');
  await expect(dialog(page)).toContainText('K1,200');
  await press(page, 'Add instalment');
  await label(page, 'Amount (K)').fill('4700');
  await press(page, 'Save instalment');
  await expect(dialog(page)).toContainText('Not collected');
  await press(page, 'Record collection');
  await press(page, 'Confirm collection');
  await expect(dialog(page)).toContainText('Collected 06 Jan 2027');
});

test('returns, dispatch snapshot, partial receipt and independent customer outcome', async ({ page }) => {
  await page.addInitScript(() => { window.print = () => { window.printed = document.querySelector('#print-area').innerText; }; });
  await page.goto('/#/admin/returns');
  for (const [item, source] of [['Test kettle customer', 'Customer'], ['Test kettle warehouse', 'Warehouse']]) {
    await page.getByRole('button', { name: 'New return' }).click();
    await label(page, 'Item description').fill(item);
    await label(page, 'Quantity').fill('2');
    await label(page, 'Source').selectOption(source);
    await label(page, 'Supplier').fill('Northlne Appliances');
    await label(page, 'Supplier').press('Enter');
    await expect(label(page, 'Supplier')).toHaveValue('Northline Appliances');
    await label(page, 'Reported fault').fill('Thermostat cuts out');
    await press(page, 'Record return');
    await saved(page);
  }
  await page.getByRole('button', { name: 'Create dispatch' }).click();
  await label(page, 'Supplier').fill('Northline');
  await label(page, 'Supplier').press('Enter');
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
  await expect(label(page, 'Customer status').locator('option', { hasText: 'Refunded' })).toHaveCount(0);
  await label(page, 'Customer status').selectOption('Exchanged');
  await label(page, 'Item received in exchange').fill('Any selected alternative');
  await label(page, 'Agreed top-up (K, optional)').fill('125');
  await press(page, 'Save outcome');
  await expect(dialog(page)).toContainText('Partially returned');
  await expect(dialog(page)).toContainText('Exchanged');
  await expect(dialog(page)).toContainText('Any selected alternative');
  await expect(dialog(page)).toContainText('K125');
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
  await label(page, 'Damaged units').fill('2');
  await label(page, 'Count reference / reason').fill('Test stocktake');
  await press(page, 'Save count');
  await expect(count.getByRole('cell').nth(4)).toHaveText('8');
  await page.getByRole('button', { name: 'Stock movement' }).click();
  await label(page, 'Tracked product').selectOption('P0');
  await label(page, 'Movement type').selectOption('Transfer');
  await label(page, 'Location').selectOption('online');
  await label(page, 'Transfer destination').selectOption('shop05');
  await label(page, 'Quantity').fill('2');
  await label(page, 'Reason / document reference (optional)').fill('Test transfer');
  await press(page, 'Save movement');
  await saved(page);
  await expect(count.getByRole('cell').nth(2)).toHaveText('4');
  await page.getByRole('button', { name: 'Receive stock' }).click();
  await label(page, 'Tracked product').selectOption('P0');
  await label(page, 'Location').selectOption('online');
  await label(page, 'Quantity').fill('3');
  await press(page, 'Save delivery');
  await saved(page);
  await expect(count.getByRole('cell').nth(2)).toHaveText('7');
  await page.getByRole('main').getByLabel('Location', { exact: true }).selectOption('');
  await expect(rows(page, 'Test transfer')).toHaveCount(2);
});

test('Excel template, reviewed import, typed export and JSON reset/restore', async ({ page }) => {
  await trackDownload(page);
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
  expect(downloaded.suggestedFilename()).toBe('Green-Cider-Sales-Collections-2026-12-06.xlsx');
  await exported.xlsx.load(await downloadedBytes(page, downloaded));
  expect(exported.worksheets.map(row => row.name)).toEqual([
    'Report details', 'Sales and collections summary', 'Recorded sales', 'Received payments'
  ]);
  const values = exported.getWorksheet('Recorded sales').getRows(2, 40).map(row => row.values);
  const imported = values.find(value => value[2] === '=Test text');
  expect(imported[3]).toBe('Shop 05');
  expect(imported[1]).toBeInstanceOf(Date);
  expect(imported[6]).toBe(75);
  expect(imported[7]).toBe(0);
  expect(exported.getWorksheet('Sales and collections summary').getCell('B2').value).toBe(values.reduce((total, row) => total + (row[6] || 0), 0));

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

test('overview period controls show role-specific charts and comparison periods', async ({ page }) => {
  await page.goto('/#/admin/overview');
  const period = page.getByLabel('Period', { exact: true });
  const subtitle = page.locator('.heading p');
  const sales = page.locator('.stat').filter({ hasText: 'Recorded sales' });
  const collections = page.locator('.stat').filter({ hasText: 'Actual collections' });
  const lineChart = page.locator('.overview-line-chart');
  const salesPoints = lineChart.locator('.line-dots.line-sales circle');
  const collectionPoints = lineChart.locator('.line-dots.line-collections circle');
  const dailyBars = page.locator('.chart-compact .bar-group');
  const monthlyBars = page.locator('.chart-months .bar-group');
  await expect(subtitle).toHaveText('December 2026 · Through 6 Dec');
  await expect(period).toHaveValue('month');
  await expect(period.locator('option')).toHaveText([
    'Month to date', 'Last 7 days', 'Last 14 days', 'Previous month', 'Last 30 days', 'Last 2 months', 'Custom'
  ]);
  await expect(page.getByLabel('From', { exact: true })).toHaveCount(0);
  await expect(sales).toContainText('17 sales booked this month');
  await expect(collections).toContainText('vs the same dates last month');
  await expect(lineChart).toHaveCount(1);
  await expect(lineChart.locator('polyline')).toHaveCount(2);
  await expect(salesPoints).toHaveCount(6);
  await expect(collectionPoints).toHaveCount(6);
  await expect(salesPoints.last().locator('title')).toHaveText('06 Dec 2026 · Recorded sales K44,950 · Actual collections K36,350');

  await period.selectOption('week');
  await expect(subtitle).toHaveText('30 Nov 2026 – 06 Dec 2026');
  await expect(dailyBars).toHaveCount(7);
  await expect(sales).toContainText('booked in the last 7 days');
  await expect(collections).toContainText('+220.7% vs the previous week');
  await period.selectOption('fortnight');
  await expect(dailyBars).toHaveCount(14);
  await period.selectOption('last-month');
  await expect(subtitle).toHaveText('November 2026');
  await expect(salesPoints).toHaveCount(30);
  await expect(collectionPoints).toHaveCount(30);
  await expect(salesPoints.last().locator('title')).toHaveText('30 Nov 2026 · Recorded sales K0 · Actual collections K0');
  await expect(collections).toContainText('vs October 2026');
  await period.selectOption('days30');
  await expect(lineChart).toHaveCount(1);
  await expect(salesPoints).toHaveCount(30);
  await expect(collectionPoints).toHaveCount(30);
  await expect(collections).toContainText('+101.3% vs the previous 30 days');
  await period.selectOption('months2');
  await expect(subtitle).toHaveText('01 Nov 2026 – 06 Dec 2026');
  await expect(salesPoints).toHaveCount(36);
  await expect(collectionPoints).toHaveCount(36);

  await period.selectOption('custom');
  await expect(page.getByLabel('From', { exact: true })).toBeVisible();
  await page.getByLabel('From', { exact: true }).fill('2026-12-01');
  await page.getByLabel('To', { exact: true }).fill('2026-12-03');
  await expect(dailyBars).toHaveCount(3);
  await expect(subtitle).toHaveText('01 Dec 2026 – 03 Dec 2026');
  await page.getByLabel('From', { exact: true }).fill('2026-06-01');
  await expect(page.getByText('Choose a range of two months or less.')).toBeVisible();

  await chooseRole(page, 'Owner Portal');
  await expect(period.locator('option')).toContainText(['Last 6 months', 'Last 12 months']);
  await period.selectOption('months6');
  await expect(monthlyBars).toHaveCount(6);
  await expect(lineChart).toHaveCount(0);
  await period.selectOption('year');
  await expect(monthlyBars).toHaveCount(12);
  await expect(collections).toContainText('No collections in the previous 12 months');
  await expect(page.getByLabel('To', { exact: true })).toHaveCount(0);
});

test('supplier entry and role-specific report periods and previews', async ({ page }) => {
  await page.addInitScript(() => { window.print = () => { window.printed = document.querySelector('#print-area').innerText; }; });
  await page.goto('/#/admin/returns');
  await page.getByRole('button', { name: 'New return' }).click();
  await label(page, 'Supplier').fill('Test Distribution');
  await press(page, 'Add “Test Distribution” as a new supplier');
  await expect(label(page, 'Supplier')).toHaveValue('Test Distribution');
  await label(page, 'Item description').fill('Test distribution return');
  await label(page, 'Reported fault').fill('Stopped working');
  await press(page, 'Record return');
  await saved(page);
  await expect(rows(page, 'Test distribution return')).toContainText('Test Distribution');
  await page.goto('/#/admin/suppliers');
  const panels = page.getByRole('main').getByRole('heading', { level: 2 });
  await expect(panels.nth(0)).toHaveText('Supplier dispatches');
  await expect(panels.nth(1)).toHaveText('Supplier directory');
  await expect(rows(page, 'Test Distribution')).toHaveCount(1);
  await page.goto('/#/admin/reports');
  const period = page.getByLabel('Period', { exact: true });
  await expect(period.locator('option')).toHaveText([
    'Month to date', 'Last 7 days', 'Last 2 weeks', 'Last 30 days', 'Previous month', 'Last 2 months', 'Custom dates'
  ]);
  await expect(page.getByLabel('From', { exact: true })).toHaveCount(0);
  await period.selectOption('custom');
  await expect(page.getByLabel('From', { exact: true })).toBeVisible();
  await period.selectOption('week');
  const report = page.getByLabel('Report', { exact: true });
  await expect(report.locator('option[value="methods"]')).toHaveCount(0);
  await report.selectOption('returns');
  await expect(page.getByRole('heading', { name: 'Supplier follow-up', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Print report', exact: true }).click();
  expect(await page.evaluate(() => window.printed)).toContain('Returns & Suppliers');
  await page.goto('/#/owner/reports');
  await report.selectOption('methods');
  await expect(page.getByRole('heading', { name: 'Collections by method', exact: true }).first()).toBeVisible();
  await page.goto('/#/owner/performance');
  await expect(period.locator('option[value="months6"]')).toHaveText('Last 6 months');
  await expect(period.locator('option[value="year"]')).toHaveText('Last 12 months');
  await expect(page.getByLabel('To', { exact: true })).toHaveCount(0);
  await period.selectOption('custom');
  await expect(page.getByLabel('To', { exact: true })).toBeVisible();
});

test('owner mobile navigation and responsive tables, with no page errors', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/owner/overview');
  await expect(page.getByRole('heading', { name: 'Owner Overview' })).toBeVisible();
  await expect(page.locator('.overview-line-chart')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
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
