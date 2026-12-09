import { complianceStatus, daysBetween, displayDate, find, inRange, itemStatus, laybyStatus, laybyTotals, money,
  paidFor, saleMetrics, saleValue, sum } from './model.js';
import { esc, labelName, table } from './ui.js';

export const reports = {
  sales: 'Sales & Collections',
  outstanding: 'Outstanding Sales',
  performance: 'Shop & Attendant Performance',
  layby: 'Lay-by',
  returns: 'Returns & Suppliers',
  inventory: 'Inventory',
  compliance: 'Compliance',
  methods: 'Collections by method'
};
const date = label => [label, 'date'];
const amount = label => [label, 'money'];
const shopName = (state, row) => labelName(state.shops, row.shopId);
const followupStates = ['Pending', 'Repair', 'Ready for collection'];
const openJourney = ['At warehouse', 'Awaiting dispatch', 'With supplier', 'Partially returned'];
const groupCols = ['Group', 'Sales', amount('Recorded sales'), amount('Collections'), amount('Balance on period sales'), 'Sales change', 'Collections change'];
const compare = (current, prior) => prior ? new Intl.NumberFormat('en-ZM', { style: 'percent', signDisplay: 'exceptZero', maximumFractionDigits: 1 })
  .format((current - prior) / prior) : '—';

function returnSections(state, data) {
  const { from, to } = data;
  const cutoff = state.settings.date;
  const opened = data.returns.filter(row => inRange(row.date, from, to));
  const lines = data.dispatches.flatMap(dispatch => dispatch.lines.map(line => ({ line, dispatch })));
  const receiptByLine = Map.groupBy(state.receipts, row => row.lineId);
  const receipts = line => receiptByLine.get(line.id) || [];
  const dispatched = row => inRange(row.dispatch.date, from, to) ? row.line.qty : 0;
  const received = row => sum(receipts(row.line).filter(receipt => inRange(receipt.date, from, to)), receipt => receipt.qty);
  const due = row => row.dispatch.date <= cutoff ? row.line.qty -
    sum(receipts(row.line).filter(receipt => receipt.date <= cutoff), receipt => receipt.qty) : 0;
  const cases = data.returns.filter(row => row.date <= cutoff);
  const outstandingCases = cases.filter(row => openJourney.includes(itemStatus(state, row)) || followupStates.includes(row.customerStatus))
    .sort((a, b) => a.date.localeCompare(b.date));
  const ready = cases.filter(row => row.customerStatus === 'Ready for collection').length;
  const note = 'From ' + displayDate(from) + ' to ' + displayDate(to) + ', staff opened ' + opened.length +
    ' return cases, sent ' + sum(lines, dispatched) + ' units to suppliers and received ' + sum(lines, received) + ' back. As of ' +
    displayDate(cutoff) + ', ' + sum(lines, due) + ' units are due back from suppliers and ' + ready + ' customer cases are ready for pickup.';
  const activity = [['Cases opened', opened.length], ['Units logged', sum(opened, row => row.qty)], ['Units sent', sum(lines, dispatched)],
    ['Units received back', sum(lines, received)]];
  const supplierRows = [...Map.groupBy(lines, row => row.dispatch.supplierId)].map(([id, grouped]) =>
    [labelName(state.suppliers, id), sum(grouped, dispatched), sum(grouped, received), sum(grouped, due)])
    .sort((a, b) => b[3] - a[3]);
  return { note, sections: [
    ['Return activity', ['Measure', 'Count'], activity],
    ['Supplier follow-up', ['Supplier', 'Sent in period', 'Received in period', 'Units due back now'], supplierRows],
    ['Open cases', ['Item', 'Source', 'Supplier', date('Received'), 'Age (days)', 'Item journey', 'Customer outcome'],
      outstandingCases.map(row => [row.item, row.source, labelName(state.suppliers, row.supplierId), row.date,
        daysBetween(row.date, cutoff), itemStatus(state, row), row.customerStatus])],
    ['Cases logged in period', ['Case ID', date('Received'), 'Item', 'Units', 'Source', 'Supplier', 'Reported fault', 'Customer outcome now', 'Exchange item', amount('Agreed top-up')],
      opened.map(row => [row.id, row.date, row.item, row.qty, row.source, labelName(state.suppliers, row.supplierId),
        row.problem, row.customerStatus, row.customerStatus === 'Exchanged' ? row.exchangeItem : '',
        row.customerStatus === 'Exchanged' ? row.exchangeTopUp : null])]
  ] };
}

