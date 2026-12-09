import { complianceStatus, daysBetween, displayDate, inRange, itemStatus, laybyStatus, laybyTotals, money, monthShift,
  paidFor, receivedFor, saleMetrics, saleRegisterStatus, saleValue, shiftDays, sum } from './model.js';
import { action, amountCell, chip, dateCell, esc, heading, icon, input, labelName, link, notice, opt, options,
  printDocument, section, select, stat, statGrid, sub, table } from './ui.js';
import { inventoryRows } from './operations.js';
import { saleDetail } from './sales.js';
import { barChart, overviewChart } from './overview-charts.js';
import { buildReport, renderReportTable, reports } from './report-catalogue.js';

const monthWindows = { months2: 2, months6: 6, year: 12 };
const overviewPresets = [
  opt('month', 'Month to date'), opt('week', 'Last 7 days'), opt('fortnight', 'Last 14 days'),
  opt('last-month', 'Previous month'), opt('days30', 'Last 30 days'), opt('months2', 'Last 2 months')
];
const ownerPresets = [opt('months6', 'Last 6 months'), opt('year', 'Last 12 months')];
const monthFormat = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const monthLabel = date => monthFormat.format(new Date(date + 'T00:00:00Z'));
const firstOfMonth = date => date.slice(0, 8) + '01';
const endOfMonth = date => shiftDays(monthShift(firstOfMonth(date), 1), -1);

