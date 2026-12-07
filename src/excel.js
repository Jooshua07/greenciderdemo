import { cents, complianceStatus, dateValue, find, inRange, iso, itemStatus, laybyStatus, laybyTotals, METHODS, newId, paidFor,
  quantity, receivedFor, requireThat, saleRegisterStatus, saleStatus, saleValue, sum } from './model.js';
import { saveOpening } from './operations.js';
import { amountCell, download, esc, formGrid, input, modal, nameRequired, notice, opt, select, table } from './ui.js';

const workbookType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const excel = async () => (await import('exceljs/dist/exceljs.min.js')).default;
const configs = {
  sales: { title: 'Sales', fields: ['Date', 'Item', 'Shop Code', 'Attendant', 'Quantity', 'Unit Price', 'Paid', 'Payment Date', 'Payment Method', 'Reference', 'Note', 'Receipt Number'],
    required: ['Date', 'Item', 'Shop Code', 'Attendant', 'Quantity', 'Unit Price'],
    sample: ['2026-12-06', 'Demo HDMI cable', '05', 'Mika Banda', 1, 250, 100, '2026-12-06', 'Cash', 'DEMO-001', 'Sample row', '000042'] },
  returns: { title: 'Returns', fields: ['Received Date', 'Item', 'Source', 'Shop Code', 'Quantity', 'Invoice Reference', 'Contact', 'Fault', 'Supplier', 'Comments'],
    required: ['Received Date', 'Item', 'Source', 'Quantity', 'Fault'],
    sample: ['2026-12-06', 'Demo desk fan', 'Warehouse', 'WH', 1, '', '', 'Fan speed intermittent', 'Kafue Home Supply', 'Sample row'] },
  stock: { title: 'Opening Counts', fields: ['Stocktake Date', 'SKU', 'Shop Code', 'Verified', 'Available', 'Reserved', 'Damaged', 'Reason'],
    required: ['Stocktake Date', 'SKU', 'Shop Code', 'Verified', 'Reason'],
    sample: ['2026-12-06', 'GC-100', 'WEB', 'Yes', 8, 0, 1, 'Demo opening count'] }
};

