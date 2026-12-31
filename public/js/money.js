// Bill arithmetic, used by BOTH the browser and the server so totals always match.
// All sums are done in paise (whole numbers) to avoid rounding drift.
(function (root) {
  const paise = (rupees) => Math.round(Number(rupees) * 100);

  function unitPrice(price, discountPct) {
    return Math.round(paise(price) * (100 - Number(discountPct || 0)) / 100) / 100;
  }

  // items: [{ price (after discount), qty, gst_rate }]
  function calcBill(items, gstApplied, pricesIncludeGst) {
    let subtotal = 0, gst = 0, total = 0;
    const lines = items.map((it) => {
      const gross = Math.round(paise(it.price) * Number(it.qty));
      const rate = gstApplied ? Number(it.gst_rate) : 0;
      let tax = 0, lineTotal = gross;
      if (rate > 0 && pricesIncludeGst) tax = gross - Math.round(gross * 100 / (100 + rate));
      if (rate > 0 && !pricesIncludeGst) { tax = Math.round(gross * rate / 100); lineTotal = gross + tax; }
      subtotal += lineTotal - tax; gst += tax; total += lineTotal;
      return { gst: tax / 100, total: lineTotal / 100 };
    });
    return { lines, subtotal: subtotal / 100, gst: gst / 100, total: total / 100 };
  }

  const api = { paise, unitPrice, calcBill };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Money = api;
})(this);
