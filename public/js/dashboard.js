const content = el('div');

async function load(days) {
  const d = await api('GET', '/reports/dashboard?days=' + days);
  const stat = (label, value) => el('div', { class: 'card' }, el('span', { class: 'muted' }, label), el('b', {}, value));
  const max = Math.max(1, ...d.daily.map((x) => x.sales));
  const bars = d.daily.map((x) => {
    const bar = el('i');
    bar.style.height = `${Math.round((x.sales / max) * 140)}px`;
    return el('div', { title: `${x.day}: ${rupees(x.sales)}` }, bar, el('span', {}, x.day.slice(8)));
  });
  content.replaceChildren(
    el('div', { class: 'stats' },
      stat('Sales', rupees(d.sales)), stat('Bills', d.bills), stat('Profit', rupees(d.profit)),
      stat('Credit owed (all time)', rupees(d.credit_owed)), stat('Low-stock items', d.low_stock_count)),
    card('Daily sales', el('div', { class: 'chart', role: 'img', 'aria-label': d.daily.map((x) => `${x.day} ${rupees(x.sales)}`).join(', ') }, bars)),
    el('div', { class: 'two' },
      card('Payment split', table(['Method', ['Amount', 'num']],
        [['Cash', rupees(d.cash)], ['UPI', rupees(d.upi)], ['Credit', rupees(d.credit)]])),
      card('Top products', table(['Product', ['Qty', 'num'], ['Sales', 'num']],
        d.top.map((t) => [t.name, `${t.qty} ${t.unit}`, rupees(t.sales)]), 'No sales in this period.'))),
    card('Low stock', table(['Product', 'Location', ['Stock', 'num'], ['Alert at', 'num']],
      d.low_stock.map((p) => [p.name, p.location || '-', `${p.stock} ${p.unit}`, p.low_stock]), 'Stock levels are fine.')));
}

run(async () => {
  await loadMe();
  const periods = [['1', 'Today'], ['7', '7 days'], ['30', '30 days']];
  const buttons = periods.map(([days, label]) => button(label, run(async () => choose(days)), 'alt'));
  async function choose(days) {
    buttons.forEach((b, i) => b.classList.toggle('alt', periods[i][0] !== days));
    await load(days);
  }
  const link = (href, text) => el('a', { class: 'btn alt', href }, text);
  $('#main').append(el('h1', {}, 'Dashboard'), el('div', { class: 'actions' }, buttons), el('p'), content,
    card('Exports and backup', el('div', { class: 'actions' },
      link('/api/reports/export/bills.csv', 'Bills CSV'),
      link('/api/reports/export/items.csv', 'Sold items CSV'),
      link('/api/reports/export/customers.csv', 'Customers CSV'),
      link('/api/products/export.csv', 'Products CSV'),
      link('/api/reports/backup.json', 'Full JSON backup'))));
  await choose('1');
})();
