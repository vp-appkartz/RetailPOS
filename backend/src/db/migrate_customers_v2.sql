-- Customer V2 Migration (MySQL 9 compatible)
USE invoice_portal;

-- Add new columns to customers
ALTER TABLE customers
  ADD COLUMN customer_type ENUM('Business','Individual') NOT NULL DEFAULT 'Business' AFTER organization_id,
  ADD COLUMN salutation VARCHAR(20) NULL AFTER customer_type,
  ADD COLUMN first_name VARCHAR(100) NULL AFTER salutation,
  ADD COLUMN last_name VARCHAR(100) NULL AFTER first_name,
  ADD COLUMN display_name VARCHAR(255) NOT NULL DEFAULT '' AFTER company_name,
  ADD COLUMN currency VARCHAR(10) NOT NULL DEFAULT 'USD' AFTER display_name,
  ADD COLUMN work_phone VARCHAR(50) NULL AFTER email,
  ADD COLUMN mobile_phone VARCHAR(50) NULL AFTER work_phone,
  ADD COLUMN tax_rule VARCHAR(100) NULL,
  ADD COLUMN payment_terms ENUM('Due on Receipt','Net 15','Net 30','Net 60','Net 90') NOT NULL DEFAULT 'Due on Receipt',
  ADD COLUMN allow_bank_payment TINYINT(1) NOT NULL DEFAULT 0,
  ADD COLUMN enable_portal_access TINYINT(1) NOT NULL DEFAULT 0;

-- Backfill display_name for any existing rows
UPDATE customers SET display_name = COALESCE(NULLIF(company_name,''), NULLIF(contact_name,''), NULLIF(email,''), id)
WHERE display_name = '';

-- Add unique constraint: display_name within org
ALTER TABLE customers ADD UNIQUE KEY uq_display_name_org (organization_id, display_name);

-- Customer Addresses
CREATE TABLE IF NOT EXISTS customer_addresses (
  id              CHAR(36)     NOT NULL PRIMARY KEY,
  organization_id CHAR(36)     NOT NULL,
  customer_id     CHAR(36)     NOT NULL,
  address_type    ENUM('billing','shipping') NOT NULL,
  attention       VARCHAR(150) NULL,
  country         VARCHAR(100) NULL,
  street1         TEXT         NULL,
  street2         TEXT         NULL,
  city            VARCHAR(100) NULL,
  state           VARCHAR(100) NULL,
  postal_code     VARCHAR(20)  NULL,
  phone           VARCHAR(50)  NULL,
  fax             VARCHAR(50)  NULL,
  created_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_customer_addr_type (customer_id, address_type),
  FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE,
  INDEX idx_addr_org (organization_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Contact Persons
CREATE TABLE IF NOT EXISTS customer_contacts (
  id              CHAR(36)     NOT NULL PRIMARY KEY,
  organization_id CHAR(36)     NOT NULL,
  customer_id     CHAR(36)     NOT NULL,
  salutation      VARCHAR(20)  NULL,
  first_name      VARCHAR(100) NULL,
  last_name       VARCHAR(100) NULL,
  email           VARCHAR(255) NULL,
  work_phone      VARCHAR(50)  NULL,
  mobile_phone    VARCHAR(50)  NULL,
  sort_order      INT          NOT NULL DEFAULT 0,
  created_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE,
  INDEX idx_contacts_org (organization_id),
  INDEX idx_contacts_customer (customer_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Customer Documents
CREATE TABLE IF NOT EXISTS customer_documents (
  id              CHAR(36)     NOT NULL PRIMARY KEY,
  organization_id CHAR(36)     NOT NULL,
  customer_id     CHAR(36)     NOT NULL,
  filename        VARCHAR(255) NOT NULL,
  original_name   VARCHAR(255) NOT NULL,
  mime_type       VARCHAR(100) NOT NULL,
  size_bytes      INT          NOT NULL,
  storage_path    VARCHAR(500) NOT NULL,
  uploaded_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE,
  INDEX idx_docs_customer (customer_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