async function buildWorkbook(filename, sheets) {
  const Excel = await excel();
  const workbook = new Excel.Workbook();
  workbook.creator = 'Green Cider Investments demo';
  for (const [name, columns, rows] of sheets) {
    const sheet = workbook.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
    sheet.columns = columns.map(col => {
      const [header, type] = Array.isArray(col) ? col : [col];
      return { header, width: Math.max(17, Math.min(36, header.length + 7)),
        ...(type === 'money' ? { style: { numFmt: '"K"#,##0.00' } } : type === 'date' ? { style: { numFmt: 'dd mmm yyyy' } } : {}) };
    });
    for (const record of rows) sheet.addRow(record.map((value, index) => {
      if (value === '' || value == null) return null;
      const col = columns[index];
      if (col?.[1] === 'date') return new Date(value + 'T00:00:00Z');
      if (col?.[1] === 'money') return value / 100;
      // Strings are stored as typed string cells, including strings beginning with formula characters.
      return value;
    }));
    sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF154234' } };
    sheet.getRow(1).height = 20;
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
  }
  download(filename, await workbook.xlsx.writeBuffer(), workbookType);
}
const d = label => [label, 'date'];
const k = label => [label, 'money'];
const name = (items, id) => find(items, id)?.name || '';
const code = (state, id) => find(state.shops, id)?.code || '';
function salesSheets(state, rows, payments, cutoff) {
  return [
    ['Sales', ['Sale ID', d('Date'), 'Item', 'Shop Code', 'Shop', 'Attendant', 'SKU', 'Quantity', k('Unit Price'), k('Value'),
      k('Paid at Cutoff'), k('Balance at Cutoff'), 'Payment Status', d('Item Collection Date'), 'Note', 'Receipt Number'],
    rows.map(row => {
      const paid = paidFor(state, row.id, cutoff);
      return [row.id, row.date, row.item, code(state, row.shopId), name(state.shops, row.shopId), name(state.attendants, row.attendantId),
        find(state.products, row.productId)?.sku, row.qty, row.unitPrice, saleValue(row), paid, saleValue(row) - paid, saleStatus(state, row, cutoff),
        row.releaseDate && (!cutoff || row.releaseDate <= cutoff) ? row.releaseDate : '', row.note, row.receiptNumber];
    })],
    ['Sale Payments', ['Payment ID', 'Sale ID', 'Item', 'Shop Code', 'Attendant', d('Sale Date'), d('Payment Date'), k('Amount'), 'Method', 'Reference', 'Note', 'Receipt Number'],
      payments.map(row => {
        const sale = find(state.sales, row.saleId);
        return [row.id, row.saleId, sale.item, code(state, sale.shopId), name(state.attendants, sale.attendantId),
          sale.date, row.date, row.amount, row.method, row.reference, row.note, sale.receiptNumber];
      })]
  ];
}
export async function exportTransactions(state, { from, to }, base) {
  requireThat(!from || !to || from <= to, 'Select a valid date range.');
  const sales = new Map(base.map(sale => [sale.id, sale]));
  const details = sale => [sale.id, sale.date, sale.item, code(state, sale.shopId), name(state.shops, sale.shopId), name(state.attendants, sale.attendantId)];
  const rows = [
    ...base.filter(sale => inRange(sale.date, from, to)).map(sale => [
      sale.date, 'Sale', sale.id, ...details(sale), sale.qty, sale.unitPrice, saleValue(sale), null, '', '', sale.note,
      saleRegisterStatus(state, sale, to), sale.receiptNumber
    ]),
    ...state.payments.filter(payment => sales.has(payment.saleId) && inRange(payment.date, from, to)).map(payment => [
      payment.date, 'Payment', payment.id, ...details(sales.get(payment.saleId)), null, null, null, payment.amount,
      payment.method, payment.reference, payment.note, saleRegisterStatus(state, sales.get(payment.saleId), to), sales.get(payment.saleId).receiptNumber
    ])
  ].sort((a, b) => a[0].localeCompare(b[0]) || b[1].localeCompare(a[1]));
  const period = from === to ? from || 'All-Dates' : (from || 'Start') + '_to_' + (to || 'Present');
  return buildWorkbook('Green-Cider-Transactions-' + period + '.xlsx', [
    ['Transactions', [d('Transaction Date'), 'Transaction Type', 'Transaction ID', 'Sale ID', d('Sale Date'), 'Item', 'Shop Code', 'Shop', 'Attendant',
      'Quantity', k('Unit Price'), k('Sale Amount'), k('Payment Amount'), 'Payment Method', 'Payment Reference', 'Note', 'Sale Status at Period End', 'Receipt Number'], rows]
  ]);
}
export async function exportSales(state, filters, base) {
  requireThat(!filters.from || !filters.to || filters.from <= filters.to, 'Select a valid date range.');
  const rows = base.filter(row => inRange(row.date, filters.from, filters.to));
  const ids = new Set(base.map(row => row.id));
  const payments = state.payments.filter(row => ids.has(row.saleId) && inRange(row.date, filters.from, filters.to));
  const value = sum(rows, saleValue);
  const paid = sum(rows, row => paidFor(state, row.id, filters.to));
  return buildWorkbook('Green-Cider-Sales-' + state.settings.date + '.xlsx', [
    ['Summary', ['Measure', k('Amount ZMW'), 'Scope'], [
      ['Recorded sales', value, 'Booked by sale date'], ['Paid against these sales', paid, 'Cumulative through end date'],
      ['Outstanding on these sales', value - paid, 'Sale value less paid at cutoff'],
      ['Actual collections', sum(payments, row => row.amount), 'Received by payment date'],
      ['Period', null, [filters.from || 'All earlier dates', filters.to || 'All later dates'].join(' to ')],
      ['Shop', null, name(state.shops, filters.shop) || 'All shops'],
      ['Attendant', null, name(state.attendants, filters.attendant) || 'All attendants'],
      ['Search / payment status', null, [filters.search, filters.status].filter(Boolean).join(' / ') || 'All']
    ]], ...salesSheets(state, rows, payments, filters.to)
  ]);
}
export async function exportReport(state, data, owner) {
  const { metrics } = data;
  const lines = data.dispatches.flatMap(batch => batch.lines.map(line => ({ batch, line })));
  const ids = new Set(lines.map(({ line }) => line.id));
  const openLaybys = data.laybys.filter(row => ['Active', 'Overdue'].includes(laybyStatus(state, row)));
  const overdue = openLaybys.filter(row => laybyStatus(state, row) === 'Overdue');
  const outstandingBySale = data.records.filter(row => row.date <= data.to && saleValue(row) > paidFor(state, row.id, data.to));
  const activeByMonth = [...new Set([...metrics.selected.map(row => row.date), ...metrics.payments.map(row => row.date)].map(date => date.slice(0,7)))].sort();
  const groupStats = (label, sales, payments) => [label, sales.length, sum(sales, saleValue), sum(payments, row => row.amount),
    sum(sales, row => saleValue(row) - paidFor(state, row.id, data.to))];
  const groupCols = ['Group', 'Sale count', k('Recorded sales'), k('Actual collections'), k('Balance on period sales')];
  return buildWorkbook('Green-Cider-Operations-' + state.settings.date + '.xlsx', [
    ['Summary', ['Measure', k('Amount ZMW'), 'Scope'], [
      ['Recorded sales', metrics.value, 'Booked by sale date'], ['Actual collections', metrics.collections, 'Received by payment date'],
      ['Paid against these sales', metrics.against, 'Cumulative through period end'],
      ['Outstanding on period sales', metrics.outstanding, 'Period sales at period end'],
      ['Ordinary sales outstanding', data.outstanding, 'All booked sales at period end'],
      ['Lay-by collections', sum(data.layPayments, row => row.amount), 'Separate from ordinary sales'],
      ['Overdue lay-by balance', sum(overdue, row => laybyTotals(state, row).balance), 'Current operational snapshot'],
      ['Sales period', null, data.from + ' to ' + data.to], ['Previous comparison', null, data.priorFrom + ' to ' + data.priorTo],
      ['Prior recorded sales', data.prior.value, 'Comparison dates above'],
      ['Prior actual collections', data.prior.collections, 'Comparison dates above'],
      ['Shop', null, name(state.shops, data.shop) || 'All shops'], ['Operational snapshot date', null, state.settings.date]
    ]],
    ...salesSheets(state, metrics.selected, metrics.payments, data.to),
    ['Outstanding Sales', ['Sale ID', d('Sale date'), 'Item', 'Shop Code', k('Value'), k('Paid'), k('Balance')], outstandingBySale.map(row =>
      [row.id, row.date, row.item, code(state, row.shopId), saleValue(row), paidFor(state, row.id, data.to), saleValue(row) - paidFor(state, row.id, data.to)])],
    ['By Shop', groupCols, state.shops.filter(row => !data.shop || row.id === data.shop).map(shop => groupStats(shop.name,
      metrics.selected.filter(row => row.shopId === shop.id), metrics.payments.filter(row => find(state.sales, row.saleId).shopId === shop.id)))],
    ['By Attendant', groupCols, state.attendants.map(person => groupStats(person.name,
      metrics.selected.filter(row => row.attendantId === person.id), metrics.payments.filter(row => find(state.sales, row.saleId).attendantId === person.id)))],
    ['By Month', groupCols, activeByMonth.map(month => groupStats(month, metrics.selected.filter(row => row.date.startsWith(month)),
      metrics.payments.filter(row => row.date.startsWith(month))))],
    ['Lay-by', ['Account ID', 'Customer', 'Shop Code', 'Item', d('Start'), d('Due Date'), k('Original Price'), k('Principal Paid'), k('Principal Due'),
      k('Penalty Charged'), k('Penalty Due'), k('Balance'), 'Status'], data.laybys.map(row => {
      const t = laybyTotals(state, row);
      return [row.id, row.customer, code(state, row.shopId), row.item, row.start, row.dueDate, row.price, t.principalPaid,
        t.principal, t.penalty, t.penaltyDue, t.balance, laybyStatus(state, row)];
    })],
    ['Lay-by Payments', ['Payment ID', 'Account ID', d('Payment Date'), k('Amount'), 'Method', 'Reference', 'Note'],
      data.layPayments.map(row => [row.id, row.laybyId, row.date, row.amount, row.method, row.reference, row.note])],
    ['Returns', ['Case ID', d('Received Date'), 'Item', 'Source', 'Shop Code', 'Quantity', 'Invoice Reference', ...(!owner ? ['Contact'] : []),
      'Fault', 'Supplier', 'Customer Outcome', 'Item Journey', 'Comments'],
      data.returns.map(row => [row.id, row.date, row.item, row.source, code(state, row.shopId), row.qty, row.invoice, ...(!owner ? [row.contact] : []),
        row.problem, name(state.suppliers, row.supplierId), row.customerStatus, itemStatus(state, row), row.notes])],
    ['Supplier Dispatches', ['Dispatch ID', 'Line ID', 'Case ID', 'Supplier', d('Sent Date'), 'Product', 'Fault', 'Qty Sent', 'Qty Received', 'Outstanding', 'Signed Paper Reference'],
      lines.map(({ batch, line }) => {
        const received = receivedFor(state, line);
        return [batch.id, line.id, line.caseId, batch.supplier, batch.date, line.item, line.problem, line.qty, received, line.qty - received, batch.signedRef];
      })],
    ['Supplier Receipts', ['Receipt ID', 'Line ID', d('Receipt Date'), 'Quantity', 'Outcome'],
      state.receipts.filter(row => ids.has(row.lineId)).map(row => [row.id, row.lineId, row.date, row.qty, row.outcome])],
    ['Inventory', ['SKU', 'Product', 'Category', 'Shop Code', 'Status', 'Available', 'Reserved', 'Damaged', 'Physical'],
      data.inventory.map(row => [row.product.sku, row.product.name, row.product.category, code(state, row.shopId), row.balance ? 'Verified' : 'Unknown',
        row.balance?.available, row.balance?.reserved, row.balance?.damaged, row.balance?.physical])],
    ['Compliance', ['Certificate ID', 'Title', 'Issuing Body', 'Scope', d('Issue Date'), d('Expiry Date'), 'Status', 'Renewal Count'],
      data.compliance.map(row => [row.id, row.title, row.body, row.shopId ? name(state.shops, row.shopId) : 'Company', row.issue, row.expiry,
        complianceStatus(state, row), row.history.length])]
  ]);
}

