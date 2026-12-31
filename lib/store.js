// Store-type defaults. The owner can change these in Settings.
const STORE_TYPES = {
  medical: {
    batch_required: true, expiry_required: true, location_on: true, gst_on: true,
    prescription_on: true, generic_on: true, credit_on: false, barcode_first: false,
    counters: 1,
  },
  grocery: {
    batch_required: false, expiry_required: false, location_on: false, gst_on: false,
    prescription_on: false, generic_on: false, credit_on: true, barcode_first: false,
    counters: 1,
  },
  mall: {
    batch_required: false, expiry_required: false, location_on: true, gst_on: true,
    prescription_on: false, generic_on: false, credit_on: false, barcode_first: true,
    counters: 3,
  },
};
const COMMON = { prices_include_gst: true, near_expiry_days: 60, default_credit_limit: 2000 };

const UNITS = {
  medical: ['strip', 'tablet', 'capsule', 'bottle', 'tube', 'vial', 'box', 'pcs'],
  grocery: ['pcs', 'kg', 'g', 'ltr', 'ml', 'packet', 'dozen', 'box'],
  mall: ['pcs', 'packet', 'box', 'kg', 'ltr', 'set', 'pair', 'dozen'],
};
const ALL_UNITS = [...new Set(Object.values(UNITS).flat())];
const LOOSE_UNITS = ['kg', 'g', 'ltr', 'ml']; // these allow decimal quantities

const defaultsFor = (type) => ({ ...COMMON, ...STORE_TYPES[type] });
const settingsOf = (shop) => ({ ...defaultsFor(shop.store_type), ...shop.settings });

module.exports = { STORE_TYPES, UNITS, ALL_UNITS, LOOSE_UNITS, defaultsFor, settingsOf };
