const main = $('#main');
main.className = 'narrow';
const form = el('form', {
  onsubmit: run(async () => {
    await api('POST', '/auth/register', formData(form));
    location.href = '/';
  }),
},
  field('Shop name', input('shop_name', { required: true, maxlength: 100 })),
  field('Store type', select('store_type', [
    ['medical', 'Medical store'], ['grocery', 'Grocery / Provision store'], ['mall', 'Mall / Supermarket']])),
  field('Your name', input('name', { required: true, maxlength: 80, autocomplete: 'name' })),
  field('Choose a username', input('username', { required: true, minlength: 3, maxlength: 40, autocapitalize: 'none', autocomplete: 'username' })),
  field('Password (8 or more characters)', input('password', { type: 'password', required: true, minlength: 8, autocomplete: 'new-password' })),
  el('div', { class: 'actions' }, button('Create shop', null, '', 'submit'),
    el('a', { class: 'btn alt', href: '/login' }, 'I have an account')));
main.append(el('h1', {}, 'Register your shop'), card(null, form));