export function buildReport(state, data, requested, owner) {
  const key = Object.hasOwn(reports, requested) && (owner || requested !== 'methods') ? requested : 'sales';
  const { from, to, metrics } = data;
  const shop = data.shop ? labelName(state.shops, data.shop) : 'All shops';
  const snapshot = displayDate(state.settings.date);
  const sections = [];
  let note = '';
  switch (key) {
    case 'sales':
      note = 'Sales use the sale date. Collections use the payment date, including payments on earlier sales.';
      sections.push(['Sales and collections summary', ['Measure', amount('ZMW')], [
        ['Recorded sales', metrics.value], ['Actual collections', metrics.collections], ['Paid against sales in period', metrics.against],
        ['Outstanding on sales in period', metrics.outstanding]
      ]], ['Recorded sales', [date('Sale date'), 'Item', 'Shop', 'Attendant', 'Receipt number', amount('Sale total'), amount('Paid at period end'), amount('Balance')],
        metrics.selected.map(row => [row.date, row.item, shopName(state, row), labelName(state.attendants, row.attendantId), row.receiptNumber,
          saleValue(row), paidFor(state, row.id, to), saleValue(row) - paidFor(state, row.id, to)])],
      ['Received payments', [date('Payment date'), date('Sale date'), 'Item', 'Shop', 'Receipt number', amount('Payment')], metrics.payments.map(payment => {
        const sale = find(data.records, payment.saleId);
        return [payment.date, sale.date, sale.item, shopName(state, sale), sale.receiptNumber, payment.amount];
      })]);
      break;
    case 'outstanding': {
      const balances = data.records.filter(row => row.date <= to).map(row => ({ row, paid: paidFor(state, row.id, to) }))
        .filter(({ row, paid }) => saleValue(row) > paid).sort((a, b) => a.row.date.localeCompare(b.row.date));
      note = balances.length + ' sales with a balance as of ' + displayDate(to) + '. Total outstanding ' + money(data.outstanding) + '.';
      sections.push(['Outstanding balances', [date('Sale date'), 'Item', 'Shop', 'Receipt number', amount('Sale total'), amount('Paid'), amount('Outstanding')],
        balances.map(({ row, paid }) => [row.date, row.item, shopName(state, row), row.receiptNumber, saleValue(row), paid, saleValue(row) - paid])]);
      break;
    }
    case 'performance': {
      note = 'Comparison period: ' + displayDate(data.priorFrom) + ' to ' + displayDate(data.priorTo) + '.';
      const group = (label, records) => {
        const current = saleMetrics(state, records, from, to);
        const prior = saleMetrics(state, records, data.priorFrom, data.priorTo);
        return [label, current.selected.length, current.value, current.collections, current.outstanding,
          compare(current.value, prior.value), compare(current.collections, prior.collections)];
      };
      sections.push(['By shop', groupCols, state.shops.filter(row => !data.shop || row.id === data.shop)
        .map(row => group(row.name, data.records.filter(sale => sale.shopId === row.id)))],
      ['By attendant', groupCols, state.attendants.map(row => group(row.name, data.records.filter(sale => sale.attendantId === row.id)))]);
      break;
    }
    case 'layby': {
      note = 'Account balances as of ' + snapshot + '. The payment sheet uses the selected dates.';
      sections.push(['Lay-by accounts', ['Customer', 'Item', 'Shop', date('Due date'), amount('Principal due'), amount('Penalty due'), amount('Balance'), 'Status'],
        data.laybys.map(row => {
          const totals = laybyTotals(state, row);
          return [row.customer, row.item, shopName(state, row), row.dueDate, totals.principal, totals.penaltyDue, totals.balance, laybyStatus(state, row)];
        })], ['Lay-by payments', [date('Date'), 'Account', amount('Payment')], data.layPayments.map(payment =>
        [payment.date, find(data.laybys, payment.laybyId)?.item, payment.amount])]);
      break;
    }
    case 'returns': {
      const summary = returnSections(state, data);
      note = summary.note;
      sections.push(...summary.sections);
      break;
    }
    case 'inventory':
      note = 'Current opening-count and balance snapshot as of ' + snapshot + '.';
      sections.push(['Stock by location', ['SKU', 'Product', 'Location', 'Count status', 'Available', 'Damaged', 'Physical'],
        data.inventory.map(row => [row.product.sku, row.product.name, shopName(state, row), row.balance ? 'Verified' : 'Unknown',
          row.balance?.available, row.balance?.damaged, row.balance?.physical])]);
      break;
    case 'compliance':
      note = 'Current certificate status as of ' + snapshot + '.';
      sections.push(['Certificates and renewals', ['Title', 'Issuing body', 'Scope', date('Expiry'), 'Status', 'Renewals'],
        [...data.compliance].sort((a, b) => a.expiry.localeCompare(b.expiry)).map(row =>
          [row.title, row.body, row.shopId ? shopName(state, row) : 'Company', row.expiry, complianceStatus(state, row), row.history.length])]);
      break;
    case 'methods':
      note = 'Ordinary sale payments received during the selected period.';
      sections.push(['Payment method breakdown', ['Method', 'Payments', amount('Collections')],
        [...Map.groupBy(metrics.payments, row => row.method)].map(([method, rows]) => [method, rows.length, sum(rows, row => row.amount)])
          .sort((a, b) => b[2] - a[2])]);
      break;
  }
  return { key, title: reports[key], shop, from, to, note, sections };
}

export function renderReportTable([, columns, rows]) {
  return table(columns.map(col => Array.isArray(col) ? col[0] : col), rows.map(row => row.map((value, index) => {
    if (value == null || value === '') return '—';
    const type = columns[index]?.[1];
    return esc(type === 'money' ? money(value) : type === 'date' ? displayDate(value) : value);
  })), 'No records match this report.');
}
