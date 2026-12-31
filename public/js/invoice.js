// Public invoice. Shows no cost price and no shelf location.
run(async () => {
  const token = location.pathname.split('/').pop();
  const { bill, items } = await api('GET', '/public/invoice/' + token);
  const medical = bill.store_type === 'medical';
  const link = location.origin + location.pathname;
  const half = Math.round(bill.gst_amount * 100 / 2) / 100;
  const paid = [['Cash', bill.paid_cash], ['UPI', bill.paid_upi], ['Credit', bill.paid_credit]]
    .filter(([, a]) => a > 0).map(([k, a]) => `${k} ${rupees(a)}`).join(', ');

  // Batch and expiry sit under the item name so the table fits a phone screen.
  const head = ['Item', ['Qty', 'num'], ['Price', 'num'], bill.gst_applied && ['GST %', 'num'], ['Amount', 'num']]
    .filter(Boolean);
  const rows = items.map((i) => [
    el('span', {}, i.name, medical && el('div', { class: 'muted' }, `Batch ${i.batch || '-'} · Exp ${i.expiry || '-'}`)),
    `${i.qty} ${i.unit}`, rupees(i.price), bill.gst_applied && `${i.gst_rate}%`, rupees(i.total),
  ].filter((c) => c !== false));

  const text = `Invoice #${bill.bill_no} from ${bill.shop_name}\nTotal: ${rupees(bill.total)}\n${link}`;
  $('#main').append(
    card(null,
      el('h1', {}, bill.shop_name),
      el('div', {}, bill.address),
      bill.shop_phone && el('div', {}, `Phone: ${bill.shop_phone}`),
      bill.gstin && el('div', {}, `GSTIN: ${bill.gstin}`),
      el('p', {}, el('b', {}, `${bill.gst_applied && bill.gstin ? 'Tax invoice' : 'Bill'} #${bill.bill_no}`), ` · ${dateTime(bill.created_at)} · Counter ${bill.counter}`),
      bill.customer && el('p', {}, `Customer: ${bill.customer} (${bill.customer_phone})`),
      table(head, rows),
      el('p', {}, `Taxable amount: ${rupees(bill.subtotal)}`),
      bill.gst_applied && el('p', {}, `CGST: ${rupees(half)} · SGST: ${rupees(Math.round((bill.gst_amount - half) * 100) / 100)}`),
      el('div', { class: 'total' }, `Total ${rupees(bill.total)}`),
      el('p', {}, `Paid by: ${paid || rupees(0)}`),
      el('p', { class: 'muted' }, 'Thank you. Visit again.')),
    el('div', { class: 'actions no-print' },
      button('Print / Save as PDF', () => window.print()),
      el('a', { class: 'btn', href: waLink(bill.customer_phone, text), target: '_blank', rel: 'noopener' }, 'Share on WhatsApp'),
      el('a', { class: 'btn alt', href: '/billing' }, 'New bill (staff)')));
})();
