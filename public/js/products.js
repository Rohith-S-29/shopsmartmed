let me, settings;
const list = el('div');
const search = input('q', { type: 'search', maxlength: 80, placeholder: 'Name, barcode, category or location' });
const filter = select('filter', [['', 'All products'], ['low', 'Low stock'], ['expiry', 'Expired / near expiry']]);

async function load() {
  const q = new URLSearchParams({ q: search.value.trim(), filter: filter.value });
  const { products } = await api('GET', '/products?' + q);
  const head = ['Name', settings.location_on && 'Location', ['Stock', 'num'], 'Batch', 'Expiry',
    me.owner && ['Cost', 'num'], ['Price', 'num'], ['GST %', 'num'], 'Barcode', me.owner && ''].filter((h) => h !== false);
  const rows = products.map((p) => [
    el('span', {}, p.name,
      p.low && tag('Low', 'warn'), p.expired && tag('Expired', 'bad'),
      settings.prescription_on && p.prescription && tag('Rx', 'warn'),
      p.discount_pct > 0 && tag(`${p.discount_pct}% off`),
      settings.generic_on && p.generic_name && el('div', { class: 'muted' }, p.generic_name)),
    settings.location_on && (p.location || '-'),
    `${p.stock} ${p.unit}`, p.batch || '-', p.expiry || '-',
    me.owner && rupees(p.cost_price), rupees(p.price), p.gst_rate, p.barcode || '-',
    me.owner && el('span', {},
      button('Edit', () => edit(p), 'alt'), ' ',
      button('Delete', run(async () => {
        if (!confirm(`Delete ${p.name}?`)) return;
        await api('DELETE', `/products/${p.id}`);
        toast('Deleted');
        await load();
      }), 'danger')),
  ].filter((c) => c !== false));
  list.replaceChildren(table(head, rows, 'No products found.'),
    products.length === 1000 ? el('p', { class: 'muted' }, 'Showing the first 1000. Search to find others.') : '');
}

// Location input. Supermarkets get separate aisle and section boxes.
function locationFields(value) {
  if (me.shop.store_type !== 'mall') {
    return [field('Location (rack / shelf / box)', input('location', { value, maxlength: 60, placeholder: 'Rack B-3' }))];
  }
  const m = /^Aisle (.*?)(?: \/ Section (.*))?$/.exec(value) || [null, value, ''];
  return [field('Aisle', input('aisle', { value: m[1] || '', maxlength: 20 })),
    field('Section', input('section', { value: m[2] || '', maxlength: 20 }))];
}

function edit(p) {
  const v = p || { unit: me.units[0], location: '', gst_rate: '', stock: '', low_stock: '' };
  const num = (name, step = '0.01', extra = {}) => input(name, { type: 'number', min: 0, step, value: v[name] ?? '', inputmode: 'decimal', ...extra });
  const text = (name, extra = {}) => input(name, { value: v[name] || '', ...extra });
  const units = me.units.includes(v.unit) ? me.units : [...me.units, v.unit];
  const form = el('form', {
    onsubmit: run(async () => {
      const data = formData(form);
      if ('aisle' in data) {
        data.location = data.aisle && data.section ? `Aisle ${data.aisle.trim()} / Section ${data.section.trim()}`
          : data.aisle ? `Aisle ${data.aisle.trim()}` : data.section;
      }
      // Keep values of fields that are hidden for this store type.
      await api(p ? 'PUT' : 'POST', p ? `/products/${p.id}` : '/products', { ...(p || {}), ...data });
      box.close();
      toast('Saved');
      await load();
    }),
  },
    el('div', { class: 'grid' },
      field('Name *', text('name', { required: true, maxlength: 120 })),
      settings.generic_on && field('Salt / generic name', text('generic_name', { maxlength: 160 })),
      field('Barcode', text('barcode', { maxlength: 40 })),
      field('Unit', select('unit', units, v.unit)),
      field('Cost price ₹', num('cost_price')),
      field('Selling price ₹ *', num('price', '0.01', { required: true })),
      field('GST %', num('gst_rate', '0.01', { max: 100 })),
      field('Stock', num('stock', '0.001')),
      field('Low-stock level', num('low_stock', '0.001')),
      field(`Batch${settings.batch_required ? ' *' : ''}`, text('batch', { required: settings.batch_required, maxlength: 40 })),
      field(`Expiry${settings.expiry_required ? ' *' : ''}`, text('expiry', { type: 'date', required: settings.expiry_required })),
      field('Category', text('category', { maxlength: 60 })),
      settings.location_on && locationFields(v.location || '')),
    settings.prescription_on && check('prescription', 'Prescription required', v.prescription),
    el('div', { class: 'actions' }, button('Save product', null, '', 'submit')));
  const box = modal(p ? 'Edit product' : 'Add product', form);
}

function importCard() {
  const file = input('file', { type: 'file', accept: '.csv,text/csv' });
  return card('CSV import and export',
    el('p', { class: 'muted' }, 'Download the template, fill it in, then import. Rows with the same barcode and batch are updated. If any row is wrong, nothing is imported.'),
    field('CSV file', file),
    el('div', { class: 'actions' },
      button('Import CSV', run(async () => {
        if (!file.files[0]) throw new Error('Choose a CSV file first');
        if (file.files[0].size > 1.5e6) throw new Error('File is too large. Split it into smaller files.');
        const r = await api('POST', '/products/import', { csv: await file.files[0].text() });
        toast(`${r.added} added, ${r.updated} updated`);
        file.value = '';
        await load();
      })),
      el('a', { class: 'btn alt', href: '/api/products/template.csv' }, 'Download template'),
      el('a', { class: 'btn alt', href: '/api/products/export.csv' }, 'Export CSV')));
}

run(async () => {
  me = await loadMe();
  settings = me.shop.settings;
  let timer;
  search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run(load), 250); });
  filter.value = new URLSearchParams(location.search).get('filter') || '';
  filter.addEventListener('change', run(load));
  const alerts = el('p');
  $('#main').append(
    el('h1', {}, 'Products'), alerts,
    card(null,
      el('form', { onsubmit: run(load) },
        el('div', { class: 'grid' }, field('Search', search), field('Show', filter)),
        el('div', { class: 'actions' }, button('Search', null, 'alt', 'submit'),
          me.owner && button('Add product', () => edit()))),
      list),
    me.owner && importCard() || '');
  const a = await api('GET', '/products/alerts');
  alerts.replaceChildren(
    a.low ? tag(`${a.low} low on stock`, 'warn') : '',
    a.near_expiry ? tag(`${a.near_expiry} near expiry`, 'warn') : '',
    a.expired ? tag(`${a.expired} expired`, 'bad') : '');
  await load();
})();
