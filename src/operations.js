import { complianceStatus, dateValue, daysBetween, find, newId, quantity, requireThat, stockAt, sum, verifyStockLedger } from './model.js';
import { action, chip, dateCell, esc, formGrid, heading, input, labelName, modal, nameRequired, notice, opt, options,
  section, select, stat, statGrid, sub, table, textCell, textarea } from './ui.js';
import { addTrackedProduct } from './settings.js';

const certStatuses = ['Valid', 'Expiring soon', 'Expired'];
export function compliancePage(ctx) {
  const { state, filters, role } = ctx;
  const rows = state.compliance.filter(row => (!filters.shop || row.shopId === (filters.shop === 'company' ? '' : filters.shop)) &&
    (!filters.status || complianceStatus(state, row) === filters.status) &&
    [row.title, row.body, row.category].join(' ').toLowerCase().includes((filters.search || '').toLowerCase()))
    .sort((a,b) => a.expiry.localeCompare(b.expiry));
  return heading('Compliance', 'Track permits, certificates and upcoming renewal dates.',
    role === 'admin' ? action('Add certificate', () => certificateEditor(ctx), 'primary', 'plus') : '') +
    statGrid([
      stat('Expiring soon', String(rows.filter(row => complianceStatus(state, row) === 'Expiring soon').length), 'Within the configured reminder window', 'time', 'amber'),
      stat('Expired', String(rows.filter(row => complianceStatus(state, row) === 'Expired').length), 'Renewal may be due', 'calendar', 'blue'),
      stat('Valid', String(rows.filter(row => complianceStatus(state, row) === 'Valid').length), 'Outside the reminder window', 'shield'),
      stat('Records', String(rows.length), 'Across selected scopes', 'sales', 'lime')
    ]) + section('Compliance register', 'Expiry reminders appear in the app.',
    `<div class="filters compact">
      ${input('search', 'Search compliance', { value: filters.search, attrs: 'data-filter', placeholder: 'Certificate or issuing body' })}
      ${select('shop', 'Scope', [opt('', 'All scopes'), opt('company', 'Company'), ...options(state.shops)], filters.shop, 'data-filter')}
      ${select('status', 'Status', [opt('', 'All statuses'), ...certStatuses], filters.status, 'data-filter')}
    </div>` + table(['Certificate / issuing body', 'Scope', 'Expiry date', 'Days to expiry', 'Status', ''], rows.map(row => [
      `<b>${esc(row.title)}</b>${sub(row.body + ' · ' + (row.category || 'Uncategorised'))}`,
      esc(row.shopId ? labelName(state.shops, row.shopId) : 'Company'), dateCell(row.expiry),
      String(daysBetween(state.settings.date, row.expiry)), chip(complianceStatus(state, row)),
      action('View', () => certificateDetail(ctx, row.id), 'small')
    ])));
}
function certificateEditor(ctx, original, renew = false) {
  const state = ctx.state;
  modal(renew ? 'Renew certificate' : original ? 'Edit certificate' : 'Add certificate', formGrid([
    input('title', 'Certificate title', { value: original?.title, attrs: 'required' }),
    input('body', 'Issuing body', { value: original?.body, attrs: 'required' }),
    select('category', 'Category', [opt('', 'Uncategorised'), ...state.settings.categories], original?.category),
    select('shopId', 'Scope', [opt('', 'Company'), ...options(state.shops)], original?.shopId),
    input('issue', 'Issue date', { type: 'date', value: renew ? state.settings.date : original?.issue || state.settings.date, attrs: 'required' }),
    input('expiry', 'Expiry date', { type: 'date', value: renew ? '' : original?.expiry, attrs: 'required' }),
    input('reminder', 'Reminder days (optional)', { type: 'number', value: original?.reminder ?? '', placeholder: String(state.settings.reminder) + ' day default', attrs: 'min="0" step="1"' }),
    input('attachment', 'Attachment reference (optional)', { value: original?.attachment }),
    textarea('notes', 'Notes', original?.notes)
  ]), async data => {
    const title = nameRequired(data.title, 'Certificate title');
    const body = nameRequired(data.body, 'Issuing body');
    const issue = dateValue(data.issue);
    const expiry = dateValue(data.expiry);
    requireThat(issue <= expiry, 'Expiry must be on or after the issue date.');
    const reminder = data.reminder === '' ? null : quantity(data.reminder, true);
    await ctx.commit(draft => {
      const current = original && find(draft.compliance, original.id);
      if (current && renew) {
        requireThat(expiry > current.expiry, 'A renewal must extend the existing expiry date.');
        current.history.unshift({ issue: current.issue, expiry: current.expiry, date: draft.settings.date, attachment: current.attachment, notes: current.notes });
      }
      if (current && !renew) {
        requireThat(expiry === current.expiry || !current.history.length, 'Use Renew to extend a certificate with a renewal history.');
      }
      const values = { ...data, title, body, issue, expiry, reminder };
      if (current) Object.assign(current, values);
      else draft.compliance.unshift({ id: newId('CP'), ...values, history: [] });
    }, { title: renew ? 'Certificate renewed' : original ? 'Certificate updated' : 'Certificate added', detail: title, page: 'compliance' });
    if (original) { certificateDetail(ctx, original.id); return false; }
  }, renew ? 'Save renewal' : 'Save certificate');
}
function certificateDetail(ctx, id) {
  const { state, role } = ctx;
  const row = find(state.compliance, id);
  modal(row.title, `<div class="detail-meta"><span>${esc(row.body)} · ${esc(row.shopId ? labelName(state.shops, row.shopId) : 'Company')}</span>${chip(complianceStatus(state, row))}</div>
    <p>Issued ${dateCell(row.issue)} · Expires ${dateCell(row.expiry)} · Reminder ${row.reminder ?? state.settings.reminder} days before expiry</p>
    ${row.attachment ? notice('Attachment reference: ' + row.attachment) : ''}${row.notes ? notice(row.notes) : ''}
    ${role === 'admin' ? `<div class="actions detail-actions">${action('Renew certificate', () => certificateEditor(ctx, row, true), 'primary')}
      ${action('Edit details', () => certificateEditor(ctx, row))}</div>` : ''}
    <h3>Renewal history</h3>${table(['Previous issue', 'Previous expiry', 'Renewal recorded', 'Previous reference'], row.history.map(entry =>
      [dateCell(entry.issue), dateCell(entry.expiry), dateCell(entry.date), textCell(entry.attachment)]), 'No renewals recorded.') }`);
}

