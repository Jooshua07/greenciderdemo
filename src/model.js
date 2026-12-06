export const DEMO_DATE = '2026-12-06';
export const METHODS = ['Cash', 'Airtel Money', 'Other mobile money', 'Bank / other', 'Unknown'];
export const CUSTOMER = ['Pending', 'Repair', 'Replaced', 'Refunded', 'Ready for collection', 'Collected', 'Not applicable'];
export const sum = (items, value) => items.reduce((total, item) => total + value(item), 0);
export const money = value => 'K' + new Intl.NumberFormat('en-ZM', {
  minimumFractionDigits: value % 100 ? 2 : 0, maximumFractionDigits: 2
}).format(value / 100);
export const iso = date => date.toISOString().slice(0, 10);
const businessDateFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lusaka', year: 'numeric', month: '2-digit', day: '2-digit' });
const visibleDateFormat = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
export const businessToday = () => {
  const parts = Object.fromEntries(businessDateFormat.formatToParts(new Date()).map(part => [part.type, part.value]));
  return [parts.year, parts.month, parts.day].join('-');
};
export const displayDate = value => value ? visibleDateFormat.format(new Date(value + 'T00:00:00Z')) : '—';
export const shiftDays = (date, days) => iso(new Date(Date.parse(date) + days * 86400000));
export const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000);
export const inRange = (value, from, to) => (!from || value >= from) && (!to || value <= to);
export const find = (items, id) => items.find(item => item.id === id);
export const newId = prefix => prefix + '-' + crypto.randomUUID().slice(0, 12).toUpperCase();
export function requireThat(condition, message) {
  if (!condition) throw new Error(message);
}
export function dateValue(value, label = 'Date') {
  requireThat(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && iso(new Date(value)) === value, label + ' must be a valid date.');
  return value;
}
export function cents(value, allowZero = false) {
  const input = String(value ?? '').trim();
  const amount = Math.round(Number(input.replaceAll(',', '')) * 100);
  requireThat(/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(input) &&
    Number.isSafeInteger(amount) && (allowZero ? amount >= 0 : amount > 0), 'Enter a valid ZMW amount' + (allowZero ? '.' : ' greater than zero.'));
  return amount;
}
export function quantity(value, allowZero = false) {
  const number = Number(value);
  requireThat(String(value ?? '').trim() && Number.isSafeInteger(number) &&
    (allowZero ? number >= 0 : number > 0), 'Enter a valid whole quantity.');
  return number;
}
export function monthShift(date, months) {
  const [year, month, day] = date.split('-').map(Number);
  const last = new Date(Date.UTC(year, month - 1 + months + 1, 0)).getUTCDate();
  return iso(new Date(Date.UTC(year, month - 1 + months, Math.min(day, last))));
}
export const saleValue = sale => sale.qty * sale.unitPrice;
export const paymentsFor = (state, id, cutoff = null) => state.payments.filter(payment =>
  (payment.saleId === id || payment.laybyId === id) && (!cutoff || payment.date <= cutoff));
