// Every page shares this HTML shell. The page script builds the content.
// Only fixed names are passed in here, never user data.
const TITLES = {
  login: 'Log in', register: 'Register your shop', dashboard: 'Dashboard', billing: 'Billing',
  products: 'Products', customers: 'Customers', expiry: 'Near-expiry rescue', settings: 'Settings',
  feedback: 'Feedback', invoice: 'Invoice',
};

module.exports = (name) => `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#0f766e">
  ${name === 'invoice' ? '<meta name="robots" content="noindex">' : ''}
  <title>${TITLES[name]} - ShopSmart</title>
  <link rel="manifest" href="/manifest.json">
  <link rel="icon" href="/icons/icon-192.png">
  <link rel="apple-touch-icon" href="/icons/icon-192.png">
  <link rel="stylesheet" href="/css/style.css">
</head>
<body data-page="${name}">
  <header id="header"></header>
  <main id="main"></main>
  <div id="toast" role="status" aria-live="polite"></div>
  <noscript>ShopSmart needs JavaScript.</noscript>
  <script src="/js/money.js"></script>
  <script src="/js/common.js"></script>
  <script src="/js/${name}.js"></script>
</body>
</html>`;