export function inventoryPage(ctx) {
  const { state, filters, role } = ctx;
  const expected = inventoryRows(state, { ...filters, status: '' });
  const counts = expected.filter(row => matchesStockStatus(row, filters.status));
  const known = counts.filter(row => row.balance);
  const admin = role === 'admin';
  const movements = [...state.movements].reverse().filter(row => row.date <= state.settings.date &&
    counts.some(count => count.productId === row.productId && count.shopId === row.shopId)).sort((a, b) => b.date.localeCompare(a.date));
  const categories = [...new Set(state.products.map(row => row.category))].filter(Boolean).sort();
  return heading('Inventory', 'Proposed · Review stock by product and location.',
    admin ? action('Add product', () => addTrackedProduct(ctx), '', 'plus') + action('Opening count', () => openingEditor(ctx), '', 'box') +
      action('Stock movement', () => movementEditor(ctx)) + action('Receive stock', () => movementEditor(ctx, true), 'primary', 'truck') : '') +
    notice('Proposed workflow using fictional counts. Each product and location stays unknown until its opening count is verified.') +
    statGrid([
      stat('Available stock', String(sum(known, row => row.balance.available)), 'Verified units available', 'box'),
      stat('Damaged stock', String(sum(known, row => row.balance.damaged)), 'Verified quarantined units', 'return', 'amber'),
      stat('Unknown balances', String(counts.length - known.length), 'Product and location combinations', 'shop', 'blue')
    ]) + (admin ? onboardingSummary(state, expected) : '') +
    section('Location balances', 'Available and damaged units make up the physical count.',
    `<div class="filters compact">
    ${select('shop', 'Location', [opt('', 'All locations'), ...options(state.shops)], filters.shop, 'data-filter')}
    ${select('category', 'Category', [opt('', 'All categories'), ...categories], filters.category, 'data-filter')}
    ${select('status', 'Balance status', [opt('', 'All statuses'), 'Verified', 'Unknown', 'Low stock'], filters.status, 'data-filter')}
    </div>` + table(['Product / SKU', 'Location', 'Available', 'Damaged', 'Physical', 'Status', ...(admin ? [''] : [])],
      counts.map(row => [
        `<b>${esc(row.product.name)}</b>${sub([row.product.sku, row.product.category].filter(Boolean).join(' · '))}`, esc(labelName(state.shops, row.shopId)),
        ...['available', 'damaged', 'physical'].map(key => row.balance?.[key] ?? '—'),
        chip(row.balance ? row.balance.available <= row.product.threshold ? 'Low stock' : 'Verified' : 'Unknown'),
        ...(admin ? [action(row.balance ? 'Opening details' : 'Verify', () => openingEditor(ctx, row), 'small')] : [])
      ])), admin ? action('Import counts', () => ctx.openImport('stock'), '', 'upload') : '') +
    (admin ? section('Stock catalogue', 'The proposed catalogue is shared with sales and opening counts.',
      table(['Product', 'SKU', 'Category', 'Stock tracked', 'Low-stock threshold'], state.products.filter(row => !filters.category || row.category === filters.category)
        .map(row => [esc(row.name), textCell(row.sku), textCell(row.category), row.tracked ? 'Yes' : 'No', row.threshold])),
      action('Manage catalogue', () => ctx.go('settings', { directory: 'products' }))) : '') +
    section('Movement history', 'Transfers appear as paired movements under one reference.',
    table(['Date', 'Product', 'Location', 'Type', 'Available Δ', 'Damaged Δ', 'Reason / reference'], movements.map(row => [
      dateCell(row.date), esc(labelName(state.products, row.productId)), esc(labelName(state.shops, row.shopId)), esc(row.type === 'Sale release' ? 'Sale collection' : row.type),
      signed(row.available), signed(row.damaged), textCell([row.reason, row.reference].filter(Boolean).join(' · '))
    ]), 'No stock movements for these locations.'));
}
function onboardingSummary(state, expected) {
  const verified = expected.filter(row => row.balance).length;
  const progress = (count, total) => total ? Math.round(100 * count / total) + '%' : '—';
  const groups = Map.groupBy(expected, row => row.shopId);
  return section('Inventory onboarding', 'Opening counts register the products each location expects to carry.',
    statGrid([
      stat('Verified', String(verified), 'Confirmed product and location pairs', 'check'),
      stat('Still to count', String(expected.length - verified), 'Registered pairs awaiting a count', 'box', 'amber'),
      stat('Progress', progress(verified, expected.length), 'Verified share of registered pairs', 'chart', 'blue')
    ]) + table(['Location', 'Verified', 'Still to count', 'Progress'], [...groups].map(([shopId, rows]) => {
      const confirmed = rows.filter(row => row.balance).length;
      return [esc(labelName(state.shops, shopId)), confirmed, rows.length - confirmed, progress(confirmed, rows.length)];
    }), 'Register an opening count to add a product and location.'));
}
const signed = value => value > 0 ? '+' + value : String(value);
const matchesStockStatus = (row, status) => !status || (status === 'Unknown' ? !row.balance :
  status === 'Verified' ? Boolean(row.balance) : row.balance && row.balance.available <= row.product.threshold);
