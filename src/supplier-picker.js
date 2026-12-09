import { newId, requireThat } from './model.js';
import { esc, notify } from './ui.js';

const normalize = text => text.toLowerCase().trim().replace(/[^a-z0-9]+/g, ' ').trim();

function distance(left, right) {
  let previous = Array.from({ length: right.length + 1 }, (_, i) => i);
  for (const [i, char] of Array.from(left).entries()) {
    const next = [i + 1];
    for (const [j, other] of Array.from(right).entries()) {
      next.push(Math.min(next[j] + 1, previous[j + 1] + 1, previous[j] + Number(char !== other)));
    }
    previous = next;
  }
  return previous[right.length];
}

function score(name, query) {
  if (name === query) return 0;
  if (name.startsWith(query)) return 1;
  if (name.includes(query)) return 2;
  if (query.length < 3) return Infinity;
  const difference = Math.min(distance(name, query), ...name.split(' ').map(word => distance(word, query)));
  return difference <= (query.length >= 6 ? 2 : 1) ? 3 + difference : Infinity;
}

export const supplierField = () => `<div class="field supplier-picker">
  <label for="supplier-search">Supplier</label>
  <input id="supplier-search" name="supplierQuery" role="combobox" aria-controls="supplier-matches" aria-expanded="false"
    aria-autocomplete="list" placeholder="Search or add a supplier" autocomplete="off">
  <input type="hidden" name="supplierId">
  <div class="supplier-options" hidden>
    <div id="supplier-matches" role="listbox" aria-label="Matching suppliers"></div>
    <button type="button" class="btn small" data-add-supplier>Add supplier</button>
  </div></div>`;

export function bindSupplierField(form, ctx, selectedId, onChange = () => {}) {
  const query = form.elements.supplierQuery;
  const id = form.elements.supplierId;
  const popup = form.querySelector('.supplier-options');
  const list = form.querySelector('#supplier-matches');
  const add = form.querySelector('[data-add-supplier]');
  let candidates = [];
  let active = 0;

  function close() {
    popup.hidden = true;
    query.setAttribute('aria-expanded', 'false');
    query.removeAttribute('aria-activedescendant');
  }
  function choose(supplier) {
    id.value = supplier?.id || '';
    query.value = supplier?.name || '';
    close();
    onChange();
  }
  function paint() {
    list.innerHTML = candidates.map((supplier, index) => `<button type="button" tabindex="-1" role="option" id="supplier-match-${index}"
      aria-selected="${index === active}" data-match="${index}">${esc(supplier.name)}</button>`).join('');
    if (candidates.length) query.setAttribute('aria-activedescendant', 'supplier-match-' + active);
    else query.removeAttribute('aria-activedescendant');
  }
  function update() {
    const term = normalize(query.value);
    candidates = ctx.state.suppliers.map(row => ({ row, score: term ? score(normalize(row.name), term) : 0 }))
      .filter(candidate => Number.isFinite(candidate.score))
      .sort((a, b) => a.score - b.score || a.row.name.localeCompare(b.row.name))
      .slice(0, 6).map(candidate => candidate.row);
    active = 0;
    paint();
    add.hidden = !query.value.trim() || candidates.some(row => normalize(row.name) === term);
    add.textContent = 'Add “' + query.value.trim() + '” as a new supplier';
    popup.hidden = !candidates.length && add.hidden;
    query.setAttribute('aria-expanded', String(!popup.hidden));
  }
  query.oninput = () => { id.value = ''; onChange(); update(); };
  query.onfocus = update;
  query.onkeydown = event => {
    if (event.key === 'Escape' && !popup.hidden) {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === 'Enter' && !popup.hidden && candidates.length) {
      event.preventDefault();
      choose(candidates[active]);
    } else if (event.key === 'Enter' && query.value.trim() && !id.value) {
      event.preventDefault();
      notify('Select a supplier or choose Add supplier.', true);
    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && candidates.length) {
      event.preventDefault();
      if (popup.hidden) update();
      else {
        active = (active + (event.key === 'ArrowDown' ? 1 : candidates.length - 1)) % candidates.length;
        paint();
      }
    }
  };
  list.onclick = event => {
    const option = event.target.closest('[data-match]');
    if (option) choose(candidates[Number(option.dataset.match)]);
  };
  query.closest('.supplier-picker').onfocusout = event => {
    if (!event.currentTarget.contains(event.relatedTarget)) close();
  };
  add.onclick = async () => {
    const name = query.value.trim();
    if (!name) return;
    add.disabled = true;
    try {
      let supplier;
      await ctx.commit(draft => {
        supplier = draft.suppliers.find(row => normalize(row.name) === normalize(name));
        if (supplier) return;
        supplier = { id: newId('SUP'), name };
        draft.suppliers.push(supplier);
      }, { title: 'Supplier directory updated', detail: name, page: 'suppliers' });
      choose(supplier);
    } catch (error) {
      notify(error.message, true);
    } finally {
      add.disabled = false;
    }
  };
  choose(ctx.state.suppliers.find(row => row.id === selectedId));
}

export function selectedSupplier(data, required = false) {
  if (required || data.supplierQuery?.trim()) {
    requireThat(data.supplierId, 'Select an existing supplier or use Add supplier.');
  }
  return data.supplierId || '';
}
