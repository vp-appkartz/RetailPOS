-- =====================================================
-- Multi-Tenant Invoice Portal - MySQL Schema
-- =====================================================

CREATE DATABASE IF NOT EXISTS invoice_portal CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE invoice_portal;

-- =====================================================
-- ORGANIZATIONS (Tenant Root)
-- =====================================================
CREATE TABLE organizations (
  id            CHAR(36)      NOT NULL DEFAULT (UUID()),
  name          VARCHAR(255)  NOT NULL,
  email         VARCHAR(255),
  phone         VARCHAR(50),
  address_line1 VARCHAR(255),
  address_line2 VARCHAR(255),
  city          VARCHAR(100),
  state         VARCHAR(100),
  postal_code   VARCHAR(20),
  country       VARCHAR(100)  DEFAULT 'US',
  logo_url      VARCHAR(500),
  website       VARCHAR(255),
  tax_number    VARCHAR(100),
  currency      VARCHAR(10)   DEFAULT 'USD',
  invoice_prefix VARCHAR(20)  DEFAULT 'INV',
  quote_prefix  VARCHAR(20)   DEFAULT 'QT',
  is_active     BOOLEAN       NOT NULL DEFAULT TRUE,
  created_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
) ENGINE=InnoDB;

-- =====================================================
-- USERS
-- =====================================================
CREATE TABLE users (
  id              CHAR(36)      NOT NULL DEFAULT (UUID()),
  organization_id CHAR(36),
  name            VARCHAR(255)  NOT NULL,
  email           VARCHAR(255)  NOT NULL UNIQUE,
  password_hash   VARCHAR(255)  NOT NULL,
  role            ENUM('super_admin', 'org_admin', 'user') NOT NULL DEFAULT 'user',
  is_active       BOOLEAN       NOT NULL DEFAULT TRUE,
  last_login_at   DATETIME,
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE INDEX idx_users_org ON users(organization_id);
CREATE INDEX idx_users_email ON users(email);

-- =====================================================
-- REFRESH TOKENS
-- =====================================================
CREATE TABLE refresh_tokens (
  id              CHAR(36)      NOT NULL DEFAULT (UUID()),
  user_id         CHAR(36)      NOT NULL,
  organization_id CHAR(36),
  token           VARCHAR(500)  NOT NULL UNIQUE,
  expires_at      DATETIME      NOT NULL,
  is_revoked      BOOLEAN       NOT NULL DEFAULT FALSE,
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- =====================================================
-- CUSTOMERS
-- =====================================================
CREATE TABLE customers (
  id              CHAR(36)      NOT NULL DEFAULT (UUID()),
  organization_id CHAR(36)      NOT NULL,
  company_name    VARCHAR(255)  NOT NULL,
  contact_name    VARCHAR(255),
  email           VARCHAR(255),
  phone           VARCHAR(50),
  address_line1   VARCHAR(255),
  address_line2   VARCHAR(255),
  city            VARCHAR(100),
  state           VARCHAR(100),
  postal_code     VARCHAR(20),
  country         VARCHAR(100),
  notes           TEXT,
  is_active       BOOLEAN       NOT NULL DEFAULT TRUE,
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  opening_balance DECIMAL(15,2) NULL DEFAULT 0.00,
  opening_balance_date DATE     NULL,
  PRIMARY KEY (id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE INDEX idx_customers_org ON customers(organization_id);

-- =====================================================
-- VENDORS
-- =====================================================
CREATE TABLE IF NOT EXISTS vendors (
  id              CHAR(36)      NOT NULL DEFAULT (UUID()),
  organization_id CHAR(36)      NOT NULL,
  vendor_type     ENUM('Business','Individual') NOT NULL DEFAULT 'Business',
  salutation      VARCHAR(20)   NULL,
  first_name      VARCHAR(100)  NULL,
  last_name       VARCHAR(100)  NULL,
  company_name    VARCHAR(255)  NOT NULL,
  display_name    VARCHAR(255)  NOT NULL DEFAULT '',
  currency        VARCHAR(10)   NOT NULL DEFAULT 'USD',
  contact_name    VARCHAR(255)  NULL,
  email           VARCHAR(255)  NULL,
  work_phone      VARCHAR(50)   NULL,
  mobile_phone    VARCHAR(50)   NULL,
  phone           VARCHAR(50)   NULL,
  address         VARCHAR(500)  NULL,
  tax_number      VARCHAR(100)  NULL,
  payment_terms   ENUM('Due on Receipt','Net 15','Net 30','Net 60','Net 90') NOT NULL DEFAULT 'Due on Receipt',
  allow_bank_payment TINYINT(1) NOT NULL DEFAULT 0,
  enable_portal_access TINYINT(1) NOT NULL DEFAULT 0,
  notes           TEXT          NULL,
  is_active       BOOLEAN       NOT NULL DEFAULT TRUE,
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  opening_balance DECIMAL(15,2) NULL DEFAULT 0.00,
  opening_balance_date DATE     NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_vendor_display_name_org (organization_id, display_name),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX idx_vendors_org ON vendors(organization_id);

CREATE TABLE IF NOT EXISTS vendor_addresses (
  id              CHAR(36)      NOT NULL PRIMARY KEY,
  organization_id CHAR(36)      NOT NULL,
  vendor_id       CHAR(36)      NOT NULL,
  address_type    ENUM('billing','shipping') NOT NULL,
  attention       VARCHAR(150)  NULL,
  country         VARCHAR(100)  NULL,
  street1         TEXT          NULL,
  street2         TEXT          NULL,
  city            VARCHAR(100)  NULL,
  state           VARCHAR(100)  NULL,
  postal_code     VARCHAR(20)   NULL,
  phone           VARCHAR(50)   NULL,
  fax             VARCHAR(50)   NULL,
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_vendor_addr_type (vendor_id, address_type),
  FOREIGN KEY (vendor_id) REFERENCES vendors(id) ON DELETE CASCADE,
  INDEX idx_vendor_addr_org (organization_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS vendor_contacts (
  id              CHAR(36)      NOT NULL PRIMARY KEY,
  organization_id CHAR(36)      NOT NULL,
  vendor_id       CHAR(36)      NOT NULL,
  salutation      VARCHAR(20)   NULL,
  first_name      VARCHAR(100)  NULL,
  last_name       VARCHAR(100)  NULL,
  email           VARCHAR(255)  NULL,
  work_phone      VARCHAR(50)   NULL,
  mobile_phone    VARCHAR(50)   NULL,
  sort_order      INT           NOT NULL DEFAULT 0,
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (vendor_id) REFERENCES vendors(id) ON DELETE CASCADE,
  INDEX idx_vendor_contacts_org (organization_id),
  INDEX idx_vendor_contacts_vendor (vendor_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS vendor_documents (
  id              CHAR(36)      NOT NULL PRIMARY KEY,
  organization_id CHAR(36)      NOT NULL,
  vendor_id       CHAR(36)      NOT NULL,
  filename        VARCHAR(255)  NOT NULL,
  original_name   VARCHAR(255)  NOT NULL,
  mime_type       VARCHAR(100)  NOT NULL,
  size_bytes      INT           NOT NULL,
  storage_path    VARCHAR(500)  NOT NULL,
  uploaded_at     DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (vendor_id) REFERENCES vendors(id) ON DELETE CASCADE,
  INDEX idx_vendor_docs_vendor (vendor_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =====================================================
-- ITEMS (Product/Service Catalog)
-- =====================================================
CREATE TABLE items (
  id              CHAR(36)      NOT NULL DEFAULT (UUID()),
  organization_id CHAR(36)      NOT NULL,
  name            VARCHAR(255)  NOT NULL,
  description     TEXT,
  unit_price      DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  tax_rate        DECIMAL(5,2)  NOT NULL DEFAULT 0.00,
  unit            VARCHAR(50)   DEFAULT 'unit',
  is_active       BOOLEAN       NOT NULL DEFAULT TRUE,
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE INDEX idx_items_org ON items(organization_id);

-- =====================================================
-- PROJECTS
-- =====================================================
CREATE TABLE projects (
  id              CHAR(36)      NOT NULL DEFAULT (UUID()),
  organization_id CHAR(36)      NOT NULL,
  customer_id     CHAR(36)      NOT NULL,
  name            VARCHAR(255)  NOT NULL,
  status          VARCHAR(50)   DEFAULT 'Active',
  description     TEXT,
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE INDEX idx_projects_org ON projects(organization_id);
CREATE INDEX idx_projects_customer ON projects(customer_id);

-- =====================================================
-- QUOTES
-- =====================================================
CREATE TABLE quotes (
  id              CHAR(36)      NOT NULL DEFAULT (UUID()),
  organization_id CHAR(36)      NOT NULL,
  customer_id     CHAR(36)      NOT NULL,
  quote_number    VARCHAR(50)   NOT NULL,
  reference_number VARCHAR(100),
  salesperson_id  CHAR(36),
  project_id      CHAR(36),
  subject         VARCHAR(500),
  status          ENUM('Draft', 'Sent', 'Accepted', 'Rejected', 'Invoiced') NOT NULL DEFAULT 'Draft',
  issue_date      DATE          NOT NULL,
  expiry_date     DATE,
  subtotal        DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  tax_amount      DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  shipping_charges DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  adjustment      DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  discount_amount DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  total           DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  notes           TEXT,
  terms           TEXT,
  created_by      CHAR(36),
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_quote_number_org (organization_id, quote_number),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (customer_id) REFERENCES customers(id),
  FOREIGN KEY (salesperson_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE INDEX idx_quotes_org ON quotes(organization_id);
CREATE INDEX idx_quotes_customer ON quotes(customer_id);

-- =====================================================
-- QUOTE LINE ITEMS
-- =====================================================
CREATE TABLE quote_line_items (
  id              CHAR(36)      NOT NULL DEFAULT (UUID()),
  organization_id CHAR(36)      NOT NULL,
  quote_id        CHAR(36)      NOT NULL,
  item_id         CHAR(36),
  description     VARCHAR(500)  NOT NULL,
  quantity        DECIMAL(10,2) NOT NULL DEFAULT 1.00,
  unit_price      DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  discount_amount DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  is_discount_percent BOOLEAN NOT NULL DEFAULT FALSE,
  tax_rate        DECIMAL(5,2)  NOT NULL DEFAULT 0.00,
  tax_amount      DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  line_total      DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  sort_order      INT           NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (quote_id) REFERENCES quotes(id) ON DELETE CASCADE,
  FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE INDEX idx_quote_lines_org ON quote_line_items(organization_id);
CREATE INDEX idx_quote_lines_quote ON quote_line_items(quote_id);

-- =====================================================
-- INVOICES
-- =====================================================
CREATE TABLE invoices (
  id              CHAR(36)      NOT NULL DEFAULT (UUID()),
  organization_id CHAR(36)      NOT NULL,
  customer_id     CHAR(36)      NOT NULL,
  quote_id        CHAR(36),
  invoice_number  VARCHAR(50)   NOT NULL,
  reference_number VARCHAR(100),
  salesperson_id  CHAR(36),
  project_id      CHAR(36),
  subject         VARCHAR(500),
  status          ENUM('Draft','Unpaid','Partially Paid','Paid','Overdue') NOT NULL DEFAULT 'Draft',
  issue_date      DATE          NOT NULL,
  due_date        DATE,
  subtotal        DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  tax_amount      DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  shipping_charges DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  adjustment      DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  discount_amount DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  total           DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  amount_paid     DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  balance_due     DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  notes           TEXT,
  terms           TEXT,
  created_by      CHAR(36),
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_invoice_number_org (organization_id, invoice_number),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (customer_id) REFERENCES customers(id),
  FOREIGN KEY (quote_id) REFERENCES quotes(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (salesperson_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE INDEX idx_invoices_org ON invoices(organization_id);
CREATE INDEX idx_invoices_customer ON invoices(customer_id);
CREATE INDEX idx_invoices_status ON invoices(status);
CREATE INDEX idx_invoices_due_date ON invoices(due_date);

-- =====================================================
-- INVOICE LINE ITEMS
-- =====================================================
CREATE TABLE invoice_line_items (
  id              CHAR(36)      NOT NULL DEFAULT (UUID()),
  organization_id CHAR(36)      NOT NULL,
  invoice_id      CHAR(36)      NOT NULL,
  item_id         CHAR(36),
  description     VARCHAR(500)  NOT NULL,
  quantity        DECIMAL(10,2) NOT NULL DEFAULT 1.00,
  unit_price      DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  discount_amount DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  is_discount_percent BOOLEAN NOT NULL DEFAULT FALSE,
  tax_rate        DECIMAL(5,2)  NOT NULL DEFAULT 0.00,
  tax_amount      DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  line_total      DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  sort_order      INT           NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE,
  FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE INDEX idx_invoice_lines_org ON invoice_line_items(organization_id);
CREATE INDEX idx_invoice_lines_invoice ON invoice_line_items(invoice_id);

-- =====================================================
-- PAYMENTS
-- =====================================================
CREATE TABLE payments (
  id              CHAR(36)      NOT NULL DEFAULT (UUID()),
  organization_id CHAR(36)      NOT NULL,
  invoice_id      CHAR(36)      NOT NULL,
  amount          DECIMAL(15,2) NOT NULL,
  payment_date    DATE          NOT NULL,
  payment_method  ENUM('cash','bank_transfer','credit_card','check','other') DEFAULT 'bank_transfer',
  reference       VARCHAR(255),
  notes           TEXT,
  created_by      CHAR(36),
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE INDEX idx_payments_org ON payments(organization_id);
CREATE INDEX idx_payments_invoice ON payments(invoice_id);

-- =====================================================
-- INVOICE SEQUENCE COUNTER (for auto-numbering)
-- =====================================================
CREATE TABLE invoice_sequences (
  organization_id   CHAR(36)  NOT NULL,
  last_invoice_seq  INT       NOT NULL DEFAULT 0,
  last_quote_seq    INT       NOT NULL DEFAULT 0,
  last_adjustment_seq INT     NOT NULL DEFAULT 0,
  last_po_seq       INT       NOT NULL DEFAULT 0,
  last_sales_return_seq INT   NOT NULL DEFAULT 0,
  last_purchase_return_seq INT NOT NULL DEFAULT 0,
  last_transfer_seq INT       NOT NULL DEFAULT 0,
  last_so_seq       INT       NOT NULL DEFAULT 0,
  last_dn_seq       INT       NOT NULL DEFAULT 0,
  last_grn_seq      INT       NOT NULL DEFAULT 0,
  last_pinv_seq     INT       NOT NULL DEFAULT 0,
  last_vendor_quote_seq INT   NOT NULL DEFAULT 0,
  PRIMARY KEY (organization_id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
) ENGINE=InnoDB;