export const paidFor = (state, id, cutoff) => sum(paymentsFor(state, id, cutoff), payment => payment.amount);
export function saleStatus(state, sale, cutoff) {
  const paid = paidFor(state, sale.id, cutoff);
  if (paid >= saleValue(sale)) return 'Paid in full';
  return paid > 0 ? 'Part paid' : 'Unpaid';
}
export function saleRegisterStatus(state, sale, cutoff) {
  if (sale.releaseDate && (!cutoff || sale.releaseDate <= cutoff)) return 'Collected';
  const status = saleStatus(state, sale, cutoff);
  return status === 'Paid in full' ? 'Not collected' : status;
}
export function laybyTotals(state, account, cutoff = state.settings.date) {
  const end = [cutoff, account.cancelDate, account.releaseDate, account.settledDate].filter(Boolean).sort()[0];
  let months = 0;
  if (end > account.dueDate) {
    const [year, month] = end.split('-').map(Number);
    const [dueYear, dueMonth] = account.dueDate.split('-').map(Number);
    months = (year - dueYear) * 12 + month - dueMonth;
    if (monthShift(account.dueDate, months) > end) months--;
  }
  const automatic = Math.round(account.price * 0.1 * months);
  const adjustment = sum(account.adjustments.filter(item => item.date <= cutoff), item => item.amount);
  const penalty = Math.max(0, automatic + adjustment);
  const paid = paidFor(state, account.id, cutoff);
  return { months, automatic, penalty, paid, principalPaid: Math.min(paid, account.price),
    principal: Math.max(0, account.price - paid), penaltyDue: Math.max(0, penalty - Math.max(0, paid - account.price)),
    balance: Math.max(0, account.price + penalty - paid) };
}
export function laybyStatus(state, account) {
  if (account.cancelDate) return 'Cancelled';
  if (account.releaseDate) return 'Collected';
  if (laybyTotals(state, account).balance === 0) return 'Not collected';
  return state.settings.date > account.dueDate ? 'Overdue' : 'Active';
}
export function addPayment(state, kind, id, { amount, date, method, reference = '', note = '' }) {
  const item = find(kind === 'sale' ? state.sales : state.laybys, id);
  requireThat(item && !item.cancelDate && !item.releaseDate, 'This record is closed for payments.');
  requireThat(METHODS.includes(method), 'Select a payment method.');
  requireThat(dateValue(date) >= (item.date || item.start) && date <= state.settings.date, 'Payment date must fall between the record date and the business date.');
  const available = kind === 'sale' ? saleValue(item) - paidFor(state, id) : laybyTotals(state, item).balance;
  requireThat(Number.isSafeInteger(amount) && amount > 0 && amount <= available, 'Payment must be positive and within the remaining balance.');
  state.payments.push({ id: newId('PAY'), [kind === 'sale' ? 'saleId' : 'laybyId']: id, amount, date, method, reference, note });
  if (kind === 'layby' && laybyTotals(state, item).balance === 0) item.settledDate = state.settings.date;
}
export function stockAt(state, productId, shopId, cutoff = state.settings.date) {
  const opening = state.openings.find(row => row.productId === productId && row.shopId === shopId);
  if (!opening?.verified || opening.date > cutoff) return null;
  const movements = state.movements.filter(row => row.productId === productId && row.shopId === shopId && row.date <= cutoff);
  const available = opening.available + sum(movements, item => item.available);
  const damaged = opening.damaged + sum(movements, item => item.damaged);
  return { available, damaged, reserved: opening.reserved, physical: available + damaged + opening.reserved };
}
export function verifyStockLedger(state, productId, shopId) {
  const opening = state.openings.find(row => row.productId === productId && row.shopId === shopId);
  const movements = state.movements.filter(row => row.productId === productId && row.shopId === shopId);
  if (!movements.length) return;
  requireThat(opening?.verified && movements.every(row => row.date >= opening.date),
    'A verified opening count must precede the stock movements.');
  let { available, damaged } = opening;
  for (const row of movements.sort((a, b) => a.date.localeCompare(b.date))) {
    available += row.available;
    damaged += row.damaged;
    requireThat(available >= 0 && damaged >= 0, 'This change would make the available or damaged balance negative.');
  }
}
export function releaseSale(state, id) {
  const item = find(state.sales, id);
  requireThat(item && !item.releaseDate, 'This item has already been collected.');
  requireThat(saleStatus(state, item, state.settings.date) === 'Paid in full', 'Record full payment before recording collection.');
  requireThat(item.date <= state.settings.date && paymentsFor(state, id).every(line => line.date <= state.settings.date), 'Set the business date on or after the sale and its payments.');
  if (item.productId && find(state.products, item.productId)?.tracked) {
    const balance = stockAt(state, item.productId, item.shopId);
    requireThat(balance, 'Verify an opening stock count before recording collection of this tracked item.');
    requireThat(balance.available >= item.qty, 'There is insufficient available stock at this location.');
    state.movements.push({ id: newId('MOV'), productId: item.productId, shopId: item.shopId, date: state.settings.date,
      type: 'Sale release', available: -item.qty, damaged: 0, reason: item.id });
    verifyStockLedger(state, item.productId, item.shopId);
  }
  item.releaseDate = state.settings.date;
}
export const sentFor = (state, id) => sum(state.dispatches.flatMap(batch => batch.lines).filter(line => line.caseId === id), line => line.qty);
export const receivedFor = (state, line) => sum(state.receipts.filter(receipt => receipt.lineId === line.id), receipt => receipt.qty);
export function itemStatus(state, item) {
  if (item.closedDate) return 'Closed';
  const lines = state.dispatches.flatMap(batch => batch.lines).filter(line => line.caseId === item.id);
  const sent = sum(lines, line => line.qty);
  const received = sum(lines, line => receivedFor(state, line));
  if (sent > received) return received ? 'Partially returned' : 'With supplier';
  if (received === item.qty) return 'Returned';
  return item.supplierId ? 'Awaiting dispatch' : 'At warehouse';
}
export function complianceStatus(state, item) {
  const remaining = daysBetween(state.settings.date, item.expiry);
  if (remaining < 0) return 'Expired';
  return remaining <= (item.reminder ?? state.settings.reminder) ? 'Expiring soon' : 'Valid';
}
export function saleMetrics(state, sales, from, to, shopId = '', attendantId = '') {
  const selected = sales.filter(item => inRange(item.date, from, to));
  const value = sum(selected, saleValue);
  const against = sum(selected, item => paidFor(state, item.id, to));
  const ids = new Set(sales.filter(item => (!shopId || item.shopId === shopId) && (!attendantId || item.attendantId === attendantId)).map(item => item.id));
  const payments = state.payments.filter(item => ids.has(item.saleId) && inRange(item.date, from, to));
  return { selected, value, against, outstanding: value - against, payments, collections: sum(payments, item => item.amount) };
}
