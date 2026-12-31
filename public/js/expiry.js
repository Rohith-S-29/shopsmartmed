const stockList = el('div');
const historyList = el('div');

async function load() {
  const [{ products }, { history }] = await Promise.all([
    api('GET', '/products?filter=expiry'), api('GET', '/products/rescue/history')]);
  const rows = products.filter((p) => p.stock > 0).map((p) => {
    const pct = input('discount', { type: 'number', min: 0, max: 90, step: '1', value: p.discount_pct, class: 'qty', 'aria-label': 'Discount percent' });
    return [
      el('span', {}, p.name, p.expired && tag('Expired - do not sell or donate', 'bad')),
      p.expiry, `${p.stock} ${p.unit}`, p.location || '-', rupees(p.final_price),
      p.expired ? '-' : el('span', {}, pct, ' ', button('Set discount', run(async () => {
        await api('POST', `/products/${p.id}/discount`, { discount_pct: pct.value });
        toast('Discount saved. Billing will use the new price.');
        await load();
      }), 'alt')),
      p.expired ? '-' : button('Donate', () => donate(p), 'alt'),
    ];
  });
  stockList.replaceChildren(table(['Product', 'Expiry', 'Stock', 'Location', ['Sale price', 'num'], 'Discount %', ''], rows, 'Nothing is close to expiry.'));
  historyList.replaceChildren(table(['When', 'Action', 'Product', 'Details', 'Expiry'],
    history.map((h) => [dateTime(h.created_at), h.kind === 'donation' ? 'Donation' : 'Discount', h.product_name,
      h.kind === 'donation' ? `${h.qty} to ${h.recipient}` : `${h.discount_pct}% off`, h.expiry || '-']),
    'No history yet.'));
}

function donate(p) {
  const form = el('form', {
    onsubmit: run(async () => {
      await api('POST', `/products/${p.id}/donate`, formData(form));
      box.close();
      toast('Donation recorded and stock reduced');
      await load();
    }),
  },
    field(`Quantity (${p.stock} ${p.unit} in stock)`, input('qty', { type: 'number', min: 0.001, max: p.stock, step: 'any', required: true })),
    field('Donated to', input('recipient', { required: true, maxlength: 120 })),
    el('div', { class: 'actions' }, button('Record donation', null, '', 'submit')));
  const box = modal(`Donate ${p.name}`, form);
}

run(async () => {
  const me = await loadMe();
  $('#main').append(el('h1', {}, 'Near-expiry rescue'),
    el('p', { class: 'muted' }, `Items expiring within ${me.shop.settings.near_expiry_days} days. Follow the rules that apply to your shop before donating medicines or food.`),
    card('Items to rescue', stockList), card('Discount and donation history', historyList));
  await load();
})();
