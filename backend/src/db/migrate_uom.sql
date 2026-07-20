-- 1. Create uoms table
CREATE TABLE IF NOT EXISTS uoms (
  id              CHAR(36)      NOT NULL DEFAULT (UUID()),
  organization_id CHAR(36)      NOT NULL,
  name            VARCHAR(255)  NOT NULL,
  short_name      VARCHAR(50)   NOT NULL,
  decimal_places  INT           NOT NULL DEFAULT 2,
  description     TEXT,
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE INDEX idx_uoms_org ON uoms(organization_id);

-- 2. Modify items table
-- We add uom_id (nullable initially so we don't break existing rows)
ALTER TABLE items ADD COLUMN uom_id CHAR(36) DEFAULT NULL AFTER tax_rate;

-- Add foreign key constraint
ALTER TABLE items ADD CONSTRAINT fk_items_uom FOREIGN KEY (uom_id) REFERENCES uoms(id) ON DELETE SET NULL;

-- 3. We can gracefully drop the old `unit` column
ALTER TABLE items DROP COLUMN unit;

