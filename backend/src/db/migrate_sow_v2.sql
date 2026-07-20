-- =====================================================
-- ORGANIZATION SETTINGS INVENTORY TRIGGERS
-- =====================================================
ALTER TABLE organizations ADD COLUMN sales_stock_decrement_trigger ENUM('delivery_note', 'invoice', 'both') DEFAULT 'delivery_note';
ALTER TABLE organizations ADD COLUMN purchase_stock_increment_trigger ENUM('grn', 'invoice', 'both') DEFAULT 'grn';

-- =====================================================
-- GRANULAR WAREHOUSE SPATIAL COORDINATES & LOCATIONS
-- =====================================================
CREATE TABLE IF NOT EXISTS warehouse_locations (
  id              CHAR(36)      NOT NULL DEFAULT (UUID()),
  organization_id CHAR(36)      NOT NULL,
  warehouse_id    CHAR(36)      NOT NULL,
  zone            VARCHAR(100)  DEFAULT 'Zone A',
  aisle           VARCHAR(100)  DEFAULT 'Aisle 1',
  rack            VARCHAR(100)  DEFAULT 'Rack 1',
  shelf           VARCHAR(100)  DEFAULT 'Shelf 1',
  code            VARCHAR(100)  NOT NULL,
  name            VARCHAR(255)  NOT NULL,
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_location_code_org (organization_id, code),
  FOREIGN KEY (warehouse_id) REFERENCES warehouses(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS warehouse_location_stocks (
  organization_id CHAR(36)      NOT NULL,
  warehouse_id    CHAR(36)      NOT NULL,
  location_id     CHAR(36)      NOT NULL,
  item_id         CHAR(36)      NOT NULL,
  quantity_on_hand DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (location_id, item_id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (warehouse_id) REFERENCES warehouses(id) ON DELETE CASCADE,
  FOREIGN KEY (location_id) REFERENCES warehouse_locations(id) ON DELETE CASCADE,
  FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- =====================================================
-- OUTBOUND SALES WORKFLOW
-- =====================================================
CREATE TABLE IF NOT EXISTS sales_orders (
  id              CHAR(36)      NOT NULL DEFAULT (UUID()),
  organization_id CHAR(36)      NOT NULL,
  customer_id     CHAR(36)      NOT NULL,
  quote_id        CHAR(36),
  order_number    VARCHAR(50)   NOT NULL,
  reference_number VARCHAR(100),
  salesperson_id  CHAR(36),
  project_id      CHAR(36),
  subject         VARCHAR(500),
  status          ENUM('Draft', 'Approved', 'Dispatched', 'Completed', 'Cancelled') NOT NULL DEFAULT 'Draft',
  issue_date      DATE          NOT NULL,
  delivery_date   DATE,
  subtotal        DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  tax_amount      DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  total           DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  notes           TEXT,
  created_by      CHAR(36),
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_so_number_org (organization_id, order_number),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (customer_id) REFERENCES customers(id),
  FOREIGN KEY (quote_id) REFERENCES quotes(id) ON DELETE SET NULL,
  FOREIGN KEY (salesperson_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS sales_order_line_items (
  id              CHAR(36)      NOT NULL DEFAULT (UUID()),
  organization_id CHAR(36)      NOT NULL,
  sales_order_id  CHAR(36)      NOT NULL,
  item_id         CHAR(36),
  description     VARCHAR(500)  NOT NULL,
  quantity        DECIMAL(10,2) NOT NULL DEFAULT 1.00,
  unit_price      DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  discount_amount DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  is_discount_percent BOOLEAN   NOT NULL DEFAULT FALSE,
  tax_rate        DECIMAL(5,2)  NOT NULL DEFAULT 0.00,
  tax_amount      DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  line_total      DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  sort_order      INT           NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (sales_order_id) REFERENCES sales_orders(id) ON DELETE CASCADE,
  FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS delivery_notes (
  id              CHAR(36)      NOT NULL DEFAULT (UUID()),
  organization_id CHAR(36)      NOT NULL,
  sales_order_id  CHAR(36)      NOT NULL,
  delivery_number VARCHAR(50)   NOT NULL,
  delivery_date   DATE          NOT NULL,
  status          ENUM('Draft', 'Dispatched', 'Cancelled') NOT NULL DEFAULT 'Draft',
  warehouse_id    CHAR(36)      NOT NULL,
  notes           TEXT,
  created_by      CHAR(36),
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_dn_number_org (organization_id, delivery_number),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (sales_order_id) REFERENCES sales_orders(id) ON DELETE CASCADE,
  FOREIGN KEY (warehouse_id) REFERENCES warehouses(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS delivery_note_line_items (
  id              CHAR(36)      NOT NULL DEFAULT (UUID()),
  organization_id CHAR(36)      NOT NULL,
  delivery_note_id CHAR(36)      NOT NULL,
  sales_order_line_item_id CHAR(36) NOT NULL,
  item_id         CHAR(36),
  description     VARCHAR(500)  NOT NULL,
  quantity_ordered DECIMAL(10,2) NOT NULL DEFAULT 1.00,
  quantity_shipped DECIMAL(10,2) NOT NULL DEFAULT 1.00,
  warehouse_location_id CHAR(36),
  PRIMARY KEY (id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (delivery_note_id) REFERENCES delivery_notes(id) ON DELETE CASCADE,
  FOREIGN KEY (sales_order_line_item_id) REFERENCES sales_order_line_items(id) ON DELETE CASCADE,
  FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE SET NULL,
  FOREIGN KEY (warehouse_location_id) REFERENCES warehouse_locations(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS invoice_delivery_notes (
  invoice_id       CHAR(36)      NOT NULL,
  delivery_note_id CHAR(36)      NOT NULL,
  PRIMARY KEY (invoice_id, delivery_note_id),
  FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE,
  FOREIGN KEY (delivery_note_id) REFERENCES delivery_notes(id) ON DELETE CASCADE
) ENGINE=InnoDB;

ALTER TABLE sales_returns ADD COLUMN affect_inventory BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE sales_return_line_items ADD COLUMN warehouse_location_id CHAR(36) DEFAULT NULL;
ALTER TABLE sales_return_line_items ADD CONSTRAINT fk_sales_return_location FOREIGN KEY (warehouse_location_id) REFERENCES warehouse_locations(id) ON DELETE SET NULL;

-- =====================================================
-- INBOUND PURCHASE WORKFLOW
-- =====================================================
CREATE TABLE IF NOT EXISTS vendor_quotes (
  id              CHAR(36)      NOT NULL DEFAULT (UUID()),
  organization_id CHAR(36)      NOT NULL,
  vendor_id       CHAR(36)      NOT NULL,
  quote_number    VARCHAR(50)   NOT NULL,
  reference_number VARCHAR(100),
  issue_date      DATE          NOT NULL,
  valid_until     DATE,
  lead_time       VARCHAR(100)  DEFAULT '3-5 days',
  pdf_url         VARCHAR(500),
  status          ENUM('Received', 'Approved', 'Rejected') NOT NULL DEFAULT 'Received',
  notes           TEXT,
  created_by      CHAR(36),
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_vendor_quote_number_org (organization_id, quote_number),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (vendor_id) REFERENCES vendors(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS vendor_quote_line_items (
  id              CHAR(36)      NOT NULL DEFAULT (UUID()),
  organization_id CHAR(36)      NOT NULL,
  vendor_quote_id CHAR(36)      NOT NULL,
  item_id         CHAR(36),
  description     VARCHAR(500)  NOT NULL,
  quantity        DECIMAL(10,2) NOT NULL DEFAULT 1.00,
  unit_price      DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  tax_rate        DECIMAL(5,2)  NOT NULL DEFAULT 0.00,
  tax_amount      DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  line_total      DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  PRIMARY KEY (id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (vendor_quote_id) REFERENCES vendor_quotes(id) ON DELETE CASCADE,
  FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE SET NULL
) ENGINE=InnoDB;

ALTER TABLE purchase_orders ADD COLUMN vendor_quote_id CHAR(36) DEFAULT NULL AFTER po_number;
ALTER TABLE purchase_orders ADD CONSTRAINT fk_po_vendor_quote FOREIGN KEY (vendor_quote_id) REFERENCES vendor_quotes(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS goods_receipt_notes (
  id              CHAR(36)      NOT NULL DEFAULT (UUID()),
  organization_id CHAR(36)      NOT NULL,
  grn_number      VARCHAR(50)   NOT NULL,
  receipt_date    DATE          NOT NULL,
  status          ENUM('Received', 'Cancelled') NOT NULL DEFAULT 'Received',
  warehouse_id    CHAR(36)      NOT NULL,
  notes           TEXT,
  created_by      CHAR(36),
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_grn_number_org (organization_id, grn_number),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (warehouse_id) REFERENCES warehouses(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS grn_line_items (
  id              CHAR(36)      NOT NULL DEFAULT (UUID()),
  organization_id CHAR(36)      NOT NULL,
  grn_id          CHAR(36)      NOT NULL,
  purchase_order_line_item_id CHAR(36) NOT NULL,
  item_id         CHAR(36),
  description     VARCHAR(500)  NOT NULL,
  quantity_ordered DECIMAL(10,2) NOT NULL DEFAULT 1.00,
  quantity_received DECIMAL(10,2) NOT NULL DEFAULT 1.00,
  warehouse_location_id CHAR(36),
  PRIMARY KEY (id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (grn_id) REFERENCES goods_receipt_notes(id) ON DELETE CASCADE,
  FOREIGN KEY (purchase_order_line_item_id) REFERENCES purchase_order_line_items(id) ON DELETE CASCADE,
  FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE SET NULL,
  FOREIGN KEY (warehouse_location_id) REFERENCES warehouse_locations(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS grn_purchase_orders (
  grn_id            CHAR(36)      NOT NULL,
  purchase_order_id CHAR(36)      NOT NULL,
  PRIMARY KEY (grn_id, purchase_order_id),
  FOREIGN KEY (grn_id) REFERENCES goods_receipt_notes(id) ON DELETE CASCADE,
  FOREIGN KEY (purchase_order_id) REFERENCES purchase_orders(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS purchase_invoices (
  id              CHAR(36)      NOT NULL DEFAULT (UUID()),
  organization_id CHAR(36)      NOT NULL,
  vendor_id       CHAR(36)      NOT NULL,
  invoice_number  VARCHAR(50)   NOT NULL,
  reference_number VARCHAR(100),
  status          ENUM('Unpaid', 'Partially Paid', 'Paid', 'Overdue') NOT NULL DEFAULT 'Unpaid',
  issue_date      DATE          NOT NULL,
  due_date        DATE,
  subtotal        DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  tax_amount      DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  total           DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  amount_paid     DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  balance_due     DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  notes           TEXT,
  created_by      CHAR(36),
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_purchase_invoice_number_org (organization_id, invoice_number),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (vendor_id) REFERENCES vendors(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS purchase_invoice_line_items (
  id              CHAR(36)      NOT NULL DEFAULT (UUID()),
  organization_id CHAR(36)      NOT NULL,
  purchase_invoice_id CHAR(36)   NOT NULL,
  item_id         CHAR(36),
  description     VARCHAR(500)  NOT NULL,
  quantity        DECIMAL(10,2) NOT NULL DEFAULT 1.00,
  unit_price      DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  tax_rate        DECIMAL(5,2)  NOT NULL DEFAULT 0.00,
  tax_amount      DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  line_total      DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  PRIMARY KEY (id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (purchase_invoice_id) REFERENCES purchase_invoices(id) ON DELETE CASCADE,
  FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS purchase_invoice_grns (
  purchase_invoice_id CHAR(36)  NOT NULL,
  grn_id             CHAR(36)  NOT NULL,
  PRIMARY KEY (purchase_invoice_id, grn_id),
  FOREIGN KEY (purchase_invoice_id) REFERENCES purchase_invoices(id) ON DELETE CASCADE,
  FOREIGN KEY (grn_id) REFERENCES goods_receipt_notes(id) ON DELETE CASCADE
) ENGINE=InnoDB;

ALTER TABLE purchase_returns ADD COLUMN affect_inventory BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE purchase_return_line_items ADD COLUMN warehouse_location_id CHAR(36) DEFAULT NULL;
ALTER TABLE purchase_return_line_items ADD CONSTRAINT fk_purchase_return_location FOREIGN KEY (warehouse_location_id) REFERENCES warehouse_locations(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS vendor_payments (
  id              CHAR(36)      NOT NULL DEFAULT (UUID()),
  organization_id CHAR(36)      NOT NULL,
  purchase_invoice_id CHAR(36)   NOT NULL,
  amount          DECIMAL(15,2) NOT NULL,
  payment_date    DATE          NOT NULL,
  payment_method  ENUM('cash', 'bank_transfer', 'credit_card', 'check', 'other') DEFAULT 'bank_transfer',
  reference       VARCHAR(255),
  notes           TEXT,
  created_by      CHAR(36),
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (purchase_invoice_id) REFERENCES purchase_invoices(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- =====================================================
-- STOCK TRANSFERS UPDATES
-- =====================================================
ALTER TABLE warehouse_transfers ADD COLUMN source_location_id CHAR(36) DEFAULT NULL AFTER source_warehouse_id;
ALTER TABLE warehouse_transfers ADD COLUMN destination_location_id CHAR(36) DEFAULT NULL AFTER destination_warehouse_id;
ALTER TABLE warehouse_transfers ADD CONSTRAINT fk_transfer_src_loc FOREIGN KEY (source_location_id) REFERENCES warehouse_locations(id) ON DELETE SET NULL;
ALTER TABLE warehouse_transfers ADD CONSTRAINT fk_transfer_dest_loc FOREIGN KEY (destination_location_id) REFERENCES warehouse_locations(id) ON DELETE SET NULL;

ALTER TABLE invoice_sequences ADD COLUMN last_so_seq INT NOT NULL DEFAULT 0;
ALTER TABLE invoice_sequences ADD COLUMN last_dn_seq INT NOT NULL DEFAULT 0;
ALTER TABLE invoice_sequences ADD COLUMN last_grn_seq INT NOT NULL DEFAULT 0;
ALTER TABLE invoice_sequences ADD COLUMN last_pinv_seq INT NOT NULL DEFAULT 0;
ALTER TABLE invoice_sequences ADD COLUMN last_vendor_quote_seq INT NOT NULL DEFAULT 0;
