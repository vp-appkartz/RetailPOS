USE invoice_portal;

-- Add new columns to invoices table
ALTER TABLE invoices
ADD COLUMN reference_number VARCHAR(100) AFTER invoice_number,
ADD COLUMN salesperson_id CHAR(36) AFTER reference_number,
ADD COLUMN project_id CHAR(36) AFTER salesperson_id,
ADD COLUMN subject VARCHAR(500) AFTER project_id,
ADD COLUMN shipping_charges DECIMAL(15,2) NOT NULL DEFAULT 0.00 AFTER tax_amount,
ADD COLUMN adjustment DECIMAL(15,2) NOT NULL DEFAULT 0.00 AFTER shipping_charges;

-- Add foreign keys
ALTER TABLE invoices
ADD CONSTRAINT fk_invoices_salesperson_migration FOREIGN KEY (salesperson_id) REFERENCES users(id) ON DELETE SET NULL,
ADD CONSTRAINT fk_invoices_project_migration FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL;

-- Add discount fields strictly to line items
ALTER TABLE invoice_line_items
ADD COLUMN discount_amount DECIMAL(15,2) NOT NULL DEFAULT 0.00 AFTER unit_price,
ADD COLUMN is_discount_percent BOOLEAN NOT NULL DEFAULT FALSE AFTER discount_amount;

-- Update quotes as well to keep line items consistent
ALTER TABLE quote_line_items
ADD COLUMN discount_amount DECIMAL(15,2) NOT NULL DEFAULT 0.00 AFTER unit_price,
ADD COLUMN is_discount_percent BOOLEAN NOT NULL DEFAULT FALSE AFTER discount_amount;
