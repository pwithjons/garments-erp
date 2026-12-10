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
