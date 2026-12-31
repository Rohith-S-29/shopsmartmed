const cashierList = el('div');

// A form that sends its values to the server, then reloads the page if asked.
function saveForm(method, url, reload, label, ...children) {
  const form = el('form', {
    onsubmit: run(async () => {
      await api(method, url, formData(form));
      toast('Saved');
      if (reload) setTimeout(() => location.reload(), 600);
      else form.reset();
    }),
  }, children, el('div', { class: 'actions' }, button(label, null, '', 'submit')));
  return form;
}

async function loadCashiers() {
  const { cashiers } = await api('GET', '/settings/cashiers');
  const update = (id, body, message) => run(async () => {
    await api('PUT', `/settings/cashiers/${id}`, body);
    toast(message);
    await loadCashiers();
  });
  cashierList.replaceChildren(table(['Name', 'Username', 'Status', ''], cashiers.map((c) => [
    c.name, c.username, c.active ? 'Active' : 'Disabled',
    el('span', {},
      button(c.active ? 'Disable' : 'Enable', update(c.id, { active: !c.active }, 'Updated'), c.active ? 'danger' : 'alt'), ' ',
      button('Reset password', () => {
        const form = el('form', {
          onsubmit: run(async () => {
            await api('PUT', `/settings/cashiers/${c.id}`, formData(form));
            box.close();
            toast('Password changed');
          }),
        }, field('New password', input('password', { type: 'password', required: true, minlength: 8, autocomplete: 'new-password' })),
        el('div', { class: 'actions' }, button('Save', null, '', 'submit')));
        const box = modal(`Reset password for ${c.name}`, form);
      }, 'alt')),
  ]), 'No cashiers yet.'));
}

run(async () => {
  const me = await loadMe();
  const shop = me.shop;
  const s = shop.settings;
  const text = (name, label, extra = {}) => field(label, input(name, { value: shop[name], ...extra }));
  const number = (name, label, min, max) => field(label, input(name, { type: 'number', min, max, step: 1, value: s[name] }));

  const toggles = [
    ['batch_required', 'Batch number required'], ['expiry_required', 'Expiry date required'],
    ['location_on', 'Item location (rack / aisle)'], ['gst_on', 'GST on bills'],
    ['prices_include_gst', 'Selling prices already include GST'], ['prescription_on', 'Prescription-required flag'],
    ['generic_on', 'Salt / generic name'], ['credit_on', 'Credit (udhaar)'], ['barcode_first', 'Barcode-first billing'],
  ];

  const cashierForm = el('form', {
    onsubmit: run(async () => {
      await api('POST', '/settings/cashiers', formData(cashierForm));
      cashierForm.reset();
      toast('Cashier added');
      await loadCashiers();
    }),
  },
    el('div', { class: 'grid' },
      field('Name', input('name', { required: true, autocomplete: 'off' })),
      field('Username', input('username', { required: true, minlength: 3, autocapitalize: 'none', autocomplete: 'off' })),
      field('Password', input('password', { type: 'password', required: true, minlength: 8, autocomplete: 'new-password' }))),
    el('div', { class: 'actions' }, button('Add cashier', null, '', 'submit')));

  $('#main').append(el('h1', {}, 'Settings'),
    card('Shop details', saveForm('PUT', '/settings/shop', true, 'Save details',
      el('div', { class: 'grid' },
        text('name', 'Shop name', { required: true }), text('phone', 'Phone', { type: 'tel' }),
        text('address', 'Address', { maxlength: 300 }), text('gstin', 'GSTIN', { maxlength: 15 }),
        text('upi_id', 'UPI ID', { maxlength: 80, placeholder: 'name@bank' })))),
    card('Store type', el('p', { class: 'muted' }, 'Changing the type resets the feature switches below to that type’s defaults.'),
      saveForm('PUT', '/settings/store-type', true, 'Change store type',
        field('Store type', select('store_type', [['medical', 'Medical store'], ['grocery', 'Grocery / Provision store'], ['mall', 'Mall / Supermarket']], shop.store_type)))),
    card('Features', saveForm('PUT', '/settings/features', true, 'Save features',
      el('div', { class: 'grid' }, toggles.map(([k, label]) => check(k, label, s[k]))),
      el('div', { class: 'grid' }, number('counters', 'Billing counters', 1, 50),
        number('near_expiry_days', 'Near-expiry warning (days)', 1, 365),
        number('default_credit_limit', 'Default credit limit ₹', 0, 1000000)))),
    card('Cashier logins', cashierList, cashierForm),
    card('Change my password', saveForm('POST', '/auth/password', false, 'Change password',
      el('div', { class: 'grid' },
        field('Current password', input('current', { type: 'password', required: true, autocomplete: 'current-password' })),
        field('New password', input('password', { type: 'password', required: true, minlength: 8, autocomplete: 'new-password' }))))));
  await loadCashiers();
})();
