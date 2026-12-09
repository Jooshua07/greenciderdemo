import { seed } from './seed.js';
import { requireThat, dateValue, newId, saleValue, paidFor, METHODS, CUSTOMER } from './model.js';

const KEY = 'green-cider-operations-v1';
const ROUTE_KEY = 'green-cider-route';
const schema = {
  shops: 'name code type', attendants: 'name active', products: 'name category price tracked threshold sku',
  suppliers: 'name', sales: 'item qty date shopId attendantId unitPrice', payments: 'date amount method',
  laybys: 'customer contact shopId item price start dueDate adjustments', returnCases: 'item qty source date problem customerStatus',
  dispatches: 'supplierId supplier date lines', receipts: 'lineId date qty', compliance: 'title body expiry issue history',
  openings: 'productId shopId date verified available damaged',
  movements: 'productId shopId date type available damaged reason',
  returnEvents: 'caseId date title', importHistory: 'date type count skipped', activity: 'date title detail page'
};
const numeric = new Set('qty price unitPrice amount available damaged threshold count skipped'.split(' '));
const dates = new Set(['date', 'start', 'dueDate', 'issue', 'expiry']);
function migrate(state) {
  requireThat(state?.version === 1, 'This backup uses an unsupported schema version.');
  if (Array.isArray(state.openings)) {
    for (const opening of state.openings) {
      if (!opening || !Object.hasOwn(opening, 'reserved')) continue;
      requireThat(Number.isSafeInteger(opening.reserved) && opening.reserved >= 0 &&
        Number.isSafeInteger(opening.available) && opening.available >= 0, 'Invalid legacy opening count.');
      opening.available += opening.reserved;
      delete opening.reserved;
    }
  }
  return state;
}
function validate(state) {
  migrate(state);
  const settings = state.settings;
  requireThat(settings && Array.isArray(settings.categories) && settings.categories.every(value => typeof value === 'string') &&
    Number.isInteger(settings.reminder) && settings.reminder >= 0, 'Invalid demo settings.');
  dateValue(settings.date, 'Business date');
  for (const [key, fields] of Object.entries(schema)) {
    const rows = state[key];
    requireThat(Array.isArray(rows) && rows.every(row => row && typeof row.id === 'string') &&
      new Set(rows.map(row => row.id)).size === rows.length, 'Invalid record IDs in ' + key + '.');
    for (const row of rows) for (const field of fields.split(' ')) {
      const value = row[field];
      if (dates.has(field)) dateValue(value, field);
      else if (numeric.has(field)) requireThat(Number.isSafeInteger(value), 'Invalid ' + field + ' in ' + key + '.');
      else if (['lines', 'history', 'adjustments'].includes(field)) requireThat(Array.isArray(value), 'Invalid ' + field + '.');
      else if (['tracked', 'active', 'verified'].includes(field)) requireThat(typeof value === 'boolean', 'Invalid ' + field + '.');
      else requireThat(typeof value === 'string', 'Invalid ' + field + ' in ' + key + '.');
    }
  }
  const keys = Object.fromEntries(Object.keys(schema).map(key => [key, new Set(state[key].map(item => item.id))]));
  const has = (key, id) => keys[key].has(id);
  const optional = (key, id) => !id || has(key, id);
  const validDate = value => !value || dateValue(value);
  requireThat(state.sales.every(row => has('shops', row.shopId) && has('attendants', row.attendantId) && optional('products', row.productId)
    && (row.receiptNumber == null || typeof row.receiptNumber === 'string')
    && row.qty > 0 && row.unitPrice > 0 && Number.isSafeInteger(saleValue(row)) && validDate(row.releaseDate)
    && paidFor(state, row.id) <= saleValue(row) && (!row.releaseDate || paidFor(state, row.id, row.releaseDate) === saleValue(row))), 'Invalid sale or sale balance.');
  requireThat(state.laybys.every(row => has('shops', row.shopId) && row.price > 0 && row.start <= row.dueDate &&
    validDate(row.cancelDate) && validDate(row.releaseDate) && validDate(row.settledDate) &&
    row.adjustments.every(entry => entry && dateValue(entry.date) && Number.isSafeInteger(entry.amount) && typeof entry.reason === 'string')), 'Invalid lay-by record.');
  requireThat(state.payments.every(row => Boolean(row.saleId) !== Boolean(row.laybyId) &&
    (row.saleId ? has('sales', row.saleId) : has('laybys', row.laybyId)) && row.amount > 0 && METHODS.includes(row.method)), 'Invalid payment linkage.');
  const lines = state.dispatches.flatMap(batch => batch.lines);
  const lineIds = new Set(lines.map(line => line?.id));
  requireThat(lineIds.size === lines.length && state.dispatches.every(batch => has('suppliers', batch.supplierId)) &&
    lines.every(line => line && typeof line.id === 'string' && has('returnCases', line.caseId) &&
      Number.isSafeInteger(line.qty) && line.qty > 0 && typeof line.item === 'string' && typeof line.problem === 'string'), 'Invalid dispatch lines.');
  requireThat(state.receipts.every(row => lineIds.has(row.lineId) && row.qty > 0) && lines.every(line =>
    state.receipts.filter(row => row.lineId === line.id).reduce((total, row) => total + row.qty, 0) <= line.qty), 'Invalid supplier receipts.');
  requireThat(state.returnCases.every(row => row.qty > 0 && optional('shops', row.shopId) && optional('suppliers', row.supplierId) &&
    (CUSTOMER.includes(row.customerStatus) || row.customerStatus === 'Refunded') &&
    (row.exchangeItem == null || typeof row.exchangeItem === 'string') &&
    (row.exchangeTopUp == null || Number.isSafeInteger(row.exchangeTopUp) && row.exchangeTopUp >= 0) &&
    lines.filter(line => line.caseId === row.id).reduce((total, line) => total + line.qty, 0) <= row.qty &&
    validDate(row.saleDate) && validDate(row.replacedDate) && validDate(row.closedDate)) &&
    state.returnEvents.every(row => has('returnCases', row.caseId)), 'Invalid return cases or events.');
  requireThat(state.compliance.every(row => optional('shops', row.shopId) && row.issue <= row.expiry &&
    (row.reminder == null || Number.isSafeInteger(row.reminder) && row.reminder >= 0) &&
    row.history.every(entry => entry && dateValue(entry.issue) && dateValue(entry.expiry) && dateValue(entry.date))), 'Invalid compliance records.');
  requireThat([...state.openings, ...state.movements].every(row => has('products', row.productId) && has('shops', row.shopId)) &&
    new Set(state.openings.map(row => row.productId + '/' + row.shopId)).size === state.openings.length &&
    state.openings.every(row => row.available >= 0 && row.damaged >= 0), 'Invalid stock records.');
  return state;
}
function read() {
  const data = localStorage.getItem(KEY);
  return data === null ? null : validate(JSON.parse(data));
}
function write(state) {
  localStorage.setItem(KEY, JSON.stringify(validate(state)));
  return state;
}
const locked = action => navigator.locks ? navigator.locks.request(KEY, action) : action();
export const store = {
  load: () => locked(() => read() ?? write(seed())),
  update: (action, activity) => locked(() => {
    const next = read() ?? seed();
    action(next);
    if (activity) next.activity.unshift({ id: newId('ACT'), date: next.settings.date, ...activity });
    return write(next);
  }),
  reset: () => locked(() => write(seed())),
  backup: state => JSON.stringify(state, null, 2),
  parseBackup: raw => validate(JSON.parse(raw)),
  restore: state => locked(() => write(state)),
  lastRoute: () => localStorage.getItem(ROUTE_KEY),
  rememberRoute: route => localStorage.setItem(ROUTE_KEY, route),
  subscribe(handler) {
    window.addEventListener('storage', event => { if (event.key === KEY) handler(); });
  }
};