export function inventoryRows(state, filters = {}) {
  return state.openings.filter(row => !filters.shop || row.shopId === filters.shop).map(({ productId, shopId }) => ({
    product: find(state.products, productId), productId, shopId, balance: stockAt(state, productId, shopId)
  })).filter(row => row.product?.tracked && (!filters.category || row.product.category === filters.category) &&
    matchesStockStatus(row, filters.status));
}
export function saveOpening(state, data) {
  const previous = state.openings.find(row => row.productId === data.productId && row.shopId === data.shopId);
  requireThat(find(state.products, data.productId)?.tracked && find(state.shops, data.shopId), 'Choose a tracked product and location.');
  requireThat(data.date <= state.settings.date, 'Opening date cannot be after the business date.');
  if (previous) Object.assign(previous, data);
  else state.openings.push({ id: newId('OPEN'), ...data });
  verifyStockLedger(state, data.productId, data.shopId);
}
function openingEditor(ctx, selection) {
  const { state } = ctx;
  const row = selection && state.openings.find(row => row.productId === selection.productId && row.shopId === selection.shopId);
  modal('Opening stock count', formGrid([
    select('productId', 'Tracked product', options(state.products.filter(row => row.tracked)), selection?.productId, 'required'),
    select('shopId', 'Location', options(state.shops), selection?.shopId || ctx.filters.shop, 'required'),
    input('date', 'Stocktake date', { type: 'date', value: row?.date || state.settings.date, attrs: 'required' }),
    select('verified', 'Verification', [opt('no', 'Unverified · unknown'), opt('yes', 'Verified count')], row?.verified ? 'yes' : 'no'),
    input('available', 'Available units', { type: 'number', value: row?.verified ? row.available : '', attrs: 'min="0" step="1"' }),
    input('damaged', 'Damaged units', { type: 'number', value: row?.verified ? row.damaged : '', attrs: 'min="0" step="1"' }),
    input('reason', 'Count reference / reason', { value: row?.reason, attrs: 'required' })
  ]), async values => {
    const verified = values.verified === 'yes';
    const data = { productId: values.productId, shopId: values.shopId, date: dateValue(values.date), verified,
      available: verified ? quantity(values.available, true) : 0,
      damaged: verified ? quantity(values.damaged, true) : 0, reason: nameRequired(values.reason, 'Count reference / reason') };
    await ctx.commit(draft => saveOpening(draft, data), { title: verified ? 'Opening count verified' : 'Opening count flagged unknown',
      detail: labelName(state.products, data.productId), page: 'inventory' });
  }, 'Save count', form => {
    const update = () => {
      for (const name of ['available', 'damaged']) {
        form.elements[name].disabled = form.elements.verified.value !== 'yes';
        form.elements[name].required = !form.elements[name].disabled;
      }
    };
    form.elements.verified.onchange = update;
    update();
  });
}
function movementEditor(ctx, receiving = false) {
  const { state } = ctx;
  const types = ['Delivery', 'Transfer', 'Quarantine damage', 'Restore from quarantine', 'Increase available', 'Decrease available', 'Remove damaged'];
  modal(receiving ? 'Receive stock' : 'Record stock movement', formGrid([
    select('productId', 'Tracked product', options(state.products.filter(row => row.tracked)), '', 'required'),
    ...(receiving ? [] : [select('type', 'Movement type', types, types[0])]),
    select('shopId', 'Location', options(state.shops), ctx.filters.shop, 'required'),
    select('destination', 'Transfer destination', [opt('', 'Select a location'), ...options(state.shops)]),
    input('qty', 'Quantity', { type: 'number', attrs: 'required min="1" step="1"' }),
    input('date', 'Movement date', { value: state.settings.date, type: 'date', attrs: 'required' }),
    textarea('reason', 'Reason / document reference (optional)')
  ]), async values => {
    const qty = quantity(values.qty);
    const date = dateValue(values.date);
    const reason = values.reason.trim();
    const reference = newId('STK');
    const { shopId, productId, destination } = values;
    const type = receiving ? 'Delivery' : values.type;
    await ctx.commit(draft => {
      function add(shop, available, damaged, movementType) {
        const opening = draft.openings.find(row => row.productId === productId && row.shopId === shop);
        const balance = stockAt(draft, productId, shop, date);
        requireThat(balance && date >= opening.date && date <= draft.settings.date, 'A verified opening count and valid movement date are required at each location.');
        requireThat(balance.available + available >= 0 && balance.damaged + damaged >= 0, 'Movement exceeds the available or damaged balance.');
        draft.movements.push({ id: newId('MOV'), productId, shopId: shop, date, type: movementType, available, damaged, reason, reference });
        verifyStockLedger(draft, productId, shop);
      }
      if (type === 'Transfer') {
        requireThat(destination && destination !== shopId, 'Select a different transfer destination.');
        add(shopId, -qty, 0, 'Transfer out');
        add(destination, qty, 0, 'Transfer in');
      } else {
        const [available, damaged] = {
          'Delivery': [qty, 0], 'Quarantine damage': [-qty, qty], 'Restore from quarantine': [qty, -qty],
          'Increase available': [qty, 0], 'Decrease available': [-qty, 0], 'Remove damaged': [0, -qty]
        }[type];
        add(shopId, available, damaged, type);
      }
    }, { title: 'Stock movement recorded', detail: type + ' · ' + labelName(state.products, productId), page: 'inventory' });
  }, receiving ? 'Save delivery' : 'Save movement', form => {
    const update = () => {
      const transfer = form.elements.type?.value === 'Transfer';
      form.elements.destination.closest('label').hidden = !transfer;
      form.elements.destination.disabled = !transfer;
      form.elements.destination.required = transfer;
    };
    if (form.elements.type) form.elements.type.onchange = update;
    update();
  });
}
