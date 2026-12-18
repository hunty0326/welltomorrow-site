-- Fridge Filter Finder: Azure SQL Database schema
-- Run once in the Azure portal Query editor (or Azure Data Studio / SSMS), then run db/seed.sql
-- (sample data) or load your own catalog with: node scripts/import-csv.js your-catalog.csv

CREATE TABLE dbo.filters (
  id           INT IDENTITY(1,1) PRIMARY KEY,
  part_number  NVARCHAR(64)  NOT NULL,
  filter_type  NVARCHAR(16)  NOT NULL DEFAULT 'water',  -- 'water', 'air', 'combo' or 'other'
  brand        NVARCHAR(64)  NULL,
  name         NVARCHAR(200) NULL,
  price        DECIMAL(10,2) NULL,          -- regular 1-pack price
  sale_price   DECIMAL(10,2) NULL,          -- set to show a "Sale" badge
  packs        NVARCHAR(200) NULL,          -- pack options "1:44.99|2:84.99|3:119.99"
  in_stock     BIT NOT NULL DEFAULT 1,
  popular      BIT NOT NULL DEFAULT 0,      -- shows in "Popular filters"
  sort_order   INT NOT NULL DEFAULT 100,    -- lower = earlier under "Featured"
  product_url  NVARCHAR(500) NULL,          -- link to the product / add-to-cart page in your store
  image_url    NVARCHAR(500) NULL,          -- product photo (e.g. /img/products/mwf.jpg)
  slug         NVARCHAR(120) NULL,          -- product page address: /p/<slug>.html
  ext_price    DECIMAL(10,2) NULL,          -- Amazon.ca price (CAD) for Amazon listings
  part_key AS UPPER(REPLACE(REPLACE(REPLACE(REPLACE(part_number,'-',''),' ',''),'/',''),'.','')) PERSISTED,
  CONSTRAINT UQ_filters_part UNIQUE (part_number)
);
CREATE INDEX IX_filters_part_key ON dbo.filters(part_key);

-- Other numbers the same filter is sold under (OEM numbers, retail names, cross-references)
CREATE TABLE dbo.filter_aliases (
  id         INT IDENTITY(1,1) PRIMARY KEY,
  filter_id  INT NOT NULL REFERENCES dbo.filters(id) ON DELETE CASCADE,
  alias      NVARCHAR(64) NOT NULL,
  alias_key AS UPPER(REPLACE(REPLACE(REPLACE(REPLACE(alias,'-',''),' ',''),'/',''),'.','')) PERSISTED,
  CONSTRAINT UQ_alias UNIQUE (filter_id, alias)
);
CREATE INDEX IX_alias_key ON dbo.filter_aliases(alias_key);

CREATE TABLE dbo.fridge_models (
  id            INT IDENTITY(1,1) PRIMARY KEY,
  brand         NVARCHAR(64) NULL,
  model_number  NVARCHAR(64) NOT NULL,
  model_key AS UPPER(REPLACE(REPLACE(REPLACE(REPLACE(model_number,'-',''),' ',''),'/',''),'.','')) PERSISTED,
  CONSTRAINT UQ_model UNIQUE (model_number)
);
CREATE INDEX IX_model_key ON dbo.fridge_models(model_key);

-- Which filter fits which fridge (many-to-many)
CREATE TABLE dbo.model_filters (
  model_id   INT NOT NULL REFERENCES dbo.fridge_models(id) ON DELETE CASCADE,
  filter_id  INT NOT NULL REFERENCES dbo.filters(id) ON DELETE CASCADE,
  PRIMARY KEY (model_id, filter_id)
);
CREATE INDEX IX_mf_filter ON dbo.model_filters(filter_id);

-- Read-only login for the website. Run inside the database, with your own long random password,
-- and put the same password in Netlify's environment variables (AZURE_SQL_PASSWORD).
-- CREATE USER filter_site_reader WITH PASSWORD = 'CHANGE-ME-long-random-password';
-- ALTER ROLE db_datareader ADD MEMBER filter_site_reader;

-- Orders placed on the site. Stripe takes the payment; the webhook (netlify/functions/stripe-webhook.mjs) saves each paid order here.
CREATE TABLE dbo.orders (
  id                 INT IDENTITY(1,1) PRIMARY KEY,
  order_number AS ('WT' + CAST(id + 1000 AS VARCHAR(12))) PERSISTED,
  stripe_session_id  NVARCHAR(255) NOT NULL,
  payment_intent     NVARCHAR(255) NULL,
  status             NVARCHAR(20)  NOT NULL DEFAULT 'paid',  -- pending, paid, shipped, cancelled, refunded, failed
  email              NVARCHAR(255) NULL,
  customer_name      NVARCHAR(200) NULL,
  phone              NVARCHAR(50)  NULL,
  ship_name          NVARCHAR(200) NULL,
  ship_line1         NVARCHAR(200) NULL,
  ship_line2         NVARCHAR(200) NULL,
  ship_city          NVARCHAR(100) NULL,
  ship_province      NVARCHAR(50)  NULL,
  ship_postal        NVARCHAR(20)  NULL,
  ship_country       NVARCHAR(2)   NULL,
  subtotal           DECIMAL(10,2) NULL,
  shipping           DECIMAL(10,2) NULL,
  tax                DECIMAL(10,2) NULL,
  total              DECIMAL(10,2) NULL,
  currency           NVARCHAR(3)   NOT NULL DEFAULT 'CAD',
  carrier            NVARCHAR(50)  NULL,
  tracking           NVARCHAR(100) NULL,
  notes              NVARCHAR(1000) NULL,
  created_at         DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
  shipped_at         DATETIME2 NULL,
  CONSTRAINT UQ_orders_session UNIQUE (stripe_session_id)
);

CREATE TABLE dbo.order_items (
  id           INT IDENTITY(1,1) PRIMARY KEY,
  order_id     INT NOT NULL REFERENCES dbo.orders(id) ON DELETE CASCADE,
  part_number  NVARCHAR(64)  NOT NULL,
  name         NVARCHAR(250) NULL,
  pack_size    INT NOT NULL DEFAULT 1,
  quantity     INT NOT NULL,
  unit_price   DECIMAL(10,2) NOT NULL,
  line_total   DECIMAL(10,2) NOT NULL
);
CREATE INDEX IX_order_items_order ON dbo.order_items(order_id);

-- The website login may read the catalog and write orders, nothing else:
-- GRANT INSERT, UPDATE ON dbo.orders TO filter_site_reader;
-- GRANT INSERT ON dbo.order_items TO filter_site_reader;
