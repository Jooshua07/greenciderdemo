import {
  addPayment, cents, dateValue, displayDate, find, inRange, money, newId, paidFor, paymentsFor, quantity,
  releaseSale, requireThat, saleMetrics, saleRegisterStatus, saleStatus, saleValue, sum, METHODS
} from './model.js';
import {
  action, act, amountCell, button, chip, confirmAction, dateCell, empty, esc, formGrid, heading, icon, input, labelName,
  lookup, modal, nameRequired, notice, opt, options, paymentFields, section, select, stat, statGrid, sub, table, textCell
} from './ui.js';

const SALE_STATUSES = ['Outstanding', 'Not collected', 'Collected', 'Paid in full', 'Part paid', 'Unpaid'];
const OUTSTANDING_STATUSES = [opt('', 'All outstanding'), 'Unpaid', opt('Part paid', 'Partially paid')];
const folded = value => String(value ?? '').trim().toLowerCase();
const byName = (records, value) => records.find(row => folded(row.name) === folded(value) || (row.code && folded(row.code) === folded(value)));
const itemCount = rows => sum(rows, row => row.qty);

function salesPeriod({ from, to }, today) {
  if (!from && !to) return 'All dates';
  if (!to) return 'From ' + displayDate(from);
  if (!from) return 'Through ' + displayDate(to);
  if (from === to) return from === today ? 'Today · ' + displayDate(from).replace(/^0/, '') : displayDate(from);
  const start = displayDate(from);
  const end = displayDate(to);
  const year = from.slice(0, 4);
  if (year !== to.slice(0, 4)) return 'Period ' + start + ' – ' + end;
  return 'Period ' + start.slice(0, -5) + ' – ' + (year === today.slice(0, 4) ? end.slice(0, -5) : end);
}

function chooseDates(ctx) {
  const { filters, state } = ctx;
  const apply = (from, to) => ctx.setFilters({ from, to, index: 0 });
  const shortcut = (name, from, to) => action(name, () => {
    apply(from, to);
    document.querySelector('#dialog').close();
  });
  modal('Choose dates', formGrid([
    input('from', 'Start date', { type: 'date', value: filters.from || filters.to || state.settings.date, attrs: 'required' }),
    input('to', 'End date', { type: 'date', value: filters.to || filters.from || state.settings.date, attrs: 'required' })
  ]) + `<div class="actions">${shortcut('Business date', state.settings.date, state.settings.date)}${shortcut('All dates', '', '')}</div>`, values => {
    const from = dateValue(values.from, 'Start date');
    const to = dateValue(values.to, 'End date');
    requireThat(from <= to, 'Choose an end date on or after the start date.');
    apply(from, to);
  }, 'Apply dates');
}

export function salesQuery(state, filters, page) {
  const base = state.sales.filter(sale => {
    if (filters.shop && sale.shopId !== filters.shop || filters.attendant && sale.attendantId !== filters.attendant) return false;
    const haystack = [sale.item, sale.id, sale.receiptNumber, labelName(state.shops, sale.shopId), labelName(state.attendants, sale.attendantId), sale.note].join(' ');
    if (!folded(haystack).includes(folded(filters.search))) return false;
    const registerStatus = saleRegisterStatus(state, sale, filters.to);
    const fullyPaid = registerStatus === 'Not collected' || registerStatus === 'Collected';
    const matchesStatus = !filters.status || registerStatus === filters.status ||
      filters.status === 'Paid in full' && fullyPaid || filters.status === 'Outstanding' && !fullyPaid;
    if (!matchesStatus) return false;
    if (page === 'outstanding') return !fullyPaid;
    if (page === 'release') return registerStatus === 'Not collected';
    return true;
  });
  return {
    base,
    metrics: saleMetrics(state, base, filters.from, filters.to),
    rows: base.filter(row => inRange(row.date, filters.from, filters.to)).sort((a, b) => b.date.localeCompare(a.date))
  };
}

