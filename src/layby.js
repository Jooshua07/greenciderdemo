import { addPayment, cents, dateValue, displayDate, find, laybyStatus, laybyTotals, money, monthShift, newId, paidFor,
  paymentsFor, requireThat, saleValue, METHODS } from './model.js';
import { action, amountCell, button, chip, confirmAction, dateCell, esc, formGrid, heading, input, labelName, modal, nameRequired,
  notice, opt, options, paymentFields, section, select, stat, statGrid, sub, table, textCell, textarea } from './ui.js';
import { paymentTable, saleDetail } from './sales.js';

const assumption = 'Illustrative rule: two calendar months, then 10% of the original price for each completed overdue calendar month, with no compounding. Payments cover principal first. Confirm the dates and cancellation policy before rollout.';
export function laybyPage(ctx) {
  const { state, filters, role } = ctx;
  const accounts = state.laybys.filter(row => (!filters.shop || row.shopId === filters.shop) && (!filters.status || laybyStatus(state, row) === filters.status) &&
    [row.item, row.customer, row.id].join(' ').toLowerCase().includes((filters.search || '').toLowerCase()));
  const open = accounts.filter(row => ['Active', 'Overdue'].includes(laybyStatus(state, row)));
  const overdue = open.filter(row => laybyStatus(state, row) === 'Overdue');
  const principal = open.reduce((total, row) => total + laybyTotals(state, row).principal, 0);
  const penalty = open.reduce((total, row) => total + laybyTotals(state, row).penaltyDue, 0);
  const owed = state.sales.filter(row => (!filters.shop || row.shopId === filters.shop) && row.date <= state.settings.date &&
    paidFor(state, row.id, state.settings.date) < saleValue(row));
  const ordinary = owed.reduce((total, row) => total + saleValue(row) - paidFor(state, row.id, state.settings.date), 0);
  return heading(role === 'owner' ? 'Lay-by & Outstanding' : 'Lay-by', 'Monitor customer instalments, overdue charges and settlements.',
    role !== 'owner' ? action('New lay-by', () => editor(ctx), 'primary', 'plus') : '') +
    statGrid([stat('Active accounts', String(open.length), overdue.length + ' overdue', 'users'),
      stat('Principal outstanding', money(principal), 'Open lay-by principal', 'wallet', 'lime'),
      stat('Penalty outstanding', money(penalty), 'Overdue charges after payments', 'time', 'amber'),
      ...(role === 'owner' ? [stat('Ordinary sales outstanding', money(ordinary), owed.length + ' unpaid or part-paid', 'sales', 'blue')] : [])]) +
    notice(assumption) + section('Lay-by register', 'Lay-by collections are reported separately from ordinary sales.',
      `<div class="filters compact">${input('search', 'Search lay-by', { value: filters.search, attrs: 'data-filter', placeholder: 'Customer, item or reference' })}
      ${select('shop', 'Shop', [opt('', 'All shops'), ...options(state.shops)], filters.shop, 'data-filter')}
      ${select('status', 'Status', [opt('', 'All statuses'), 'Active', 'Overdue', 'Not collected', 'Collected', 'Cancelled'], filters.status, 'data-filter')}</div>` +
      table(['Customer / item', 'Shop', 'Due date', 'Principal paid', 'Principal due', 'Penalty due', 'Remaining', 'Status', ''],
        accounts.map(row => {
          const totals = laybyTotals(state, row);
          return [`<b>${esc(row.customer)}</b>${sub(row.item)}`, labelName(state.shops, row.shopId) === '—' ? '—' : esc(labelName(state.shops, row.shopId)),
            dateCell(row.dueDate), amountCell(totals.principalPaid), amountCell(totals.principal), amountCell(totals.penaltyDue), amountCell(totals.balance),
            chip(laybyStatus(state, row)), action('View', () => detail(ctx, row.id), 'small')];
        }))) + (role === 'owner' ? section('Ordinary sales outstanding', 'Unpaid sale balances are shown separately from lay-by obligations.',
        table(['Item', 'Shop', 'Date', 'Balance', ''], owed.map(row => [esc(row.item), esc(labelName(state.shops, row.shopId)), dateCell(row.date),
          amountCell(saleValue(row) - paidFor(state, row.id, state.settings.date)), action('View', () => saleDetail(ctx, row.id), 'small')]))) : '');
}
function editor(ctx, original) {
  const { state } = ctx;
  const start = original?.start || state.settings.date;
  modal(original ? 'Edit lay-by' : 'New lay-by', notice(assumption) + formGrid([
    input('customer', 'Customer name', { value: original?.customer, attrs: 'required' }),
    input('contact', 'Phone', { value: original?.contact, attrs: 'required inputmode="tel"' }),
    input('item', 'Item', { value: original?.item, attrs: 'required' }),
    select('shopId', 'Shop', options(state.shops), original?.shopId, 'required'),
    input('price', 'Original price (K)', { value: original ? original.price / 100 : '', attrs: 'required inputmode="decimal"' }),
    input('start', 'Start date', { type: 'date', value: start, attrs: 'required' }),
    input('dueDate', 'Due date', { type: 'date', value: original?.dueDate || monthShift(start, 2), attrs: 'required' }),
    ...(!original ? [input('initial', 'Initial instalment (optional, K)', { attrs: 'inputmode="decimal"' }),
      select('method', 'Payment method', METHODS, 'Airtel Money')] : []),
    textarea('note', 'Notes', original?.note)
  ]), async data => {
    const customer = nameRequired(data.customer, 'Customer name');
    const item = nameRequired(data.item, 'Item');
    const contact = nameRequired(data.contact, 'Phone');
    const start = dateValue(data.start);
    const dueDate = dateValue(data.dueDate);
    const price = cents(data.price);
    const initial = data.initial?.trim() ? cents(data.initial, true) : 0;
    requireThat(start <= state.settings.date && dueDate >= start, 'Check the start and due dates.');
    requireThat(initial <= price, 'Initial instalment cannot exceed the original price.');
    const id = original?.id || newId('LB');
    await ctx.commit(draft => {
      const current = find(draft.laybys, id);
      if (current) {
        requireThat(!current.releaseDate && !current.cancelDate && !current.settledDate, 'Only open lay-bys can be edited.');
        requireThat(paymentsFor(draft, id).every(row => row.date >= start), 'Start must be on or before existing payments.');
        if (paymentsFor(draft, id).length) requireThat(price === current.price && start === current.start && dueDate === current.dueDate,
          'Keep the original amount and term once instalments are recorded.');
      }
      const values = { customer, contact, item, start, dueDate, price, shopId: data.shopId, note: data.note.trim() };
      if (current) Object.assign(current, values);
      else draft.laybys.unshift({ id, ...values, adjustments: [] });
      if (initial) addPayment(draft, 'layby', id, { amount: initial, date: start, method: data.method, note: 'Initial instalment' });
    }, { title: original ? 'Lay-by updated' : 'Lay-by opened', detail: item, page: 'layby' });
    if (original) { detail(ctx, id); return false; }
  }, original ? 'Save changes' : 'Create lay-by', form => {
    form.elements.start.onchange = () => { if (form.elements.start.value) form.elements.dueDate.value = monthShift(form.elements.start.value, 2); };
  });
}
function detail(ctx, id) {
  const { state, role } = ctx;
  const row = find(state.laybys, id);
  const totals = laybyTotals(state, row);
  const status = laybyStatus(state, row);
  const open = role !== 'owner' && !row.releaseDate && !row.cancelDate;
  const change = (title, label, message, update) => confirmAction(title, message, async () => {
    await ctx.commit(draft => update(draft, find(draft.laybys, id)), { title, detail: row.item, page: 'layby' });
    detail(ctx, id);
    return false;
  }, label);
  const buttons = !open ? '' : `<div class="actions detail-actions">
    ${totals.balance ? action('Add instalment', () => modal('Add instalment', formGrid(paymentFields(state.settings.date)), async values => {
      await ctx.commit(draft => addPayment(draft, 'layby', id, { ...values, amount: cents(values.amount) }),
        { title: 'Lay-by instalment recorded', detail: row.item, page: 'layby' });
      detail(ctx, id);
      return false;
    }, 'Save instalment'), 'primary', 'plus') +
      button('Record collection', 'disabled title="Full payment required"', '', 'box') :
      action('Record collection', () => change('Lay-by collected', 'Confirm collection',
      'Record that the customer picked up the fully paid lay-by item.', (draft, account) => {
        requireThat(!account.cancelDate && !account.releaseDate && laybyTotals(draft, account).balance === 0 &&
          account.start <= draft.settings.date && paymentsFor(draft, id).every(line => line.date <= draft.settings.date), 'Full settlement is required.');
        account.releaseDate = draft.settings.date;
      }), 'primary', 'box')}
    ${!row.settledDate ? action('Edit lay-by', () => editor(ctx, row)) +
      action('Adjust penalty', () => adjust(ctx, row)) +
      action('Cancel lay-by', () => change('Lay-by cancelled', 'Cancel account', 'Cancel this account. Any refund decision is handled separately.', (draft, account) => {
        requireThat(!account.releaseDate && !account.cancelDate && !account.settledDate &&
          account.start <= draft.settings.date && paymentsFor(draft, id).every(line => line.date <= draft.settings.date), 'This lay-by is already closed or has future-dated instalments.');
        account.cancelDate = draft.settings.date;
      })) : ''}</div>`;
  modal(row.item, `<div class="detail-meta"><span>${esc(row.id)} · ${esc(row.customer)}${role !== 'owner' ? ' · ' + esc(row.contact) : ''}</span>${chip(status)}</div>
    <p>Started ${dateCell(row.start)} · Due ${dateCell(row.dueDate)}${row.releaseDate ? ' · Collected ' + dateCell(row.releaseDate) : ''}
    ${row.cancelDate ? ' · Cancelled ' + dateCell(row.cancelDate) : ''}</p>
    <div class="group-metrics">${[['Original price', row.price], ['Principal paid', totals.principalPaid], ['Principal due', totals.principal],
      ['Penalty charged', totals.penalty], ['Penalty due', totals.penaltyDue], ['Remaining', totals.balance]].map(([label, value]) => `<div>${sub(label)}<b>${money(value)}</b></div>`).join('')}</div>
    ${notice(totals.months + ' completed overdue month(s) · Automatic penalty ' + money(totals.automatic) + ' as of ' + displayDate(state.settings.date))}
    ${buttons}<h3>Instalments</h3>${paymentTable(paymentsFor(state, id))}
    ${row.adjustments.length ? '<h3>Penalty adjustments</h3>' + table(['Date', 'Change', 'Reason'], row.adjustments.map(entry =>
      [dateCell(entry.date), amountCell(entry.amount), esc(entry.reason)])) : ''}${row.note ? notice(row.note) : ''}`);
}
function adjust(ctx, row) {
  modal('Adjust lay-by penalty', formGrid([
    select('direction', 'Change', ['Reduce penalty', 'Increase penalty']),
    input('amount', 'Amount (K)', { attrs: 'required inputmode="decimal"' }),
    textarea('reason', 'Reason')
  ]), async values => {
    const reason = nameRequired(values.reason, 'Reason');
    const amount = cents(values.amount) * (values.direction === 'Reduce penalty' ? -1 : 1);
    await ctx.commit(draft => {
      const account = find(draft.laybys, row.id);
      requireThat(!account.cancelDate && !account.releaseDate && !account.settledDate, 'This lay-by is closed.');
      requireThat(draft.settings.date > account.dueDate, 'Penalty can only be adjusted after the due date.');
      const totals = laybyTotals(draft, account);
      requireThat(totals.penalty + amount >= 0 && account.price + totals.penalty + amount >= totals.paid,
        'Adjustment cannot create a negative penalty or credit balance.');
      account.adjustments.push({ amount, reason, date: draft.settings.date });
      if (laybyTotals(draft, account).balance === 0) account.settledDate = draft.settings.date;
    }, { title: 'Lay-by penalty adjusted', detail: row.item, page: 'layby' });
    detail(ctx, row.id);
    return false;
  }, 'Save adjustment');
}
