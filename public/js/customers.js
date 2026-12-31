let me;
const list = el('div');

async function load() {
  const { customers } = await api('GET', '/customers');
  list.replaceChildren(table(['Name', 'Phone', ['Owes', 'num'], ['Limit', 'num'], ''],
    customers.map((c) => [
      el('span', {}, c.name, c.due > c.credit_limit && tag('Over limit', 'bad')),
      c.phone, rupees(c.due), rupees(c.credit_limit),
      el('span', {},
        button('Ledger', run(() => ledger(c.id)), 'alt'), ' ',
        c.due > 0 && el('a', {
          class: 'btn alt', target: '_blank', rel: 'noopener',
          href: waLink(c.phone, `Hello ${c.name}, a friendly reminder from ${me.shop.name}: ${rupees(c.due)} is pending on your account.`
            + (me.shop.upi_id ? ` You can pay by UPI to ${me.shop.upi_id}.` : '') + ' Thank you.'),
        }, 'WhatsApp reminder')),
    ]), 'No customers yet. They are added when you bill with a phone number.'));
}

async function ledger(id) {
  const { customer: c, entries } = await api('GET', `/customers/${id}/ledger`);
  let balance = 0;
  const rows = entries.map((e) => {
    balance += (e.type === 'bill' ? 1 : -1) * Math.round(e.amount * 100);
    return [dateTime(e.created_at),
      e.type === 'bill' ? el('a', { class: 'btn alt', href: `/i/${e.token}` }, `Bill #${e.bill_no}`) : `Payment (${e.note})`,
      e.type === 'bill' ? rupees(e.amount) : '', e.type === 'payment' ? rupees(e.amount) : '', rupees(balance / 100)];
  });

  const pay = el('form', {
    onsubmit: run(async () => {
      await api('POST', `/customers/${id}/payments`, formData(pay));
      box.close();
      toast('Payment recorded');
      await load();
      await ledger(id);
    }),
  },
    el('div', { class: 'grid' },
      field('Amount ₹', input('amount', { type: 'number', min: 0.01, max: c.due, step: '0.01', required: true })),
      field('Method', select('method', [['cash', 'Cash'], ['upi', 'UPI']])),
      field('Note', input('note', { maxlength: 200 }))),
    el('div', { class: 'actions' }, button('Record payment', null, '', 'submit')));

  const editForm = el('form', {
    onsubmit: run(async () => {
      await api('PUT', `/customers/${id}`, formData(editForm));
      box.close();
      toast('Saved');
      await load();
    }),
  },
    el('div', { class: 'grid' },
      field('Name', input('name', { value: c.name, required: true })),
      field('Credit limit ₹', input('credit_limit', { type: 'number', min: 0, step: '1', value: c.credit_limit }))),
    el('div', { class: 'actions' }, button('Save details', null, 'alt', 'submit')));

  const box = modal(`${c.name} - owes ${rupees(c.due)}`,
    table(['When', 'Entry', ['Credit', 'num'], ['Paid', 'num'], ['Balance', 'num']], rows, 'No credit entries.'),
    c.due > 0 && pay, me.owner && el('hr'), me.owner && editForm);
}

run(async () => {
  me = await loadMe();
  const add = el('form', {
    onsubmit: run(async () => {
      await api('POST', '/customers', formData(add));
      add.reset();
      toast('Customer added');
      await load();
    }),
  },
    el('div', { class: 'grid' },
      field('Name', input('name', { required: true, maxlength: 80 })),
      field('Phone', input('phone', { type: 'tel', required: true, maxlength: 15 })),
      me.owner && field('Credit limit ₹', input('credit_limit', { type: 'number', min: 0, value: me.shop.settings.default_credit_limit }))),
    el('div', { class: 'actions' }, button('Add customer', null, '', 'submit')));
  $('#main').append(el('h1', {}, 'Customers'), card('Credit ledger', list), card('Add customer', add));
  await load();
})();
