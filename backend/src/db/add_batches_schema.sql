-- =====================================================
-- MULTI-TENANT BATCH MANAGEMENT SCHEMA
-- =====================================================
USE invoice_portal;

CREATE TABLE IF NOT EXISTS organization_settings (
  organization_id CHAR(36) NOT NULL,
  batch_strategy  ENUM('FEFO', 'MANUAL') NOT NULL DEFAULT 'MANUAL',
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (organization_id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS inventory_batches (
  id              CHAR(36)      NOT NULL,
  organization_id CHAR(36)      NOT NULL,
  item_id         CHAR(36)      NOT NULL,
  batch_number    VARCHAR(100)  NOT NULL,
  expiry_date     DATE          NOT NULL,
  quantity        DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_batch_number_org_item (organization_id, item_id, batch_number),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE INDEX idx_batches_org_item ON inventory_batches(organization_id, item_id);
CREATE INDEX idx_batches_expiry ON inventory_batches(expiry_date);