export function reportData(state, filters) {
  const to = filters.to || state.settings.date;
  const from = filters.from || to.slice(0, 8) + '01';
  const shop = filters.shop || '';
  const atShop = row => !shop || row.shopId === shop;
  const records = state.sales.filter(atShop);
  const metrics = saleMetrics(state, records, from, to);
  const cutoffSales = records.filter(row => row.date <= to);
  const outstanding = sum(cutoffSales, row => saleValue(row) - paidFor(state, row.id, to));
  const waiting = cutoffSales.filter(row => saleRegisterStatus(state, row, to) === 'Not collected');
  const laybys = state.laybys.filter(atShop);
  const laybyIds = new Set(laybys.map(row => row.id));
  const layPayments = state.payments.filter(row => laybyIds.has(row.laybyId) && inRange(row.date, from, to));
  const preset = filters.preset || 'month';
  const comparison = previousPeriod(preset, from, to);
  const { from: priorFrom, to: priorTo } = comparison;
  const prior = saleMetrics(state, records, priorFrom, priorTo);
  const returns = state.returnCases.filter(atShop);
  const returnIds = new Set(returns.map(row => row.id));
  const dispatches = state.dispatches.map(batch => ({ ...batch, lines: batch.lines.filter(line => returnIds.has(line.caseId)) })).filter(batch => batch.lines.length);
  return { from, to, preset, shop, priorFrom, priorTo, prior, metrics, waiting, outstanding, records, laybys, layPayments, returns, dispatches,
    compliance: state.compliance.filter(atShop), inventory: inventoryRows(state, { shop }) };
}
const compare = (current, previous) => previous ? new Intl.NumberFormat('en-ZM', { style: 'percent', signDisplay: 'exceptZero', maximumFractionDigits: 1 }).format((current - previous) / previous) : '—';
const rangeLabel = (from, to) => displayDate(from) + ' – ' + displayDate(to);
function previousMonth(from, to) {
  const first = firstOfMonth(from);
  const fullMonth = from === first && to === endOfMonth(from);
  return { from: monthShift(from, -1), to: fullMonth ? shiftDays(first, -1) : monthShift(to, -1) };
}
function previousPeriod(preset, from, to) {
  if (preset === 'month' || preset === 'last-month') return previousMonth(from, to);
  const months = monthWindows[preset];
  if (months) {
    const priorEnd = monthShift(to, -months);
    return { from: monthShift(from, -months), to: to === endOfMonth(to) ? endOfMonth(priorEnd) : priorEnd };
  }
  const range = daysBetween(from, to) + 1;
  return { from: shiftDays(from, -range), to: shiftDays(from, -1) };
}
export function periodControls(ctx, leading = '') {
  const { filters, state } = ctx;
  const overview = ctx.page === 'overview';
  const perReport = ctx.page === 'reports' || (ctx.page === 'performance' && ctx.role === 'owner');
  const presets = overview ?
    [...overviewPresets, ...(ctx.role === 'owner' ? ownerPresets : []), opt('custom', 'Custom')] :
    perReport ? [opt('month', 'Month to date'), opt('week', 'Last 7 days'), opt('fortnight', 'Last 2 weeks'), opt('days30', 'Last 30 days'),
      opt('last-month', 'Previous month'), opt('months2', 'Last 2 months'), ...(ctx.role === 'owner' ? ownerPresets : []), opt('custom', 'Custom dates')] :
    [opt('custom', 'Custom range'), opt('week', 'Last 7 days'), opt('month', 'Month to date'),
      opt('last-month', 'Previous month'), opt('days30', 'Last 30 days')];
  const datesVisible = !(overview || perReport) || filters.preset === 'custom';
  const dateAttrs = overview || perReport ? `data-filter max="${state.settings.date}"` : 'data-filter';
  return `<div class="filters period compact">
    ${leading}
    ${select('preset', 'Period', presets, filters.preset || 'month', 'data-preset')}
    ${datesVisible ? input('from', 'From', { type: 'date', value: filters.from, attrs: dateAttrs }) +
      input('to', 'To', { type: 'date', value: filters.to, attrs: dateAttrs }) : ''}
    ${select('shop', 'Shop', [opt('', 'All shops'), ...options(state.shops)], filters.shop, 'data-filter')}
  </div>`;
}
export function presetDates(preset, asOf) {
  const currentMonth = firstOfMonth(asOf);
  const months = monthWindows[preset];
  if (preset === 'week') return { from: shiftDays(asOf, -6), to: asOf };
  if (preset === 'fortnight') return { from: shiftDays(asOf, -13), to: asOf };
  if (preset === 'days30') return { from: shiftDays(asOf, -29), to: asOf };
  if (preset === 'last-month') return { from: monthShift(currentMonth, -1), to: shiftDays(currentMonth, -1) };
  if (months) return { from: monthShift(currentMonth, 1 - months), to: asOf };
  return { from: currentMonth, to: asOf };
}
function overviewCaption(data) {
  if (data.preset === 'month') return monthLabel(data.to) + ' · Through ' + displayDate(data.to).slice(0, -5).replace(/^0/, '');
  if (data.preset === 'last-month') return monthLabel(data.to);
  return rangeLabel(data.from, data.to);
}
function salesCountText(data) {
  const count = data.metrics.selected.length;
  const attention = {
    month: 'this month', 'last-month': 'last month', week: 'in the last 7 days', fortnight: 'in the last 14 days',
    days30: 'in the last 30 days', months2: 'in the last 2 months', months6: 'in the last 6 months',
    year: 'in the last 12 months', custom: 'in the selected dates'
  };
  return count + (count === 1 ? ' sale booked ' : ' sales booked ') + attention[data.preset];
}
function collectionsComparison(data) {
  const periods = {
    week: 'the previous week', fortnight: 'the previous 14 days', days30: 'the previous 30 days',
    months2: 'the previous 2 months', months6: 'the previous 6 months', year: 'the previous 12 months'
  };
  let period = periods[data.preset] || rangeLabel(data.priorFrom, data.priorTo);
  if (data.preset === 'month') period = data.to === endOfMonth(data.to) ? 'last month' : 'the same dates last month';
  if (data.preset === 'last-month') period = monthLabel(data.priorFrom);
  return data.prior.collections ? compare(data.metrics.collections, data.prior.collections) + ' vs ' + period :
    'No collections in ' + period;
}
function mainStats(ctx, data, overview = false) {
  const { metrics, prior, waiting, outstanding } = data;
  const url = ctx.role === 'owner' ? '#/owner/' : '#/admin/';
  return statGrid([
    stat('Recorded sales', money(metrics.value), overview ? salesCountText(data) : metrics.selected.length + ' sales booked in period',
      'sales', 'green', overview ? url + 'performance' : ''),
    stat('Actual collections', money(metrics.collections), overview ? collectionsComparison(data) : compare(metrics.collections, prior.collections) + ' vs previous period',
      'wallet', 'lime', overview ? url + 'performance' : ''),
    stat('Outstanding sales', money(outstanding), 'All ordinary sales as of period end', 'time', 'amber', overview ? url + (ctx.role === 'owner' ? 'layby' : 'outstanding') : ''),
    stat('Not collected', String(waiting.length), 'Fully paid, awaiting collection', 'box', 'blue', overview ? url + (ctx.role === 'owner' ? 'performance' : 'release') : '')
  ], overview ? 'overview-stats' : '');
}
function trend(state, data, monthly) {
  const dates = new Set([data.from, data.to]);
  for (const sale of data.metrics.selected) dates.add(sale.date);
  for (const payment of data.metrics.payments) dates.add(payment.date);
  const periods = [...new Set([...dates].map(date => monthly ? date.slice(0,7) + '-01' : date))].sort().map(day => {
    const start = day < data.from ? data.from : day;
    const end = monthly ? [shiftDays(monthShift(day, 1), -1), data.to].sort()[0] : day;
    const metrics = saleMetrics(state, data.records, start, end);
    return { label: monthly ? displayDate(day).slice(3) : displayDate(day).slice(0,6), value: metrics.value, collections: metrics.collections };
  });
  return barChart(periods, monthly ? 'month' : 'day');
}
function performanceTables(ctx, data, printable = false) {
  const { state, filters } = ctx;
  const groupMode = filters.dimension || 'shop';
  const byAttendant = groupMode === 'attendant';
  const byMonth = groupMode === 'month';
  const groupRows = byMonth ? [...new Set([...data.metrics.selected.map(row => row.date), ...data.metrics.payments.map(row => row.date)]
    .map(date => date.slice(0, 7) + '-01'))].sort().reverse().map(date => ({
      label: displayDate(date).slice(3), source: '', rows: data.records,
      from: date < data.from ? data.from : date, to: [data.to, shiftDays(monthShift(date, 1), -1)].sort()[0]
    })) : (byAttendant ? state.attendants : state.shops.filter(row => !data.shop || row.id === data.shop)).map(item => ({
    label: item.name, source: byAttendant ? (item.active ? 'Active' : 'Inactive') : item.type,
    rows: data.records.filter(row => row[byAttendant ? 'attendantId' : 'shopId'] === item.id), from: data.from, to: data.to
  }));
  const currentAndPrior = (rows, from, to) => {
    const current = saleMetrics(state, rows, from, to);
    const comparison = byMonth ? previousMonth(from, to) : { from: data.priorFrom, to: data.priorTo };
    const prev = saleMetrics(state, rows, comparison.from, comparison.to);
    return { current, prev };
  };
  const groups = groupRows.map(row => {
    const { current, prev } = currentAndPrior(row.rows, row.from, row.to);
    return [esc(row.label), ...(byMonth ? [] : [esc(row.source)]), current.selected.length, amountCell(current.value),
      amountCell(current.collections), amountCell(current.outstanding), esc(compare(current.value, prev.value)), esc(compare(current.collections, prev.collections)),
      ...(!printable ? [action('Records', () => drilldown(ctx, row.label, current, row.from, row.to))] : [])];
  });
  const methods = Map.groupBy(data.metrics.payments, row => row.method);
  return section('Performance breakdown', byAttendant ? 'Collections are attributed to the sale’s attendant.' :
    byMonth ? 'Each row compares with the equivalent dates of the previous month.' : 'Shop, warehouse and online sources in the selected period.',
    (!printable ? `<div class="filters compact">${select('dimension', 'Group by', [opt('shop', 'Shop'), opt('attendant', 'Attendant'), opt('month', 'Month')], groupMode, 'data-filter')}</div>` : '') +
    table([byMonth ? 'Month' : byAttendant ? 'Attendant' : 'Shop', ...(byMonth ? [] : ['Type']), 'Sales', 'Recorded value', 'Collections',
      'Balance on period sales', 'Sales change', 'Collections change', ...(!printable ? [''] : [])], groups)) +
    (ctx.role === 'owner' ? section('Collections by method', 'Ordinary sale payments by payment date.',
      table(['Payment method', 'Payments', 'Collections'], [...methods].map(([method, payments]) =>
        [esc(method), payments.length, amountCell(sum(payments, row => row.amount))]), 'No collections in this period.')) : '');
}
function drilldown(ctx, title, metrics, from, to) {
  ctx.showDetail(title + ' records', `<p>${esc(rangeLabel(from, to))} · Balance on sale rows at period end</p>
    <h3>Booked sales</h3>${table(['Item', 'Sale date', 'Sale total', 'Paid by period end', ''], metrics.selected.map(row =>
    [esc(row.item), dateCell(row.date), amountCell(saleValue(row)), amountCell(paidFor(ctx.state, row.id, to)),
      action('View sale', () => saleDetail(ctx, row.id), 'small')]), 'No sales booked in this period.')}
    <h3>Collections received</h3>${table(['Sale ID', 'Payment date', 'Method', 'Amount'], metrics.payments.map(row =>
      [esc(row.saleId), dateCell(row.date), esc(row.method), amountCell(row.amount)]), 'No payments received in this period.')}`);
}
function snapshot(state, data) {
  const active = data.laybys.filter(row => ['Active', 'Overdue'].includes(laybyStatus(state, row)));
  const overdue = active.filter(row => laybyStatus(state, row) === 'Overdue');
  const unresolved = data.returns.filter(row => ['Pending', 'Repair', 'Ready for collection'].includes(row.customerStatus));
  const withSuppliers = sum(data.dispatches.flatMap(batch => batch.lines), line => line.qty - receivedFor(state, line));
  const stock = data.inventory.filter(row => row.balance);
  const due = data.compliance.filter(row => ['Expired', 'Expiring soon'].includes(complianceStatus(state, row)));
  return { active, overdue, unresolved, withSuppliers, stock, due };
}
function followups(ctx, data) {
  const { state, role } = ctx;
  const status = snapshot(state, data);
  const path = '#/' + role + '/';
  const ranges = [
    ['Lay-by overdue', money(sum(status.overdue, row => laybyTotals(state, row).balance)), status.active.length + ' active accounts · ' + status.overdue.length + ' overdue', 'layby', 'wallet'],
    ['Customer cases open', String(status.unresolved.length), status.unresolved.filter(row => row.customerStatus === 'Ready for collection').length + ' ready for collection', 'returns', 'return'],
    ['Units with suppliers', String(status.withSuppliers), data.returns.filter(row => itemStatus(state, row) === 'Awaiting dispatch').length + ' cases awaiting dispatch', role === 'admin' ? 'suppliers' : 'returns', 'truck'],
    ['Available stock', String(sum(status.stock, row => row.balance.available)), (data.inventory.length - status.stock.length) + ' location balances unknown', 'inventory', 'box'],
    ['Compliance to review', String(status.due.length), status.due.filter(row => complianceStatus(state, row) === 'Expiring soon').length + ' expiring soon', 'compliance', 'shield']
  ];
  return section('Operational follow-up', 'Current status · ' + displayDate(state.settings.date),
    `<div class="followups">${ranges.map(([title, value, detail, route, glyph]) => `<a href="${path + route}" class="followup">
      <span class="stat-icon green">${icon(glyph, 17)}</span><span><b>${esc(title)}</b>${sub(detail)}</span><strong>${esc(value)}</strong>${icon('chevron',16)}</a>`).join('')}</div>`);
}
export function overviewPage(ctx) {
  const { state, role, filters } = ctx;
  const data = reportData(state, filters);
  const owner = role === 'owner';
  let periodError = '';
  if (data.preset === 'custom' && (!filters.from || !filters.to)) periodError = 'Choose a start date and an end date.';
  else if (data.from > data.to) periodError = 'Select an end date on or after the start date.';
  else if (data.to > state.settings.date) periodError = 'Select dates on or before the business date.';
  else if (!owner && data.preset === 'custom' && data.to >= monthShift(data.from, 2)) periodError = 'Choose a range of two months or less.';
  return heading(owner ? 'Owner Overview' : 'Operations Overview', overviewCaption(data),
    link(owner ? 'View reports' : 'Open Daily Sales', '#/' + role + '/' + (owner ? 'reports' : 'sales'), 'btn primary')) +
    periodControls(ctx) + (periodError ? notice(periodError) :
    mainStats(ctx, data, true) + `<div class="overview-grid">${section('Sales and collections',
      rangeLabel(data.from, data.to) + ' · Compared with ' + rangeLabel(data.priorFrom, data.priorTo),
      overviewChart(state, data))}${followups(ctx, data)}</div>`) +
    (!owner ? section('Recent activity', 'Latest updates recorded in this browser.', table(['Activity', 'Details', 'Date', ''],
      state.activity.slice(0, 8).map(row => [esc({ 'Item released': 'Item collected', 'Lay-by released': 'Lay-by collected' }[row.title] || row.title), esc(row.detail), dateCell(row.date),
        link('Open', '#/admin/' + row.page, 'table-link')]), 'No recent activity.')) : '');
}
export function performancePage(ctx) {
  const { state, filters } = ctx;
  const data = reportData(state, filters);
  const monthly = filters.trend ? filters.trend === 'monthly' : daysBetween(data.from, data.to) > 62;
  const error = reportDateError(ctx, data);
  return heading('Sales Performance', 'Compare trading activity and actual receipts by period, shop and attendant.',
    error ? '' : action('Export sales', () => ctx.exportSales(filters, data.records), '', 'download')) +
    periodControls(ctx) + (error ? notice(error) :
    mainStats(ctx, data) + section('Sales and collection trends',
      rangeLabel(data.from, data.to) + ' · Compared with ' + rangeLabel(data.priorFrom, data.priorTo),
      trend(state, data, monthly),
      action(monthly ? 'Daily trend' : 'Monthly trend', () => ctx.setFilters({ trend: monthly ? 'daily' : 'monthly' }))) +
    section('Previous period comparison', 'Monthly presets compare with the prior month. Other ranges compare with the preceding period of equal length.',
      table(['Measure', 'Selected period', 'Previous period', 'Change'], [
        ['Recorded sales', amountCell(data.metrics.value), amountCell(data.prior.value), esc(compare(data.metrics.value, data.prior.value))],
        ['Actual collections', amountCell(data.metrics.collections), amountCell(data.prior.collections), esc(compare(data.metrics.collections, data.prior.collections))]
      ])) + performanceTables(ctx, data));
}
function reportDateError(ctx, data) {
  if (data.preset === 'custom' && (!ctx.filters.from || !ctx.filters.to)) return 'Choose a start date and an end date.';
  if (data.from > data.to) return 'Select an end date on or after the start date.';
  if (data.to > ctx.state.settings.date) return 'Select dates on or before the business date.';
  if (ctx.role === 'admin' && ctx.page === 'reports' && data.preset === 'custom' && data.to >= monthShift(data.from, 2)) return 'Choose a range of two months or less.';
  return '';
}

