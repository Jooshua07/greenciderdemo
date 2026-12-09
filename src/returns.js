import { CUSTOMER, cents, dateValue, daysBetween, find, itemStatus, money, newId, quantity, receivedFor, requireThat, sentFor, sum } from './model.js';
import { action, chip, dateCell, esc, formGrid, heading, input, labelName, modal, nameRequired, notice, opt, options,
  printDocument, section, select, stat, statGrid, sub, table, textCell, textarea } from './ui.js';
import { bindSupplierField, selectedSupplier, supplierField } from './supplier-picker.js';

const SOURCES = ['Customer', 'Shop', 'Warehouse'];
const ITEM = ['At warehouse', 'Awaiting dispatch', 'With supplier', 'Partially returned', 'Returned', 'Closed'];
const liveCustomer = ['Pending', 'Repair', 'Ready for collection'];
export function returnsPage(ctx) {
  const { state, filters, role } = ctx;
  const cases = state.returnCases.filter(row => (!filters.supplier || row.supplierId === filters.supplier) &&
    (!filters.source || row.source === filters.source) && (!filters.status || itemStatus(state, row) === filters.status || row.customerStatus === filters.status) &&
    [row.item, row.id, row.invoice, row.problem].join(' ').toLowerCase().includes((filters.search || '').toLowerCase()));
  const supplierUnits = sum(state.dispatches.flatMap(batch => batch.lines).filter(line => cases.some(row => row.id === line.caseId)), line => line.qty - receivedFor(state, line));
  const admin = role === 'admin';
  const buttons = admin ? action('New return', () => returnEditor(ctx), 'primary', 'plus') +
    action('Create dispatch', () => dispatchEditor(ctx), '', 'truck') : '';
  return heading(admin ? 'Stock Returns' : 'Returns & Suppliers', 'Track customer resolution and supplier handling independently.', buttons) +
    statGrid([
      stat('Cases in view', String(cases.length), 'Customer, shop and warehouse', 'return'),
      stat('Awaiting dispatch', String(cases.filter(row => !row.closedDate && row.supplierId && sentFor(state, row.id) < row.qty).length), 'Cases with unsent quantities', 'box', 'blue'),
      stat('Units with suppliers', String(supplierUnits), 'Dispatched less received', 'truck', 'amber'),
      stat('Ready for collection', String(cases.filter(row => row.customerStatus === 'Ready for collection').length), 'Customer cases ready for pickup', 'users', 'lime')
    ]) + section('Return register', 'Supplier events and customer outcomes are tracked per case.',
    `<div class="filters compact">
      ${input('search', 'Search returns', { value: filters.search, attrs: 'data-filter', placeholder: 'Item, invoice or fault' })}
      ${select('source', 'Source', [opt('', 'All sources'), ...SOURCES], filters.source, 'data-filter')}
      ${select('supplier', 'Supplier', [opt('', 'All suppliers'), ...options(state.suppliers)], filters.supplier, 'data-filter')}
      ${select('status', 'Status', [opt('', 'All statuses'), ...ITEM, ...CUSTOMER], filters.status, 'data-filter')}
    </div>` + table(['Item / case', 'Source', 'Received', 'Supplier', 'Item journey', 'Customer outcome', 'Age', ''],
      [...cases].sort((a,b) => b.date.localeCompare(a.date)).map(row => [
        `<b>${esc(row.item)}</b>${sub(row.id + ' · Qty ' + row.qty)}`, esc(row.source), dateCell(row.date), esc(labelName(state.suppliers, row.supplierId)),
        chip(itemStatus(state, row)), chip(row.customerStatus),
        liveCustomer.includes(row.customerStatus) || ['Awaiting dispatch', 'With supplier', 'Partially returned'].includes(itemStatus(state, row))
          ? Math.max(0, daysBetween(row.date, state.settings.date)) + ' d' : '—',
        action('View', () => returnDetail(ctx, row.id), 'small')
      ]))) + (!admin ? ownerSupplierSummary(ctx, cases) + batchesSection(ctx, filters.supplier, new Set(cases.map(row => row.id))) : '');
}
function ownerSupplierSummary(ctx, cases) {
  const { state } = ctx;
  const ids = new Set(cases.map(row => row.id));
  const suppliers = state.suppliers.map(supplier => {
    const lines = state.dispatches.filter(batch => batch.supplierId === supplier.id).flatMap(batch => batch.lines).filter(line => ids.has(line.caseId));
    return [esc(supplier.name), sum(lines, line => line.qty), sum(lines, line => receivedFor(state, line)),
      sum(lines, line => line.qty - receivedFor(state, line))];
  });
  const faults = Map.groupBy(cases, row => row.problem);
  return `<div class="two-col">${section('Supplier quantities', 'Reported faults are recorded as provided.', table(['Supplier', 'Sent', 'Received', 'Outstanding'], suppliers))}
    ${section('Reported faults', 'Counts by matching description.', table(['Fault', 'Cases'], [...faults].sort((a,b) => b[1].length - a[1].length)
      .map(([fault, rows]) => [esc(fault), rows.length])))}</div>`;
}
function returnEditor(ctx, original) {
  const { state } = ctx;
  modal(original ? 'Edit return' : 'New stock return', formGrid([
    input('item', 'Item description', { value: original?.item, attrs: 'required' }),
    input('qty', 'Quantity', { type: 'number', value: original?.qty || 1, attrs: 'required min="1" step="1"' }),
    select('source', 'Source', SOURCES, original?.source || 'Customer'),
    select('shopId', 'Source shop (optional)', [opt('', 'Unspecified'), ...options(state.shops)], original?.shopId),
    input('date', 'Received at warehouse', { type: 'date', value: original?.date || state.settings.date, attrs: 'required' }),
    supplierField(),
    input('invoice', 'Invoice reference (optional)', { value: original?.invoice }),
    input('contact', 'Customer contact (optional)', { value: original?.contact }),
    input('saleDate', 'Original sale date (optional)', { type: 'date', value: original?.saleDate }),
    input('replacedDate', 'Replacement date (optional)', { type: 'date', value: original?.replacedDate }),
    textarea('problem', 'Reported fault', original?.problem), textarea('notes', 'Comments', original?.notes)
  ]), async data => {
    const item = nameRequired(data.item, 'Item description');
    const problem = nameRequired(data.problem, 'Reported fault');
    const supplierId = selectedSupplier(data);
    const qty = quantity(data.qty);
    const date = dateValue(data.date);
    requireThat(date <= state.settings.date, 'Received date cannot be after the business date.');
    requireThat(!data.saleDate || dateValue(data.saleDate) <= date, 'Original sale date must be on or before receipt.');
    requireThat(!data.replacedDate || dateValue(data.replacedDate) >= date && data.replacedDate <= state.settings.date, 'Replacement date must be between receipt and the business date.');
    const id = original?.id || newId('RT');
    await ctx.commit(draft => {
      const current = original && find(draft.returnCases, id);
      requireThat(!current?.closedDate, 'The item journey is closed.');
      if (current && sentFor(draft, id)) {
        requireThat(qty >= sentFor(draft, id) && supplierId === current.supplierId && date === current.date,
          'Keep the supplier and received date after dispatch, and quantity at least as large as the sent quantity.');
      }
      const { supplierQuery, ...fields } = data;
      const values = { ...fields, item, problem, qty, date, supplierId };
      if (current) {
        if (current.source !== 'Customer' && data.source === 'Customer') current.customerStatus = 'Pending';
        if (data.source !== 'Customer') current.customerStatus = 'Not applicable';
        Object.assign(current, values);
        event(draft, id, draft.settings.date, 'Return details updated', '');
      } else {
        draft.returnCases.unshift({ id, ...values, customerStatus: data.source === 'Customer' ? 'Pending' : 'Not applicable' });
      }
    }, { title: original ? 'Return updated' : 'Stock return logged', detail: item, page: 'returns' });
    if (original) { returnDetail(ctx, id); return false; }
  }, original ? 'Save changes' : 'Record return', form => bindSupplierField(form, ctx, original?.supplierId));
}
function event(state, caseId, date, title, note) {
  state.returnEvents.push({ id: newId('EVT'), caseId, date, title, note });
}
function returnDetail(ctx, id) {
  const { state, role } = ctx;
  const row = find(state.returnCases, id);
  const related = state.dispatches.flatMap(batch => batch.lines.filter(line => line.caseId === id).map(line => ({ batch, line })));
  const events = [
    { title: 'Received into warehouse', date: row.date, note: row.source },
    ...related.flatMap(({ batch, line }) => [{ date: batch.date, title: 'Dispatched to ' + batch.supplier, note: line.qty + ' unit(s) · ' + batch.id },
      ...state.receipts.filter(receipt => receipt.lineId === line.id).map(receipt =>
        ({ date: receipt.date, title: 'Supplier receipt recorded', note: receipt.qty + ' unit(s) · ' + (receipt.outcome || batch.supplier) }))]),
    ...state.returnEvents.filter(entry => entry.caseId === id)
  ].sort((a,b) => a.date.localeCompare(b.date));
  if (!events.some(entry => entry.title.startsWith('Customer status')) && row.customerStatus !== 'Not applicable' && row.customerStatus !== 'Pending') {
    events.push({ title: 'Customer status: ' + row.customerStatus, note: 'Seeded current status' });
  }
  modal(row.item, `<div class="detail-meta"><span>${esc(row.id)} · ${esc(row.source)} · Qty ${row.qty}</span>${chip(row.customerStatus)}${chip(itemStatus(state, row))}</div>
    <p><b>Reported fault</b> ${esc(row.problem)}</p>
    <p>Supplier ${esc(labelName(state.suppliers, row.supplierId))} · Invoice ${textCell(row.invoice)}${role === 'admin' ? ' · Contact ' + textCell(row.contact) : ''}</p>
    ${row.customerStatus === 'Exchanged' ? `<p><b>Exchange item</b> ${esc(row.exchangeItem)}${row.exchangeTopUp != null ? ' · Agreed top-up ' + money(row.exchangeTopUp) : ''}</p>` : ''}
    ${row.saleDate || row.replacedDate ? `<p>Original sale ${dateCell(row.saleDate)} · Replacement ${dateCell(row.replacedDate)}</p>` : ''}
    ${row.notes ? notice(row.notes) : ''}
    ${role === 'admin' ? `<div class="actions detail-actions">${!row.closedDate ? action('Edit case', () => returnEditor(ctx, row)) : ''}
    ${row.source === 'Customer' ? action('Update customer outcome', () => customerUpdate(ctx, row), 'primary') : ''}
    ${!row.closedDate && row.supplierId && sentFor(state, id) < row.qty ? action('Create dispatch', () => dispatchEditor(ctx, row), '', 'truck') : ''}
    ${['At warehouse', 'Returned'].includes(itemStatus(state, row)) ? action('Close item journey', () => closeJourney(ctx, row)) : ''}</div>` : ''}
    <h3>Case timeline</h3>${table(['Date', 'Event', 'Notes'], events.map(entry => [dateCell(entry.date), esc(entry.title), textCell(entry.note)]))}
    ${related.length ? `<h3>Supplier dispatches</h3><div class="actions">${related.map(({ batch }) => action(batch.id, () => batchDetail(ctx, batch.id))).join('')}</div>` : ''}`);
}
function closeJourney(ctx, row) {
  modal('Close item journey', notice('Close the warehouse or supplier record for this item. The customer outcome is recorded separately.') +
    formGrid([textarea('reason', 'Closure reason')]), async data => {
    const reason = nameRequired(data.reason, 'Closure reason');
    await ctx.commit(draft => {
      const current = find(draft.returnCases, row.id);
      requireThat(['At warehouse', 'Returned'].includes(itemStatus(draft, current)) && draft.settings.date >= current.date &&
        draft.receipts.filter(receipt => draft.dispatches.some(batch => batch.lines.some(line => line.id === receipt.lineId && line.caseId === row.id)))
          .every(receipt => receipt.date <= draft.settings.date), 'Close the journey on or after the outstanding item movements are complete.');
      current.closedDate = draft.settings.date;
      event(draft, row.id, draft.settings.date, 'Item journey closed', reason);
    }, { title: 'Item journey closed', detail: row.item, page: 'returns' });
    returnDetail(ctx, row.id);
    return false;
  }, 'Close item journey');
}
function customerUpdate(ctx, row) {
  const exchangeFields = formGrid([
    input('exchangeItem', 'Item received in exchange', { value: row.exchangeItem }),
    input('exchangeTopUp', 'Agreed top-up (K, optional)', { value: row.exchangeTopUp == null ? '' : String(row.exchangeTopUp / 100), attrs: 'inputmode="decimal"' })
  ]);
  modal('Update customer outcome', formGrid([
    select('status', 'Customer status', CUSTOMER.filter(value => value !== 'Not applicable'), row.customerStatus),
    input('date', 'Event date', { type: 'date', value: ctx.state.settings.date, attrs: 'required' }), textarea('note', 'Notes')
  ]) + `<fieldset class="exchange-fields" hidden disabled>${exchangeFields}</fieldset>`, async data => {
    const date = dateValue(data.date);
    const exchange = data.status === 'Exchanged';
    const exchangeItem = exchange ? nameRequired(data.exchangeItem, 'Item received in exchange') : '';
    const exchangeTopUp = exchange && data.exchangeTopUp?.trim() ? cents(data.exchangeTopUp, true) : null;
    await ctx.commit(draft => {
      const current = find(draft.returnCases, row.id);
      requireThat(current.source === 'Customer' && date >= current.date && date <= draft.settings.date &&
        draft.returnEvents.filter(entry => entry.caseId === row.id && entry.title.startsWith('Customer status')).every(entry => entry.date <= date),
        'Enter a date within the case timeline, on or after the last customer update.');
      requireThat(CUSTOMER.includes(data.status) && data.status !== 'Not applicable', 'Choose a customer outcome.');
      current.customerStatus = data.status;
      if (data.status === 'Replaced') current.replacedDate = date;
      if (exchange) Object.assign(current, { exchangeItem, exchangeTopUp });
      const detail = [exchangeItem && 'Item received: ' + exchangeItem,
        exchangeTopUp != null && 'Agreed top-up: ' + money(exchangeTopUp), data.note.trim()].filter(Boolean).join(' · ');
      event(draft, row.id, date, 'Customer status: ' + data.status, detail);
    }, { title: 'Customer outcome updated', detail: row.item, page: 'returns' });
    returnDetail(ctx, row.id);
    return false;
  }, 'Save outcome', form => {
    const fields = form.querySelector('.exchange-fields');
    const update = () => {
      const exchange = form.elements.status.value === 'Exchanged';
      fields.hidden = fields.disabled = !exchange;
      form.elements.exchangeItem.required = exchange;
    };
    form.elements.status.onchange = update;
    update();
  });
}
export function suppliersPage(ctx) {
  const { state, filters } = ctx;
  const suppliers = state.suppliers.filter(row => !filters.supplier || row.id === filters.supplier);
  return heading('Suppliers', 'Prepare stock handovers and record goods returned by suppliers.',
    action('Add supplier', () => supplierEditor(ctx), '') + action('Create dispatch', () => dispatchEditor(ctx), 'primary', 'plus')) +
    batchesSection(ctx, filters.supplier, null,
      `<div class="filters compact">${select('supplier', 'Supplier', [opt('', 'All suppliers'), ...options(state.suppliers)], filters.supplier, 'data-filter')}</div>`) +
    section('Supplier directory', '',
      table(['Supplier', 'Return cases', 'Dispatches', 'Outstanding units', ''], suppliers.map(supplier => {
        const batches = state.dispatches.filter(row => row.supplierId === supplier.id);
        return [esc(supplier.name), state.returnCases.filter(row => row.supplierId === supplier.id).length, batches.length,
          sum(batches.flatMap(row => row.lines), line => line.qty - receivedFor(state, line)), action('Edit', () => supplierEditor(ctx, supplier), 'small')];
      })));
}
export function supplierEditor(ctx, original) {
  if (!original) {
    modal('Add supplier', supplierField(), data => { selectedSupplier(data, true); }, 'Done',
      form => bindSupplierField(form, ctx));
    return;
  }
  modal(original ? 'Edit supplier' : 'Add supplier', formGrid([input('name', 'Supplier name', { value: original?.name, attrs: 'required' })]), async data => {
    const name = nameRequired(data.name, 'Supplier name');
    await ctx.commit(draft => {
      requireThat(!draft.suppliers.some(row => row.id !== original?.id && row.name.toLowerCase() === name.toLowerCase()), 'This supplier already exists.');
      if (original) find(draft.suppliers, original.id).name = name;
      else draft.suppliers.push({ id: newId('SUP'), name });
    }, { title: original ? 'Supplier updated' : 'Supplier added', detail: name, page: 'suppliers' });
  }, 'Save supplier');
}
function dispatchEditor(ctx, original) {
  const state = ctx.state;
  const supplierId = original?.supplierId || ctx.filters.supplier || state.suppliers.find(supplier =>
    state.returnCases.some(row => !row.closedDate && row.supplierId === supplier.id && row.qty > sentFor(state, row.id)))?.id;
  modal('Create supplier dispatch', formGrid([
    supplierField(),
    input('date', 'Dispatch date', { type: 'date', value: state.settings.date, attrs: 'required' }),
    textarea('note', 'Handover note (optional)')
  ]) + '<div class="dispatch-options"></div>', async data => {
    const date = dateValue(data.date);
    const batchId = newId('DSP');
    const selectedId = selectedSupplier(data, true);
    await ctx.commit(draft => {
      const supplier = find(draft.suppliers, selectedId);
      requireThat(supplier, 'Select a supplier.');
      const lines = draft.returnCases.filter(row => data['select-' + row.id] === 'on').map(row => {
        const qty = quantity(data['qty-' + row.id]);
        requireThat(!row.closedDate && row.supplierId === supplier.id && qty <= row.qty - sentFor(draft, row.id), 'A dispatch line exceeds the eligible unsent quantity.');
        requireThat(date >= row.date && date <= draft.settings.date, 'Dispatch date must be between case receipt and the business date.');
        return { id: newId('LINE'), caseId: row.id, item: row.item, problem: row.problem, qty };
      });
      requireThat(lines.length, 'Select at least one return case.');
      draft.dispatches.unshift({ id: batchId, date, supplierId: supplier.id, supplier: supplier.name, lines, note: data.note.trim() });
    }, { title: 'Supplier dispatch created', detail: batchId, page: 'suppliers' });
    batchDetail(ctx, batchId);
    return false;
  }, 'Create dispatch', form => {
    function update() {
      const current = ctx.state;
      const eligible = current.returnCases.filter(row => !row.closedDate && row.supplierId === form.elements.supplierId.value && row.qty > sentFor(current, row.id));
      form.querySelector('.dispatch-options').innerHTML = '<h3>Select cases and quantities</h3>' + table(['Select case', 'Available to send', 'Dispatch quantity'],
        eligible.map(row => {
          const available = row.qty - sentFor(current, row.id);
          return [`<label class="check"><input type="checkbox" name="select-${esc(row.id)}" ${row.id === original?.id ? 'checked' : ''}>
            <span>${esc(row.item)}${sub(row.id + ' · ' + row.problem)}</span></label>`,
          String(available), `<input aria-label="Quantity for ${esc(row.id)}" type="number" name="qty-${esc(row.id)}" value="${available}" min="1" max="${available}" step="1">`];
        }), 'No eligible unsent cases for this supplier.');
    }
    bindSupplierField(form, ctx, supplierId, update);
  });
}
function batchesSection(ctx, filter, caseIds, controls = '') {
  const { state } = ctx;
  const batches = state.dispatches.filter(batch => (!filter || batch.supplierId === filter) && (!caseIds || batch.lines.some(line => caseIds.has(line.caseId)))).sort((a,b) => b.date.localeCompare(a.date));
  return section('Supplier dispatches', 'Open a dispatch to review quantities or reprint its handover snapshot.',
    controls + table(['Reference', 'Supplier', 'Dispatched', 'Units sent', 'Received', 'Outstanding', ''], batches.map(batch => {
      const lines = caseIds ? batch.lines.filter(line => caseIds.has(line.caseId)) : batch.lines;
      const units = sum(lines, line => line.qty);
      const received = sum(lines, line => receivedFor(state, line));
      return [esc(batch.id), esc(batch.supplier), dateCell(batch.date), String(units), String(received), String(units - received),
        action('Open', () => batchDetail(ctx, batch.id), 'small')];
    })));
}
function batchDetail(ctx, id) {
  const { state, role } = ctx;
  const batch = find(state.dispatches, id);
  const receiptRows = state.receipts.filter(receipt => batch.lines.some(line => line.id === receipt.lineId));
  modal('Dispatch to ' + batch.supplier, `<div class="detail-meta"><span>${esc(batch.id)} · ${dateCell(batch.date)}</span>
    ${action('Print handover', () => printHandover(batch), 'primary', 'print')}</div>
    ${batch.note ? notice(batch.note) : ''}
    ${table(['Product / case', 'Sent', 'Received', 'Outstanding', ...(role === 'admin' ? [''] : [])], batch.lines.map(line => {
      const received = receivedFor(state, line);
      const remaining = line.qty - received;
      return [`<b>${esc(line.item)}</b>${sub(line.caseId + ' · ' + line.problem)}`, line.qty, received, remaining,
        ...(role === 'admin' ? [remaining ? action('Record receipt', () => receiptEditor(ctx, batch, line), 'small') : '—'] : [])];
    }))}<h3>Supplier receipts</h3>
    ${table(['Date', 'Product', 'Quantity', 'Outcome / note'], receiptRows.map(row => [dateCell(row.date),
      esc(find(batch.lines, row.lineId).item), row.qty, textCell(row.outcome)]), 'No supplier receipts recorded.')}
    ${batch.signedRef ? notice('Signed paper reference: ' + batch.signedRef) : ''}
    ${role === 'admin' ? action('Record signed paper reference', () => signedReference(ctx, batch), 'small') : ''}`);
}
function signedReference(ctx, batch) {
  modal('Signed paper reference', notice('Record where the physically signed document is stored.') + formGrid([
    input('reference', 'Reference or location', { value: batch.signedRef, attrs: 'required', wide: true })
  ]), async data => {
    const reference = nameRequired(data.reference, 'Reference');
    await ctx.commit(draft => { find(draft.dispatches, batch.id).signedRef = reference; },
      { title: 'Signed paper reference recorded', detail: batch.id, page: 'suppliers' });
    batchDetail(ctx, batch.id);
    return false;
  }, 'Save reference');
}
function receiptEditor(ctx, batch, line) {
  const remaining = line.qty - receivedFor(ctx.state, line);
  modal('Record supplier receipt', notice(line.item + ' · ' + remaining + ' unit(s) outstanding') + formGrid([
    input('qty', 'Quantity received', { type: 'number', value: 1, attrs: 'required min="1" step="1"' }),
    input('date', 'Date received', { type: 'date', value: ctx.state.settings.date, attrs: 'required' }),
    textarea('outcome', 'Outcome / notes')
  ]), async data => {
    const qty = quantity(data.qty);
    const date = dateValue(data.date);
    await ctx.commit(draft => {
      const current = find(draft.dispatches, batch.id);
      const currentLine = find(current.lines, line.id);
      requireThat(qty <= currentLine.qty - receivedFor(draft, currentLine), 'Receipt quantity exceeds the outstanding units.');
      requireThat(date >= current.date && date <= draft.settings.date, 'Receipt date must be between dispatch and the business date.');
      draft.receipts.push({ id: newId('REC'), lineId: line.id, date, qty, outcome: data.outcome.trim() });
    }, { title: 'Supplier receipt recorded', detail: line.item, page: 'suppliers' });
    batchDetail(ctx, batch.id);
    return false;
  }, 'Save receipt');
}
function printHandover(batch) {
  printDocument(`<article class="paper"><p class="paper-company">GREEN CIDER INVESTMENTS</p>
    <h1>STOCK RETURN TO ${esc(batch.supplier.toUpperCase())}</h1>
    <p>Date: ${dateCell(batch.date)} &nbsp;&nbsp; Reference: ${esc(batch.id)}</p>
    ${table(['Product', 'Qty', 'Reason / Problem'], batch.lines.map(line => [esc(line.item), line.qty, esc(line.problem)]))}
    ${batch.note ? `<p>${esc(batch.note)}</p>` : ''}<div class="signature"><p>Received by: _________________________</p><p>Sign: _________________________</p></div></article>`);
}
