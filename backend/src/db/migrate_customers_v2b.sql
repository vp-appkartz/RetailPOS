-- Customer V2 Migration Step 2: Create related tables (FK collation fix)
USE invoice_portal;

CREATE TABLE IF NOT EXISTS customer_addresses (
  id              CHAR(36)     NOT NULL PRIMARY KEY,
  organization_id CHAR(36)     CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  customer_id     CHAR(36)     CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS customer_contacts (
  id              CHAR(36)     NOT NULL PRIMARY KEY,
  organization_id CHAR(36)     CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  customer_id     CHAR(36)     CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS customer_documents (
  id              CHAR(36)     NOT NULL PRIMARY KEY,
  organization_id CHAR(36)     CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  customer_id     CHAR(36)     CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  filename        VARCHAR(255) NOT NULL,
  original_name   VARCHAR(255) NOT NULL,
  mime_type       VARCHAR(100) NOT NULL,
  size_bytes      INT          NOT NULL,
  storage_path    VARCHAR(500) NOT NULL,
  uploaded_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE,
  INDEX idx_docs_customer (customer_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
