CREATE TABLE IF NOT EXISTS users(id SERIAL PRIMARY KEY,name TEXT NOT NULL,username TEXT UNIQUE NOT NULL,password_hash TEXT NOT NULL,
 role TEXT NOT NULL CHECK(role IN('admin','merchandiser','store','production','qc','accounts')),active BOOLEAN DEFAULT true,created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS buyers(id SERIAL PRIMARY KEY,name TEXT NOT NULL,country TEXT,contact_person TEXT,email TEXT,phone TEXT,created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS orders(id SERIAL PRIMARY KEY,order_no TEXT UNIQUE NOT NULL,buyer_id INT REFERENCES buyers(id),style_no TEXT,description TEXT,
 total_qty INT DEFAULT 0,unit_price NUMERIC(12,2) DEFAULT 0,currency TEXT DEFAULT 'USD',delivery_date DATE,
 status TEXT DEFAULT 'booked' CHECK(status IN('booked','sampling','in_production','qc','shipped','closed')),created_by INT REFERENCES users(id),created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS order_items(id SERIAL PRIMARY KEY,order_id INT REFERENCES orders(id) ON DELETE CASCADE,color TEXT NOT NULL,size TEXT NOT NULL,qty INT NOT NULL);
CREATE TABLE IF NOT EXISTS bom_items(id SERIAL PRIMARY KEY,order_id INT REFERENCES orders(id) ON DELETE CASCADE,item_type TEXT CHECK(item_type IN('fabric','accessory')),
 item_name TEXT NOT NULL,unit TEXT,consumption_per_pc NUMERIC(10,4) DEFAULT 0,wastage_percent NUMERIC(5,2) DEFAULT 5,unit_cost NUMERIC(12,2) DEFAULT 0);
CREATE TABLE IF NOT EXISTS order_costing(order_id INT PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,cm_cost NUMERIC(12,2) DEFAULT 0,washing_cost NUMERIC(12,2) DEFAULT 0,other_cost NUMERIC(12,2) DEFAULT 0,profit_percent NUMERIC(5,2) DEFAULT 10);

CREATE TABLE IF NOT EXISTS materials(id SERIAL PRIMARY KEY,name TEXT NOT NULL,item_type TEXT NOT NULL CHECK(item_type IN('fabric','accessory')),unit TEXT NOT NULL DEFAULT '',color TEXT NOT NULL DEFAULT '');
CREATE UNIQUE INDEX IF NOT EXISTS materials_uq ON materials(lower(name),lower(unit),lower(color));
ALTER TABLE bom_items ADD COLUMN IF NOT EXISTS material_id INT REFERENCES materials(id);
CREATE TABLE IF NOT EXISTS stock_moves(id SERIAL PRIMARY KEY,material_id INT NOT NULL REFERENCES materials(id),move_type TEXT NOT NULL CHECK(move_type IN('in','out')),qty NUMERIC(14,2) NOT NULL CHECK(qty>0),
 move_date DATE NOT NULL,challan_no TEXT,supplier TEXT,order_id INT REFERENCES orders(id),note TEXT,created_by INT REFERENCES users(id),created_at TIMESTAMPTZ DEFAULT now());
-- পুরনো BOM আইটেম মাস্টার তালিকায় আনা
INSERT INTO materials(name,item_type,unit) SELECT trim(item_name),COALESCE(item_type,'accessory'),trim(COALESCE(unit,'')) FROM bom_items WHERE material_id IS NULL ON CONFLICT DO NOTHING;
UPDATE bom_items b SET material_id=m.id FROM materials m WHERE b.material_id IS NULL AND lower(trim(b.item_name))=lower(m.name) AND lower(trim(COALESCE(b.unit,'')))=lower(m.unit) AND m.color='';

-- ধাপ ১: নিরাপত্তা, অর্ডার বাতিল, টলারেন্স
ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS tolerance_percent NUMERIC(5,2) NOT NULL DEFAULT 3;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS cancel_reason TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS prev_status TEXT;
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_status_check;
ALTER TABLE orders ADD CONSTRAINT orders_status_check CHECK(status IN('booked','sampling','in_production','qc','shipped','closed','cancelled'));

ALTER TABLE materials ADD COLUMN IF NOT EXISTS min_stock NUMERIC(14,2) NOT NULL DEFAULT 0;
