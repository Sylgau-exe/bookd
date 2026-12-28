// lib/db.js — one query helper for Neon (production) or a local Postgres (testing)
import { neon } from '@neondatabase/serverless';

let runner = null;
async function getRunner() {
  if (runner) return runner;
  if (process.env.LOCAL_PG) {
    const pg = (await import('pg')).default;
    const pool = new pg.Pool({ connectionString: process.env.LOCAL_PG });
    runner = async (text, params = []) => (await pool.query(text, params)).rows;
  } else {
    const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
    if (!url) throw Object.assign(new Error('Database not configured'), { code: 'NO_DB' });
    const sql = neon(url);
    runner = (text, params = []) => sql.query(text, params);
  }
  return runner;
}
export const hasDb = () => !!(process.env.LOCAL_PG || process.env.DATABASE_URL || process.env.POSTGRES_URL);
export async function q(text, params) { return (await getRunner())(text, params); }
export async function one(text, params) { return (await q(text, params))[0] || null; }

let schemaReady = false, schemaPromise = null;
export function ensureSchema() {
  if (schemaReady) return Promise.resolve();
  // one shared run per instance; if two cold instances race on a brand-new database, retry once
  if (!schemaPromise) schemaPromise = createSchema().catch(async e => {
    if (e.code !== '23505' && e.code !== '42P07') { schemaPromise = null; throw e; }
    await new Promise(r => setTimeout(r, 300)); return createSchema();
  }).then(() => { schemaReady = true; }, e => { schemaPromise = null; throw e; });
  return schemaPromise;
}
async function createSchema() {
  const stmts = [
    `CREATE TABLE IF NOT EXISTS admins (id SERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT, password_hash TEXT NOT NULL, created_at TIMESTAMPTZ DEFAULT now())`,
    `CREATE TABLE IF NOT EXISTS messages (id SERIAL PRIMARY KEY, type TEXT, name TEXT, email TEXT, discipline TEXT, package TEXT, message TEXT, lang TEXT, status TEXT DEFAULT 'new', order_id INT, created_at TIMESTAMPTZ DEFAULT now())`,
    `CREATE TABLE IF NOT EXISTS orders (id SERIAL PRIMARY KEY, ref TEXT UNIQUE, token TEXT UNIQUE NOT NULL, status TEXT NOT NULL DEFAULT 'new',
      customer_name TEXT, customer_email TEXT, phone TEXT, lang TEXT DEFAULT 'en', package TEXT DEFAULT 'signature', copies INT DEFAULT 1,
      price_usd NUMERIC(10,2), shipping_usd NUMERIC(10,2), deposit_paid BOOLEAN DEFAULT false, balance_paid BOOLEAN DEFAULT false,
      ship_name TEXT, ship_address TEXT, ship_city TEXT, ship_region TEXT, ship_postal TEXT, ship_country TEXT,
      printer TEXT, printer_order_id TEXT, tracking TEXT, notes TEXT,
      profile JSONB DEFAULT '{}'::jsonb, submitted_at TIMESTAMPTZ, created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now())`,
    `CREATE TABLE IF NOT EXISTS shoots (id SERIAL PRIMARY KEY, order_id INT REFERENCES orders(id) ON DELETE CASCADE, position INT DEFAULT 0,
      kind TEXT, title TEXT, credits JSONB DEFAULT '[]'::jsonb, story TEXT, created_at TIMESTAMPTZ DEFAULT now())`,
    `CREATE TABLE IF NOT EXISTS photos (id SERIAL PRIMARY KEY, order_id INT REFERENCES orders(id) ON DELETE CASCADE, shoot_id INT REFERENCES shoots(id) ON DELETE CASCADE,
      position INT DEFAULT 0, url TEXT NOT NULL, filename TEXT, width INT, height INT, bytes INT, low_res BOOLEAN DEFAULT false, keep BOOLEAN DEFAULT true, role TEXT, created_at TIMESTAMPTZ DEFAULT now())`,
    `CREATE TABLE IF NOT EXISTS proofs (id SERIAL PRIMARY KEY, order_id INT REFERENCES orders(id) ON DELETE CASCADE, version INT NOT NULL,
      status TEXT DEFAULT 'draft', layout JSONB, interior_url TEXT, cover_url TEXT, page_count INT, sent_at TIMESTAMPTZ, decided_at TIMESTAMPTZ, created_at TIMESTAMPTZ DEFAULT now())`,
    `ALTER TABLE IF EXISTS proofs ADD COLUMN IF NOT EXISTS preview_url TEXT`,
    `ALTER TABLE IF EXISTS proofs ADD COLUMN IF NOT EXISTS note TEXT`, // v1.38 — our message to the customer, sent with the proof
    `CREATE TABLE IF NOT EXISTS proof_comments (id SERIAL PRIMARY KEY, proof_id INT REFERENCES proofs(id) ON DELETE CASCADE, page INT, body TEXT, author TEXT, resolved BOOLEAN DEFAULT false, created_at TIMESTAMPTZ DEFAULT now())`,
    `CREATE TABLE IF NOT EXISTS events (id SERIAL PRIMARY KEY, order_id INT REFERENCES orders(id) ON DELETE CASCADE, actor TEXT, text TEXT, created_at TIMESTAMPTZ DEFAULT now())`,
  ];
  for (const s of stmts) await q(s);
  // v1.8 — Lulu print jobs
  for (const c of ['printer_status TEXT', 'printer_env TEXT', 'printer_cost TEXT', 'ship_level TEXT', 'printer_sent_at TIMESTAMPTZ',
    'stripe_deposit_session TEXT', 'stripe_balance_session TEXT', 'deposit_usd NUMERIC(10,2)', 'paid_usd NUMERIC(10,2)', 'stripe_upgrade_session TEXT', 'content_at TIMESTAMPTZ', 'discount_pct INTEGER DEFAULT 0', 'discount_code TEXT', "template TEXT DEFAULT 'editorial'", "ornament TEXT DEFAULT 'none'", "ornament_color TEXT DEFAULT 'accent'", "photo_style TEXT DEFAULT 'full'",
    // v1.26 — softcover/hardcover chosen by the customer; Lulu promo check before paying the print job
    'cover TEXT', 'lulu_promo TEXT', 'lulu_promo_checked_at TIMESTAMPTZ',
    // v1.28 — duplicates (admin) and re-orders of more copies (customer) point to the original book
    'parent_id INTEGER', 'origin TEXT',
    // v1.32 — help questions used on the performer's page
    'ai_count INTEGER DEFAULT 0',
    // v1.33 — automatic Lulu follow-up: last check, estimated dates, when it shipped / arrived, shipping email sent
    'printer_checked_at TIMESTAMPTZ', 'ship_eta JSONB', 'shipped_at TIMESTAMPTZ', 'delivered_at TIMESTAMPTZ', 'ship_mail_at TIMESTAMPTZ',
    // v1.36 — dust jacket edition (hardcover in linen + printed jacket with flaps) and its sponsor block
    'jacket BOOLEAN DEFAULT false', 'sponsor_name TEXT', 'sponsor_note TEXT', 'sponsor_logo TEXT', "jacket_linen TEXT DEFAULT 'B'", "jacket_foil TEXT DEFAULT 'W'",
    // v1.40 — front cover with the photo only (no title, no role, no dark band): for a cover image that already carries its own design
    'cover_plain BOOLEAN DEFAULT false',
    // v1.44 — every shoot opens with a title page of its own; the credits and the story go on the next page
    'title_split BOOLEAN DEFAULT false',
    // v1.50 — language of the small titles printed inside the book: 'fr', or empty/'en' = English (every order made before v1.50)
    'book_lang TEXT',
    // v1.45 — sponsor edition jacket: performer on the front flap, sponsor on the back flap and back cover
    "jacket_style TEXT DEFAULT 'standard'", 'jacket_intro TEXT', 'performer_logo TEXT', 'sponsor_text TEXT', 'sponsor_contact TEXT'])
    await q(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS ${c}`);
  for (const c of ['credit_image TEXT', 'credit_image_kind TEXT'])
    await q(`ALTER TABLE shoots ADD COLUMN IF NOT EXISTS ${c}`);
  // v1.35 — the photo shown small under the biography (page 1)
  await q('ALTER TABLE photos ADD COLUMN IF NOT EXISTS bio_pic BOOLEAN DEFAULT false');
  await q(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT, updated_at TIMESTAMPTZ DEFAULT now())`);
  await q('CREATE UNIQUE INDEX IF NOT EXISTS orders_stripe_deposit_uq ON orders (stripe_deposit_session)');
}
export async function logEvent(orderId, actor, text) {
  try { await q('INSERT INTO events (order_id, actor, text) VALUES ($1,$2,$3)', [orderId, actor, text]); } catch (e) { console.error('event', e); }
}
export async function getSetting(key) { try { return (await one('SELECT value FROM settings WHERE key=$1', [key]))?.value ?? null; } catch { return null; } }
export async function setSetting(key, value) { await q(`INSERT INTO settings (key, value, updated_at) VALUES ($1,$2,now()) ON CONFLICT (key) DO UPDATE SET value=$2, updated_at=now()`, [key, value]); }
