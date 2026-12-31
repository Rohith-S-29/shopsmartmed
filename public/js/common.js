// Shared helpers. User data is only ever placed with textContent (never innerHTML).
const $ = (sel, root = document) => root.querySelector(sel);

// el('div', {class:'card'}, 'text', childElement)
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'class') node.className = value;
    else if (['value', 'checked', 'disabled', 'selected', 'hidden'].includes(key)) node[key] = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

const rupees = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dateTime = (s) => new Date(s).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });

let toastTimer;
function toast(message, isError) {
  const box = $('#toast');
  box.textContent = message;
  box.className = 'show' + (isError ? ' error' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.className = ''; }, isError ? 6000 : 3000);
}

async function api(method, url, body) {
  let res;
  try {
    res = await fetch('/api' + url, {
      method,
      headers: { 'X-Requested-With': 'shopsmart', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('No internet connection');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && !['login', 'register', 'invoice'].includes(document.body.dataset.page)
        && url !== '/auth/password') location.href = '/login';
    const err = new Error([data.error || 'Request failed', ...(data.details || [])].join('\n'));
    err.code = data.code;
    throw err;
  }
  return data;
}

// Run an action and show any error to the user.
const run = (fn) => async (event) => {
  if (event) event.preventDefault();
  try { await fn(event); } catch (e) { toast(e.message, true); }
};

// ---- Form building ----
const input = (name, props = {}) => el('input', { name, ...props });
const select = (name, options, value, props = {}) => el('select', { name, ...props },
  options.map((o) => {
    const [v, text] = Array.isArray(o) ? o : [o, o];
    return el('option', { value: v, selected: String(v) === String(value) }, text);
  }));
const field = (label, control) => el('label', {}, label, control);
const check = (name, label, on, props = {}) =>
  el('label', { class: 'check' }, el('input', { type: 'checkbox', name, checked: !!on, ...props }), label);
const card = (title, ...children) => el('section', { class: 'card' }, title && el('h2', {}, title), children);
const button = (text, onclick, cls, type = 'button') => el('button', { type, class: cls, onclick }, text);
const tag = (text, cls = '') => el('span', { class: `tag ${cls}` }, text);
const formData = (form) => {
  const out = {};
  for (const c of form.elements) if (c.name) out[c.name] = c.type === 'checkbox' ? c.checked : c.value;
  return out;
};

// head: ['Name', ['Amount','num']], rows: arrays of cells
function table(head, rows, empty = 'Nothing to show yet.') {
  if (!rows.length) return el('p', { class: 'muted' }, empty);
  const cols = head.map((h) => (Array.isArray(h) ? h : [h, '']));
  return el('div', { class: 'table-wrap' }, el('table', {},
    el('thead', {}, el('tr', {}, cols.map(([h, c]) => el('th', { class: c }, h)))),
    el('tbody', {}, rows.map((r) => el('tr', {}, r.map((cell, i) => el('td', { class: cols[i][1] }, cell)))))));
}

function modal(title, ...children) {
  const box = el('dialog', {}, el('h2', {}, title), children,
    el('div', { class: 'actions' }, button('Close', () => box.close(), 'alt')));
  box.addEventListener('close', () => box.remove());
  document.body.append(box);
  box.showModal();
  return box;
}

const waLink = (phone, text) => `https://wa.me/${phone ? '91' + phone : ''}?text=${encodeURIComponent(text)}`;

// Load the logged-in user and draw the header. Pages for members call this first.
async function loadMe() {
  const me = await api('GET', '/auth/me');
  const owner = me.user.role === 'owner';
  const page = document.body.dataset.page;
  const links = [
    owner && ['dashboard', 'Dashboard'], ['billing', 'Billing'], ['products', 'Products'],
    ['customers', 'Customers'], owner && ['expiry', 'Near expiry'], owner && ['settings', 'Settings'],
    ['feedback', 'Feedback'],
  ].filter(Boolean);
  $('#header').replaceChildren(
    el('strong', {}, me.shop.name),
    el('nav', {},
      links.map(([p, t]) => el('a', { href: `/${p}`, class: p === page ? 'active' : null }, t)),
      button('Log out', run(async () => { await api('POST', '/auth/logout'); location.href = '/login'; }))));
  me.owner = owner;
  return me;
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