const blank = value => value == null || typeof value === 'string' && !value.trim();
function plain(value) {
  if (value instanceof Date || ['string', 'number', 'boolean'].includes(typeof value) || value == null) return value;
  throw new Error('Use plain cell values. Formulas, links and Excel errors require review.');
}
function display(value) {
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? iso(value) : 'Invalid date';
  if (value && typeof value === 'object') return '[structured Excel cell]';
  return String(value ?? '');
}
function importDate(raw, date1904 = false) {
  if (raw instanceof Date) return dateValue(iso(raw));
  if (typeof raw === 'number') {
    requireThat(Number.isInteger(raw) && (date1904 ? raw >= 0 : raw > 0 && raw !== 60), 'Invalid Excel date serial.');
    const base = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, raw < 60 ? 31 : 30);
    const date = new Date(base + raw * 86400000);
    requireThat(Number.isFinite(date.getTime()), 'Invalid Excel date serial.');
    return dateValue(iso(date));
  }
  return dateValue(String(raw ?? '').trim());
}
const clean = value => String(value ?? '').trim();
const lower = value => clean(value).toLowerCase();
function match(items, value, field, label, optional = false) {
  if (optional && blank(value)) return '';
  const item = items.find(row => lower(row[field]) === lower(value));
  requireThat(item, label + ' must match a configured entry.');
  return item.id;
}
function saleKey(row) {
  return [row.date, row.shopId, row.attendantId, lower(row.item), row.qty, row.unitPrice].join('|');
}
function returnKey(row) {
  return [row.date, row.source, row.shopId, lower(row.item), lower(row.invoice), lower(row.problem)].join('|');
}
function evaluate(type, workbook, worksheet, mapping, state) {
  const sales = new Set(state.sales.map(saleKey));
  const returns = new Set(state.returnCases.map(returnKey));
  const openings = new Set(state.openings.map(row => row.productId + '|' + row.shopId));
  const issues = [];
  const valid = [];
  let total = 0;
  worksheet.eachRow((row, number) => {
    if (number === 1) return;
    if (!Object.values(mapping).some(column => column && !blank(row.getCell(column).value))) return;
    total++;
    const raw = Object.entries(mapping).map(([field, column]) => [field, column ? row.getCell(column).value : null]);
    const preview = raw.filter(([, value]) => !blank(value)).map(([field, value]) => field + ': ' + display(value)).join(' · ');
    try {
      const values = Object.fromEntries(raw.map(([field, value]) => [field, plain(value)]));
      const parseDate = value => importDate(value, workbook.properties.date1904);
      const shopId = match(state.shops, values['Shop Code'], 'code', 'Shop code', type === 'returns');
      let record;
      let key;
      let seen;
      if (type === 'sales') {
        const date = parseDate(values.Date);
        const qty = quantity(values.Quantity);
        const unitPrice = cents(values['Unit Price']);
        const paid = blank(values.Paid) ? 0 : cents(values.Paid, true);
        requireThat(Number.isSafeInteger(qty * unitPrice) && paid <= qty * unitPrice, 'Paid exceeds the sale total or the total is too large.');
        const payDate = blank(values['Payment Date']) ? date : parseDate(values['Payment Date']);
        requireThat(date <= state.settings.date && payDate >= date && payDate <= state.settings.date, 'Sale or payment date is outside the allowed range.');
        const method = blank(values['Payment Method']) ? 'Unknown' : METHODS.find(method => lower(method) === lower(values['Payment Method']));
        requireThat(method, 'Unrecognised payment method.');
        record = { date, item: nameRequired(values.Item, 'Item'), shopId, attendantId: match(state.attendants, values.Attendant, 'name', 'Attendant'),
          qty, unitPrice, note: clean(values.Note), receiptNumber: clean(values['Receipt Number']), paid, payDate, method, reference: clean(values.Reference) };
        key = saleKey(record);
        seen = sales;
      } else if (type === 'returns') {
        const source = ['Customer', 'Shop', 'Warehouse'].find(entry => lower(entry) === lower(values.Source));
        const date = parseDate(values['Received Date']);
        requireThat(source && date <= state.settings.date, 'Choose a valid source and a date on or before the business date.');
        record = { date, item: nameRequired(values.Item, 'Item'), source, shopId, qty: quantity(values.Quantity),
          invoice: clean(values['Invoice Reference']), contact: source === 'Customer' ? clean(values.Contact) : '',
          problem: nameRequired(values.Fault, 'Reported fault'), supplierId: match(state.suppliers, values.Supplier, 'name', 'Supplier', true),
          notes: clean(values.Comments), customerStatus: source === 'Customer' ? 'Pending' : 'Not applicable' };
        key = returnKey(record);
        seen = returns;
      } else {
        const value = lower(values.Verified);
        requireThat(['yes', 'no', 'true', 'false'].includes(value), 'Verified must be Yes or No.');
        const verified = value === 'yes' || value === 'true';
        const date = parseDate(values['Stocktake Date']);
        requireThat(date <= state.settings.date, 'Stocktake date cannot be after the business date.');
        const productId = match(state.products.filter(row => row.tracked), values.SKU, 'sku', 'Tracked SKU');
        if (!verified) requireThat(['Available', 'Reserved', 'Damaged'].every(field => blank(values[field])),
          'Clear quantities for unknown balances.');
        record = { productId, shopId, date, verified, available: verified ? quantity(values.Available, true) : 0,
          reserved: verified ? quantity(values.Reserved, true) : 0, damaged: verified ? quantity(values.Damaged, true) : 0,
          reason: nameRequired(values.Reason, 'Reason') };
        key = productId + '|' + shopId;
        const existing = state.openings.find(row => row.productId === productId && row.shopId === shopId);
        if (existing && !existing.verified && verified) openings.delete(key);
        seen = openings;
      }
      requireThat(!seen.has(key) && !valid.some(entry => entry.key === key), 'Possible duplicate or opening count already exists. Review manually.');
      seen.add(key);
      valid.push({ record, number, preview, key });
    } catch (error) { issues.push({ number, preview, message: error.message }); }
  });
  return { valid, issues, total };
}

