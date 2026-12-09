import { businessToday, cents, dateValue, DEMO_DATE, find, newId, quantity, requireThat } from './model.js';
import { supplierEditor } from './returns.js';
import { action, confirmAction, dateCell, download, esc, formGrid, heading, input, modal, nameRequired, notice,
  optionMarkup, section, select, table, textCell } from './ui.js';
import { store } from './store.js';

const directories = { shops: 'Shops', attendants: 'Attendants', products: 'Products', suppliers: 'Suppliers', categories: 'Compliance categories' };
export function dateDialog(ctx) {
  modal('Demo business date', notice('This date drives operating statuses and default date filters. Timezone: Africa/Lusaka.') + formGrid([
    select('mode', 'Date mode', ['Pitch date', 'Current Lusaka date', 'Choose a date'], ctx.state.settings.date === DEMO_DATE ? 'Pitch date' : 'Choose a date'),
    input('date', 'Business date', { type: 'date', value: ctx.state.settings.date, attrs: 'required' })
  ]), async values => {
    const date = values.mode === 'Pitch date' ? DEMO_DATE : values.mode === 'Current Lusaka date' ? businessToday() : dateValue(values.date);
    await ctx.changeDate(date);
  }, 'Apply date', form => {
    const update = () => { form.elements.date.disabled = form.elements.mode.value !== 'Choose a date'; };
    form.elements.mode.onchange = update;
    update();
  });
}
export function settingsPage(ctx) {
  const { state, filters } = ctx;
  const key = filters.directory || 'shops';
  const isCategory = key === 'categories';
  const entries = isCategory ? state.settings.categories.map(name => ({ name })) : state[key];
  const directoryActions = action(isCategory ? 'Add category' : 'Add entry',
    () => key === 'suppliers' ? supplierEditor(ctx) : editDirectory(ctx, key), 'primary', 'plus');
  const columns = { shops: ['Code', 'Type'], attendants: ['Status'], products: ['SKU', 'Category', 'Stock tracking'], suppliers: [], categories: [] };
  const more = {
    shops: row => [esc(row.code), esc(row.type)], attendants: row => [row.active ? 'Active' : 'Inactive'],
    products: row => [textCell(row.sku), textCell(row.category), row.tracked ? 'Enabled' : 'Disabled'], suppliers: () => [], categories: () => []
  };
  return heading('Settings', 'Manage demo directories, onboarding and browser data.') +
    `<div class="two-col">
      ${section('Business settings', 'Zambian kwacha (ZMW) · Africa/Lusaka', `<div class="section-body"><p>Default compliance reminder: ${state.settings.reminder} days before expiry.</p>
      <div class="actions">${action('Change business date', () => dateDialog(ctx), '', 'calendar')}
      ${action('Reminder threshold', () => reminderEditor(ctx))}</div></div>`)}
      ${section('New-user guide', 'Walk through the actual sales, return and reporting pages.', `<div class="section-body"><p>Attendant accounts and role previews are simulated.</p>
      ${action(state.settings.tour == null ? 'Start walkthrough' : 'Restart walkthrough', () => ctx.tour(0), 'primary', 'help')}</div>`)}
    </div>` +
    section('Directories', 'These records are shared across all three interface previews.',
      `<div class="filters compact">${select('directory', 'Directory', Object.entries(directories).map(([value, label]) => ({ value, label })), key, 'data-filter')}</div>` +
      table(['Name', ...columns[key], ''], entries.map(row => [esc(row.name), ...more[key](row),
        action('Edit', () => key === 'suppliers' ? supplierEditor(ctx, row) : editDirectory(ctx, key, row), 'small')]), 'No entries in this directory.'), directoryActions) +
    section('Excel import history', 'Review completed imports and any rejected rows.',
      table(['Imported on', 'Record type', 'Sheet', 'Imported', 'Skipped', ''], state.importHistory.map(row => [
        dateCell(row.date), esc(row.type), esc(row.sheet), row.count, row.skipped,
        action('Details', () => modal('Import details', table(['Source row', 'Validation message'], (row.issues || []).map(issue =>
          [issue.row, esc(issue.message)]), 'No rows were skipped.')), 'small')
      ]), 'No Excel imports have been committed.'), action('Import Excel', () => ctx.openImport(), '', 'upload')) +
    section('Demo data', 'Back up or replace the records stored for this browser and site address.',
      `<div class="section-body">${notice('Data persists in this browser and origin. Other devices, browsers and Netlify preview URLs have their own data. Use a JSON backup to move the demo.')}
        <div class="actions">${action('Download backup', () => download('Green-Cider-Backup-' + state.settings.date + '.json', store.backup(state), 'application/json'), '', 'download')}
        ${action('Restore backup', () => restoreDialog(ctx), '', 'upload')}
        ${action('Reset demo', () => confirmAction('Reset demo', 'Replace all browser demo records with the original fictional dataset. This removes current changes.', () => ctx.reset(), 'Reset demo'), 'danger')}</div></div>`);
}
function reminderEditor(ctx) {
  modal('Default reminder', formGrid([input('days', 'Days before expiry', { type: 'number', value: ctx.state.settings.reminder, attrs: 'required min="0" step="1"' })]),
    async values => {
      await ctx.commit(draft => { draft.settings.reminder = quantity(values.days, true); });
    }, 'Save threshold');
}
function restoreDialog(ctx) {
  modal('Restore demo backup', notice('Restoring replaces all current browser records after the backup passes validation.') +
    formGrid([input('backup', 'JSON backup', { type: 'file', attrs: 'required accept=".json,application/json"' })]), async (_, form) => {
    const file = form.elements.backup.files[0];
    requireThat(file && file.size <= 8 * 1024 * 1024, 'Choose a JSON backup up to 8 MB.');
    const state = store.parseBackup(await file.text());
    confirmAction('Replace demo data', 'Restore ' + state.sales.length + ' sales and ' + state.returnCases.length + ' return cases from this backup.',
      () => ctx.restore(state), 'Replace data');
    return false;
  }, 'Validate backup');
}
export const addTrackedProduct = ctx => editDirectory(ctx, 'products', null, true);
function editDirectory(ctx, key, row, trackNew = false) {
  const extras = {
    shops: () => [input('code', 'Shop code', { value: row?.code, attrs: 'required' }),
      select('type', 'Shop type', ['Physical', 'Warehouse', 'Online', 'Unclassified'], row?.type || 'Physical')],
    attendants: () => [select('active', 'Status', ['Active', 'Inactive'], row?.active === false ? 'Inactive' : 'Active')],
    products: () => [input('sku', 'SKU', { value: row?.sku }), input('category', 'Product category', { value: row?.category, attrs: 'required' }),
      input('price', 'Suggested price (K)', { value: row ? row.price / 100 : '', attrs: 'required inputmode="decimal"' }),
      select('tracked', 'Inventory tracking', ['Disabled', 'Enabled'], (row ? row.tracked : trackNew) ? 'Enabled' : 'Disabled'),
      input('threshold', 'Low-stock threshold', { type: 'number', value: row?.threshold ?? 3, attrs: 'required min="0" step="1"' })],
    categories: () => []
  };
  modal((row ? 'Edit ' : 'Add ') + (key === 'products' ? 'product' : directories[key].toLowerCase()), formGrid([
    input('name', key === 'attendants' ? 'Display name' : 'Name', { value: row?.name, attrs: 'required' }), ...extras[key]()
  ]), async data => {
    const name = nameRequired(data.name, 'Name');
    await ctx.commit(draft => {
      const same = (left, right) => left.toLowerCase() === right.toLowerCase();
      if (key === 'categories') {
        requireThat(!draft.settings.categories.some(value => value !== row?.name && same(value, name)), 'This category already exists.');
        if (row) {
          draft.settings.categories = draft.settings.categories.map(value => value === row.name ? name : value);
          for (const cert of draft.compliance.filter(cert => cert.category === row.name)) cert.category = name;
        } else draft.settings.categories.push(name);
        return;
      }
      const records = draft[key];
      requireThat(!records.some(item => item.id !== row?.id && same(item.name, name)), 'This name already exists.');
      let record = { name };
      if (key === 'shops') {
        const code = nameRequired(data.code, 'Shop code');
        requireThat(!records.some(item => item.id !== row?.id && same(item.code, code)), 'This shop code already exists.');
        record = { name, code, type: data.type };
      } else if (key === 'attendants') record.active = data.active === 'Active';
      else if (key === 'products') {
        const sku = data.sku.trim();
        requireThat(!sku || !records.some(item => item.id !== row?.id && same(item.sku, sku)), 'This SKU already exists.');
        const tracked = data.tracked === 'Enabled';
        requireThat(!tracked || sku, 'Tracked inventory requires a SKU.');
        requireThat(tracked || !draft.openings.some(item => item.productId === row?.id) &&
          !draft.sales.some(item => item.productId === row?.id && row?.tracked), 'This product has stock records or linked sales.');
        record = { name, sku, category: nameRequired(data.category, 'Category'), price: cents(data.price), tracked, threshold: quantity(data.threshold, true) };
      }
      if (row) Object.assign(find(records, row.id), record);
      else records.push({ id: newId('DIR'), ...record });
    }, { title: row ? 'Directory entry updated' : 'Directory entry added', detail: name, page: 'settings' });
  }, 'Save entry');
}