function printSelectedReport(report) {
  const returning = report.key === 'returns';
  const sections = returning ? report.sections.slice(0, 3).map(([title, cols, rows]) => [title, cols, title === 'Open cases' ? rows.slice(0, 6) : rows]) : report.sections;
  printDocument(`<article class="paper"><p class="paper-company">GREEN CIDER INVESTMENTS</p><h1>${esc(report.title)}</h1>
    <p>${esc(rangeLabel(report.from, report.to) + ' · ' + report.shop)}</p><p>${esc(report.note)}</p>
    ${sections.map(group => section(group[0], '', renderReportTable(group))).join('')}
    ${returning && report.sections[2][2].length > 6 ? '<p>The six oldest open cases are shown. The full list is available in Excel.</p>' : ''}</article>`);
}

export function reportsPage(ctx) {
  const { state, role, filters } = ctx;
  const owner = role === 'owner';
  const data = reportData(state, filters);
  const error = reportDateError(ctx, data);
  const report = error ? null : buildReport(state, data, filters.report, owner);
  const choices = Object.entries(reports).filter(([key]) => owner || key !== 'methods').map(([key, label]) => opt(key, label));
  return heading('Reports', 'Choose a report to preview, print or download.', report ?
    (role === 'admin' ? action('Import Excel', () => ctx.openImport('sales'), '', 'upload') : '') +
    action('Print report', () => printSelectedReport(report), '', 'print') +
    action('Export Excel', () => ctx.exportReport(report), 'primary', 'download') : '') +
    periodControls(ctx, select('report', 'Report', choices, filters.report || 'sales', 'data-filter')) +
    (error ? notice(error) : section(report.title, rangeLabel(report.from, report.to) + ' · ' + report.shop,
      `<p class="report-context">${esc(report.note)}</p>`) + report.sections.map(group => section(group[0], '', renderReportTable(group))).join(''));
}