export function importDialog(ctx, initial = 'sales') {
  let type = initial;
  let workbook;
  let sheetName;
  let mapping;
  const config = () => configs[type];
  function stepOne() {
    modal('Import Excel', notice('Choose a clean template and preview changes before writing. Historical mixed stock-return registers and handover forms require assisted reconciliation.') +
      formGrid([
        select('type', 'Record type', Object.entries(configs).map(([key, value]) => opt(key, value.title)), type),
        input('file', 'Excel workbook (.xlsx)', { type: 'file', attrs: 'required accept=".xlsx"' })
      ]) + '<div class="template-download"></div>', async (data, form) => {
      type = data.type;
      const file = form.elements.file.files[0];
      requireThat(file && file.name.toLowerCase().endsWith('.xlsx') && file.size <= 8 * 1024 * 1024, 'Choose an .xlsx file up to 8 MB.');
      const Excel = await excel();
      workbook = new Excel.Workbook();
      await workbook.xlsx.load(await file.arrayBuffer());
      requireThat(workbook.worksheets.length, 'This workbook has no sheets.');
      sheetName = workbook.getWorksheet(config().title)?.name || workbook.worksheets[0].name;
      chooseSheet();
      return false;
    }, 'Choose sheet', form => {
      const template = document.createElement('button');
      template.type = 'button';
      template.className = 'btn';
      template.textContent = 'Download template';
      template.onclick = async () => {
        const selected = configs[form.elements.type.value];
        try {
          await buildWorkbook('Green-Cider-' + selected.title.replaceAll(' ', '-') + '-Template.xlsx',
            [[selected.title, selected.fields, [selected.sample]]]);
        } catch (error) { form.querySelector('.form-error').textContent = error.message; form.querySelector('.form-error').hidden = false; }
      };
      form.querySelector('.template-download').append(template);
    });
  }
  function chooseSheet() {
    modal('Choose worksheet', formGrid([select('sheet', 'Worksheet', workbook.worksheets.map(row => row.name), sheetName)]), async data => {
      sheetName = data.sheet;
      const sheet = workbook.getWorksheet(sheetName);
      requireThat(sheet.rowCount <= 5000 && sheet.columnCount <= 100, 'Use a clean template with at most 5,000 rows and 100 columns.');
      let mixed = false;
      sheet.eachRow(row => row.eachCell(cell => { if (/^\s*(stock\s+return|received\s+by)\b/i.test(display(cell.value))) mixed = true; }));
      requireThat(!mixed, 'This sheet appears to combine a register with supplier forms. Transfer reviewed register rows to a clean template.');
      mapColumns();
      return false;
    }, 'Map columns');
  }
  function mapColumns() {
    const sheet = workbook.getWorksheet(sheetName);
    const header = sheet.getRow(1);
    const choices = [opt('', 'Skip this field')];
    header.eachCell((cell, index) => choices.push(opt(String(index), display(cell.value) || 'Column ' + index)));
    modal('Map columns', notice('Confirm the headings from the first row of ' + sheetName + '.') +
      formGrid(config().fields.map(field => select(field, field + (config().required.includes(field) ? ' *' : ''), choices,
        choices.find(row => lower(row.label) === lower(field))?.value,
        config().required.includes(field) ? 'required' : ''))), async data => {
      const selected = Object.values(data).filter(Boolean);
      requireThat(selected.length === new Set(selected).size, 'Map each source column to one field.');
      mapping = Object.fromEntries(Object.entries(data).map(([field, column]) => [field, Number(column)]));
      preview();
      return false;
    }, 'Preview rows');
  }
  function preview() {
    const sheet = workbook.getWorksheet(sheetName);
    const result = evaluate(type, workbook, sheet, mapping, ctx.state);
    const rows = [...result.valid.map(entry => [entry, 'Ready']), ...result.issues.map(entry => [entry, entry.message])]
      .sort((a,b) => a[0].number - b[0].number);
    modal('Preview import', notice(result.valid.length + ' ready · ' + result.issues.length + ' skipped · ' + result.total + ' rows reviewed') +
      table(['Excel row', 'Mapped values', 'Validation'], rows.map(([entry, status]) => [entry.number, esc(entry.preview), esc(status)]), 'No populated data rows.') +
      (result.valid.length ? '<p>Confirm to add ready rows and log any skipped rows in import history.</p>' : '<p>Correct the source file and start again.</p>'),
    result.valid.length ? async () => {
      await ctx.commit(draft => {
        const current = evaluate(type, workbook, sheet, mapping, draft);
        requireThat(current.valid.map(row => row.number).join() === result.valid.map(row => row.number).join(),
          'The data changed since preview. Reopen the import to review the updated rows.');
        for (const { record } of current.valid) {
          if (type === 'sales') {
            const { paid, payDate, method, reference, ...sale } = record;
            const id = newId('SL');
            draft.sales.unshift({ id, ...sale, productId: '', releaseDate: '' });
            if (paid) draft.payments.push({ id: newId('PAY'), saleId: id, date: payDate, amount: paid, method, reference, note: 'Imported from Excel' });
          } else if (type === 'returns') draft.returnCases.unshift({ id: newId('RT'), ...record });
          else saveOpening(draft, record);
        }
        draft.importHistory.unshift({ id: newId('IMP'), date: draft.settings.date, type: config().title, count: current.valid.length,
          skipped: current.issues.length, sheet: sheetName, issues: current.issues.map(row => ({ row: row.number, message: row.message })) });
      }, { title: 'Excel import completed', detail: result.valid.length + ' ' + config().title + ' rows', page: 'settings' });
    } : null, 'Import ' + result.valid.length + ' ready rows');
    if (!result.valid.length) {
      const retry = document.createElement('button');
      retry.className = 'btn';
      retry.textContent = 'Start again';
      retry.type = 'button';
      retry.onclick = stepOne;
      document.querySelector('#dialog .dialog-body').append(retry);
    }
  }
  stepOne();
}
