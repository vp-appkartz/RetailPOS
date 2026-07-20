-- =====================================================
-- Add New Customer Migration V3 (Precision Ledger Layout)
-- =====================================================

ALTER TABLE customers
  MODIFY company_name VARCHAR(255) NULL,
  ADD COLUMN customer_type ENUM('business', 'individual') NOT NULL DEFAULT 'business',
  ADD COLUMN salutation VARCHAR(50),
  ADD COLUMN first_name VARCHAR(100),
  ADD COLUMN last_name VARCHAR(100),
  ADD COLUMN display_name VARCHAR(255),
  ADD COLUMN mobile VARCHAR(50),
  ADD COLUMN currency VARCHAR(10),
  ADD COLUMN language VARCHAR(50),
  ADD COLUMN payment_terms VARCHAR(100),
  ADD COLUMN portal_access BOOLEAN DEFAULT FALSE,
  ADD COLUMN marketing_emails BOOLEAN DEFAULT FALSE,
  ADD COLUMN owner_id CHAR(36),
  ADD COLUMN billing_attention VARCHAR(255),
  ADD COLUMN billing_address_line1 VARCHAR(255),
  ADD COLUMN billing_address_line2 VARCHAR(255),
  ADD COLUMN billing_city VARCHAR(100),
  ADD COLUMN billing_state VARCHAR(100),
  ADD COLUMN billing_postal_code VARCHAR(20),
  ADD COLUMN billing_country VARCHAR(100),
  ADD COLUMN billing_phone VARCHAR(50),
  ADD COLUMN billing_fax VARCHAR(50),
  ADD COLUMN shipping_attention VARCHAR(255),
  ADD COLUMN shipping_address_line1 VARCHAR(255),
  ADD COLUMN shipping_address_line2 VARCHAR(255),
  ADD COLUMN shipping_city VARCHAR(100),
  ADD COLUMN shipping_state VARCHAR(100),
  ADD COLUMN shipping_postal_code VARCHAR(20),
  ADD COLUMN shipping_country VARCHAR(100),
  ADD COLUMN shipping_phone VARCHAR(50),
  ADD COLUMN shipping_fax VARCHAR(50);

ALTER TABLE customers
  ADD FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE SET NULL;

-- Backwards compatibility logic
UPDATE customers SET display_name = company_name WHERE display_name IS NULL OR display_name = '';
