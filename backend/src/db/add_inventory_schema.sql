-- =====================================================
-- MULTI-TENANT INVENTORY & STOCK SCHEMA UPGRADE
-- =====================================================
USE invoice_portal;

-- 1. Alter items table to support stock tracking columns
ALTER TABLE items 
  ADD COLUMN quantity_on_hand   DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN opening_stock      DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN opening_stock_rate DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN purchase_price     DECIMAL(15,2) NOT NULL DEFAULT 0.00;

-- 2. Create Stock Ledger Transactions table (audit logs)
CREATE TABLE IF NOT EXISTS stock_ledger_transactions (
  id              CHAR(36)      NOT NULL,
  organization_id CHAR(36)      NOT NULL,
  item_id         CHAR(36)      NOT NULL,
  transaction_type ENUM('Opening Balance', 'Sales Invoice', 'Stock Adjustment', 'Stock Take') NOT NULL,
  reference_id    CHAR(36)      NOT NULL, -- represents invoice ID, adjustment ID, item ID (for opening)
  quantity_change DECIMAL(10,2) NOT NULL, -- positive for restock, negative for sales/adjust out
  rate            DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  notes           VARCHAR(500),
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE INDEX idx_stock_ledger_org ON stock_ledger_transactions(organization_id);
CREATE INDEX idx_stock_ledger_item ON stock_ledger_transactions(item_id);

-- 3. Create Stock Adjustments table
CREATE TABLE IF NOT EXISTS stock_adjustments (
  id              CHAR(36)      NOT NULL,
  organization_id CHAR(36)      NOT NULL,
  adjustment_number VARCHAR(50) NOT NULL,
  adjustment_date DATE          NOT NULL,
  reason          VARCHAR(255)  NOT NULL DEFAULT 'Manual Adjustment', -- 'Damage', 'Theft', 'Stock Take', etc.
  notes           TEXT,
  created_by      CHAR(36),
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_adjustment_number_org (organization_id, adjustment_number),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE INDEX idx_adjustments_org ON stock_adjustments(organization_id);

-- 4. Create Stock Adjustment Line Items table
CREATE TABLE IF NOT EXISTS stock_adjustment_line_items (
  id              CHAR(36)      NOT NULL,
  organization_id CHAR(36)      NOT NULL,
  stock_adjustment_id CHAR(36)  NOT NULL,
  item_id         CHAR(36)      NOT NULL,
  quantity_adjusted DECIMAL(10,2) NOT NULL, -- discrepancy adjustment quantity (e.g. -2.00 or +5.00)
  notes           VARCHAR(255),
  PRIMARY KEY (id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (stock_adjustment_id) REFERENCES stock_adjustments(id) ON DELETE CASCADE,
  FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE INDEX idx_adj_lines_org ON stock_adjustment_line_items(organization_id);
CREATE INDEX idx_adj_lines_adj ON stock_adjustment_line_items(stock_adjustment_id);
CREATE INDEX idx_adj_lines_item ON stock_adjustment_line_items(item_id);