export function salesPage(ctx) {
  const { state, filters, page, role } = ctx;
  const readOnly = role === 'owner';
  const daily = page === 'sales';
  const outstanding = page === 'outstanding';
  const awaitingPickup = page === 'release';
  const { rows, metrics, base } = salesQuery(state, filters, page);
  const title = daily ? 'Daily Sales' : outstanding ? 'Outstanding Payments' : 'Not collected';
  const unfiltered = daily && filters.status ? salesQuery(state, { ...filters, status: '' }, page) : { rows, metrics };
  function showStatus(status) {
    ctx.setFilters({ status, index: 0 });
    const register = document.querySelector('#sales-register');
    register.focus({ preventScroll: true });
    register.scrollIntoView({ block: 'start' });
  }
  const controls = (ctx.role === 'admin' && daily ? action('Import', () => ctx.openImport('sales'), '', 'upload') : '') +
    action(daily ? 'Export transactions' : 'Export', () => daily ? ctx.exportTransactions(filters, base) : ctx.exportSales(filters, base), '', 'download') +
    (!readOnly ? action('New sale', () => saleEditor(ctx), 'primary', 'plus') : '');
  const stats = awaitingPickup ? statGrid([
    stat('Items not collected', String(itemCount(rows)), 'Fully paid and awaiting pickup', 'box', 'blue')
  ], 'stats-single') : outstanding ? statGrid([
    stat('Sales with a balance', String(rows.length), 'Unpaid and partially paid sales', 'sales'),
    stat('Total outstanding', money(metrics.outstanding), 'Amount still owed', 'wallet', 'amber')
  ], 'stats-pair') : statGrid([
    stat('Recorded sales', money(metrics.value), rows.length + (rows.length === 1 ? ' sale in period' : ' sales in period'), 'sales'),
    stat('Collections', money(metrics.collections), 'Received in selected period', 'wallet', 'lime'),
    stat('Outstanding', money(unfiltered.metrics.outstanding), 'Unpaid and part-paid sales', 'time', 'amber', daily ? () => showStatus('Outstanding') : ''),
    stat('Not collected', String(itemCount(unfiltered.rows.filter(row => saleRegisterStatus(state, row, filters.to) === 'Not collected'))),
      'Fully paid, awaiting collection', 'box', 'blue', daily ? () => showStatus('Not collected') : '')
  ]);
  const modes = [['all', 'All records', 'list'], ['day', 'By day', 'calendar'], ['shop', 'By shop', 'shop']];
  const search = `<label class="search">${icon('search', 17)}<input name="search" aria-label="Search sales" placeholder="Search item, receipt, shop or name…" value="${esc(filters.search)}" data-filter></label>`;
  const nav = `<div class="sales-toolbar"><div class="segmented" aria-label="Sales grouping">
    ${modes.map(([mode, label, glyph]) => button(label, `aria-pressed="${filters.mode === mode}" data-action="${act(() => ctx.setFilters({ mode, index: 0 }))}"`, '', glyph)).join('')}
    </div>${ctx.role === 'admin' && daily ? action('Performance', () => ctx.go('performance'), 'quiet', 'chart') : ''}</div>
    <div class="filters sales-filters">${search}
    ${select('shop', 'Shop', [opt('', 'All shops'), ...options(state.shops)], filters.shop, 'data-filter')}
    ${select('attendant', 'Attendant', [opt('', 'All attendants'), ...options(state.attendants)], filters.attendant, 'data-filter')}
    ${awaitingPickup ? '' : select('status', 'Status', outstanding ? OUTSTANDING_STATUSES : [opt('', 'All statuses'), ...SALE_STATUSES], filters.status, 'data-filter')}</div>`;
  const body = filters.from && filters.to && filters.from > filters.to ? notice('Select an end date on or after the start date.') :
    filters.mode === 'all' ? listPage(ctx, rows) : grouped(ctx, rows, base);
  const registerTitle = daily ? 'Sales Register' : outstanding ? 'Outstanding Balances' : 'Items Awaiting Pickup';
  return heading(title, salesPeriod(filters, state.settings.date), controls) + stats +
    `<div id="sales-register" tabindex="-1">${section(registerTitle, '', nav + body,
      action('Choose dates', () => chooseDates(ctx), '', 'calendar'))}</div>`;
}
function saleTable(ctx, rows, showDates = true, footer = '') {
  const { state, filters } = ctx;
  return table(['Item', 'Shop', 'Name', ...(showDates ? ['Sale date'] : []), 'Price', 'Paid', 'Balance', 'Status', ''],
    rows.map(row => {
      const paid = paidFor(state, row.id, filters.to);
      const balance = saleValue(row) - paid;
      const status = saleRegisterStatus(state, row, filters.to);
      const reference = [row.receiptNumber && 'Receipt ' + row.receiptNumber, row.qty > 1 && 'Qty ' + row.qty].filter(Boolean).join(' · ');
      const detailLabel = row.receiptNumber ? row.item + ', receipt ' + row.receiptNumber : row.item;
      return [
        `<div class="item-cell"><span class="item-icon">${icon('box', 15)}</span><span><b>${esc(row.item)}</b>${reference ? sub(reference) : ''}</span></div>`,
        textCell(labelName(state.shops, row.shopId)), textCell(labelName(state.attendants, row.attendantId)),
        ...(showDates ? [dateCell(row.date)] : []), amountCell(saleValue(row)), amountCell(paid),
        `<span class="amount ${balance ? 'balance' : 'muted'}">${balance ? money(balance) : '—'}</span>`,
        chip(ctx.page === 'outstanding' && status === 'Part paid' ? 'Partially paid' : status),
        `<button type="button" class="icon-button row-action" aria-label="View sale ${esc(detailLabel)}" data-action="${act(() => saleDetail(ctx, row.id))}">${icon('chevron', 17)}</button>`
      ];
    }), 'No sales match these filters.', footer);
}
function listPage(ctx, rows) {
  const size = 10;
  const lastPage = Math.max(0, Math.ceil(rows.length / size) - 1);
  const index = Math.min(ctx.filters.index || 0, lastPage);
  const start = index * size;
  const footer = `<div class="table-footer"><span>Showing ${start + 1}–${Math.min(start + size, rows.length)} of ${rows.length} sales</span>
    <div class="actions">${button('Previous', (index === 0 ? 'disabled ' : '') + `data-action="${act(() => ctx.setFilters({ index: index - 1 }))}"`)}
    ${button('Next', (index === lastPage ? 'disabled ' : '') + `data-action="${act(() => ctx.setFilters({ index: index + 1 }))}"`)}</div></div>`;
  return saleTable(ctx, rows.slice(start, start + size), true, footer);
}
function grouped(ctx, rows, base) {
  if (!rows.length) return empty('No sales match these filters.');
  const { state, filters } = ctx;
  const byShop = filters.mode === 'shop';
  const shopIds = byShop ? [...new Set(rows.map(row => row.shopId))] : [''];
  return `<div class="groups">${shopIds.map(shopId => {
    const subset = shopId ? rows.filter(row => row.shopId === shopId) : rows;
    const groups = [...new Set(subset.map(row => row.date))].map(date => {
      const day = subset.filter(row => row.date === date);
      const sales = base.filter(row => !shopId || row.shopId === shopId);
      const summary = daySummary(ctx, day, sales, date);
      return `<div class="day-group"><div class="day-heading"><h3>${esc(displayDate(date))}</h3>${ctx.page === 'sales' ? `<span>${day.length} ${day.length === 1 ? 'sale' : 'sales'}</span>` : ''}</div>
        <div class="group-metrics">${summary.map(([label, value]) => `<div>${sub(label)}<b>${value}</b></div>`).join('')}</div>
        ${saleTable(ctx, day, false)}</div>`;
    }).join('');
    return shopId ? `<details open class="shop-group"><summary>${icon('shop', 17)} ${esc(labelName(state.shops, shopId))}</summary>${groups}</details>` : groups;
  }).join('')}</div>`;
}
function daySummary({ state, filters, page }, day, sales, date) {
  if (page === 'release') return [['Items awaiting pickup', itemCount(day)]];
  const value = sum(day, saleValue);
  const paid = sum(day, row => paidFor(state, row.id, filters.to));
  if (page === 'outstanding') return [['Sales with a balance', day.length], ['Outstanding balance', money(value - paid)]];
  return [['Recorded sales', money(value)], ['Paid against these sales', money(paid)], ['Outstanding', money(value - paid)],
    ['Collected on this day', money(saleMetrics(state, sales, date, date).collections)]];
}

