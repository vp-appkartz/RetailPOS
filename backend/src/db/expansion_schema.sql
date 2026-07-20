-- =====================================================
-- MULTI-STORE WAREHOUSES
-- =====================================================
CREATE TABLE IF NOT EXISTS warehouses (
  id              CHAR(36)      NOT NULL DEFAULT (UUID()),
  organization_id CHAR(36)      NOT NULL,
  name            VARCHAR(255)  NOT NULL,
  code            VARCHAR(50)   NOT NULL,
  address         VARCHAR(500),
  is_active       BOOLEAN       NOT NULL DEFAULT TRUE,
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_warehouse_code_org (organization_id, code),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS warehouse_item_stocks (
  organization_id CHAR(36)      NOT NULL,
  warehouse_id    CHAR(36)      NOT NULL,
  item_id         CHAR(36)      NOT NULL,
  quantity_on_hand DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (warehouse_id, item_id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (warehouse_id) REFERENCES warehouses(id) ON DELETE CASCADE,
  FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- =====================================================
-- VENDORS & PURCHASES
-- =====================================================
CREATE TABLE IF NOT EXISTS vendors (
  id              CHAR(36)      NOT NULL DEFAULT (UUID()),
  organization_id CHAR(36)      NOT NULL,
  company_name    VARCHAR(255)  NOT NULL,
  contact_name    VARCHAR(255),
  email           VARCHAR(255),
  phone           VARCHAR(50),
  address         VARCHAR(500),
  tax_number      VARCHAR(100),
  is_active       BOOLEAN       NOT NULL DEFAULT TRUE,
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS purchase_orders (
  id              CHAR(36)      NOT NULL DEFAULT (UUID()),
  organization_id CHAR(36)      NOT NULL,
  vendor_id       CHAR(36)      NOT NULL,
  po_number       VARCHAR(50)   NOT NULL,
  reference_number VARCHAR(100),
  status          ENUM('Draft', 'Ordered', 'Received', 'Cancelled') NOT NULL DEFAULT 'Draft',
  issue_date      DATE          NOT NULL,
  expected_date   DATE,
  warehouse_id    CHAR(36),
  subtotal        DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  tax_amount      DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  total           DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  notes           TEXT,
  created_by      CHAR(36),
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_po_number_org (organization_id, po_number),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (vendor_id) REFERENCES vendors(id),
  FOREIGN KEY (warehouse_id) REFERENCES warehouses(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS purchase_order_line_items (
  id              CHAR(36)      NOT NULL DEFAULT (UUID()),
  organization_id CHAR(36)      NOT NULL,
  purchase_order_id CHAR(36)    NOT NULL,
  item_id         CHAR(36),
  description     VARCHAR(500)  NOT NULL,
  quantity        DECIMAL(10,2) NOT NULL DEFAULT 1.00,
  unit_price      DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  tax_rate        DECIMAL(5,2)  NOT NULL DEFAULT 0.00,
  tax_amount      DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  line_total      DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  sort_order      INT           NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (purchase_order_id) REFERENCES purchase_orders(id) ON DELETE CASCADE,
  FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- =====================================================
-- RETURNS
-- =====================================================
CREATE TABLE IF NOT EXISTS sales_returns (
  id              CHAR(36)      NOT NULL DEFAULT (UUID()),
  organization_id CHAR(36)      NOT NULL,
  customer_id     CHAR(36)      NOT NULL,
  invoice_id      CHAR(36),
  return_number   VARCHAR(50)   NOT NULL,
  return_date     DATE          NOT NULL,
  refund_amount   DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  notes           TEXT,
  created_by      CHAR(36),
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sales_return_org (organization_id, return_number),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (customer_id) REFERENCES customers(id),
  FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS sales_return_line_items (
  id              CHAR(36)      NOT NULL DEFAULT (UUID()),
  organization_id CHAR(36)      NOT NULL,
  sales_return_id CHAR(36)      NOT NULL,
  item_id         CHAR(36),
  description     VARCHAR(500)  NOT NULL,
  quantity        DECIMAL(10,2) NOT NULL DEFAULT 1.00,
  unit_price      DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  line_total      DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  PRIMARY KEY (id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (sales_return_id) REFERENCES sales_returns(id) ON DELETE CASCADE,
  FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS purchase_returns (
  id              CHAR(36)      NOT NULL DEFAULT (UUID()),
  organization_id CHAR(36)      NOT NULL,
  vendor_id       CHAR(36)      NOT NULL,
  purchase_order_id CHAR(36),
  return_number   VARCHAR(50)   NOT NULL,
  return_date     DATE          NOT NULL,
  refund_amount   DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  notes           TEXT,
  created_by      CHAR(36),
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_purchase_return_org (organization_id, return_number),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (vendor_id) REFERENCES vendors(id),
  FOREIGN KEY (purchase_order_id) REFERENCES purchase_orders(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS purchase_return_line_items (
  id              CHAR(36)      NOT NULL DEFAULT (UUID()),
  organization_id CHAR(36)      NOT NULL,
  purchase_return_id CHAR(36)    NOT NULL,
  item_id         CHAR(36),
  description     VARCHAR(500)  NOT NULL,
  quantity        DECIMAL(10,2) NOT NULL DEFAULT 1.00,
  unit_price      DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  line_total      DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  PRIMARY KEY (id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (purchase_return_id) REFERENCES purchase_returns(id) ON DELETE CASCADE,
  FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- =====================================================
-- WAREHOUSE TRANSFERS
-- =====================================================
CREATE TABLE IF NOT EXISTS warehouse_transfers (
  id              CHAR(36)      NOT NULL DEFAULT (UUID()),
  organization_id CHAR(36)      NOT NULL,
  transfer_number VARCHAR(50)   NOT NULL,
  source_warehouse_id CHAR(36)  NOT NULL,
  destination_warehouse_id CHAR(36) NOT NULL,
  status          ENUM('Draft', 'Transit', 'Completed') NOT NULL DEFAULT 'Draft',
  transfer_date   DATE          NOT NULL,
  notes           TEXT,
  created_by      CHAR(36),
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_transfer_number_org (organization_id, transfer_number),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (source_warehouse_id) REFERENCES warehouses(id),
  FOREIGN KEY (destination_warehouse_id) REFERENCES warehouses(id),
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS warehouse_transfer_line_items (
  id              CHAR(36)      NOT NULL DEFAULT (UUID()),
  organization_id CHAR(36)      NOT NULL,
  warehouse_transfer_id CHAR(36) NOT NULL,
  item_id         CHAR(36),
  description     VARCHAR(500)  NOT NULL,
  quantity        DECIMAL(10,2) NOT NULL DEFAULT 1.00,
  PRIMARY KEY (id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (warehouse_transfer_id) REFERENCES warehouse_transfers(id) ON DELETE CASCADE,
  FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- =====================================================
-- SEQUENCE COUNTERS UPDATES
-- =====================================================
ALTER TABLE invoice_sequences ADD COLUMN last_po_seq INT NOT NULL DEFAULT 0;
ALTER TABLE invoice_sequences ADD COLUMN last_sales_return_seq INT NOT NULL DEFAULT 0;
ALTER TABLE invoice_sequences ADD COLUMN last_purchase_return_seq INT NOT NULL DEFAULT 0;
ALTER TABLE invoice_sequences ADD COLUMN last_transfer_seq INT NOT NULL DEFAULT 0;
