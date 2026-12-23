import "dotenv/config";
import pg from "pg";

const { Pool, types } = pg;

types.setTypeParser(20, (v) => (v === null ? null : Number(v)));
types.setTypeParser(1700, (v) => (v === null ? null : Number(v)));

// A DATE has no time and no zone. Left to itself pg turns it into a JS Date at
// local midnight, which JSON then renders in UTC -- so a 2026-03-10 row reaches
// the browser as "2026-03-09T18:30:00.000Z" and every `.slice(0, 10)` in the
// client reads the day before. Hand back the plain "YYYY-MM-DD" string that
// Postgres already sent; that is what the rest of the app assumes.
types.setTypeParser(1082, (v) => v);

// Every TIMESTAMP column in this app stores a naive wall-clock time -- "what
// the clock on the shop wall said" -- and the whole reporting layer reasons in
// those same wall-clock values (business-day roll-over, "today", monthly
// counts). If the database connection inherits a different zone (this machine's
// Postgres defaults to UTC), LOCALTIMESTAMP defaults would store UTC times and
// every morning bill would land on the previous day. Pin each connection to the
// shop's zone so the naive values really are shop-local.
const SHOP_TZ = process.env.SHOP_TZ || "Asia/Kolkata";

const baseConfig = process.env.DATABASE_URL
  ? {
      connectionString: process.env.DATABASE_URL,
      options: `-c timezone=${SHOP_TZ}`
    }
  : {
      host: process.env.PGHOST || "127.0.0.1",
      port: Number(process.env.PGPORT || 5432),
      user: process.env.PGUSER || "postgres",
      password: process.env.PGPASSWORD || "postgres",
      database: process.env.PGDATABASE || "store_master",
      options: `-c timezone=${SHOP_TZ}`
    };

const databaseName = process.env.PGDATABASE || "store_master";

export async function ensureDatabase() {
  const admin = new Pool({ ...baseConfig, database: "postgres" });
  try {
    const { rows } = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [databaseName]);
    if (rows.length === 0) {
      await admin.query(`CREATE DATABASE "${databaseName}"`);
      console.log(`Created database "${databaseName}"`);
    }
  } finally {
    await admin.end();
  }
}

export const pool = new Pool({
  ...baseConfig,
  max: 50,
  connectionTimeoutMillis: 5000,
  idleTimeoutMillis: 30000
});

const DROP_TABLES = `
DROP TABLE IF EXISTS sale_items CASCADE;
DROP TABLE IF EXISTS sale_return_items CASCADE;
DROP TABLE IF EXISTS sale_returns CASCADE;
DROP TABLE IF EXISTS stock_removal_items CASCADE;
DROP TABLE IF EXISTS stock_removals CASCADE;
DROP TABLE IF EXISTS customer_payments CASCADE;
DROP TABLE IF EXISTS call_notes CASCADE;
DROP TABLE IF EXISTS purchases CASCADE;
DROP TABLE IF EXISTS purchase_items CASCADE;
DROP TABLE IF EXISTS product_stock CASCADE;
DROP TABLE IF EXISTS product_packs CASCADE;
DROP TABLE IF EXISTS supplier_purchase_items CASCADE;
DROP TABLE IF EXISTS supplier_purchases CASCADE;
DROP TABLE IF EXISTS cheques CASCADE;
DROP TABLE IF EXISTS sales_daily_summary CASCADE;
DROP TABLE IF EXISTS sales CASCADE;
DROP TABLE IF EXISTS customer_point_lots CASCADE;
DROP TABLE IF EXISTS customer_points_ledger CASCADE;
DROP TABLE IF EXISTS point_programs CASCADE;
DROP TABLE IF EXISTS weight_barcodes CASCADE;
DROP TABLE IF EXISTS product_weight_barcodes CASCADE;
DROP TABLE IF EXISTS product_images CASCADE;
DROP TABLE IF EXISTS products CASCADE;
DROP TABLE IF EXISTS categories CASCADE;
DROP TABLE IF EXISTS subcategories CASCADE;
DROP TABLE IF EXISTS suppliers CASCADE;
DROP TABLE IF EXISTS customers CASCADE;
DROP TABLE IF EXISTS customer_prices CASCADE;
DROP TABLE IF EXISTS customer_categories CASCADE;
DROP TABLE IF EXISTS assets CASCADE;
DROP TABLE IF EXISTS expenses CASCADE;
DROP TABLE IF EXISTS expense_categories CASCADE;
DROP TABLE IF EXISTS asset_categories CASCADE;
DROP TABLE IF EXISTS measuring_units CASCADE;
DROP TABLE IF EXISTS attendance CASCADE;
DROP TABLE IF EXISTS employee_documents CASCADE;
DROP TABLE IF EXISTS employee_payments CASCADE;
DROP TABLE IF EXISTS employee_payrolls CASCADE;
DROP TABLE IF EXISTS employees CASCADE;
DROP TABLE IF EXISTS tasks CASCADE;
DROP TABLE IF EXISTS business_documents CASCADE;
DROP TABLE IF EXISTS business_document_categories CASCADE;
DROP TABLE IF EXISTS broker_enquiry_items CASCADE;
DROP TABLE IF EXISTS broker_enquiries CASCADE;
DROP TABLE IF EXISTS brokers CASCADE;
DROP TABLE IF EXISTS voucher_uses CASCADE;
DROP TABLE IF EXISTS vouchers CASCADE;
DROP TABLE IF EXISTS voucher_campaigns CASCADE;
DROP TABLE IF EXISTS store_info CASCADE;
DROP TABLE IF EXISTS invoice_counters CASCADE;
`;

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS measuring_units (
  id SERIAL PRIMARY KEY,
  name VARCHAR(80) NOT NULL UNIQUE,
  short_name VARCHAR(20) NOT NULL UNIQUE,
  category VARCHAR(40) NOT NULL DEFAULT 'count',
  base_unit VARCHAR(80),
  conversion_factor NUMERIC(14,4) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT LOCALTIMESTAMP
);

CREATE TABLE IF NOT EXISTS categories (
  id SERIAL PRIMARY KEY,
  name VARCHAR(80) NOT NULL UNIQUE,
  description TEXT,
  quality_stars INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT LOCALTIMESTAMP
);

CREATE TABLE IF NOT EXISTS subcategories (
  id SERIAL PRIMARY KEY,
  category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  created_at TIMESTAMP DEFAULT LOCALTIMESTAMP,
  UNIQUE (category_id, name)
);

CREATE TABLE IF NOT EXISTS customer_categories (
  id SERIAL PRIMARY KEY,
  name VARCHAR(80) NOT NULL UNIQUE,
  created_at TIMESTAMP DEFAULT LOCALTIMESTAMP
);

CREATE TABLE IF NOT EXISTS products (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  sku VARCHAR(60) UNIQUE,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  subcategory_id INTEGER REFERENCES subcategories(id) ON DELETE SET NULL,
  barcode VARCHAR(60),
  unit VARCHAR(20) DEFAULT 'pcs',
  unit_id INTEGER REFERENCES measuring_units(id) ON DELETE SET NULL,
  purchase_price NUMERIC(14,2) NOT NULL DEFAULT 0,
  selling_price NUMERIC(14,2) NOT NULL DEFAULT 0,
  market_price NUMERIC(14,2) NOT NULL DEFAULT 0,
  online BOOLEAN NOT NULL DEFAULT FALSE,
  stock NUMERIC(14,6) NOT NULL DEFAULT 0,
  reorder_level NUMERIC(14,6) NOT NULL DEFAULT 0,
  hsn_code VARCHAR(40),
  discount NUMERIC(14,2) NOT NULL DEFAULT 0,
  tax NUMERIC(5,2) NOT NULL DEFAULT 0,
  expiry_date DATE,
  description TEXT,
  created_at TIMESTAMP DEFAULT LOCALTIMESTAMP
);

CREATE TABLE IF NOT EXISTS product_images (
  id SERIAL PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT LOCALTIMESTAMP
);

CREATE TABLE IF NOT EXISTS weight_barcodes (
  id SERIAL PRIMARY KEY,
  weight_g NUMERIC(14,3) NOT NULL CHECK (weight_g > 0),
  barcode VARCHAR(80) NOT NULL UNIQUE,
  copies INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT LOCALTIMESTAMP
);

CREATE TABLE IF NOT EXISTS product_kits (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  sku VARCHAR(60) UNIQUE,
  barcode VARCHAR(60) UNIQUE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT LOCALTIMESTAMP,
  updated_at TIMESTAMP DEFAULT LOCALTIMESTAMP
);

