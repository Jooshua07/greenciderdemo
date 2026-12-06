import { displayDate, money, METHODS, requireThat, find } from './model.js';
import { icons } from './icons.js';

export const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]));
export const icon = (name, size = 18) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${icons[name] || icons.circle}</svg>`;
export const button = (label, attrs = '', style = '', glyph = '') => `<button type="button" class="btn ${style}" ${attrs}>${glyph ? icon(glyph, 17) : ''}${esc(label)}</button>`;
export const action = (label, fn, style = '', glyph = '') => button(label, `data-action="${act(fn)}"`, style, glyph);
export const link = (label, href, cls = '') => `<a class="${cls}" href="${esc(href)}">${esc(label)}</a>`;
let callbacks = new Map();
let counter = 0;
export function act(fn) {
  const id = String(++counter);
  callbacks.set(id, fn);
  return id;
}
export function resetActions() { callbacks = new Map(); }
export function registerActions() {
  document.addEventListener('click', async event => {
    const control = event.target.closest('[data-action]');
    if (!control || control.disabled) return;
    const fn = callbacks.get(control.dataset.action);
    if (!fn) return;
    try { await fn(event); } catch (error) { notify(error.message, true); }
  });
}
export function notify(message, error = false) {
  const toast = document.querySelector('#toast');
  toast.textContent = message;
  toast.className = error ? 'visible error' : 'visible';
  clearTimeout(notify.timer);
  notify.timer = setTimeout(() => { toast.className = ''; }, 4400);
}
export function chip(text) {
  const type = ['Paid in full', 'Valid', 'Returned', 'Collected', 'Verified', 'Replaced'].includes(text) ? 'green' :
    ['Unpaid', 'Expired', 'Overdue', 'Cancelled'].includes(text) ? 'red' :
    ['Part paid', 'Partially paid', 'Expiring soon', 'Awaiting dispatch', 'Pending', 'Ready for collection', 'Low stock'].includes(text) ? 'amber' :
    ['With supplier', 'Partially returned', 'Repair', 'Active', 'Not collected'].includes(text) ? 'blue' : 'neutral';
  return `<span class="chip ${type}"><i></i>${esc(text)}</span>`;
}
export const sub = text => `<small class="sub">${esc(text)}</small>`;
export const labelName = (items, id) => find(items, id)?.name || '—';
export const opt = (value, label) => ({ value, label });
export const options = records => records.map(record => opt(record.id, record.name));
export function optionMarkup(items, selected = '') {
  return items.map(option => {
    const { value, label } = typeof option === 'string' ? opt(option, option) : option;
    return `<option value="${esc(value)}"${String(value) === String(selected) ? ' selected' : ''}>${esc(label)}</option>`;
  }).join('');
}
export function select(name, label, items, selected = '', extra = '') {
  return `<label class="field"><span>${esc(label)}</span><select name="${name}" aria-label="${esc(label)}" ${extra}>${optionMarkup(items, selected)}</select></label>`;
}
export function input(name, label, { value = '', type = 'text', attrs = '', placeholder = '', wide = false } = {}) {
  return `<label class="field ${wide ? 'wide' : ''}"><span>${esc(label)}</span><input type="${type}" name="${name}" value="${esc(value)}" placeholder="${esc(placeholder)}" ${attrs}></label>`;
}
export function textarea(name, label, value = '') {
  return `<label class="field wide"><span>${esc(label)}</span><textarea name="${name}" rows="2">${esc(value)}</textarea></label>`;
}
export function lookup(name, label, records, value = '', attrs = '') {
  return `${input(name, label, { value, attrs: `list="list-${name}" ${attrs}` })}<datalist id="list-${name}">${records.map(record => `<option value="${esc(record.name)}"></option>`).join('')}</datalist>`;
}
export const formGrid = fields => `<div class="form-grid">${fields.join('')}</div>`;
export const empty = (message = 'No records match these filters.') =>
  `<div class="empty">${icon('inbox', 26)}<p>${esc(message)}</p></div>`;
export function table(headers, rows, emptyText, footer = '') {
  if (!rows.length) return empty(emptyText);
  return `<div class="table-scroll" tabindex="0" aria-label="Scrollable records"><table><thead><tr>${headers.map(header => `<th scope="col">${esc(header)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(row => `<tr>${row.map(cell => `<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table></div>${footer}`;
}
export const textCell = value => esc(value || '—');
export const dateCell = value => esc(displayDate(value));
export const amountCell = value => `<span class="amount">${money(value)}</span>`;
export const section = (title, description, body, actions = '') => `<section class="panel"><div class="panel-head"><div><h2>${esc(title)}</h2>${description ? `<p>${esc(description)}</p>` : ''}</div>${actions ? `<div class="actions">${actions}</div>` : ''}</div>${body}</section>`;
export const notice = (text, glyph = 'info') => `<div class="notice">${icon(glyph, 17)}<span>${esc(text)}</span></div>`;
export function stat(title, value, detail, glyph, tone = 'green', target = '') {
  const clickable = typeof target === 'function';
  const tag = clickable ? 'button' : target ? 'a' : 'div';
  const attrs = clickable ? ` type="button" data-action="${act(target)}" aria-controls="sales-register"` :
    target ? ` href="${esc(target)}"` : '';
  return `<${tag} class="stat"${attrs}>
    <span class="stat-header"><span>${esc(title)}</span><span class="stat-icon ${tone}">${icon(glyph, 18)}</span></span>
    <strong>${esc(value)}</strong><small>${esc(detail)}${clickable ? icon('chevron', 13) : ''}</small></${tag}>`;
}
export const statGrid = (items, layout = '') => `<div class="stats ${esc(layout)}">${items.join('')}</div>`;
export const heading = (title, description, actions = '') => `<header class="heading"><div><h1>${esc(title)}</h1><p>${esc(description)}</p></div><div class="actions">${actions}</div></header>`;
export const modal = (title, body, onSubmit, submitLabel = 'Save', afterMarkup) => {
  const dialog = document.querySelector('#dialog');
  const wasOpen = dialog.open;
  dialog.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${esc(title)}</h2><button type="button" class="icon-button" aria-label="Close" data-close>${icon('x')}</button></div>
      <form><div class="dialog-body">${body}<p class="form-error" role="alert" hidden></p></div>
      ${onSubmit ? `<div class="dialog-foot"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary" type="submit">${esc(submitLabel)}</button></div>` : ''}</form>`;
  dialog.querySelectorAll('[data-close]').forEach(element => { element.onclick = () => dialog.close(); });
  const form = dialog.querySelector('form');
  form.onsubmit = async event => {
    event.preventDefault();
    if (!onSubmit || form.dataset.busy) return;
    const error = form.querySelector('.form-error');
    const submit = form.querySelector('[type=submit]');
    form.dataset.busy = 'true';
    submit.disabled = true;
    error.hidden = true;
    try {
      const close = await onSubmit(Object.fromEntries(new FormData(form)), form);
      if (close !== false && dialog.contains(form)) dialog.close();
    } catch (failure) {
      error.textContent = failure.message;
      error.hidden = false;
      error.scrollIntoView({ block: 'nearest' });
    } finally {
      delete form.dataset.busy;
      submit.disabled = false;
    }
  };
  afterMarkup?.(form);
  if (!wasOpen) dialog.showModal();
  const firstField = onSubmit && form.querySelector('input:not(:disabled), select:not(:disabled), textarea:not(:disabled)');
  (firstField || dialog.querySelector('[data-close]')).focus();
};
export const confirmAction = (title, message, fn, label = 'Confirm') => modal(title, notice(message), fn, label);
export const paymentFields = (date, defaults = {}) => [
  input('amount', 'Amount (K)', { value: defaults.amount, attrs: 'required inputmode="decimal"' }),
  input('date', 'Payment date', { value: defaults.date || date, type: 'date', attrs: 'required' }),
  select('method', 'Method', METHODS, defaults.method || 'Cash'),
  input('reference', 'Reference (optional)', { value: defaults.reference }), textarea('note', 'Payment note', defaults.note)
];
export function nameRequired(value, label) {
  const result = String(value || '').trim();
  requireThat(result, label + ' is required.');
  return result;
}
export function download(filename, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.hidden = true;
  (document.querySelector('dialog[open]') || document.body).append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export function printDocument(html) {
  document.querySelector('#print-area').innerHTML = html;
  window.print();
}
