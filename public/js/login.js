const main = $('#main');
main.className = 'narrow';
const form = el('form', {
  onsubmit: run(async () => {
    await api('POST', '/auth/login', formData(form));
    location.href = '/';
  }),
},
  field('Username', input('username', { required: true, autocomplete: 'username', autocapitalize: 'none' })),
  field('Password', input('password', { type: 'password', required: true, autocomplete: 'current-password' })),
  el('div', { class: 'actions' }, button('Log in', null, '', 'submit'),
    el('a', { class: 'btn alt', href: '/register' }, 'Register a shop')));
main.append(el('h1', {}, 'ShopSmart'), card('Log in', form));
