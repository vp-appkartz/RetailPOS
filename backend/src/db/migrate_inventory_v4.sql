-- =====================================================
-- Inventory Multi-Level Migration V4
-- =====================================================

CREATE TABLE IF NOT EXISTS item_groups (
  id              CHAR(36)      NOT NULL DEFAULT (UUID()),
  organization_id CHAR(36)      NOT NULL,
  name            VARCHAR(255)  NOT NULL,
  description     TEXT,
  is_active       BOOLEAN       NOT NULL DEFAULT TRUE,
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE INDEX idx_item_groups_org ON item_groups(organization_id);

CREATE TABLE IF NOT EXISTS item_categories (
  id              CHAR(36)      NOT NULL DEFAULT (UUID()),
  organization_id CHAR(36)      NOT NULL,
  group_id        CHAR(36)      NOT NULL,
  name            VARCHAR(255)  NOT NULL,
  description     TEXT,
  is_active       BOOLEAN       NOT NULL DEFAULT TRUE,
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (group_id) REFERENCES item_groups(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE INDEX idx_item_cats_org ON item_categories(organization_id);
CREATE INDEX idx_item_cats_grp ON item_categories(group_id);

-- Alter existing items table
ALTER TABLE items ADD COLUMN category_id CHAR(36) NULL;
ALTER TABLE items ADD FOREIGN KEY (category_id) REFERENCES item_categories(id) ON DELETE SET NULL;
