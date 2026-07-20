-- migrate_quote_fields.sql
USE invoice_portal;

-- 1. Create projects table
CREATE TABLE IF NOT EXISTS projects (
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

-- Add index if not exists (MySQL doesn't support IF NOT EXISTS for indexes easily without stored procedures, so this might fail if ran twice, but it's fine for a one-off)
CREATE INDEX idx_projects_org ON projects(organization_id);
CREATE INDEX idx_projects_customer ON projects(customer_id);

-- 2. Add columns to quotes table
-- Adding columns one by one
-- We will just run ALTER TABLE. If it fails due to column existing, the user will see it, but it should succeed first time.
ALTER TABLE quotes
ADD COLUMN reference_number VARCHAR(100),
ADD COLUMN salesperson_id CHAR(36),
ADD COLUMN project_id CHAR(36),
ADD COLUMN subject VARCHAR(500),
ADD COLUMN shipping_charges DECIMAL(15,2) NOT NULL DEFAULT 0.00,
ADD COLUMN adjustment DECIMAL(15,2) NOT NULL DEFAULT 0.00;

-- Optional: foreign keys, we'll just add them nicely
ALTER TABLE quotes
ADD CONSTRAINT fk_quotes_salesperson FOREIGN KEY (salesperson_id) REFERENCES users(id) ON DELETE SET NULL,
ADD CONSTRAINT fk_quotes_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL;