CREATE TABLE IF NOT EXISTS product_kit_items (
  id SERIAL PRIMARY KEY,
  kit_id INTEGER NOT NULL REFERENCES product_kits(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  qty NUMERIC(14,6) NOT NULL DEFAULT 1 CHECK (qty > 0),
  created_at TIMESTAMP DEFAULT LOCALTIMESTAMP,
  UNIQUE (kit_id, product_id)
);

CREATE TABLE IF NOT EXISTS suppliers (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  company_name TEXT,
  contact_person TEXT,
  phone TEXT,
  email TEXT,
  address TEXT,
  detail TEXT,
  products_sold TEXT,
  created_at TIMESTAMP DEFAULT LOCALTIMESTAMP
);

CREATE TABLE IF NOT EXISTS customers (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  address TEXT,
  credit_limit NUMERIC(14,2) NOT NULL DEFAULT 0,
  category_id INTEGER REFERENCES customer_categories(id) ON DELETE SET NULL,
  created_at TIMESTAMP DEFAULT LOCALTIMESTAMP
);

CREATE TABLE IF NOT EXISTS customer_prices (
  id SERIAL PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  category_id INTEGER NOT NULL REFERENCES customer_categories(id) ON DELETE CASCADE,
  selling_price NUMERIC(14,2) NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT LOCALTIMESTAMP,
  UNIQUE (product_id, category_id)
);

CREATE TABLE IF NOT EXISTS sales (
  id SERIAL PRIMARY KEY,
  invoice_no VARCHAR(30) UNIQUE,
  customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  customer_address TEXT DEFAULT '',
  total NUMERIC(14,2) NOT NULL DEFAULT 0,
  paid NUMERIC(14,2) NOT NULL DEFAULT 0,
  profit NUMERIC(14,2),
  status VARCHAR(20) DEFAULT 'paid',
  payment_method VARCHAR(20) DEFAULT 'cash',
  note TEXT,
  created_at TIMESTAMP DEFAULT LOCALTIMESTAMP
);

CREATE TABLE IF NOT EXISTS invoice_counters (
  name TEXT PRIMARY KEY,
  value BIGINT NOT NULL DEFAULT 0,
  width INTEGER NOT NULL DEFAULT 4
);

-- A day-level cache of the sales list totals. The list's old summary query
-- joined every sale item and return in the selected range; this table lets a
-- month or year load read a few dozen rows instead. Triggers below keep it in
-- step with sale, payment and return writes.
CREATE TABLE IF NOT EXISTS sales_daily_summary (
  day DATE PRIMARY KEY,
  sales_count INTEGER NOT NULL DEFAULT 0,
  total NUMERIC(18,2) NOT NULL DEFAULT 0,
  paid NUMERIC(18,2) NOT NULL DEFAULT 0,
  outstanding NUMERIC(18,2) NOT NULL DEFAULT 0,
  profit NUMERIC(18,2) NOT NULL DEFAULT 0,
  updated_at TIMESTAMP DEFAULT LOCALTIMESTAMP
);

-- Any sale that arrives with its own invoice number -- for example a bill
-- pushed by a paired phone -- must move the counter forward. Otherwise the next
-- sale on this machine could try to reuse that number and hit the UNIQUE index.
CREATE OR REPLACE FUNCTION sync_invoice_counter() RETURNS trigger AS $$
DECLARE
  parts TEXT[];
  prefix TEXT;
  number BIGINT;
  digits INTEGER;
BEGIN
  IF NEW.invoice_no IS NULL THEN
    RETURN NEW;
  END IF;
  parts := regexp_match(NEW.invoice_no, '^(.*?)([0-9]+)$');
  IF parts IS NULL THEN
    RETURN NEW;
  END IF;
  prefix := parts[1];
  number := parts[2]::BIGINT;
  digits := length(parts[2]);
  INSERT INTO invoice_counters (name, value, width)
  VALUES (prefix, number, digits)
  ON CONFLICT (name) DO UPDATE
    SET value = EXCLUDED.value,
        width = GREATEST(invoice_counters.width, EXCLUDED.width)
    WHERE invoice_counters.value < EXCLUDED.value;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sales_invoice_counter ON sales;
CREATE TRIGGER trg_sales_invoice_counter
  AFTER INSERT OR UPDATE OF invoice_no ON sales
  FOR EACH ROW EXECUTE FUNCTION sync_invoice_counter();

CREATE TABLE IF NOT EXISTS supplier_purchases (
  id SERIAL PRIMARY KEY,
  supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
  invoice_no TEXT NOT NULL DEFAULT '',
  bill_images JSONB NOT NULL DEFAULT '[]'::jsonb,
  additional_charges NUMERIC(14,2) NOT NULL DEFAULT 0,
  grand_total NUMERIC(14,2) NOT NULL DEFAULT 0,
  paid_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  due_date DATE,
  bill_image TEXT,
  purchased_at TIMESTAMP DEFAULT LOCALTIMESTAMP,
  created_at TIMESTAMP DEFAULT LOCALTIMESTAMP
);

CREATE TABLE IF NOT EXISTS supplier_purchase_items (
  id SERIAL PRIMARY KEY,
  purchase_id INTEGER NOT NULL REFERENCES supplier_purchases(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  item_name TEXT NOT NULL,
  purchase_price NUMERIC(14,2) NOT NULL DEFAULT 0,
  selling_price NUMERIC(14,2) NOT NULL DEFAULT 0,
  quantity NUMERIC(14,6) NOT NULL DEFAULT 1,
  unit_id INTEGER REFERENCES measuring_units(id) ON DELETE SET NULL,
  pack_size NUMERIC(14,6) NOT NULL DEFAULT 1,
  pack_sub_unit VARCHAR(40),
  pack_price NUMERIC(14,2) DEFAULT 0,
  hsn_code VARCHAR(40),
  tax NUMERIC(5,2) NOT NULL DEFAULT 0,
  discount NUMERIC(14,2) NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT LOCALTIMESTAMP
);

CREATE TABLE IF NOT EXISTS product_packs (
  id SERIAL PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  purchase_id INTEGER REFERENCES supplier_purchases(id) ON DELETE SET NULL,
  pack_size NUMERIC(14,6) NOT NULL DEFAULT 1,
  remaining NUMERIC(14,6) NOT NULL DEFAULT 0,
  status VARCHAR(20) DEFAULT 'closed',
  opened_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT LOCALTIMESTAMP
);

-- Running SUM(product_packs.remaining) per product, maintained by a trigger.
-- Dashboards and dropdowns used to aggregate every pack row on each request;
-- at hundreds of thousands of products that became the slowest read path.
CREATE TABLE IF NOT EXISTS product_stock (
  product_id INTEGER PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
  stock NUMERIC(18,6) NOT NULL DEFAULT 0,
  updated_at TIMESTAMP DEFAULT LOCALTIMESTAMP
);

CREATE TABLE IF NOT EXISTS sale_items (
  id SERIAL PRIMARY KEY,
  sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id),
  product_name TEXT DEFAULT '',
  product_pack_id INTEGER REFERENCES product_packs(id) ON DELETE SET NULL,
  qty NUMERIC(14,6) NOT NULL,
  unit_price NUMERIC(14,2) NOT NULL,
  market_price NUMERIC(14,2) NOT NULL DEFAULT 0,
  unit_id INTEGER REFERENCES measuring_units(id) ON DELETE SET NULL,
  unit_name TEXT DEFAULT '',
  conversion_factor NUMERIC(14,4) DEFAULT 1,
  purchase_price NUMERIC(14,2) DEFAULT 0,
  profit NUMERIC(14,2) DEFAULT 0,
  hsn_code VARCHAR(50),
  tax NUMERIC(8,2) DEFAULT 0,
  tax_amt NUMERIC(14,2) DEFAULT 0,
  line_total NUMERIC(14,2) NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS purchases (
  id SERIAL PRIMARY KEY,
  reference_no VARCHAR(30) UNIQUE,
  supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
  total NUMERIC(14,2) NOT NULL DEFAULT 0,
  paid NUMERIC(14,2) NOT NULL DEFAULT 0,
  status VARCHAR(20) DEFAULT 'paid',
  created_at TIMESTAMP DEFAULT LOCALTIMESTAMP
);

CREATE TABLE IF NOT EXISTS purchase_items (
  id SERIAL PRIMARY KEY,
  purchase_id INTEGER NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id),
  qty NUMERIC(14,2) NOT NULL,
  unit_price NUMERIC(14,2) NOT NULL
);

CREATE TABLE IF NOT EXISTS assets (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  category VARCHAR(60) DEFAULT 'Equipment',
  purchase_date DATE,
  purchase_cost NUMERIC(14,2) NOT NULL DEFAULT 0,
  current_value NUMERIC(14,2),
  condition VARCHAR(30) DEFAULT 'Good',
  location TEXT,
  note TEXT
);

CREATE TABLE IF NOT EXISTS expenses (
  id SERIAL PRIMARY KEY,
  category VARCHAR(60) NOT NULL,
  amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  description TEXT,
  payment_method VARCHAR(20) DEFAULT 'cash',
  date TIMESTAMP DEFAULT LOCALTIMESTAMP
);

CREATE TABLE IF NOT EXISTS facility_locations (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  created_at TIMESTAMP DEFAULT LOCALTIMESTAMP
);

CREATE TABLE IF NOT EXISTS facility_bills (
  id SERIAL PRIMARY KEY,
  location_id INTEGER REFERENCES facility_locations(id) ON DELETE SET NULL,
  location_name TEXT NOT NULL DEFAULT '',
  bill_type VARCHAR(40) NOT NULL,
  period_month DATE NOT NULL,
  amount_due NUMERIC(14,2) NOT NULL DEFAULT 0,
  amount_paid NUMERIC(14,2) NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'unpaid',
  due_date DATE,
  paid_date DATE,
  payment_method VARCHAR(20) DEFAULT 'cash',
  reference_no TEXT DEFAULT '',
  note TEXT DEFAULT '',
  expense_id INTEGER REFERENCES expenses(id) ON DELETE SET NULL,
  created_at TIMESTAMP DEFAULT LOCALTIMESTAMP,
  updated_at TIMESTAMP DEFAULT LOCALTIMESTAMP
);

CREATE TABLE IF NOT EXISTS cheques (
  id SERIAL PRIMARY KEY,
  cheque_no VARCHAR(40) NOT NULL,
  bank_name VARCHAR(120),
  drawer_name VARCHAR(120),
  payee VARCHAR(120),
  amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  issue_date DATE,
  clearing_date DATE,
  status VARCHAR(12) NOT NULL DEFAULT 'pending',
  supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
  customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  notes TEXT,
  created_at TIMESTAMP DEFAULT LOCALTIMESTAMP
);

CREATE TABLE IF NOT EXISTS expense_categories (
  id SERIAL PRIMARY KEY,
  name VARCHAR(80) NOT NULL UNIQUE,
  created_at TIMESTAMP DEFAULT LOCALTIMESTAMP
);

CREATE TABLE IF NOT EXISTS non_sale_inventory (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  size VARCHAR(120),
  unit VARCHAR(30) DEFAULT 'pcs',
  quantity_purchased NUMERIC(14,2) NOT NULL DEFAULT 0,
  amount_per_unit NUMERIC(14,2) NOT NULL DEFAULT 0,
  total_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  stock_remaining NUMERIC(14,2) NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TIMESTAMP DEFAULT LOCALTIMESTAMP,
  updated_at TIMESTAMP DEFAULT LOCALTIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_non_sale_inventory_name ON non_sale_inventory(name);

CREATE TABLE IF NOT EXISTS asset_categories (
  id SERIAL PRIMARY KEY,
  name VARCHAR(80) NOT NULL UNIQUE,
  created_at TIMESTAMP DEFAULT LOCALTIMESTAMP
);

CREATE TABLE IF NOT EXISTS employees (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  address TEXT,
  designation TEXT,
  -- How the employee is paid, which decides how a day's attendance turns into money:
  --   salary     -> amount is the monthly figure, accrued at (amount * 12 / 364.5)/day
  --   wages      -> amount IS the daily wage, accrued per day with no monthly cap
  --   freelancer -> no daily accrual; only payments are recorded against him
  salary_type VARCHAR(20) NOT NULL DEFAULT 'salary',
  salary_rate NUMERIC(14,2) NOT NULL DEFAULT 0,
  joining_date DATE,
  -- First day he counts for pay. Can be later than joining_date when someone is
  -- hired but only starts drawing after probation or training.
  starting_date DATE,
  -- Skill rating shown as a badge. Rank is the headline label, stars the detail.
  rank VARCHAR(20) NOT NULL DEFAULT 'noob',
  stars INTEGER NOT NULL DEFAULT 1,
  -- Expected shift. Recorded and reported, but it never changes what he is paid;
  -- only the attendance marks do.
  shift_start TIME,
  shift_end TIME,
  -- Provident fund. Off per employee by default; when on, the employee's share is
  -- withheld from his pay and the employer's share is added as a cost to the shop.
  pf_enabled BOOLEAN NOT NULL DEFAULT false,
  pf_rate NUMERIC(6,2) NOT NULL DEFAULT 12,
  notes TEXT,
  created_at TIMESTAMP DEFAULT LOCALTIMESTAMP
);

-- Added after the table was first shipped, so existing installs need these too.
ALTER TABLE employees ADD COLUMN IF NOT EXISTS starting_date DATE;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS rank VARCHAR(20) NOT NULL DEFAULT 'noob';
ALTER TABLE employees ADD COLUMN IF NOT EXISTS stars INTEGER NOT NULL DEFAULT 1;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS shift_start TIME;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS shift_end TIME;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS pf_enabled BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS pf_rate NUMERIC(6,2) NOT NULL DEFAULT 12;
-- "monthly" was the original name for what is now "salary".
UPDATE employees SET salary_type = 'salary' WHERE salary_type = 'monthly';

-- Employee profile fields added with the standalone Employees section.
ALTER TABLE employees ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'active';
ALTER TABLE employees ADD COLUMN IF NOT EXISTS last_working_date DATE;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS bank_name TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS bank_account_no TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS bank_ifsc TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS upi_id TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS date_of_birth DATE;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS emergency_contact_name TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS emergency_contact_phone TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS id_proof_type TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS id_proof_number TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS photo_path TEXT;

CREATE TABLE IF NOT EXISTS employee_documents (
  id SERIAL PRIMARY KEY,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  category VARCHAR(80) NOT NULL DEFAULT 'Other',
  label VARCHAR(120),
  file_path TEXT NOT NULL,
  file_type VARCHAR(80),
  file_size INTEGER,
  uploaded_at TIMESTAMP DEFAULT LOCALTIMESTAMP
);

ALTER TABLE employee_documents ADD COLUMN IF NOT EXISTS category VARCHAR(80) NOT NULL DEFAULT 'Other';

CREATE INDEX IF NOT EXISTS idx_employee_documents_employee ON employee_documents(employee_id);

CREATE TABLE IF NOT EXISTS attendance (
  id SERIAL PRIMARY KEY,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  time_in TIME,
  time_out TIME,
  status VARCHAR(20) NOT NULL DEFAULT 'present',
  notes TEXT,
  created_at TIMESTAMP DEFAULT LOCALTIMESTAMP,
  UNIQUE (employee_id, date)
);

CREATE TABLE IF NOT EXISTS employee_payments (
  id SERIAL PRIMARY KEY,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  type VARCHAR(20) NOT NULL DEFAULT 'salary',
  amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  payment_method VARCHAR(20) DEFAULT 'cash',
  note TEXT,
  date TIMESTAMP DEFAULT LOCALTIMESTAMP
);

CREATE TABLE IF NOT EXISTS employee_payrolls (
  id SERIAL PRIMARY KEY,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  month VARCHAR(7) NOT NULL,
  accrual NUMERIC(14,2) NOT NULL DEFAULT 0,
  pf_employee NUMERIC(14,2) NOT NULL DEFAULT 0,
  pf_employer NUMERIC(14,2) NOT NULL DEFAULT 0,
  paid_before NUMERIC(14,2) NOT NULL DEFAULT 0,
  net_payable NUMERIC(14,2) NOT NULL DEFAULT 0,
  status VARCHAR(12) NOT NULL DEFAULT 'finalized',
  finalized_at TIMESTAMP DEFAULT LOCALTIMESTAMP,
  paid_at TIMESTAMP,
  note TEXT,
  UNIQUE (employee_id, month)
);

CREATE TABLE IF NOT EXISTS tasks (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  assigned_to INTEGER REFERENCES employees(id) ON DELETE SET NULL,
  priority VARCHAR(10) NOT NULL DEFAULT 'normal',
  status VARCHAR(12) NOT NULL DEFAULT 'pending',
  due_date DATE,
  created_at TIMESTAMP DEFAULT LOCALTIMESTAMP,
  completed_at TIMESTAMP
);

CREATE TABLE IF NOT EXISTS business_documents (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  category VARCHAR(80) DEFAULT 'Other',
  file_path TEXT NOT NULL,
  file_type VARCHAR(30),
  file_size BIGINT NOT NULL DEFAULT 0,
  notes TEXT,
  uploaded_at TIMESTAMP DEFAULT LOCALTIMESTAMP
);

CREATE TABLE IF NOT EXISTS business_document_categories (
  id SERIAL PRIMARY KEY,
  name VARCHAR(80) NOT NULL UNIQUE,
  created_at TIMESTAMP DEFAULT LOCALTIMESTAMP
);

CREATE TABLE IF NOT EXISTS voucher_campaigns (
  id SERIAL PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  discount_type VARCHAR(10) NOT NULL DEFAULT 'rupee',
  discount_value NUMERIC(14,2) NOT NULL DEFAULT 0,
  quantity INTEGER NOT NULL DEFAULT 1000,
  issue_limit INTEGER NOT NULL DEFAULT 300,
  issued_count INTEGER NOT NULL DEFAULT 0,
  redeemed_count INTEGER NOT NULL DEFAULT 0,
  min_total NUMERIC(14,2) NOT NULL DEFAULT 0,
  months INTEGER NOT NULL DEFAULT 5,
  start_date DATE,
  end_date DATE,
  created_at TIMESTAMP DEFAULT LOCALTIMESTAMP
);

CREATE TABLE IF NOT EXISTS vouchers (
  id SERIAL PRIMARY KEY,
  campaign_id INTEGER NOT NULL REFERENCES voucher_campaigns(id) ON DELETE CASCADE,
  code VARCHAR(6) NOT NULL UNIQUE,
  status VARCHAR(12) NOT NULL DEFAULT 'issued',
  bill_id INTEGER REFERENCES sales(id) ON DELETE SET NULL,
  customer_name VARCHAR(120),
  sale_total NUMERIC(14,2),
  issued_at TIMESTAMP DEFAULT LOCALTIMESTAMP,
  redeemed_at TIMESTAMP,
  redeemed_bill_id INTEGER REFERENCES sales(id) ON DELETE SET NULL
);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'vouchers' AND column_name = 'month_label'
  ) THEN
    DROP TABLE IF EXISTS vouchers CASCADE;
    CREATE TABLE IF NOT EXISTS vouchers (
      id SERIAL PRIMARY KEY,
      campaign_id INTEGER NOT NULL REFERENCES voucher_campaigns(id) ON DELETE CASCADE,
      code VARCHAR(6) NOT NULL UNIQUE,
      status VARCHAR(12) NOT NULL DEFAULT 'issued',
      bill_id INTEGER REFERENCES sales(id) ON DELETE SET NULL,
      customer_name VARCHAR(120),
      sale_total NUMERIC(14,2),
      issued_at TIMESTAMP DEFAULT LOCALTIMESTAMP,
      redeemed_at TIMESTAMP,
      redeemed_bill_id INTEGER REFERENCES sales(id) ON DELETE SET NULL
    );
  END IF;
END $$;

ALTER TABLE voucher_campaigns ADD COLUMN IF NOT EXISTS min_total NUMERIC(14,2) NOT NULL DEFAULT 0;
ALTER TABLE voucher_campaigns ADD COLUMN IF NOT EXISTS months INTEGER NOT NULL DEFAULT 5;
-- Optional: the date the "usable once every month" clock starts counting from.
-- When left empty the clock stays rooted to the campaign's start date.
ALTER TABLE voucher_campaigns ADD COLUMN IF NOT EXISTS month_count_start DATE;
ALTER TABLE voucher_campaigns ADD COLUMN IF NOT EXISTS tiers JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS discount_type VARCHAR(10);
ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS discount_value NUMERIC(14,2);
ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS min_total NUMERIC(14,2);
ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS customer_phone VARCHAR(30);
ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS is_manual BOOLEAN NOT NULL DEFAULT FALSE;
-- "percent" is longer than the original VARCHAR(6), which made every percent
-- campaign fail at insert. Widen existing databases as well as new ones.
ALTER TABLE voucher_campaigns ALTER COLUMN discount_type TYPE VARCHAR(10);
ALTER TABLE vouchers ALTER COLUMN discount_type TYPE VARCHAR(10);

CREATE TABLE IF NOT EXISTS voucher_uses (
  id SERIAL PRIMARY KEY,
  voucher_id INTEGER NOT NULL REFERENCES vouchers(id) ON DELETE CASCADE,
  bill_id INTEGER REFERENCES sales(id) ON DELETE SET NULL,
  month_key VARCHAR(7) NOT NULL,
  discount_applied NUMERIC(14,2) NOT NULL DEFAULT 0,
  used_at TIMESTAMP DEFAULT LOCALTIMESTAMP,
  UNIQUE (voucher_id, month_key)
);

INSERT INTO expense_categories (name) VALUES
  ('Rent'),
  ('Utilities'),
  ('Salaries'),
  ('Transport'),
  ('Marketing'),
  ('Office Supplies'),
  ('Maintenance'),
  ('Insurance'),
  ('Taxes'),
  ('Other')
ON CONFLICT (name) DO NOTHING;

INSERT INTO asset_categories (name) VALUES
  ('Equipment'),
  ('Furniture'),
  ('Vehicle'),
  ('Electronics'),
  ('Building'),
  ('Other')
ON CONFLICT (name) DO NOTHING;

INSERT INTO business_document_categories (name) VALUES
  ('Taxation'),
  ('License & Registration'),
  ('Insurance'),
  ('Bank & Finance'),
  ('Purchase Invoices'),
  ('Sales & Clients'),
  ('Warranty & Repair'),
  ('Employee Records'),
  ('Property & Rental'),
  ('Other')
ON CONFLICT (name) DO NOTHING;

INSERT INTO customer_categories (name) VALUES
  ('Retailer'),
  ('Hotel'),
  ('Caterer'),
  ('Distributor'),
  ('Wholesale'),
  ('Other')
ON CONFLICT (name) DO NOTHING;

ALTER TABLE customers ADD COLUMN IF NOT EXISTS category_id INTEGER REFERENCES customer_categories(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_sales_created ON sales(created_at);
CREATE INDEX IF NOT EXISTS idx_sales_created_id ON sales(created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_sales_unpaid_amounts ON sales(total, paid) WHERE total > paid;
CREATE INDEX IF NOT EXISTS idx_sales_completed_created ON sales(created_at DESC, id DESC) INCLUDE (total, paid) WHERE total <= paid AND paid > 0;
CREATE INDEX IF NOT EXISTS idx_sale_items_sale ON sale_items(sale_id);
CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(date);
CREATE INDEX IF NOT EXISTS idx_supplier_purchases_supplier ON supplier_purchases(supplier_id);
CREATE INDEX IF NOT EXISTS idx_supplier_purchases_date ON supplier_purchases(purchased_at);
CREATE INDEX IF NOT EXISTS idx_product_packs_product ON product_packs(product_id);
CREATE INDEX IF NOT EXISTS idx_product_packs_status ON product_packs(status);
CREATE INDEX IF NOT EXISTS idx_product_packs_fifo ON product_packs(product_id, created_at, id) WHERE remaining > 0 AND status <> 'empty';
CREATE INDEX IF NOT EXISTS idx_vouchers_campaign ON vouchers(campaign_id);
CREATE INDEX IF NOT EXISTS idx_vouchers_status ON vouchers(status);
CREATE INDEX IF NOT EXISTS idx_vouchers_bill ON vouchers(bill_id);
CREATE INDEX IF NOT EXISTS idx_sale_items_product ON sale_items(product_id);
CREATE INDEX IF NOT EXISTS idx_sale_items_pack ON sale_items(product_pack_id);
CREATE INDEX IF NOT EXISTS idx_supplier_purchase_items_purchase ON supplier_purchase_items(purchase_id);
CREATE INDEX IF NOT EXISTS idx_supplier_purchase_items_product ON supplier_purchase_items(product_id);
CREATE INDEX IF NOT EXISTS idx_supplier_purchase_items_product_created ON supplier_purchase_items(product_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_product_packs_product_purchase ON product_packs(product_id, purchase_id);
CREATE INDEX IF NOT EXISTS idx_sales_customer ON sales(customer_id);
CREATE INDEX IF NOT EXISTS idx_sales_customer_unpaid ON sales(customer_id) WHERE total > paid;
CREATE INDEX IF NOT EXISTS idx_voucher_uses_bill ON voucher_uses(bill_id);
CREATE INDEX IF NOT EXISTS idx_vouchers_code ON vouchers(code);
CREATE INDEX IF NOT EXISTS idx_cheques_status ON cheques(status);
CREATE INDEX IF NOT EXISTS idx_cheques_clearing_date ON cheques(clearing_date);
CREATE INDEX IF NOT EXISTS idx_cheques_supplier ON cheques(supplier_id);
CREATE INDEX IF NOT EXISTS idx_cheques_customer ON cheques(customer_id);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
CREATE INDEX IF NOT EXISTS idx_attendance_employee ON attendance(employee_id);
CREATE INDEX IF NOT EXISTS idx_attendance_date ON attendance(date);
CREATE INDEX IF NOT EXISTS idx_employee_payments_employee ON employee_payments(employee_id);
CREATE INDEX IF NOT EXISTS idx_employee_payrolls_month ON employee_payrolls(month);
CREATE INDEX IF NOT EXISTS idx_tasks_assigned ON tasks(assigned_to);
CREATE INDEX IF NOT EXISTS idx_tasks_due_date ON tasks(due_date);
CREATE INDEX IF NOT EXISTS idx_business_documents_category ON business_documents(category);
CREATE INDEX IF NOT EXISTS idx_facility_locations_name ON facility_locations(name);
CREATE INDEX IF NOT EXISTS idx_facility_bills_period ON facility_bills(period_month DESC);
CREATE INDEX IF NOT EXISTS idx_facility_bills_due ON facility_bills(due_date);
CREATE INDEX IF NOT EXISTS idx_facility_bills_status ON facility_bills(status);
CREATE INDEX IF NOT EXISTS idx_facility_bills_location ON facility_bills(location_id);
CREATE INDEX IF NOT EXISTS idx_facility_bills_expense ON facility_bills(expense_id);
CREATE INDEX IF NOT EXISTS idx_customer_prices_product ON customer_prices(product_id);
CREATE INDEX IF NOT EXISTS idx_customer_prices_category ON customer_prices(category_id);
CREATE INDEX IF NOT EXISTS idx_customers_category ON customers(category_id);
CREATE INDEX IF NOT EXISTS idx_customers_name ON customers(name, id);
CREATE INDEX IF NOT EXISTS idx_customers_category_name ON customers(category_id, name, id);

ALTER TABLE products ADD COLUMN IF NOT EXISTS market_price NUMERIC(14,2) NOT NULL DEFAULT 0;
ALTER TABLE sale_items ADD COLUMN IF NOT EXISTS market_price NUMERIC(14,2) NOT NULL DEFAULT 0;
ALTER TABLE sale_items ALTER COLUMN product_id DROP NOT NULL;
ALTER TABLE sale_items ADD COLUMN IF NOT EXISTS product_name TEXT DEFAULT '';
ALTER TABLE sale_items ADD COLUMN IF NOT EXISTS unit_name TEXT DEFAULT '';
ALTER TABLE sale_items ADD COLUMN IF NOT EXISTS line_total NUMERIC(14,2) NOT NULL DEFAULT 0;
ALTER TABLE products ADD COLUMN IF NOT EXISTS oversold_qty NUMERIC(14,4) NOT NULL DEFAULT 0;
ALTER TABLE products ADD COLUMN IF NOT EXISTS oversold_reset_at TIMESTAMP;
ALTER TABLE sale_items ADD COLUMN IF NOT EXISTS oversold_qty NUMERIC(14,4) NOT NULL DEFAULT 0;
ALTER TABLE supplier_purchases ADD COLUMN IF NOT EXISTS paid_amount NUMERIC(14,2) NOT NULL DEFAULT 0;
ALTER TABLE supplier_purchases ADD COLUMN IF NOT EXISTS due_date DATE;
ALTER TABLE supplier_purchase_items ADD COLUMN IF NOT EXISTS selling_price NUMERIC(14,2) NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS sale_returns (
  id SERIAL PRIMARY KEY,
  sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  invoice_no VARCHAR(120),
  customer VARCHAR(200),
  total_refund NUMERIC(14,2) NOT NULL DEFAULT 0,
  profit NUMERIC(14,2) NOT NULL DEFAULT 0,
  reason TEXT,
  created_at TIMESTAMP DEFAULT LOCALTIMESTAMP
);

-- Must come after the CREATE TABLE above: on a fresh database this ALTER would
-- otherwise fail and roll back the whole schema batch.
ALTER TABLE sale_returns ADD COLUMN IF NOT EXISTS profit NUMERIC(14,2) NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS sale_return_items (
  id SERIAL PRIMARY KEY,
  return_id INTEGER NOT NULL REFERENCES sale_returns(id) ON DELETE CASCADE,
  sale_item_id INTEGER NOT NULL REFERENCES sale_items(id) ON DELETE CASCADE,
  product_id INTEGER,
  product_name VARCHAR(300),
  unit_name VARCHAR(20),
  qty NUMERIC(14,6) NOT NULL,
  unit_price NUMERIC(14,2) NOT NULL,
  refund_amount NUMERIC(14,2) NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_sale_returns_sale ON sale_returns(sale_id);
CREATE INDEX IF NOT EXISTS idx_sale_returns_created ON sale_returns(created_at);
CREATE INDEX IF NOT EXISTS idx_sale_return_items_return ON sale_return_items(return_id);
CREATE INDEX IF NOT EXISTS idx_sale_return_items_sale_item ON sale_return_items(sale_item_id);

-- Stock write-off. Stock that leaves the shelf without being sold: a pack
-- broke, the batch expired, the owner took some home, goods went missing.
-- The units come out of products.stock and out of the FIFO packs, so the
-- numbers on the Stock Levels page drop by exactly the amount that was
-- written off, and the row keeps the reason for the audit trail.
CREATE TABLE IF NOT EXISTS stock_removals (
  id SERIAL PRIMARY KEY,
  reason VARCHAR(40) NOT NULL,
  note TEXT,
  total_qty NUMERIC(14,6) NOT NULL DEFAULT 0,
  total_value NUMERIC(14,2) NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT LOCALTIMESTAMP
);

CREATE TABLE IF NOT EXISTS stock_removal_items (
  id SERIAL PRIMARY KEY,
  removal_id INTEGER NOT NULL REFERENCES stock_removals(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  product_name VARCHAR(300) NOT NULL,
  unit_name VARCHAR(30),
  qty NUMERIC(14,6) NOT NULL,
  unit_cost NUMERIC(14,2) NOT NULL DEFAULT 0,
  amount NUMERIC(14,2) NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_stock_removals_created ON stock_removals(created_at);
CREATE INDEX IF NOT EXISTS idx_stock_removal_items_removal ON stock_removal_items(removal_id);
CREATE INDEX IF NOT EXISTS idx_stock_removal_items_product ON stock_removal_items(product_id);

-- Money the customer hands over against a bill. A bill can be settled in
-- parts, so every part payment is kept as its own row here and the bill's
-- paid amount and status follow along. The ledger is what the customer
-- balance, the reminders badge and this page all read from.
CREATE TABLE IF NOT EXISTS customer_payments (
  id SERIAL PRIMARY KEY,
  sale_id INTEGER REFERENCES sales(id) ON DELETE CASCADE,
  customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  invoice_no VARCHAR(120),
  customer VARCHAR(200),
  amount NUMERIC(14,2) NOT NULL,
  method VARCHAR(20) NOT NULL DEFAULT 'cash',
  paid_on DATE,
  note TEXT,
  created_at TIMESTAMP DEFAULT LOCALTIMESTAMP
);

ALTER TABLE customer_payments ADD COLUMN IF NOT EXISTS paid_on DATE;

CREATE INDEX IF NOT EXISTS idx_customer_payments_customer ON customer_payments(customer_id);
CREATE INDEX IF NOT EXISTS idx_customer_payments_sale ON customer_payments(sale_id);
CREATE INDEX IF NOT EXISTS idx_customer_payments_paid_on ON customer_payments(paid_on);

-- Quantities can now be billed to fractions as small as 0.000001 (e.g. selling
-- 0.0012 of something), so every quantity column is widened to six decimals.
-- Widening a NUMERIC scale is lossless for the values already stored, and the
-- statements are safe to re-run on every boot.
ALTER TABLE products ALTER COLUMN stock TYPE NUMERIC(14,6);
ALTER TABLE products ALTER COLUMN reorder_level TYPE NUMERIC(14,6);
ALTER TABLE products ALTER COLUMN oversold_qty TYPE NUMERIC(14,6);
ALTER TABLE supplier_purchase_items ALTER COLUMN quantity TYPE NUMERIC(14,6);
ALTER TABLE supplier_purchase_items ALTER COLUMN pack_size TYPE NUMERIC(14,6);
ALTER TABLE product_packs ALTER COLUMN pack_size TYPE NUMERIC(14,6);
ALTER TABLE product_packs ALTER COLUMN remaining TYPE NUMERIC(14,6);
ALTER TABLE sale_items ALTER COLUMN qty TYPE NUMERIC(14,6);
ALTER TABLE sale_items ALTER COLUMN oversold_qty TYPE NUMERIC(14,6);
ALTER TABLE sale_return_items ALTER COLUMN qty TYPE NUMERIC(14,6);
ALTER TABLE stock_removals ALTER COLUMN total_qty TYPE NUMERIC(14,6);
ALTER TABLE stock_removal_items ALTER COLUMN qty TYPE NUMERIC(14,6);

-- Supplier purchases now carry their own bill number (PUR-0001, PUR-0002, ...)
-- incremented by one, whether they are recorded from the web app or pushed by
-- a paired mobile device. The column itself is added here (the sync layer adds
-- it too; ADD COLUMN IF NOT EXISTS keeps that harmless) and existing purchases
-- are backfilled once, oldest first, continuing after any number already used.
ALTER TABLE supplier_purchases ADD COLUMN IF NOT EXISTS invoice_no TEXT NOT NULL DEFAULT '';
WITH purchase_no_base AS (
  SELECT COALESCE(
           MAX(CASE WHEN invoice_no ~ '^PUR-[0-9]+$' THEN SUBSTRING(invoice_no FROM 5)::INTEGER ELSE 0 END),
           0
         ) AS max_no
    FROM supplier_purchases
), purchases_to_number AS (
  SELECT id, ROW_NUMBER() OVER (ORDER BY purchased_at ASC NULLS FIRST, id ASC) AS rn
    FROM supplier_purchases
   WHERE COALESCE(invoice_no, '') = ''
)
UPDATE supplier_purchases sp
   SET invoice_no = 'PUR-' || lpad(((b.max_no + f.rn)::text), 4, '0')
  FROM purchases_to_number f CROSS JOIN purchase_no_base b
 WHERE sp.id = f.id;

-- Numbers are handed out on insert, always one past the highest PUR number in
-- the table, under an advisory lock so two writers (web app + a paired phone)
-- can never grab the same number. Like sale invoices, this reuses a number
-- only freed by deleting its purchase, so the list never shows a hole.
CREATE OR REPLACE FUNCTION assign_purchase_invoice_no() RETURNS trigger AS $$
BEGIN
  IF NEW.invoice_no IS NULL OR btrim(NEW.invoice_no) = '' THEN
    PERFORM pg_advisory_xact_lock(746091);
    SELECT 'PUR-' || lpad(
             (COALESCE(
                MAX(CASE WHEN invoice_no ~ '^PUR-[0-9]+$' THEN SUBSTRING(invoice_no FROM 5)::INTEGER ELSE 0 END),
                0
              ) + 1)::text,
             4, '0'
           )
      INTO NEW.invoice_no
      FROM supplier_purchases;
  ELSE
    NEW.invoice_no := btrim(NEW.invoice_no);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_assign_purchase_invoice_no ON supplier_purchases;
CREATE TRIGGER trg_assign_purchase_invoice_no BEFORE INSERT ON supplier_purchases
  FOR EACH ROW EXECUTE FUNCTION assign_purchase_invoice_no();
DROP SEQUENCE IF EXISTS purchase_invoice_seq;

-- A purchase can carry up to ten bill photos now. They live in a JSONB array
-- (bill_images); bill_image keeps pointing at the first one so the paired
-- mobile app, which only knows about the single image, keeps working. Rows
-- from before the array existed are migrated once.
ALTER TABLE supplier_purchases ADD COLUMN IF NOT EXISTS bill_images JSONB NOT NULL DEFAULT '[]'::jsonb;
UPDATE supplier_purchases
   SET bill_images = to_jsonb(ARRAY[bill_image])
 WHERE COALESCE(bill_image, '') <> ''
   AND jsonb_array_length(bill_images) = 0;

-- What someone said on the phone, and when to call them back. A note can be
-- tied to a customer or a supplier, or stand on its own for a client who is
-- not in the books. The contact name is copied onto the row so the note still
-- reads properly after the customer is renamed or removed.
CREATE TABLE IF NOT EXISTS call_notes (
  id SERIAL PRIMARY KEY,
  contact_type VARCHAR(20) NOT NULL DEFAULT 'customer',
  customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
  contact_name VARCHAR(200),
  phone VARCHAR(60),
  subject VARCHAR(200),
  note TEXT,
  call_back_at TIMESTAMP,
  priority VARCHAR(10) NOT NULL DEFAULT 'normal',
  status VARCHAR(12) NOT NULL DEFAULT 'pending',
  called_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT LOCALTIMESTAMP,
  updated_at TIMESTAMP DEFAULT LOCALTIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_call_notes_status ON call_notes(status);
CREATE INDEX IF NOT EXISTS idx_call_notes_call_back ON call_notes(call_back_at);
CREATE INDEX IF NOT EXISTS idx_call_notes_customer ON call_notes(customer_id);
CREATE INDEX IF NOT EXISTS idx_call_notes_supplier ON call_notes(supplier_id);

-- Brokers are the middlemen goods are sourced from when a supplier is not
-- reachable. An enquiry is a "please send me 2 bags of rice" request that gets
-- WhatsApped to the broker; the items are copied onto the row so the request
-- still reads correctly after the product is renamed or deleted.
CREATE TABLE IF NOT EXISTS brokers (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  company_name TEXT,
  phone TEXT NOT NULL,
  area TEXT,
  speciality TEXT,
  detail TEXT,
  created_at TIMESTAMP DEFAULT LOCALTIMESTAMP
);

CREATE TABLE IF NOT EXISTS broker_enquiries (
  id SERIAL PRIMARY KEY,
  broker_id INTEGER NOT NULL REFERENCES brokers(id) ON DELETE CASCADE,
  reference_no VARCHAR(40),
  notes TEXT,
  status VARCHAR(12) NOT NULL DEFAULT 'sent',
  created_at TIMESTAMP DEFAULT LOCALTIMESTAMP
);

CREATE TABLE IF NOT EXISTS broker_enquiry_items (
  id SERIAL PRIMARY KEY,
  enquiry_id INTEGER NOT NULL REFERENCES broker_enquiries(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  product_name VARCHAR(300) NOT NULL,
  qty NUMERIC(14,2) NOT NULL DEFAULT 1,
  unit_name VARCHAR(30),
  rate NUMERIC(14,2) NOT NULL DEFAULT 0,
  note TEXT
);

CREATE INDEX IF NOT EXISTS idx_broker_enquiries_broker ON broker_enquiries(broker_id);
CREATE INDEX IF NOT EXISTS idx_broker_enquiries_status ON broker_enquiries(status);
CREATE INDEX IF NOT EXISTS idx_broker_enquiry_items_enquiry ON broker_enquiry_items(enquiry_id);

-- Single-row table (id = 1) holding the shop's identity as it appears on receipts,
-- invoices, quotations and vouchers. It used to live in the browser's localStorage,
-- which meant the name/logo/bank details were per-browser and vanished on cache
-- clear -- a second device in the same shop printed a different header.
CREATE TABLE IF NOT EXISTS store_info (
  id INTEGER PRIMARY KEY DEFAULT 1,
  name VARCHAR(200) NOT NULL DEFAULT '',
  address TEXT,
  phone VARCHAR(60),
  logo TEXT,
  qr_code TEXT,
  tax_no VARCHAR(80),
  bank_holder VARCHAR(120),
  bank_name VARCHAR(120),
  bank_account_no VARCHAR(60),
  ifsc VARCHAR(20),
  upi_id VARCHAR(120),
  footer_text TEXT,
  action_password TEXT,
  action_password_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMP DEFAULT LOCALTIMESTAMP
);

ALTER TABLE store_info ADD COLUMN IF NOT EXISTS upi_id VARCHAR(120);
ALTER TABLE store_info ADD COLUMN IF NOT EXISTS action_password TEXT;
-- Adding the switch column to an older database must not silently turn an
-- existing password off. The column is added as enabled, then rows without a
-- password are switched off; later boots leave the user's choice alone.
ALTER TABLE store_info ADD COLUMN IF NOT EXISTS action_password_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE store_info ALTER COLUMN action_password_enabled SET DEFAULT FALSE;
UPDATE store_info SET action_password_enabled = FALSE WHERE action_password IS NULL OR action_password = '';

-- Online-store catalogue flag. Defaulting existing rows to FALSE keeps the
-- separate online store empty until the shop explicitly lists a product there.
ALTER TABLE products ADD COLUMN IF NOT EXISTS online BOOLEAN NOT NULL DEFAULT FALSE;

-- Settings for the public online store. They live beside the normal receipt
-- details so the public storefront and the shop app share one source of truth.
ALTER TABLE store_info ADD COLUMN IF NOT EXISTS tagline TEXT;
ALTER TABLE store_info ADD COLUMN IF NOT EXISTS whatsapp_number VARCHAR(40);
ALTER TABLE store_info ADD COLUMN IF NOT EXISTS delivery_fee NUMERIC(14,2) NOT NULL DEFAULT 0;
ALTER TABLE store_info ADD COLUMN IF NOT EXISTS online_store_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE store_info ADD COLUMN IF NOT EXISTS online_store_url VARCHAR(300);
-- The shop can start sale invoice numbers from its own series (for example
-- RSM-001). Empty keeps the built-in INV-0001 behaviour.
ALTER TABLE store_info ADD COLUMN IF NOT EXISTS invoice_next_no VARCHAR(30);

-- Online orders are ordinary sales rows flagged with channel = 'online'. The
-- contact details below are kept on the sale itself so the shop can see them
-- even when the customer is not saved in the customer directory.
ALTER TABLE sales ADD COLUMN IF NOT EXISTS channel VARCHAR(20) NOT NULL DEFAULT 'pos';
ALTER TABLE sales ADD COLUMN IF NOT EXISTS online_customer_name VARCHAR(120);
ALTER TABLE sales ADD COLUMN IF NOT EXISTS online_customer_phone VARCHAR(40);
ALTER TABLE sales ADD COLUMN IF NOT EXISTS online_delivery_type VARCHAR(20);
ALTER TABLE sales ADD COLUMN IF NOT EXISTS online_address TEXT;
ALTER TABLE sales ADD COLUMN IF NOT EXISTS customer_address TEXT DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_sales_channel_status ON sales(channel, status);

-- Barcodes: every product gets a unique scannable code. The trigger fills one
-- in on insert when the product form (or a purchase) leaves it blank, so
-- products created from any screen behave the same way. A shop can still
-- override it with the supplier's own barcode.
ALTER TABLE products ADD COLUMN IF NOT EXISTS barcode VARCHAR(60);
CREATE SEQUENCE IF NOT EXISTS product_barcode_seq;
CREATE OR REPLACE FUNCTION assign_product_barcode() RETURNS trigger AS $$
BEGIN
  IF NEW.barcode IS NULL OR btrim(NEW.barcode) = '' THEN
    NEW.barcode := 'BT' || lpad(nextval('product_barcode_seq')::text, 10, '0');
  ELSE
    NEW.barcode := btrim(NEW.barcode);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_assign_product_barcode ON products;
CREATE TRIGGER trg_assign_product_barcode BEFORE INSERT ON products
FOR EACH ROW EXECUTE FUNCTION assign_product_barcode();
UPDATE products
   SET barcode = 'BT' || lpad(nextval('product_barcode_seq')::text, 10, '0')
 WHERE barcode IS NULL OR btrim(barcode) = '';
CREATE UNIQUE INDEX IF NOT EXISTS products_barcode_unique
  ON products (barcode) WHERE barcode IS NOT NULL AND btrim(barcode) <> '';

-- Customer cards: short unique scannable codes (CT + 5 letters, e.g. CTKQZMR).
-- I and O are skipped so printed codes stay easy to read and type.
-- Loyalty points live on the customer row; the ledger keeps every change so a
-- balance can always be explained.
ALTER TABLE customers ADD COLUMN IF NOT EXISTS barcode VARCHAR(60);
ALTER TABLE customers ADD COLUMN IF NOT EXISTS points INTEGER NOT NULL DEFAULT 0;

-- A short human-readable card number printed on the membership card. It is
-- separate from the scannable CT barcode and must be 4 or 6 digits so the
-- shopkeeper can type it at the counter without a scanner.
ALTER TABLE customers ADD COLUMN IF NOT EXISTS card_no VARCHAR(6);
ALTER TABLE customers DROP CONSTRAINT IF EXISTS customers_card_no_format;
ALTER TABLE customers ADD CONSTRAINT customers_card_no_format
  CHECK (card_no IS NULL OR card_no = '' OR card_no ~ '^([0-9]{4}|[0-9]{6})$');
CREATE UNIQUE INDEX IF NOT EXISTS customers_card_no_unique
  ON customers (card_no) WHERE card_no IS NOT NULL AND btrim(card_no) <> '';

CREATE OR REPLACE FUNCTION customer_barcode_for_id(p_id bigint) RETURNS text AS $$
DECLARE
  alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  n bigint := p_id;
  out text := '';
  i int;
BEGIN
  FOR i IN 1..5 LOOP
    out := substr(alphabet, (n % 24)::int + 1, 1) || out;
    n := n / 24;
  END LOOP;
  RETURN 'CT' || out;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION random_customer_barcode() RETURNS text AS $$
DECLARE
  alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  code text;
BEGIN
  LOOP
    SELECT 'CT' || string_agg(substr(alphabet, 1 + floor(random() * 24)::int, 1), '' ORDER BY g)
      INTO code
      FROM generate_series(1, 5) AS g;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM customers WHERE barcode = code);
  END LOOP;
  RETURN code;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION assign_customer_barcode() RETURNS trigger AS $$
BEGIN
  IF NEW.barcode IS NULL OR btrim(NEW.barcode) = '' OR upper(btrim(NEW.barcode)) !~ '^CT[A-HJ-NP-Z]{5}$' THEN
    NEW.barcode := random_customer_barcode();
  ELSE
    NEW.barcode := upper(btrim(NEW.barcode));
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_assign_customer_barcode ON customers;
CREATE TRIGGER trg_assign_customer_barcode BEFORE INSERT ON customers
FOR EACH ROW EXECUTE FUNCTION assign_customer_barcode();

UPDATE customers
   SET barcode = customer_barcode_for_id(id)
 WHERE barcode IS NULL OR barcode !~ '^CT[A-HJ-NP-Z]{5}$';
ALTER TABLE customers DROP CONSTRAINT IF EXISTS customers_barcode_format;
ALTER TABLE customers ADD CONSTRAINT customers_barcode_format
  CHECK (barcode ~ '^CT[A-HJ-NP-Z]{5}$');
CREATE UNIQUE INDEX IF NOT EXISTS customers_barcode_unique
  ON customers (barcode) WHERE barcode IS NOT NULL AND btrim(barcode) <> '';
DROP SEQUENCE IF EXISTS customer_barcode_seq;

-- Net profit for the bill before returns. The value is item profit minus the
-- voucher and points discounts, so month-wide reports can read one column on
-- the sales table instead of joining every sale item. Returns stay on
-- sale_returns and are subtracted by the return date, which keeps a past
-- month's profit stable when an item is returned later.
ALTER TABLE sales ADD COLUMN IF NOT EXISTS profit NUMERIC(14,2);
ALTER TABLE sales ALTER COLUMN profit SET DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_sales_created_profit ON sales(created_at) INCLUDE (profit);

-- Points a bill earned, stored on the sale so edits, returns and deletes can
-- reverse exactly what was granted without replaying the whole history.
ALTER TABLE sales ADD COLUMN IF NOT EXISTS points_earned INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sales ADD COLUMN IF NOT EXISTS points_redeemed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sales ADD COLUMN IF NOT EXISTS points_discount NUMERIC(14,2) NOT NULL DEFAULT 0;
ALTER TABLE sales ADD COLUMN IF NOT EXISTS point_program_id INTEGER;

-- A point programme sets both halves of the deal: how much must be spent to
-- earn a point, and what one point is worth when it is redeemed. Programmes
-- are date-ranged; only one can cover any given day.
CREATE TABLE IF NOT EXISTS point_programs (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  earn_per NUMERIC(14,2) NOT NULL DEFAULT 100 CHECK (earn_per > 0),
  point_value NUMERIC(14,4) NOT NULL DEFAULT 1 CHECK (point_value >= 0),
  starts_on DATE,
  ends_on DATE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  notes TEXT,
  created_at TIMESTAMP DEFAULT LOCALTIMESTAMP,
  updated_at TIMESTAMP DEFAULT LOCALTIMESTAMP
);

ALTER TABLE sales DROP CONSTRAINT IF EXISTS sales_point_program_id_fkey;
ALTER TABLE sales ADD CONSTRAINT sales_point_program_id_fkey
  FOREIGN KEY (point_program_id) REFERENCES point_programs(id) ON DELETE SET NULL;

-- Points are held in FIFO lots so an old balance can keep its old value after
-- the shop changes the programme. A redemption walks the oldest lots first and
-- the discount is the sum of (points used × that lot's point_value).
CREATE TABLE IF NOT EXISTS customer_point_lots (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  program_id INTEGER REFERENCES point_programs(id) ON DELETE SET NULL,
  sale_id INTEGER,
  points INTEGER NOT NULL CHECK (points > 0),
  remaining INTEGER NOT NULL CHECK (remaining >= 0),
  point_value NUMERIC(14,4) NOT NULL DEFAULT 1 CHECK (point_value >= 0),
  earned_at TIMESTAMP DEFAULT LOCALTIMESTAMP,
  note TEXT
);
CREATE INDEX IF NOT EXISTS idx_customer_point_lots_fifo
  ON customer_point_lots(customer_id, earned_at, id) WHERE remaining > 0;

CREATE TABLE IF NOT EXISTS customer_points_ledger (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  sale_id INTEGER,
  program_id INTEGER REFERENCES point_programs(id) ON DELETE SET NULL,
  point_value NUMERIC(14,4),
  kind VARCHAR(20),
  change INTEGER NOT NULL,
  balance INTEGER NOT NULL,
  reason TEXT,
  created_at TIMESTAMP DEFAULT LOCALTIMESTAMP
);
ALTER TABLE customer_points_ledger ADD COLUMN IF NOT EXISTS program_id INTEGER
  REFERENCES point_programs(id) ON DELETE SET NULL;
ALTER TABLE customer_points_ledger ADD COLUMN IF NOT EXISTS point_value NUMERIC(14,4);
ALTER TABLE customer_points_ledger ADD COLUMN IF NOT EXISTS kind VARCHAR(20);

CREATE INDEX IF NOT EXISTS idx_customer_points_ledger_customer
  ON customer_points_ledger(customer_id, created_at DESC);
`;

const quoteIdent = (name) => `"${String(name).replace(/"/g, '""')}"`;

// Datetimes the shop itself types in (call-back reminders, expense dates,
// purchase dates) are already stored as shop-local wall-clock values, so the
// legacy shift below must leave them alone.
const USER_ENTERED_TIMESTAMPS = new Set([
  "call_notes.call_back_at",
  "expenses.date",
  "supplier_purchases.purchased_at"
]);

// Older versions of the app inherited whatever zone Postgres used (UTC on this
// machine), so the naive TIMESTAMP values they wrote are UTC wall-clock times.
// Now that connections run in the shop zone, move those legacy values once per
// database by re-interpreting them as UTC and rendering them in the shop zone.
async function migrateLegacyTimestampZone() {
  await pool.query(
    `CREATE TABLE IF NOT EXISTS app_migrations (
       name TEXT PRIMARY KEY,
       applied_at TIMESTAMP DEFAULT LOCALTIMESTAMP
     )`
  );
  const marker = "shop_timezone_shift_v1";
  const { rows: done } = await pool.query("SELECT 1 FROM app_migrations WHERE name = $1", [marker]);
  if (done.length > 0) return;

  const { rows: cols } = await pool.query(
    `SELECT table_name, column_name FROM information_schema.columns
      WHERE table_schema = 'public'
        AND data_type = 'timestamp without time zone'
        AND table_name <> 'app_migrations'`
  );
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const c of cols) {
      if (USER_ENTERED_TIMESTAMPS.has(`${c.table_name}.${c.column_name}`)) continue;
      const col = quoteIdent(c.column_name);
      await client.query(
        `UPDATE ${quoteIdent(c.table_name)}
            SET ${col} = (${col} AT TIME ZONE 'UTC') AT TIME ZONE $1
          WHERE ${col} IS NOT NULL`,
        [SHOP_TZ]
      );
    }
    await client.query("INSERT INTO app_migrations (name) VALUES ($1)", [marker]);
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}

// Seed a sensible default programme on a fresh database, then move any points
// that were earned before programmes existed into a single legacy lot worth
// Rs 1 each. The marker keeps the backfill from running twice.
async function ensurePointPrograms() {
  const { rows: countRows } = await pool.query("SELECT COUNT(*)::int AS n FROM point_programs");
  if (countRows[0].n === 0) {
    await pool.query(
      `INSERT INTO point_programs (name, earn_per, point_value, starts_on, notes)
       VALUES ('Standard Points', 100, 1, CURRENT_DATE,
               'Default programme: Rs 100 spent earns 1 point, 1 point is worth Rs 1')`
    );
  }

  const marker = "customer_point_lots_backfill_v1";
  const { rows: done } = await pool.query("SELECT 1 FROM app_migrations WHERE name = $1", [marker]);
  if (done.length > 0) return;

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `INSERT INTO customer_point_lots
         (customer_id, program_id, points, remaining, point_value, earned_at, note)
       SELECT c.id, NULL, c.points, c.points, 1, LOCALTIMESTAMP,
              'Migrated from existing balance'
         FROM customers c
        WHERE c.points > 0
          AND NOT EXISTS (
            SELECT 1 FROM customer_point_lots l WHERE l.customer_id = c.id
          )`
    );
    await client.query("INSERT INTO app_migrations (name) VALUES ($1)", [marker]);
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}

// Reports use the denormalised sales.profit column only after every existing
// bill has been backfilled. Until then they fall back to the old live
// calculation, so a half-finished rollout never shows wrong numbers.
let salesProfitReady = false;

export function isSalesProfitReady() {
  return salesProfitReady;
}

// Recompute the stored profit for one or more bills. This is the single place
// that knows the definition: item profit minus voucher discount minus points
// discount. Returns are intentionally not included here; reports subtract them
// by return date so a later return does not rewrite an earlier month.
export async function recalcSaleProfits(client, saleIds) {
  const ids = [...new Set((saleIds || []).map(Number).filter((id) => Number.isInteger(id) && id > 0))];
  if (ids.length === 0) return 0;
  const { rowCount } = await client.query(
    `UPDATE sales s
        SET profit = COALESCE((SELECT SUM(si.profit) FROM sale_items si WHERE si.sale_id = s.id), 0)
                   - COALESCE((SELECT SUM(vu.discount_applied) FROM voucher_uses vu WHERE vu.bill_id = s.id), 0)
                   - COALESCE(s.points_discount, 0)
      WHERE s.id = ANY($1::int[])`,
    [ids]
  );
  return rowCount;
}

export async function recalcSaleProfit(client, saleId) {
  return recalcSaleProfits(client, [saleId]);
}

async function enforceSalesProfitNotNull() {
  const { rows } = await pool.query("SELECT 1 FROM sales WHERE profit IS NULL LIMIT 1");
  if (rows.length > 0) return false;
  try {
    // Give new bills a safe value before the CHECK starts enforcing it. The
    // application recalculates the real value in the same transaction; the
    // default only covers the instant between INSERT and that recalculation.
    await pool.query("ALTER TABLE sales ALTER COLUMN profit SET DEFAULT 0");
    // Validate a CHECK first, then SET NOT NULL. Postgres can use the valid
    // check to avoid a second full-table scan, and VALIDATE itself only takes
    // a SHARE UPDATE EXCLUSIVE lock instead of blocking all writes.
    await pool.query("ALTER TABLE sales DROP CONSTRAINT IF EXISTS sales_profit_not_null");
    await pool.query(
      "ALTER TABLE sales ADD CONSTRAINT sales_profit_not_null CHECK (profit IS NOT NULL) NOT VALID"
    );
    await pool.query("ALTER TABLE sales VALIDATE CONSTRAINT sales_profit_not_null");
    await pool.query("ALTER TABLE sales ALTER COLUMN profit SET NOT NULL");
    await pool.query("ALTER TABLE sales DROP CONSTRAINT IF EXISTS sales_profit_not_null");
    return true;
  } catch (e) {
    console.warn(`Could not mark sales.profit NOT NULL yet: ${e.message}`);
    return false;
  }
}

// Fill sales.profit for an upgraded database. The first boot after the
// migration may have millions of old bills, so this runs in small batches and
// resumes from wherever it stopped if the server is restarted.
export async function backfillSalesProfit({ batchSize = 2000 } = {}) {
  if (salesProfitReady) return { updated: 0, complete: true };
  const size = Math.max(100, Math.min(10000, Number(batchSize) || 2000));
  let updated = 0;
  let batches = 0;
  let lastId = 0;
  for (;;) {
    const { rows } = await pool.query(
      `WITH batch AS MATERIALIZED (
         SELECT id FROM sales WHERE profit IS NULL AND id > $1 ORDER BY id LIMIT $2
       )
       UPDATE sales s
          SET profit = COALESCE((SELECT SUM(si.profit) FROM sale_items si WHERE si.sale_id = s.id), 0)
                     - COALESCE((SELECT SUM(vu.discount_applied) FROM voucher_uses vu WHERE vu.bill_id = s.id), 0)
                     - COALESCE(s.points_discount, 0)
         FROM batch
        WHERE s.id = batch.id
        RETURNING s.id`,
      [lastId, size]
    );
    if (rows.length === 0) break;
    updated += rows.length;
    lastId = rows.reduce((max, row) => Math.max(max, Number(row.id)), lastId);
    batches += 1;
    if (batches % 10 === 0) {
      console.log(`Sales profit backfill: ${updated} bills so far...`);
    }
    await new Promise((resolve) => setImmediate(resolve));
  }
  const complete = await enforceSalesProfitNotNull();
  if (complete) salesProfitReady = true;
  return { updated, complete };
}

// Invoice numbers are allocated from a one-row counter instead of scanning the
// sales table for MAX() on every bill. Seed it once from the highest existing
// INV number so an upgraded database keeps counting where it left off.
async function ensureInvoiceCounter() {
  const { rows: done } = await pool.query("SELECT 1 FROM invoice_counters WHERE name = $1", ["INV-"]);
  if (done.length > 0) return;
  const { rows: [maxRow] } = await pool.query(
    `SELECT COALESCE(MAX(CASE WHEN invoice_no ~ '^INV-[0-9]+$'
                              THEN SUBSTRING(invoice_no FROM 5)::BIGINT ELSE 0 END), 0) AS max_no
       FROM sales`
  );
  await pool.query(
    `INSERT INTO invoice_counters (name, value, width)
     VALUES ('INV-', $1, 4)
     ON CONFLICT (name) DO NOTHING`,
    [Number(maxRow.max_no) || 0]
  );
}

// Sales are grouped by calendar day, matching DAY_CLOSE_HOUR in api.js.
// Keeping the expression in SQL lets the summary trigger use exactly the same
// boundary as the sales list without duplicating the rule in JS.
const PERFORMANCE_CASHES_SQL = `
CREATE OR REPLACE FUNCTION business_day(ts TIMESTAMP) RETURNS DATE AS $$
  SELECT COALESCE(ts, LOCALTIMESTAMP)::date;
$$ LANGUAGE SQL STABLE;

CREATE OR REPLACE FUNCTION sync_product_stock() RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO product_stock (product_id, stock)
    VALUES (NEW.product_id, NEW.remaining)
    ON CONFLICT (product_id) DO UPDATE
      SET stock = product_stock.stock + EXCLUDED.stock,
          updated_at = LOCALTIMESTAMP;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.product_id IS DISTINCT FROM OLD.product_id THEN
      UPDATE product_stock
         SET stock = stock - OLD.remaining, updated_at = LOCALTIMESTAMP
       WHERE product_id = OLD.product_id;
      INSERT INTO product_stock (product_id, stock)
      VALUES (NEW.product_id, NEW.remaining)
      ON CONFLICT (product_id) DO UPDATE
        SET stock = product_stock.stock + EXCLUDED.stock,
            updated_at = LOCALTIMESTAMP;
    ELSIF NEW.remaining IS DISTINCT FROM OLD.remaining THEN
      UPDATE product_stock
         SET stock = stock + (NEW.remaining - OLD.remaining),
             updated_at = LOCALTIMESTAMP
       WHERE product_id = NEW.product_id;
    END IF;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE product_stock
       SET stock = stock - OLD.remaining, updated_at = LOCALTIMESTAMP
     WHERE product_id = OLD.product_id;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS product_packs_stock_sync ON product_packs;
CREATE TRIGGER product_packs_stock_sync
AFTER INSERT OR UPDATE OR DELETE ON product_packs
FOR EACH ROW EXECUTE FUNCTION sync_product_stock();

CREATE OR REPLACE FUNCTION sync_sales_daily_summary() RETURNS TRIGGER AS $$
DECLARE
  old_day DATE;
  new_day DATE;
  old_profit NUMERIC;
  new_profit NUMERIC;
BEGIN
  IF TG_OP = 'INSERT' THEN
    new_day := business_day(NEW.created_at);
    INSERT INTO sales_daily_summary (day, sales_count, total, paid, outstanding, profit)
    VALUES (new_day, 1, NEW.total, NEW.paid, NEW.total - NEW.paid, COALESCE(NEW.profit, 0))
    ON CONFLICT (day) DO UPDATE SET
      sales_count = sales_daily_summary.sales_count + 1,
      total = sales_daily_summary.total + EXCLUDED.total,
      paid = sales_daily_summary.paid + EXCLUDED.paid,
      outstanding = sales_daily_summary.outstanding + EXCLUDED.outstanding,
      profit = sales_daily_summary.profit + EXCLUDED.profit,
      updated_at = LOCALTIMESTAMP;
    RETURN NULL;
  END IF;

  IF TG_OP = 'DELETE' THEN
    old_day := business_day(OLD.created_at);
    old_profit := COALESCE(OLD.profit, 0);
    INSERT INTO sales_daily_summary (day) VALUES (old_day) ON CONFLICT (day) DO NOTHING;
    UPDATE sales_daily_summary SET
      sales_count = sales_count - 1,
      total = total - OLD.total,
      paid = paid - OLD.paid,
      outstanding = outstanding - (OLD.total - OLD.paid),
      profit = profit - old_profit,
      updated_at = LOCALTIMESTAMP
    WHERE day = old_day;
    RETURN NULL;
  END IF;

  old_day := business_day(OLD.created_at);
  new_day := business_day(NEW.created_at);
  old_profit := COALESCE(OLD.profit, 0);
  new_profit := COALESCE(NEW.profit, 0);

  IF old_day = new_day THEN
    UPDATE sales_daily_summary SET
      total = total + (NEW.total - OLD.total),
      paid = paid + (NEW.paid - OLD.paid),
      outstanding = outstanding + ((NEW.total - NEW.paid) - (OLD.total - OLD.paid)),
      profit = profit + (new_profit - old_profit),
      updated_at = LOCALTIMESTAMP
    WHERE day = new_day;
  ELSE
    INSERT INTO sales_daily_summary (day) VALUES (old_day) ON CONFLICT (day) DO NOTHING;
    UPDATE sales_daily_summary SET
      sales_count = sales_count - 1,
      total = total - OLD.total,
      paid = paid - OLD.paid,
      outstanding = outstanding - (OLD.total - OLD.paid),
      profit = profit - old_profit,
      updated_at = LOCALTIMESTAMP
    WHERE day = old_day;
    INSERT INTO sales_daily_summary (day, sales_count, total, paid, outstanding, profit)
    VALUES (new_day, 1, NEW.total, NEW.paid, NEW.total - NEW.paid, new_profit)
    ON CONFLICT (day) DO UPDATE SET
      sales_count = sales_daily_summary.sales_count + 1,
      total = sales_daily_summary.total + EXCLUDED.total,
      paid = sales_daily_summary.paid + EXCLUDED.paid,
      outstanding = sales_daily_summary.outstanding + EXCLUDED.outstanding,
      profit = sales_daily_summary.profit + EXCLUDED.profit,
      updated_at = LOCALTIMESTAMP;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS sales_daily_summary_sync ON sales;
CREATE TRIGGER sales_daily_summary_sync
AFTER INSERT OR UPDATE OR DELETE ON sales
FOR EACH ROW EXECUTE FUNCTION sync_sales_daily_summary();

CREATE OR REPLACE FUNCTION sync_sale_returns_daily_summary() RETURNS TRIGGER AS $$
DECLARE
  old_day DATE;
  new_day DATE;
  old_profit NUMERIC;
  new_profit NUMERIC;
BEGIN
  IF TG_OP = 'INSERT' THEN
    new_day := business_day(NEW.created_at);
    new_profit := COALESCE(NEW.profit, 0);
    INSERT INTO sales_daily_summary (day) VALUES (new_day) ON CONFLICT (day) DO NOTHING;
    UPDATE sales_daily_summary
       SET profit = profit - new_profit, updated_at = LOCALTIMESTAMP
     WHERE day = new_day;
    RETURN NULL;
  END IF;

  IF TG_OP = 'DELETE' THEN
    old_day := business_day(OLD.created_at);
    old_profit := COALESCE(OLD.profit, 0);
    INSERT INTO sales_daily_summary (day) VALUES (old_day) ON CONFLICT (day) DO NOTHING;
    UPDATE sales_daily_summary
       SET profit = profit + old_profit, updated_at = LOCALTIMESTAMP
     WHERE day = old_day;
    RETURN NULL;
  END IF;

  old_day := business_day(OLD.created_at);
  new_day := business_day(NEW.created_at);
  old_profit := COALESCE(OLD.profit, 0);
  new_profit := COALESCE(NEW.profit, 0);
  IF old_day = new_day THEN
    UPDATE sales_daily_summary
       SET profit = profit + (old_profit - new_profit), updated_at = LOCALTIMESTAMP
     WHERE day = new_day;
  ELSE
    UPDATE sales_daily_summary
       SET profit = profit + old_profit, updated_at = LOCALTIMESTAMP
     WHERE day = old_day;
    INSERT INTO sales_daily_summary (day) VALUES (new_day) ON CONFLICT (day) DO NOTHING;
    UPDATE sales_daily_summary
       SET profit = profit - new_profit, updated_at = LOCALTIMESTAMP
     WHERE day = new_day;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS sale_returns_daily_summary_sync ON sale_returns;
CREATE TRIGGER sale_returns_daily_summary_sync
AFTER INSERT OR UPDATE OR DELETE ON sale_returns
FOR EACH ROW EXECUTE FUNCTION sync_sale_returns_daily_summary();
`;

async function ensurePerformanceCaches() {
  await pool.query(PERFORMANCE_CASHES_SQL);

  const productMarker = "product_stock_backfill_v1";
  const { rows: productDone } = await pool.query(
    "SELECT 1 FROM app_migrations WHERE name = $1",
    [productMarker]
  );
  if (productDone.length === 0) {
    await pool.query(
      `INSERT INTO product_stock (product_id, stock)
       SELECT p.id, COALESCE(SUM(pp.remaining), 0)
         FROM products p
         LEFT JOIN product_packs pp ON pp.product_id = p.id
        GROUP BY p.id
       ON CONFLICT (product_id) DO UPDATE
         SET stock = EXCLUDED.stock, updated_at = LOCALTIMESTAMP`
    );
    await pool.query("INSERT INTO app_migrations (name) VALUES ($1)", [productMarker]);
  }

  const summaryMarker = "sales_daily_summary_backfill_v2";
  const { rows: summaryDone } = await pool.query(
    "SELECT 1 FROM app_migrations WHERE name = $1",
    [summaryMarker]
  );
  if (summaryDone.length === 0) {
    await pool.query(
      `DELETE FROM sales_daily_summary;
       WITH s AS (
         SELECT business_day(created_at) AS day,
                COUNT(*)::int AS sales_count,
                COALESCE(SUM(total), 0) AS total,
                COALESCE(SUM(paid), 0) AS paid,
                COALESCE(SUM(total - paid), 0) AS outstanding,
                COALESCE(SUM(profit), 0) AS profit
           FROM sales
          GROUP BY 1
       ), r AS (
         SELECT business_day(created_at) AS day, COALESCE(SUM(profit), 0) AS profit
           FROM sale_returns
          GROUP BY 1
       ), days AS (
         SELECT day FROM s UNION SELECT day FROM r
       )
       INSERT INTO sales_daily_summary (day, sales_count, total, paid, outstanding, profit)
       SELECT d.day,
              COALESCE(s.sales_count, 0),
              COALESCE(s.total, 0),
              COALESCE(s.paid, 0),
              COALESCE(s.outstanding, 0),
              COALESCE(s.profit, 0) - COALESCE(r.profit, 0)
         FROM days d
         LEFT JOIN s ON s.day = d.day
         LEFT JOIN r ON r.day = d.day
       ON CONFLICT (day) DO UPDATE SET
         sales_count = EXCLUDED.sales_count,
         total = EXCLUDED.total,
         paid = EXCLUDED.paid,
         outstanding = EXCLUDED.outstanding,
         profit = EXCLUDED.profit,
         updated_at = LOCALTIMESTAMP`
    );
    await pool.query("ANALYZE sales_daily_summary");
    await pool.query("INSERT INTO app_migrations (name) VALUES ($1)", [summaryMarker]);
  }
  await pool.query("ANALYZE product_stock");
}

async function migrateWeightBarcodes() {
  const { rows } = await pool.query(
    `SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = 'product_weight_barcodes'`
  );
  if (!rows.length) return;
  await pool.query(
    `INSERT INTO weight_barcodes (weight_g, barcode, copies)
     SELECT weight_g,
            'WT:' || trim(trailing '.' from trim(trailing '0' from to_char(weight_g, 'FM999999999990.000'))),
            MAX(copies)
     FROM product_weight_barcodes
     GROUP BY weight_g
     ON CONFLICT (barcode) DO NOTHING`
  );
  await pool.query("DROP TABLE product_weight_barcodes");
}

async function migrateVoucherCodeLength() {
  const { rows } = await pool.query(
    `SELECT character_maximum_length
       FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'vouchers' AND column_name = 'code'`
  );
  if (Number(rows[0]?.character_maximum_length) < 6) {
    await pool.query("ALTER TABLE vouchers ALTER COLUMN code TYPE VARCHAR(6)");
  }
}

async function migrateSaleLineTotals() {
  const marker = "sale_line_totals_backfill_v1";
  const { rows: done } = await pool.query("SELECT 1 FROM app_migrations WHERE name = $1", [marker]);
  if (done.length) return;
  await pool.query(
    `UPDATE sale_items
        SET line_total = ROUND(COALESCE(unit_price, 0) * COALESCE(qty, 0), 2)
      WHERE COALESCE(line_total, 0) = 0 AND COALESCE(unit_price, 0) <> 0`
  );
  const { rows: salesCols } = await pool.query(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'sales' AND column_name IN ('subtotal', 'tax')`
  );
  const hasSubtotal = salesCols.some((r) => r.column_name === "subtotal");
  const hasTax = salesCols.some((r) => r.column_name === "tax");
  if (hasSubtotal && hasTax) {
    await pool.query(
      `UPDATE sales s
          SET subtotal = COALESCE((SELECT SUM(si.line_total) FROM sale_items si WHERE si.sale_id = s.id), 0),
              tax = COALESCE((SELECT SUM(si.tax_amt) FROM sale_items si WHERE si.sale_id = s.id), 0)
        WHERE COALESCE(s.subtotal, 0) = 0`
    );
  }
  await pool.query("INSERT INTO app_migrations (name) VALUES ($1)", [marker]);
}

async function migrateProductHsnFromPurchases() {
  const marker = "product_hsn_from_purchases_v1";
  const { rows: done } = await pool.query("SELECT 1 FROM app_migrations WHERE name = $1", [marker]);
  if (done.length) return;
  await pool.query(
    `UPDATE products p
        SET hsn_code = latest.hsn_code
       FROM (
         SELECT DISTINCT ON (spi.product_id)
                spi.product_id,
                BTRIM(spi.hsn_code) AS hsn_code
           FROM supplier_purchase_items spi
          WHERE spi.product_id IS NOT NULL
            AND BTRIM(COALESCE(spi.hsn_code, '')) <> ''
          ORDER BY spi.product_id, spi.id DESC
       ) latest
      WHERE p.id = latest.product_id
        AND BTRIM(COALESCE(p.hsn_code, '')) = ''`
  );
  await pool.query("INSERT INTO app_migrations (name) VALUES ($1)", [marker]);
}

export async function initSchema({ reset = false } = {}) {
  if (reset) await pool.query(DROP_TABLES);
  await pool.query(SCHEMA);
  await pool.query(
    `CREATE TABLE IF NOT EXISTS app_migrations (
       name TEXT PRIMARY KEY,
       applied_at TIMESTAMP DEFAULT LOCALTIMESTAMP
     )`
  );
  await migrateVoucherCodeLength();
  await migrateSaleLineTotals();
  await migrateWeightBarcodes();
  await migrateLegacyTimestampZone();
  await migrateProductHsnFromPurchases();
  await ensurePointPrograms();
  await ensureInvoiceCounter();
  await ensurePerformanceCaches();
  const { rows: [profitCol] } = await pool.query(
    `SELECT is_nullable FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'sales' AND column_name = 'profit'`
  );
  salesProfitReady = profitCol?.is_nullable === "NO";
}

// Searches use `ILIKE '%term%'`, which a normal B-tree index cannot serve. The
// pg_trgm extension makes those scans fast even when the catalogue grows to
// tens of thousands of rows. It is created separately from SCHEMA because a
// restricted PostgreSQL user may not be allowed to install extensions -- that
// must never stop the app from starting.
export async function ensureSearchIndexes() {
  try {
    await pool.query("CREATE EXTENSION IF NOT EXISTS pg_trgm");
  } catch (e) {
    console.warn(`pg_trgm unavailable; skipping fuzzy search indexes (${e.message})`);
    return;
  }

  const statements = [
    "CREATE INDEX IF NOT EXISTS idx_products_name_trgm ON products USING gin (name gin_trgm_ops)",
    "CREATE INDEX IF NOT EXISTS idx_products_sku_trgm ON products USING gin (sku gin_trgm_ops)",
    "CREATE INDEX IF NOT EXISTS idx_products_hsn_trgm ON products USING gin (hsn_code gin_trgm_ops)",
    "CREATE INDEX IF NOT EXISTS idx_categories_name_trgm ON categories USING gin (name gin_trgm_ops)",
    "CREATE INDEX IF NOT EXISTS idx_subcategories_name_trgm ON subcategories USING gin (name gin_trgm_ops)",
    "CREATE INDEX IF NOT EXISTS idx_customers_name_trgm ON customers USING gin (name gin_trgm_ops)",
    "CREATE INDEX IF NOT EXISTS idx_customers_phone_trgm ON customers USING gin (phone gin_trgm_ops)",
    "CREATE INDEX IF NOT EXISTS idx_suppliers_name_trgm ON suppliers USING gin (name gin_trgm_ops)",
    "CREATE INDEX IF NOT EXISTS idx_products_barcode_lower ON products (LOWER(barcode))",
    "CREATE INDEX IF NOT EXISTS idx_customers_barcode_lower ON customers (LOWER(barcode))",
    "CREATE INDEX IF NOT EXISTS idx_sales_invoice_trgm ON sales USING gin (invoice_no gin_trgm_ops)",
    "CREATE INDEX IF NOT EXISTS idx_sales_customer_created ON sales(customer_id, created_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_sales_profit_null ON sales (id) WHERE profit IS NULL"
  ];

  for (const sql of statements) {
    try {
      await pool.query(sql);
    } catch (e) {
      console.warn(`Could not create search index: ${e.message}`);
    }
  }
}

export async function mergeDuplicateProducts() {
  const groups = await pool.query(
    `SELECT lower(regexp_replace(trim(name), '\s{2,}', ' ', 'g')) AS norm,
            array_agg(id ORDER BY id) AS ids
     FROM products
     GROUP BY 1
     HAVING COUNT(*) > 1`
  );

  for (const g of groups.rows) {
    const ids = g.ids;
    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const { rows: prods } = await client.query(
        "SELECT id, stock FROM products WHERE id = ANY($1::int[])",
        [ids]
      );
      let primaryId = prods[0].id;
      let maxStock = Number(prods[0].stock) || 0;
      for (const p of prods) {
        const st = Number(p.stock) || 0;
        if (st > maxStock) {
          maxStock = st;
          primaryId = p.id;
        }
      }
      const dups = ids.filter((i) => i !== primaryId);

      for (const d of dups) {
        await client.query("UPDATE supplier_purchase_items SET product_id = $1 WHERE product_id = $2", [primaryId, d]);
        await client.query("UPDATE product_packs SET product_id = $1 WHERE product_id = $2", [primaryId, d]);
        await client.query("UPDATE sale_items SET product_id = $1 WHERE product_id = $2", [primaryId, d]);
      }

      await client.query(
        `UPDATE products SET
           stock = (SELECT COALESCE(SUM(stock), 0) FROM products WHERE id = ANY($2::int[])),
           selling_price = COALESCE(
             (SELECT MAX(selling_price) FROM products WHERE id = ANY($2::int[]) AND selling_price > 0),
             selling_price
           )
         WHERE id = $1`,
        [primaryId, ids]
      );

      await client.query("DELETE FROM products WHERE id = ANY($1::int[])", [dups]);
      await client.query("COMMIT");
      console.log(`Merged duplicate product "${g.norm}" → product #${primaryId}`);
    } catch (e) {
      await client.query("ROLLBACK");
      console.error(`Failed merging product "${g.norm}":`, e.message);
    } finally {
      client.release();
    }
  }
}

const MEASURING_UNITS = [
  ["Kilogram", "kg", "weight", "kg", 1],
  ["Gram", "g", "weight", "kg", 0.001],
  ["Milligram", "mg", "weight", "kg", 0.000001],
  ["Quintal", "qtl", "weight", "kg", 100],
  ["Metric Ton", "mt", "weight", "kg", 1000],
  ["Pound", "lb", "weight", "kg", 0.453592],
  ["Ounce", "oz", "weight", "kg", 0.0283495],
  ["Tola", "tola", "weight", "kg", 0.0116638],
  ["Pav", "pav", "weight", "kg", 0.125],
  ["250 Gram", "250g", "weight", "kg", 0.25],
  ["500 Gram", "500g", "weight", "kg", 0.5],
  ["Litre", "L", "volume", "L", 1],
  ["Millilitre", "ml", "volume", "L", 0.001],
  ["Gallon", "gal", "volume", "L", 3.78541],
  ["Quart", "qt", "volume", "L", 0.946353],
  ["Pint", "pt", "volume", "L", 0.473176],
  ["Fluid Ounce", "fl oz", "volume", "L", 0.0295735],
  ["Cup", "cup", "volume", "L", 0.236588],
  ["Tablespoon", "tbsp", "volume", "L", 0.0147868],
  ["Teaspoon", "tsp", "volume", "L", 0.00492892],
  ["Centimetre", "cm", "length", "m", 0.01],
  ["Millimetre", "mm", "length", "m", 0.001],
  ["Metre", "m", "length", "m", 1],
  ["Inch", "in", "length", "m", 0.0254],
  ["Foot", "ft", "length", "m", 0.3048],
  ["Yard", "yd", "length", "m", 0.9144],
  ["Piece", "pc", "count", null, 1],
  ["Packet", "pkt", "count", null, 1],
  ["Box", "box", "count", null, 1],
  ["Carton", "ctn", "count", null, 1],
  ["Bag", "bag", "count", null, 1],
  ["Bottle", "btl", "count", null, 1],
  ["Can", "can", "count", null, 1],
  ["Cane", "cane", "count", null, 1],
  ["Dozen", "doz", "count", null, 12],
  ["Pair", "pair", "count", null, 2],
  ["Set", "set", "count", null, 1],
  ["Roll", "roll", "count", null, 1],
  ["Bundle", "bdl", "count", null, 1],
  ["Sack", "sack", "count", null, 1],
  ["Tin", "tin", "count", null, 1],
  ["Jar", "jar", "count", null, 1],
  ["Pouch", "pouch", "count", null, 1],
  ["Bar", "bar", "count", null, 1],
  ["Sheet", "sheet", "count", null, 1]
];

const CATEGORIES = [
  { name: "Groceries", description: "Daily kitchen essentials and staple foods.", stars: 5, subs: ["Rice & Grains", "Flour", "Cooking Oil", "Dairy", "Sugar & Salt"] },
  { name: "Beverages", description: "Tea, coffee, soft drinks and juices.", stars: 4, subs: ["Tea & Coffee", "Soft Drinks", "Water", "Juices"] },
  { name: "Snacks", description: "Chips, biscuits and treats for every craving.", stars: 4, subs: ["Chips", "Biscuits", "Chocolate", "Nuts"] },
  { name: "Household", description: "Cleaning and home care products.", stars: 3, subs: ["Cleaning", "Laundry", "Kitchen"] },
  { name: "Personal Care", description: "Hygiene and grooming essentials.", stars: 4, subs: ["Oral Care", "Hair Care", "Bath & Body"] },
  { name: "Stationery", description: "School and office supplies.", stars: 3, subs: ["Notebooks", "Pens & Pencils"] },
  { name: "Electronics", description: "Small electricals and accessories.", stars: 3, subs: ["Lighting", "Electricals"] }
];

const PRODUCTS = [
  ["Basmati Rice", "G-001", "Groceries", "Rice & Grains", "kg", "kg", 1050, 1350, 0, 15, "HS-1001", "Fine long-grain basmati rice"],
  ["Sugar", "G-002", "Groceries", "Sugar & Salt", "kg", "kg", 125, 155, 0, 40, "HS-1002", "Refined white sugar"],
  ["Cooking Oil", "G-003", "Groceries", "Cooking Oil", "pkt", "L", 1650, 1890, 0, 10, "HS-1003", "Premium cooking oil"],
  ["Wheat Flour", "G-004", "Groceries", "Flour", "kg", "kg", 950, 1180, 0, 8, "HS-1004", "Fine milled wheat flour"],
  ["Milk Powder", "G-005", "Groceries", "Dairy", "pack", "g", 780, 940, 0, 6, "HS-1005", "Full cream milk powder"],
  ["Green Tea", "B-001", "Beverages", "Tea & Coffee", "pack", "g", 420, 540, 0, 12, "HS-2001", "Premium loose green tea"],
  ["Cola", "B-002", "Beverages", "Soft Drinks", "btl", "L", 130, 175, 0, 30, "HS-2002", "Carbonated cola"],
  ["Mineral Water", "B-003", "Beverages", "Water", "btl", "L", 55, 75, 0, 60, "HS-2003", "Packaged drinking water"],
  ["Instant Coffee", "B-004", "Beverages", "Tea & Coffee", "jar", "g", 360, 460, 0, 8, "HS-2004", "Instant coffee granules"],
  ["Fruit Juice", "B-005", "Beverages", "Juices", "pkt", "L", 190, 245, 0, 20, "HS-2005", "Mixed fruit juice"],
  ["Potato Chips", "S-001", "Snacks", "Chips", "pkt", "g", 85, 120, 0, 40, "HS-3001", "Salted potato chips"],
  ["Biscuits", "S-002", "Snacks", "Biscuits", "pack", "pack", 140, 185, 0, 24, "HS-3002", "Cream biscuits family pack"],
  ["Chocolate Bar", "S-003", "Snacks", "Chocolate", "pcs", "g", 110, 150, 0, 50, "HS-3003", "Milk chocolate bar"],
  ["Peanuts", "S-004", "Snacks", "Nuts", "pack", "g", 230, 295, 0, 12, "HS-3004", "Roasted & salted peanuts"],
  ["Dishwash Liquid", "H-001", "Household", "Cleaning", "btl", "ml", 160, 215, 0, 10, "HS-4001", "Lemon scented dishwash"],
  ["Detergent Powder", "H-002", "Household", "Laundry", "pack", "kg", 190, 250, 0, 12, "HS-4002", "Washing detergent powder"],
  ["Floor Cleaner", "H-003", "Household", "Cleaning", "btl", "L", 175, 230, 0, 8, "HS-4003", "Pine floor cleaner"],
  ["Toothpaste", "P-001", "Personal Care", "Oral Care", "tube", "g", 150, 195, 0, 20, "HS-5001", "Herbal toothpaste"],
  ["Shampoo", "P-002", "Personal Care", "Hair Care", "btl", "ml", 260, 340, 0, 10, "HS-5002", "Nourishing shampoo"],
  ["Soap", "P-003", "Personal Care", "Bath & Body", "pack", "pack", 180, 240, 0, 15, "HS-5003", "Bath soaps value pack"],
  ["Notebook", "ST-001", "Stationery", "Notebooks", "pcs", "pc", 90, 130, 0, 20, "HS-6001", "Spiral bound notebook"],
  ["Gel Pen", "ST-002", "Stationery", "Pens & Pencils", "pack", "pc", 85, 120, 0, 25, "HS-6002", "Pack of 10 gel pens"],
  ["LED Bulb", "E-001", "Electronics", "Lighting", "pcs", "pc", 180, 260, 0, 8, "HS-7001", "9W LED bulb"],
  ["Extension Board", "E-002", "Electronics", "Electricals", "pcs", "pc", 550, 720, 0, 4, "HS-7002", "4-outlet extension board"]
];

const SUPPLIERS = [
  { name: "Al-Noor Trading Co.", company: "Al-Noor Trading (Pvt) Ltd", contact: "Imran Ahmed", phone: "0300-1234567", email: "alnoor@example.com", address: "Shop #12, Grain Market, Saddar", detail: "Wholesale grocery supplier.", products: "Rice, flour, cooking oil, sugar" },
  { name: "Pak Foods Wholesale", company: "Pak Foods Distribution (Pvt) Ltd", contact: "Sana Malik", phone: "0321-9876543", email: "pakfoods@example.com", address: "Plot 5, Industrial Area", detail: "Bulk foods distributor.", products: "Flour, dairy, packaged foods" },
  { name: "City Hardware & General", company: "City Hardware & General Store", contact: "Rashid Khan", phone: "0333-5551212", email: "cityhardware@example.com", address: "Main Bazaar, Civil Lines", detail: "Hardware and general store supplies.", products: "Tools, cleaning items, plastics" },
  { name: "Prime Distributors", company: "Prime Distributors (Pvt) Ltd", contact: "Ayesha Siddiqui", phone: "0345-1112233", email: "prime@example.com", address: "Warehouse 3, Port Road", detail: "FMCG brand distributor.", products: "Beverages, snacks, personal care" },
  { name: "Sunrise Beverages", company: "Sunrise Beverages Co.", contact: "Bilal Hussain", phone: "0311-4445566", email: "sunrise@example.com", address: "22-A, Mehran Chowk", detail: "Cold drinks and juices distributor.", products: "Soft drinks, water, juices" },
  { name: "Metro Household", company: "Metro Household Supplies (Pvt) Ltd", contact: "Farah Naz", phone: "0322-7778899", email: "metro@example.com", address: "Shopping Mall, Block C", detail: "Household and cleaning products.", products: "Detergents, cleaners, kitchenware" }
];

const CUSTOMERS = [
  ["Ahmed Raza", "0301-1112233", "raza@gmail.com", "House 4, Street 7, Gulshan", 0],
  ["Fatima Noor", "0302-2223344", "fatima.noor@gmail.com", "Flat 8, Bahria Tower", 30000],
  ["Muhammad Usman", "0303-3334455", "usman@outlook.com", "House 12, Phase 3, DHA", 0],
  ["Zainab Ali", "0304-4445566", "zainab.ali@gmail.com", "Apt 15, Eden Residency", 20000],
  ["Hamza Sheikh", "0305-5556677", "hamza.s@gmail.com", "House 22, Model Town", 0],
  ["Ayesha Begum", "0306-6667788", "ayesha.b@gmail.com", "Street 3, Liaquatabad", 50000],
  ["Omar Farooq", "0307-7778899", "omar.f@gmail.com", "Plot 9, Nazimabad", 0],
  ["Sara Khan", "0308-8889900", "sara.khan@gmail.com", "House 2, Clifton Block 5", 25000]
];

const ASSETS = [
  ["Refrigerator (Display)", "Equipment", "2023-06-15", 85000, 68000, "Good", "Main floor"],
  ["Frozen Section Freezer", "Equipment", "2022-11-02", 120000, 90000, "Good", "Back wall"],
  ["POS Machine Terminal", "Electronics", "2024-01-20", 45000, 40000, "Good", "Counter"],
  ["Weighing Scale", "Equipment", "2023-03-10", 18000, 14000, "Good", "Counter"],
  ["Delivery Van", "Vehicle", "2021-09-30", 750000, 520000, "Fair", "Parking"],
  ["Cash Register", "Electronics", "2023-08-05", 15000, 11000, "Good", "Counter"],
  ["Cart / Baskets Set", "Furniture", "2022-05-18", 25000, 15000, "Fair", "Storefront"],
  ["Shelving Racks", "Furniture", "2022-04-12", 95000, 70000, "Good", "Throughout store"]
];

const EXPENSES = [
  ["Rent", 25000, "Monthly shop rent", "bank", 30],
  ["Utilities", 8500, "Electricity bill", "bank", 28],
  ["Utilities", 3200, "Internet + phone bill", "card", 25],
  ["Salaries", 35000, "Staff salaries", "bank", 28],
  ["Salaries", 18000, "Helper salary", "cash", 28],
  ["Transport", 5000, "Delivery fuel", "cash", 20],
  ["Transport", 3500, "Supplier pickup fare", "cash", 15],
  ["Maintenance", 2000, "AC filter replacement", "cash", 12],
  ["Maintenance", 4500, "Shelf repair", "cash", 8],
  ["Marketing", 6000, "Flyers and banners", "card", 10],
  ["Marketing", 3000, "Social media ads", "online", 7],
  ["Miscellaneous", 1500, "Store supplies", "cash", 5],
  ["Miscellaneous", 2500, "Packaging bags stock", "cash", 3]
];

function pad(n) {
  return String(n).padStart(2, "0");
}

function dtStr(daysAgo, hour, minute) {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(hour || 0, minute || 0, 0, 0);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export async function seed() {
  const { rows: existing } = await pool.query("SELECT COUNT(*) AS c FROM products");
  if (existing[0].c > 0) return;
  const start = Date.now();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const uid = {};
    for (const [name, short, cat, base, factor] of MEASURING_UNITS) {
      const { rows } = await client.query(
        "INSERT INTO measuring_units (name, short_name, category, base_unit, conversion_factor) VALUES ($1,$2,$3,$4,$5) RETURNING id",
        [name, short, cat, base, factor]
      );
      uid[short] = rows[0].id;
    }

    const cid = {}, sid = {};
    for (const c of CATEGORIES) {
      const { rows } = await client.query(
        "INSERT INTO categories (name, description, quality_stars) VALUES ($1,$2,$3) RETURNING id",
        [c.name, c.description, c.stars]
      );
      cid[c.name] = rows[0].id;
      for (const s of c.subs) {
        const { rows: sr } = await client.query(
          "INSERT INTO subcategories (category_id, name) VALUES ($1,$2) RETURNING id",
          [rows[0].id, s]
        );
        sid[`${c.name}:${s}`] = sr[0].id;
      }
    }

    const pid = [];
    for (const [name, sku, cat, sub, unit, uShort, pp, sp, _stock, reorder, hsn, desc] of PRODUCTS) {
      const { rows } = await client.query(
        `INSERT INTO products (name, sku, category_id, subcategory_id, unit, unit_id, purchase_price, selling_price, stock, reorder_level, hsn_code, description)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
        [name, sku, cid[cat], sid[`${cat}:${sub}`], unit, uid[uShort] || null, pp, sp, 0, reorder, hsn, desc]
      );
      pid.push(rows[0].id);
    }

    const supid = [];
    for (const s of SUPPLIERS) {
      const { rows } = await client.query(
        `INSERT INTO suppliers (name, company_name, contact_person, phone, email, address, detail, products_sold)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [s.name, s.company, s.contact, s.phone, s.email, s.address, s.detail, s.products]
      );
      supid.push(rows[0].id);
    }

    const custid = [];
    for (const c of CUSTOMERS) {
      const { rows } = await client.query(
        "INSERT INTO customers (name, phone, email, address, credit_limit) VALUES ($1,$2,$3,$4,$5) RETURNING id",
        c
      );
      custid.push(rows[0].id);
    }

    for (const a of ASSETS) {
      await client.query(
        "INSERT INTO assets (name, category, purchase_date, purchase_cost, current_value, condition, location) VALUES ($1,$2,$3,$4,$5,$6,$7)",
        a
      );
    }

    for (const [cat, amt, desc, method, daysAgo] of EXPENSES) {
      await client.query(
        "INSERT INTO expenses (category, amount, description, payment_method, date) VALUES ($1,$2,$3,$4,$5)",
        [cat, amt, desc, method, dtStr(daysAgo, 9, 0)]
      );
    }

    const purchases = [
      { supIdx: 0, daysAgo: 12, addl: 500, items: [
        { pi: 0, qty: 10, packSize: 30, subUnit: "kg", tax: 0, discount: 0 },
        { pi: 1, qty: 40, packSize: 1, subUnit: "kg", tax: 0, discount: 0 },
        { pi: 2, qty: 5, packSize: 5, subUnit: "L", tax: 0, discount: 0 },
        { pi: 3, qty: 20, packSize: 5, subUnit: "kg", tax: 0, discount: 0 }
      ]},
      { supIdx: 1, daysAgo: 8, addl: 0, items: [
        { pi: 4, qty: 12, packSize: 6, subUnit: "pack", tax: 5, discount: 0 },
        { pi: 3, qty: 30, packSize: 5, subUnit: "kg", tax: 0, discount: 0 }
      ]},
      { supIdx: 3, daysAgo: 5, addl: 200, items: [
        { pi: 5, qty: 20, packSize: 1, subUnit: "pack", tax: 10, discount: 0 },
        { pi: 10, qty: 50, packSize: 1, subUnit: "pkt", tax: 10, discount: 0 },
        { pi: 11, qty: 30, packSize: 1, subUnit: "pack", tax: 10, discount: 0 }
      ]},
      { supIdx: 4, daysAgo: 3, addl: 0, items: [
        { pi: 6, qty: 80, packSize: 1, subUnit: "btl", tax: 10, discount: 500 },
        { pi: 7, qty: 100, packSize: 1, subUnit: "btl", tax: 5, discount: 0 },
        { pi: 9, qty: 40, packSize: 1, subUnit: "pkt", tax: 10, discount: 200 }
      ]},
      { supIdx: 5, daysAgo: 1, addl: 100, items: [
        { pi: 14, qty: 24, packSize: 1, subUnit: "btl", tax: 0, discount: 0 },
        { pi: 15, qty: 30, packSize: 1, subUnit: "pack", tax: 0, discount: 0 },
        { pi: 16, qty: 18, packSize: 1, subUnit: "btl", tax: 0, discount: 0 }
      ]}
    ];

    const packIdMap = {};
    for (const p of purchases) {
      let grandTotal = 0;
      for (const it of p.items) {
        const pp = Number(PRODUCTS[it.pi][6]);
        const totalQty = it.qty * it.packSize;
        const lineSub = pp * totalQty;
        const lineTax = Math.round(lineSub * it.tax / 100);
        grandTotal += lineSub + lineTax - it.discount;
      }
      grandTotal += p.addl;

      const { rows: spr } = await client.query(
        `INSERT INTO supplier_purchases (supplier_id, additional_charges, grand_total, purchased_at)
         VALUES ($1,$2,$3,$4) RETURNING id`,
        [supid[p.supIdx], p.addl, grandTotal, dtStr(p.daysAgo, 10, 0)]
      );
      const spId = spr[0].id;

      for (const it of p.items) {
        const pp = Number(PRODUCTS[it.pi][6]);
        const totalQty = it.qty * it.packSize;
        const uShort = PRODUCTS[it.pi][5];
        const { rows: spi } = await client.query(
          `INSERT INTO supplier_purchase_items
             (purchase_id, product_id, item_name, purchase_price, quantity, unit_id, pack_size, pack_sub_unit, pack_price, hsn_code, tax, discount)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
          [spId, pid[it.pi], PRODUCTS[it.pi][0], pp, totalQty, uid[uShort] || null, it.packSize, it.subUnit, pp, PRODUCTS[it.pi][10], it.tax, it.discount]
        );

        packIdMap[`${spId}:${it.pi}`] = [];
        for (let i = 0; i < it.qty; i++) {
          const { rows: pk } = await client.query(
            `INSERT INTO product_packs (product_id, purchase_id, pack_size, remaining, status)
             VALUES ($1,$2,$3,$4,'closed') RETURNING id`,
            [pid[it.pi], spId, it.packSize, it.packSize]
          );
          packIdMap[`${spId}:${it.pi}`].push(pk[0].id);
        }

        await client.query(
          "UPDATE products SET stock = stock + $1 WHERE id = $2",
          [totalQty, pid[it.pi]]
        );
      }
    }

    const sales = [
      { ci: 0, days: 10, h: 10, m: "cash", items: [{ pi: 0, qty: 25, packKey: "1:0" }, { pi: 1, qty: 1, packKey: "1:1" }] },
      { ci: 1, days: 9, h: 11, m: "card", items: [{ pi: 6, qty: 1, packKey: "4:6" }, { pi: 7, qty: 1, packKey: "4:7" }] },
      { ci: null, days: 8, h: 9, m: "cash", items: [{ pi: 10, qty: 1, packKey: "3:10" }, { pi: 11, qty: 1, packKey: "3:11" }] },
      { ci: 3, days: 7, h: 14, m: "cash", items: [{ pi: 0, qty: 28, packKey: "1:0" }, { pi: 3, qty: 1, packKey: "1:3" }] },
      { ci: null, days: 6, h: 10, m: "cash", items: [{ pi: 14, qty: 1, packKey: "5:14" }, { pi: 15, qty: 1, packKey: "5:15" }] },
      { ci: 5, days: 5, h: 15, m: "card", items: [{ pi: 5, qty: 1, packKey: "3:5" }, { pi: 9, qty: 1, packKey: "4:9" }, { pi: 2, qty: 1, packKey: "1:2" }] },
      { ci: null, days: 4, h: 11, m: "cash", items: [{ pi: 7, qty: 1, packKey: "4:7" }, { pi: 6, qty: 1, packKey: "4:6" }] },
      { ci: 2, days: 3, h: 10, m: "transfer", items: [{ pi: 1, qty: 1, packKey: "1:1" }, { pi: 3, qty: 1, packKey: "2:3" }] },
      { ci: null, days: 2, h: 13, m: "cash", items: [{ pi: 11, qty: 1, packKey: "3:11" }, { pi: 10, qty: 1, packKey: "3:10" }] },
      { ci: 7, days: 1, h: 14, m: "card", items: [{ pi: 6, qty: 1, packKey: "4:6" }, { pi: 7, qty: 1, packKey: "4:7" }, { pi: 9, qty: 1, packKey: "4:9" }] },
      { ci: 4, days: 0, h: 9, m: "cash", items: [{ pi: 0, qty: 15, packKey: "1:0" }, { pi: 15, qty: 1, packKey: "5:15" }] },
      { ci: null, days: 0, h: 11, m: "cash", items: [{ pi: 16, qty: 1, packKey: "5:16" }, { pi: 14, qty: 1, packKey: "5:14" }] },
      { ci: 0, days: 0, h: 14, m: "cash", items: [{ pi: 7, qty: 1, packKey: "4:7" }, { pi: 1, qty: 1, packKey: "1:1" }] }
    ];

    let invNum = 20000;
    const stockDeductions = {};
    for (const pi of pid) stockDeductions[pi] = 0;
    const packUsage = {};

    for (const s of sales) {
      let total = 0;
      const saleItems = [];
      for (const it of s.items) {
        const sp = Number(PRODUCTS[it.pi][7]);
        const pp = Number(PRODUCTS[it.pi][6]);
        const profit = (sp - pp) * it.qty;
        total += sp * it.qty;
        saleItems.push({ pi: it.pi, qty: it.qty, price: sp, pp: pp, profit: profit, packKey: it.packKey });
      }

      const { rows: sr } = await client.query(
        `INSERT INTO sales (invoice_no, customer_id, total, paid, status, payment_method, created_at)
         VALUES ($1,$2,$3,$3,'paid',$4,$5) RETURNING id`,
        [`INV-${String(invNum++).padStart(5, "0")}`, s.ci !== null ? custid[s.ci] : null, total, s.m, dtStr(s.days, s.h, 0)]
      );
      const saleId = sr[0].id;

      for (const it of saleItems) {
        const packs = packIdMap[it.packKey] || [];
        const idx = packUsage[it.packKey] || 0;
        const ppId = idx < packs.length ? packs[idx] : null;
        if (ppId) packUsage[it.packKey] = idx + 1;

        await client.query(
          `INSERT INTO sale_items (sale_id, product_id, product_pack_id, qty, unit_price, unit_id, conversion_factor, purchase_price, profit)
           VALUES ($1,$2,$3,$4,$5,$6,1,$7,$8)`,
          [saleId, pid[it.pi], ppId, it.qty, it.price, uid[PRODUCTS[it.pi][5]] || null, it.pp, it.profit]
        );

        if (ppId) {
          await client.query(
            "UPDATE product_packs SET remaining = remaining - $1, status = CASE WHEN remaining - $1 <= 0 THEN 'empty' WHEN status = 'closed' THEN 'open' ELSE status END, opened_at = CASE WHEN status = 'closed' THEN LOCALTIMESTAMP ELSE opened_at END WHERE id = $2",
            [it.qty, ppId]
          );
        }

        stockDeductions[pid[it.pi]] += it.qty;
      }
    }

    for (const [pi, deduction] of Object.entries(stockDeductions)) {
      if (deduction > 0) {
        await client.query("UPDATE products SET stock = stock - $1 WHERE id = $2", [deduction, Number(pi)]);
      }
    }

    await client.query("COMMIT");
    console.log(`Seeded ${pid.length} products, ${sales.length} sales in ${Date.now() - start}ms`);
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}
