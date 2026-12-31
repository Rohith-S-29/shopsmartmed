-- ShopSmart database schema. Safe to run more than once.

CREATE TABLE IF NOT EXISTS shops (
  id            SERIAL PRIMARY KEY,
  name          VARCHAR(100) NOT NULL,
  store_type    VARCHAR(10)  NOT NULL CHECK (store_type IN ('medical','grocery','mall')),
  phone         VARCHAR(15)  NOT NULL DEFAULT '',
  address       VARCHAR(300) NOT NULL DEFAULT '',
  gstin         VARCHAR(15)  NOT NULL DEFAULT '',
  upi_id        VARCHAR(80)  NOT NULL DEFAULT '',
  settings      JSONB        NOT NULL DEFAULT '{}',
  last_bill_no  INTEGER      NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  shop_id       INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  name          VARCHAR(80)  NOT NULL,
  username      VARCHAR(40)  NOT NULL UNIQUE,
  password_hash VARCHAR(100) NOT NULL,
  role          VARCHAR(10)  NOT NULL CHECK (role IN ('owner','cashier')),
  active        BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS users_shop_idx ON users(shop_id);

CREATE TABLE IF NOT EXISTS products (
  id            SERIAL PRIMARY KEY,
  shop_id       INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  name          VARCHAR(120) NOT NULL,
  generic_name  VARCHAR(160) NOT NULL DEFAULT '',
  barcode       VARCHAR(40)  NOT NULL DEFAULT '',
  unit          VARCHAR(10)  NOT NULL DEFAULT 'pcs',
  cost_price    NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (cost_price >= 0),
  price         NUMERIC(12,2) NOT NULL CHECK (price >= 0),
  gst_rate      NUMERIC(5,2)  NOT NULL DEFAULT 0 CHECK (gst_rate BETWEEN 0 AND 100),
  stock         NUMERIC(12,3) NOT NULL DEFAULT 0 CHECK (stock >= 0),
  low_stock     NUMERIC(12,3) NOT NULL DEFAULT 0 CHECK (low_stock >= 0),
  batch         VARCHAR(40)  NOT NULL DEFAULT '',
  expiry        DATE,
  category      VARCHAR(60)  NOT NULL DEFAULT '',
  location      VARCHAR(60)  NOT NULL DEFAULT '',
  prescription  BOOLEAN      NOT NULL DEFAULT FALSE,
  discount_pct  NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (discount_pct BETWEEN 0 AND 100),
  active        BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS products_shop_name_idx ON products(shop_id, lower(name));
CREATE INDEX IF NOT EXISTS products_shop_barcode_idx ON products(shop_id, barcode);
-- The same barcode may repeat only for different batches.
CREATE UNIQUE INDEX IF NOT EXISTS products_barcode_batch_uq
  ON products(shop_id, barcode, batch) WHERE barcode <> '' AND active;

CREATE TABLE IF NOT EXISTS customers (
  id            SERIAL PRIMARY KEY,
  shop_id       INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  name          VARCHAR(80) NOT NULL,
  phone         VARCHAR(10) NOT NULL,
  credit_limit  NUMERIC(12,2) NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (shop_id, phone)
);

CREATE TABLE IF NOT EXISTS bills (
  id            SERIAL PRIMARY KEY,
  shop_id       INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  bill_no       INTEGER NOT NULL,
  token         CHAR(32) NOT NULL UNIQUE,
  client_ref    VARCHAR(40) NOT NULL,
  user_id       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  customer_id   INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  counter       INTEGER NOT NULL DEFAULT 1,
  gst_applied   BOOLEAN NOT NULL DEFAULT FALSE,
  subtotal      NUMERIC(12,2) NOT NULL,
  gst_amount    NUMERIC(12,2) NOT NULL DEFAULT 0,
  total         NUMERIC(12,2) NOT NULL,
  paid_cash     NUMERIC(12,2) NOT NULL DEFAULT 0,
  paid_upi      NUMERIC(12,2) NOT NULL DEFAULT 0,
  paid_credit   NUMERIC(12,2) NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (shop_id, bill_no),
  UNIQUE (shop_id, client_ref)
);
CREATE INDEX IF NOT EXISTS bills_shop_date_idx ON bills(shop_id, created_at);
CREATE INDEX IF NOT EXISTS bills_customer_idx ON bills(shop_id, customer_id);

CREATE TABLE IF NOT EXISTS bill_items (
  id            SERIAL PRIMARY KEY,
  shop_id       INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  bill_id       INTEGER NOT NULL REFERENCES bills(id) ON DELETE CASCADE,
  product_id    INTEGER REFERENCES products(id) ON DELETE SET NULL,
  name          VARCHAR(120) NOT NULL,
  unit          VARCHAR(10) NOT NULL,
  batch         VARCHAR(40) NOT NULL DEFAULT '',
  expiry        DATE,
  qty           NUMERIC(12,3) NOT NULL CHECK (qty > 0),
  price         NUMERIC(12,2) NOT NULL,
  cost_price    NUMERIC(12,2) NOT NULL DEFAULT 0,
  gst_rate      NUMERIC(5,2) NOT NULL DEFAULT 0,
  gst_amount    NUMERIC(12,2) NOT NULL DEFAULT 0,
  total         NUMERIC(12,2) NOT NULL
);
CREATE INDEX IF NOT EXISTS bill_items_bill_idx ON bill_items(bill_id);
CREATE INDEX IF NOT EXISTS bill_items_shop_idx ON bill_items(shop_id);

CREATE TABLE IF NOT EXISTS credit_payments (
  id            SERIAL PRIMARY KEY,
  shop_id       INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  customer_id   INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  user_id       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  amount        NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  method        VARCHAR(5) NOT NULL CHECK (method IN ('cash','upi')),
  note          VARCHAR(200) NOT NULL DEFAULT '',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS credit_payments_idx ON credit_payments(shop_id, customer_id);

-- History of near-expiry rescue actions: donations and discounts.
CREATE TABLE IF NOT EXISTS donations (
  id            SERIAL PRIMARY KEY,
  shop_id       INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  product_id    INTEGER REFERENCES products(id) ON DELETE SET NULL,
  product_name  VARCHAR(120) NOT NULL,
  kind          VARCHAR(10) NOT NULL CHECK (kind IN ('donation','discount')),
  qty           NUMERIC(12,3) NOT NULL DEFAULT 0,
  discount_pct  NUMERIC(5,2) NOT NULL DEFAULT 0,
  recipient     VARCHAR(120) NOT NULL DEFAULT '',
  expiry        DATE,
  user_id       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS donations_shop_idx ON donations(shop_id, created_at);

CREATE TABLE IF NOT EXISTS feedback (
  id            SERIAL PRIMARY KEY,
  shop_id       INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  user_id       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  message       VARCHAR(1000) NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS feedback_shop_idx ON feedback(shop_id);

-- Login sessions (used by connect-pg-simple).
CREATE TABLE IF NOT EXISTS session (
  sid    VARCHAR NOT NULL PRIMARY KEY,
  sess   JSON NOT NULL,
  expire TIMESTAMP(6) NOT NULL
);
CREATE INDEX IF NOT EXISTS session_expire_idx ON session(expire);

-- Supabase exposes the public schema through its own web API. Turning on
-- Row Level Security with no policies blocks that route completely.
-- This app connects as the table owner, so it is not affected.
ALTER TABLE shops           ENABLE ROW LEVEL SECURITY;
ALTER TABLE users           ENABLE ROW LEVEL SECURITY;
ALTER TABLE products        ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers       ENABLE ROW LEVEL SECURITY;
ALTER TABLE bills           ENABLE ROW LEVEL SECURITY;
ALTER TABLE bill_items      ENABLE ROW LEVEL SECURITY;
ALTER TABLE credit_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE donations       ENABLE ROW LEVEL SECURITY;
ALTER TABLE feedback        ENABLE ROW LEVEL SECURITY;
ALTER TABLE session         ENABLE ROW LEVEL SECURITY;
