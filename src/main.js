import './styles.css';
import { displayDate } from './model.js';
import { store } from './store.js';
import { action, act, esc, icon, modal, notify, registerActions, resetActions, section } from './ui.js';
import { salesPage } from './sales.js';
import { laybyPage } from './layby.js';
import { returnsPage, suppliersPage } from './returns.js';
import { inventoryPage, compliancePage } from './operations.js';
import { overviewPage, performancePage, reportsPage, presetDates } from './reports.js';
import { dateDialog, settingsPage } from './settings.js';

const roles = {
  owner: { label: 'Owner Portal', icon: 'chart', landing: 'overview', menu: [
    ['overview', 'Overview', 'grid'], ['performance', 'Sales Performance', 'chart'], ['inventory', 'Inventory', 'box'],
    ['returns', 'Returns & Suppliers', 'return'], ['layby', 'Lay-by & Outstanding', 'wallet'], ['compliance', 'Compliance', 'shield'], ['reports', 'Reports', 'sales']
  ] },
  admin: { label: 'Administration', icon: 'settings', landing: 'overview', menu: [
    ['overview', 'Overview', 'grid'], ['sales', 'Daily Sales', 'sales'], ['layby', 'Lay-by', 'wallet'], ['returns', 'Stock Returns', 'return'],
    ['suppliers', 'Suppliers', 'truck'], ['inventory', 'Inventory', 'box'], ['compliance', 'Compliance', 'shield'],
    ['reports', 'Reports', 'chart'], ['settings', 'Settings', 'settings']
  ], extra: ['performance', 'outstanding', 'release'] },
  desk: { label: 'Daily Sales Desk', icon: 'shop', landing: 'sales', menu: [
    ['sales', 'Daily Sales', 'sales'], ['outstanding', 'Outstanding Payments', 'wallet'], ['release', 'Not collected', 'box']
  ] }
};
const pages = { sales: salesPage, outstanding: salesPage, release: salesPage, layby: laybyPage, returns: returnsPage,
  suppliers: suppliersPage, inventory: inventoryPage, compliance: compliancePage, reports: reportsPage,
  overview: overviewPage, performance: performancePage, settings: settingsPage };
const extraNames = { performance: 'Sales Performance', outstanding: 'Outstanding Payments', release: 'Not collected' };
const tourSteps = [
  ['sales', 'Daily Sales', 'Use New sale to record the item, shop, attendant, price and first payment. Open a row to add another payment or record item collection once fully paid.'],
  ['layby', 'Lay-by', 'Open an account to see instalments, remaining principal and any overdue penalty.'],
  ['returns', 'Stock Returns', 'Create a stock return, then track the customer outcome independently of supplier handling.'],
  ['suppliers', 'Suppliers', 'Select eligible cases to build a handover. Reopen any dispatch to reprint it or record a partial receipt.'],
  ['reports', 'Reports', 'Choose a period and shop. Review sales alongside receipts, then export the Excel workbook.'],
  ['settings', 'Settings', 'Manage directories, import reviewed Excel rows and save a JSON backup.']
];
const root = document.querySelector('#app');
const dialog = document.querySelector('#dialog');
const cache = new Map();
let state;
let role;
let page;
let mobileOpen = false;
let searchTimer;