export function saleEditor(ctx, original, defaults = {}) {
  const { state, filters } = ctx;
  const shop = labelName(state.shops, original?.shopId || defaults.shopId || filters.shop);
  const person = labelName(state.attendants, original?.attendantId || defaults.attendantId || filters.attendant);
  const dailyDate = filters.from && filters.from === filters.to ? filters.from : state.settings.date;
  const isEdit = Boolean(original);
  const fields = [
    lookup('item', 'Item description', state.products, original?.item, 'required'),
    select('productId', 'Linked catalogue product (optional)', [opt('', 'No stock link'), ...options(state.products)], original?.productId || ''),
    lookup('shop', 'Shop', state.shops, shop === '—' ? '' : shop, 'required'),
    lookup('attendant', 'Name (attendant)', state.attendants.filter(row => row.active || row.id === original?.attendantId), person === '—' ? '' : person, 'required'),
    input('date', 'Sale date', { value: original?.date || defaults.date || dailyDate, type: 'date', attrs: 'required' }),
    input('qty', 'Quantity', { type: 'number', value: original?.qty || 1, attrs: 'required min="1" step="1"' }),
    input('unitPrice', 'Unit price (K)', { value: original ? original.unitPrice / 100 : '', attrs: 'required inputmode="decimal"' }),
    input('receiptNumber', 'Receipt number (optional)', { value: original?.receiptNumber }),
    ...(!isEdit ? [
      input('initial', 'Initial payment (optional, K)', { attrs: 'inputmode="decimal"' }),
      select('method', 'Initial payment method', METHODS, 'Airtel Money'),
      input('reference', 'Payment reference (optional)')
    ] : [])
  ];
  modal(isEdit ? 'Edit sale' : 'New sale', formGrid(fields) + `<div class="form-summary" aria-live="polite"></div>` +
    (!isEdit ? `<fieldset class="collection-choice" hidden disabled><legend>Item collection</legend>
      <label><input type="radio" name="collection" value="not-collected" checked> Not collected</label>
      <label><input type="radio" name="collection" value="collected"> Collected</label>
    </fieldset><label class="check"><input type="checkbox" name="again"> Save and enter another sale</label>` : '') +
    sub('New shop or attendant names are added to the demo directory.'),
  async values => {
    const item = nameRequired(values.item, 'Item description');
    const date = dateValue(values.date);
    const qty = quantity(values.qty);
    const unitPrice = cents(values.unitPrice);
    const initial = values.initial?.trim() ? cents(values.initial, true) : 0;
    requireThat(date <= state.settings.date, 'Sale date cannot be after the business date.');
    requireThat(Number.isSafeInteger(qty * unitPrice) && initial <= qty * unitPrice, 'Initial payment cannot exceed the sale total.');
    let sale;
    await ctx.commit(draft => {
      const current = original && find(draft.sales, original.id);
      requireThat(!isEdit || current && !current.releaseDate, 'Sales are locked after item collection.');
      const shopName = nameRequired(values.shop, 'Shop');
      const personName = nameRequired(values.attendant, 'Attendant');
      let targetShop = byName(draft.shops, shopName);
      let targetPerson = byName(draft.attendants, personName);
      if (!targetShop) {
        targetShop = { id: newId('SHOP'), code: shopName, name: shopName, type: 'Unclassified' };
        draft.shops.push(targetShop);
      }
      if (!targetPerson) {
        targetPerson = { id: newId('ATT'), name: personName, active: true };
        draft.attendants.push(targetPerson);
      }
      requireThat(targetPerson.active || targetPerson.id === current?.attendantId, 'Select an active attendant.');
      if (current) {
        requireThat(paidFor(draft, current.id) <= qty * unitPrice && paymentsFor(draft, current.id).every(row => row.date >= date),
          'Sale changes must preserve existing payment amounts and dates.');
      }
      sale = { id: current?.id || newId('SL'), item, shopId: targetShop.id, attendantId: targetPerson.id, productId: values.productId,
        date, qty, unitPrice, receiptNumber: values.receiptNumber.trim(), note: current?.note || '', releaseDate: '' };
      if (current) Object.assign(current, sale);
      else draft.sales.unshift(sale);
      if (initial) addPayment(draft, 'sale', sale.id, { amount: initial, date, method: values.method, reference: values.reference.trim() });
      if (!current && values.collection === 'collected') releaseSale(draft, sale.id);
    }, { title: isEdit ? 'Sale updated' : values.collection === 'collected' ? 'Sale recorded and item collected' : 'Sale recorded',
      detail: item, page: 'sales' });
    if (values.again) {
      saleEditor(ctx, null, sale);
      return false;
    }
    if (isEdit) {
      saleDetail(ctx, sale.id);
      return false;
    }
    if (ctx.page === 'sales') ctx.setFilters({ from: date, to: date, shop: '', attendant: '', search: '', status: '', mode: 'all', index: 0 });
  }, isEdit ? 'Save changes' : 'Save sale', form => {
    const collectionChoice = form.querySelector('.collection-choice');
    function calculate() {
      const values = form.elements;
      let total = 0;
      let paid = 0;
      try { total = quantity(values.qty.value) * cents(values.unitPrice.value); } catch { /* Incomplete entry. */ }
      try { paid = values.initial ? cents(values.initial.value, true) : paidFor(state, original.id); } catch { /* Incomplete entry. */ }
      form.querySelector('.form-summary').innerHTML = `<span>Sale total <b>${money(total)}</b></span><span>Balance <b>${money(Math.max(0, total - paid))}</b></span>`;
      if (collectionChoice) {
        const fullyPaid = Number.isSafeInteger(total) && total > 0 && paid === total;
        collectionChoice.hidden = collectionChoice.disabled = !fullyPaid;
        if (!fullyPaid) values.collection.value = 'not-collected';
      }
    }
    form.oninput = calculate;
    form.elements.productId.onchange = event => {
      const product = find(state.products, event.target.value);
      if (!product) return;
      form.elements.namedItem('item').value = product.name;
      form.elements.unitPrice.value = product.price / 100;
      calculate();
    };
    calculate();
  });
}

