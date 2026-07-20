-- =====================================================
-- Tax Module Migration
-- =====================================================
USE invoice_portal;

-- 1. Create taxes table
CREATE TABLE IF NOT EXISTS taxes (
  id              CHAR(36)     NOT NULL PRIMARY KEY,
  organization_id CHAR(36)     CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  name            VARCHAR(100) NOT NULL,
  description     VARCHAR(255) NULL,
  rate            DECIMAL(5,2) NOT NULL DEFAULT 0.00,
  is_combo        BOOLEAN      NOT NULL DEFAULT FALSE,
  is_active       BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  INDEX idx_taxes_org (organization_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Create tax_components table for Combo Taxes (e.g., GST + HST)
CREATE TABLE IF NOT EXISTS tax_components (
  id               CHAR(36) NOT NULL PRIMARY KEY,
  organization_id  CHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  combo_tax_id     CHAR(36) NOT NULL,
  component_tax_id CHAR(36) NOT NULL,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (combo_tax_id) REFERENCES taxes(id) ON DELETE CASCADE,
  FOREIGN KEY (component_tax_id) REFERENCES taxes(id) ON DELETE CASCADE,
  UNIQUE KEY uq_tax_comp (combo_tax_id, component_tax_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Add tax_id defaults to customers and items
ALTER TABLE customers
  ADD COLUMN tax_id CHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL AFTER tax_rule,
  ADD CONSTRAINT fk_customer_tax FOREIGN KEY (tax_id) REFERENCES taxes(id) ON DELETE SET NULL;

ALTER TABLE items
  ADD COLUMN tax_id CHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL AFTER tax_rate,
  ADD CONSTRAINT fk_item_tax FOREIGN KEY (tax_id) REFERENCES taxes(id) ON DELETE SET NULL;

-- 4. Add tax_id tracking to line items
ALTER TABLE quote_line_items
  ADD COLUMN tax_id CHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL AFTER tax_rate,
  ADD CONSTRAINT fk_qli_tax FOREIGN KEY (tax_id) REFERENCES taxes(id) ON DELETE SET NULL;

ALTER TABLE invoice_line_items
  ADD COLUMN tax_id CHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL AFTER tax_rate,
  ADD CONSTRAINT fk_ili_tax FOREIGN KEY (tax_id) REFERENCES taxes(id) ON DELETE SET NULL;