function readRoute(hash) {
  const [, r, p] = hash.replace(/^#/, '').split('/');
  if (!Object.hasOwn(roles, r || '')) return null;
  const config = roles[r];
  const valid = config.menu.some(([route]) => route === p) || config.extra?.includes(p);
  return [r, valid ? p : config.landing];
}
function currentRoute() {
  const route = readRoute(location.hash) || readRoute(store.lastRoute() || '') || ['desk', 'sales'];
  const previousRoute = role + '/' + page;
  [role, page] = route;
  if (state && page === 'sales' && previousRoute !== route.join('/')) {
    Object.assign(filtersFor(), { from: state.settings.date, to: state.settings.date, index: 0 });
  }
  const canonical = '#/' + route.join('/');
  if (location.hash !== canonical) history.replaceState(null, '', canonical);
  try { store.rememberRoute(canonical); } catch { /* Hash still preserves the current route. */ }
}
function filtersFor(route = role + '/' + page) {
  if (!cache.has(route)) {
    const target = route.split('/').at(-1);
    const defaults = { mode: target === 'outstanding' ? 'day' : 'all', index: 0, search: '', status: '', shop: '', attendant: '', from: '', to: '' };
    if (target === 'sales') Object.assign(defaults, { from: state.settings.date, to: state.settings.date });
    if (['reports', 'overview', 'performance'].includes(target)) Object.assign(defaults, { preset: 'month', ...presetDates('month', state.settings.date) });
    cache.set(route, defaults);
  }
  return cache.get(route);
}
const ctx = {
  get state() { return state; },
  get role() { return role; },
  get page() { return page; },
  get filters() { return filtersFor(); },
  setFilters(values) {
    Object.assign(filtersFor(), values);
    render();
  },
  go(target, values) {
    if (values) Object.assign(filtersFor(role + '/' + target), values);
    const next = '#/' + role + '/' + target;
    if (next === location.hash) render();
    else location.hash = next;
  },
  async commit(change, activity) {
    state = await store.update(change, activity);
    render();
    notify(activity?.title || 'Changes saved');
  },
  async changeDate(date) {
    const previous = state.settings.date;
    state = await store.update(draft => { draft.settings.date = date; });
    for (const filters of cache.values()) {
      if (filters.preset && filters.preset !== 'custom') Object.assign(filters, presetDates(filters.preset, date));
      else if (!filters.preset && filters.from === previous && filters.to === previous) Object.assign(filters, { from: date, to: date });
    }
    render();
    notify('Business date updated');
  },
  async restore(backup) {
    state = await store.restore(backup);
    cache.clear();
    render();
    notify('Backup restored');
  },
  async reset() {
    state = await store.reset();
    cache.clear();
    render();
    notify('Demo reset');
  },
  async openImport(type) { (await import('./excel.js')).importDialog(ctx, type); },
  async exportTransactions(filters, base) { await (await import('./excel.js')).exportTransactions(state, filters, base); },
  async exportSales(filters, base) { await (await import('./excel.js')).exportSales(state, filters, base); },
  async exportReport(data) { await (await import('./excel.js')).exportReport(state, data, role === 'owner'); },
  showDetail: modal,
  async tour(index) {
    await ctx.commit(draft => { draft.settings.tour = index; });
    if (index != null) ctx.go(tourSteps[index][0]);
    else if (page !== 'settings') ctx.go('settings');
  }
};

function render() {
  clearTimeout(searchTimer);
  resetActions();
  const key = role + '/' + page;
  const display = roles[role];
  const activePage = display.menu.find(([target]) => target === page);
  const current = activePage?.[1] || extraNames[page];
  const tourIndex = role === 'admin' ? state.settings.tour : null;
  const step = tourIndex == null ? null : tourSteps[tourIndex];
  const focused = document.activeElement?.matches('[data-filter]') ? document.activeElement : null;
  const field = focused && focused.tagName === 'INPUT' && focused.type === 'text' ?
    { name: focused.name, start: focused.selectionStart, end: focused.selectionEnd } : null;
  root.innerHTML = `<a class="skip" href="#main-content">Skip to content</a><div class="shell">
    <aside class="sidebar ${mobileOpen ? 'mobile-open' : ''}" aria-label="Workspace navigation">
      <a class="brand" href="#/${role}/${display.landing}"><span class="brand-icon">${icon('grid', 20)}</span><span><strong>Green Cider</strong><small>INVESTMENTS</small></span></a>
      <div class="sidebar-main"><p class="sidebar-label">WORKSPACE</p><nav aria-label="Pages">
       ${display.menu.map(([target, label, glyph]) => {
         const selected = target === page || target === 'sales' && display.extra?.includes(page);
         return `<a class="nav-link ${selected ? 'active' : ''} ${step?.[0] === target ? 'tour-focus' : ''}" ${selected ? 'aria-current="page"' : ''}
           href="#/${role}/${target}">${icon(glyph)}<span>${esc(label)}</span>${target === 'inventory' ? '<small>Proposed</small>' : ''}</a>`;
       }).join('')}</nav></div>
      <div class="switcher"><p class="sidebar-label">DEMO ROLE</p><nav aria-label="Demo role">
        ${Object.entries(roles).map(([id, config]) => `<a href="#/${id}/${id === role ? page : config.landing}"
          class="role-link ${id === role ? 'active' : ''}" ${id === role ? 'aria-current="true"' : ''}>${icon(config.icon, 16)}<span>${esc(config.label)}</span>${id === role ? '<i></i>' : ''}</a>`).join('')}
      </nav></div>
    </aside>
    ${mobileOpen ? `<button class="scrim" aria-label="Close navigation" data-action="${act(() => { mobileOpen = false; render(); })}"></button>` : ''}
    <div class="workspace">
      <div class="topbar"><div class="crumb"><button class="icon-button menu-toggle" type="button" aria-label="Open navigation"
        aria-expanded="${mobileOpen}" data-action="${act(() => { mobileOpen = !mobileOpen; render(); })}">${icon('menu', 21)}</button>
        <span class="crumb-role">${esc(display.label)}</span>${icon('chevron', 14)}<b>${esc(current)}</b></div>
        <div class="top-actions"><button type="button" class="date-button" title="Change demo business date"
          aria-label="Business date ${esc(displayDate(state.settings.date))}" data-action="${act(() => dateDialog(ctx))}">${icon('calendar', 16)}<span>${esc(displayDate(state.settings.date))}</span></button>
          <span class="demo-tag"><i></i>Demo</span></div>
      </div>
      <main id="main-content" tabindex="-1" data-route="${esc(key)}">
        ${step ? `<aside class="tour-card"><span class="stat-icon green">${icon('help')}</span><div><strong>Step ${tourIndex + 1} of ${tourSteps.length} · ${esc(step[1])}</strong><p>${esc(step[2])}</p></div>
        <div class="actions">${tourIndex > 0 ? action('Back', () => ctx.tour(tourIndex - 1), 'small') : ''}
        ${action('Skip', () => ctx.tour(null), 'small')}${action(tourIndex === tourSteps.length - 1 ? 'Finish' : 'Next step',
          () => ctx.tour(tourIndex === tourSteps.length - 1 ? null : tourIndex + 1), 'small primary')}</div></aside>` : ''}
        ${pages[page](ctx)}
      </main>
    </div></div>`;
  if (field) {
    const target = [...root.querySelectorAll('[data-filter]')].find(element => element.name === field.name);
    if (target) {
      target.focus({ preventScroll: true });
      target.setSelectionRange(field.start, field.end);
    }
  }
}
function showStorageError(error) {
  resetActions();
  root.innerHTML = `<main class="storage-error"><h1>Demo data could not be opened</h1>
    <p>${esc(error.message)}</p>${section('Recover browser data', 'A valid JSON backup can replace the stored data.',
    `<div class="section-body"><label class="field"><span>Choose a JSON backup</span><input id="recovery" type="file" accept=".json,application/json"></label>
      ${action('Restore backup', async () => {
        const file = document.querySelector('#recovery').files[0];
        if (!file) throw new Error('Choose a backup file first.');
        const backup = store.parseBackup(await file.text());
        modal('Replace stored demo data', '<p>Restore this backup and replace stored demo records.</p>', async () => {
          await ctx.restore(backup);
        }, 'Restore backup');
      })} ${action('Reset demo', () => modal('Reset demo', '<p>Replace stored demo records with the fictional dataset.</p>',
        async () => ctx.reset(), 'Reset demo'), 'danger')}</div>`)}</main>`;
}
registerActions();
root.addEventListener('click', event => {
  if (event.target.closest('a.skip')) {
    event.preventDefault();
    document.querySelector('#main-content')?.focus();
  }
  if (mobileOpen && event.target.closest('aside.sidebar a')?.getAttribute('href') === location.hash) {
    mobileOpen = false;
    render();
  }
});
root.addEventListener('input', event => {
  const field = event.target;
  if (!field.matches('input[data-filter]') || field.type !== 'text') return;
  const filters = filtersFor();
  filters[field.name] = field.value;
  filters.index = 0;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { if (filters === filtersFor()) render(); }, 120);
});
root.addEventListener('change', event => {
  const field = event.target;
  if (field.matches('[data-preset]')) {
    const preset = field.value;
    ctx.setFilters({ preset, ...(preset === 'custom' ? {} : presetDates(preset, state.settings.date)) });
  } else if (field.matches('[data-filter]') && !(field.tagName === 'INPUT' && field.type === 'text')) {
    const key = (field.name === 'from' || field.name === 'to') && ctx.filters.preset ? { preset: 'custom' } : {};
    ctx.setFilters({ ...key, [field.name]: field.value, index: 0 });
  }
});
window.addEventListener('hashchange', () => {
  clearTimeout(searchTimer);
  if (dialog.open) dialog.close();
  mobileOpen = false;
  currentRoute();
  if (state) render();
  window.scrollTo(0, 0);
});
store.subscribe(async () => {
  try {
    if (dialog.open) dialog.close();
    currentRoute();
    state = await store.load();
    render();
  } catch (error) { showStorageError(error); }
});
try {
  try { currentRoute(); } catch { [role, page] = readRoute(location.hash) || ['desk', 'sales']; }
  state = await store.load();
  render();
} catch (error) { showStorageError(error); }
