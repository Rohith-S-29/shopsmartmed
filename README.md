# ShopSmart

Billing and inventory for medical, grocery and supermarket shops. INR and Indian GST.
Node.js, Express, PostgreSQL (Supabase), plain HTML/CSS/JavaScript, installable as a PWA.

## Settings (`.env` locally, Environment on Render)

| Name | Value |
|---|---|
| `DATABASE_URL` | Supabase **Session pooler** connection string (not "Direct connection") |
| `SESSION_SECRET` | 32 or more random characters |
| `NODE_ENV` | `production` on Render, `development` on your computer |
| `PORT` | Local only, for example `3000`. Render sets it itself |

Tables are created automatically when the app starts.

## Scripts

- `npm start` - run the app
- `npm run db:setup` - create tables by hand
- `npm run db:seed` - demo shop with `demo_owner` and `demo_cashier` (testing only; prints a random password)
- `npm test` - end-to-end tests; runs only against a database on `localhost`

## How things work

- Selling prices include GST by default. Turn this off in Settings to add GST on top.
- Enter cost price **without** GST. Profit = sale value without GST, minus cost.
- One batch per product row. A new batch of the same item is a new row with the same barcode.
- Medical stores cannot bill expired items. Other stores get a warning and can confirm.
- The credit limit is a guide: billing warns, and staff can choose to continue.
- UPI payments are not verified by the app. Staff tick "received" after checking their UPI app.
- CSV import takes up to 1000 rows and saves nothing if any row is wrong.
- Anyone who has an invoice link can open it, including the customer's name and phone.
- Billing needs an internet connection. The offline screen is only a notice.

## Security notes

- Parameterised SQL, per-shop `shop_id` checks, bcrypt, Helmet, login rate limits, secure cookies in production.
- Row Level Security is enabled so Supabase's public web API cannot read the tables.
- The database connection is encrypted, but the server certificate is not verified.