export function paymentTable(lines, onEdit) {
  return table(['Date', 'Amount', 'Method', 'Reference / note', ...(onEdit ? [''] : [])],
    [...lines].sort((a, b) => a.date.localeCompare(b.date)).map(row => [
      dateCell(row.date), amountCell(row.amount), esc(row.method), textCell([row.reference, row.note].filter(Boolean).join(' · ')),
      ...(onEdit ? [action('Edit', () => onEdit(row), 'small')] : [])
    ]), 'No payments recorded.');
}
export function saleDetail(ctx, id) {
  const { state, role } = ctx;
  const sale = find(state.sales, id);
  if (!sale) return;
  const status = saleStatus(state, sale);
  const collectionStatus = saleRegisterStatus(state, sale);
  const canCollect = sale.date <= state.settings.date && saleRegisterStatus(state, sale, state.settings.date) === 'Not collected';
  const open = role !== 'owner' && !sale.releaseDate;
  const paid = paidFor(state, id);
  const statusText = sale.releaseDate ? 'Collected on ' + displayDate(sale.releaseDate) :
    'Record collection after full payment and when the customer picks up the item.';
  const actions = open ? `<div class="actions detail-actions">
    ${status !== 'Paid in full' ? action('Add payment', () => salePayment(ctx, id), 'primary', 'plus') : ''}
    ${canCollect ? action('Record collection', () => confirmAction('Record collection', 'Record that the customer picked up this item on ' + displayDate(state.settings.date) + '.', async () => {
      await ctx.commit(draft => releaseSale(draft, id), { title: 'Item collected', detail: sale.item, page: 'sales' });
      saleDetail(ctx, id);
      return false;
    }, 'Confirm collection'), 'primary', 'box') : ''}
    ${action('Edit sale', () => saleEditor(ctx, sale))}</div>` : '';
  modal(sale.item, `<div class="detail-meta"><span>${esc(labelName(state.shops, sale.shopId))} · ${dateCell(sale.date)}
    ${sale.receiptNumber ? ' · Receipt ' + esc(sale.receiptNumber) : ''}</span>${chip(collectionStatus)}</div>
    <div class="group-metrics">${[['Sale total', saleValue(sale)], ['Paid', paid], ['Balance', saleValue(sale) - paid]].map(([label, amount]) => `<div>${sub(label)}<b>${money(amount)}</b></div>`).join('')}</div>
    ${notice(statusText)}${actions}
    <h3>Payment history</h3>${paymentTable(paymentsFor(state, id), open ? row => salePayment(ctx, id, row) : null)}
    ${sale.note ? notice(sale.note) : ''}`);
}
function salePayment(ctx, id, existing) {
  const { state } = ctx;
  const sale = find(state.sales, id);
  const values = existing ? { ...existing, amount: existing.amount / 100 } : {};
  const available = saleValue(sale) - paidFor(state, id) + (existing?.amount || 0);
  modal(existing ? 'Edit payment' : 'Add payment', notice('Available balance for this payment is ' + money(available) + '.') +
    formGrid(paymentFields(state.settings.date, values)), async data => {
    await ctx.commit(draft => {
      if (existing) {
        const payment = find(draft.payments, existing.id);
        requireThat(payment?.saleId === id, 'This payment is no longer available.');
        const current = find(draft.sales, id);
        const amount = cents(data.amount);
        const date = dateValue(data.date);
        requireThat(!current.releaseDate && date >= current.date && date <= draft.settings.date, 'Payment date or sale status is invalid.');
        requireThat(amount <= saleValue(current) - paidFor(draft, id) + payment.amount, 'Payment exceeds the remaining balance.');
        Object.assign(payment, { ...data, amount, date });
      } else addPayment(draft, 'sale', id, { ...data, amount: cents(data.amount) });
    }, { title: existing ? 'Sale payment corrected' : 'Sale payment recorded', detail: sale.item, page: 'sales' });
    saleDetail(ctx, id);
    return false;
  }, 'Save payment');
}
