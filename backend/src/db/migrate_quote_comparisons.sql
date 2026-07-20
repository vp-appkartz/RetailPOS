-- ============================================================
-- Migration: Quote Comparisons
-- Enables side-by-side vendor quote comparison sessions
-- with per-item vendor selection tracking
-- ============================================================

-- 1. Comparison session header
CREATE TABLE IF NOT EXISTS quote_comparisons (
  id               CHAR(36) NOT NULL PRIMARY KEY DEFAULT (UUID()),
  organization_id  CHAR(36) NOT NULL,
  comparison_number VARCHAR(50) NOT NULL,
  title            VARCHAR(255) NOT NULL,
  status           ENUM('Draft','Finalized') NOT NULL DEFAULT 'Draft',
  notes            TEXT,
  created_by       CHAR(36),
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_qc_org (organization_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Per-item vendor selection within a comparison
CREATE TABLE IF NOT EXISTS quote_comparison_selections (
  id                    CHAR(36) NOT NULL PRIMARY KEY DEFAULT (UUID()),
  organization_id       CHAR(36) NOT NULL,
  comparison_id         CHAR(36) NOT NULL,
  item_id               CHAR(36) NOT NULL,
  selected_vendor_id    CHAR(36) DEFAULT NULL,
  selected_quote_id     CHAR(36) DEFAULT NULL,
  selected_quantity     DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  selected_unit_price   DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  selected_lead_time    VARCHAR(100) DEFAULT NULL,
  notes                 VARCHAR(500) DEFAULT NULL,
  created_at            DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (comparison_id) REFERENCES quote_comparisons(id) ON DELETE CASCADE,
  FOREIGN KEY (item_id) REFERENCES items(id),
  UNIQUE KEY uq_comp_item (comparison_id, item_id),
  INDEX idx_qcs_comp (comparison_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Add sequence counter for auto-numbering (QC-0001)
ALTER TABLE invoice_sequences ADD COLUMN last_qc_seq INT NOT NULL DEFAULT 0;
