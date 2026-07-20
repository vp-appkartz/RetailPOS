-- Migration: Credit Note Allocations

-- 1. Add credit_note to payments ENUM
ALTER TABLE payments MODIFY COLUMN payment_method ENUM('cash','bank_transfer','credit_card','check','other','credit_note') DEFAULT 'bank_transfer';

-- 2. Add allocated_amount to sales_returns
ALTER TABLE sales_returns ADD COLUMN allocated_amount DECIMAL(15,2) NOT NULL DEFAULT 0.00;

-- 3. Create credit_note_allocations table
CREATE TABLE IF NOT EXISTS credit_note_allocations (
  id              CHAR(36)      NOT NULL DEFAULT (UUID()),
  organization_id CHAR(36)      NOT NULL,
  sales_return_id CHAR(36)      NOT NULL,
  invoice_id      CHAR(36)      NOT NULL,
  amount          DECIMAL(15,2) NOT NULL,
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (sales_return_id) REFERENCES sales_returns(id) ON DELETE CASCADE,
  FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE
) ENGINE=InnoDB;
