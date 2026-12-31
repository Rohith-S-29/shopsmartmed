run(async () => {
  await loadMe();
  const text = el('textarea', { name: 'message', rows: 6, required: true, minlength: 3, maxlength: 1000 });
  const form = el('form', {
    onsubmit: run(async () => {
      await api('POST', '/settings/feedback', formData(form));
      form.reset();
      toast('Thank you. Your feedback was saved.');
    }),
  }, field('What should we improve?', text), el('div', { class: 'actions' }, button('Send feedback', null, '', 'submit')));
  $('#main').append(el('h1', {}, 'Feedback'), card(null, form));
})();
