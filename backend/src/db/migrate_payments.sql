CREATE TABLE IF NOT EXISTS customer_payments (
    id CHAR(36) NOT NULL,
    organization_id CHAR(36) NOT NULL,
    customer_id CHAR(36) NOT NULL,
    payment_number VARCHAR(50) NOT NULL,
    amount_received DECIMAL(15,2) NOT NULL,
    bank_charges DECIMAL(15,2) DEFAULT 0.00,
    payment_date DATE NOT NULL,
    payment_mode ENUM('Cash', 'Bank Remittance', 'Bank Transfer', 'Credit Card', 'Check', 'Other') DEFAULT 'Bank Transfer',
    reference VARCHAR(255),
    created_by CHAR(36),
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
    FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE,
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- Ignore error if column already exists
SET @dbname = DATABASE();
SET @tablename = 'payments';
SET @columnname = 'customer_payment_id';
SET @preparedStatement = (SELECT IF(
  (
    SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
    WHERE
      (table_name = @tablename)
      AND (table_schema = @dbname)
      AND (column_name = @columnname)
  ) > 0,
  "SELECT 1",
  "ALTER TABLE payments ADD COLUMN customer_payment_id CHAR(36) NULL AFTER invoice_id, ADD CONSTRAINT fk_payments_customer_payment FOREIGN KEY (customer_payment_id) REFERENCES customer_payments(id) ON DELETE CASCADE"
));
PREPARE alterIfNotExists FROM @preparedStatement;
EXECUTE alterIfNotExists;
DEALLOCATE PREPARE alterIfNotExists;

-- Update payment_method ENUM properly
ALTER TABLE payments MODIFY COLUMN payment_method VARCHAR(50);
UPDATE payments SET payment_method = 'Bank Transfer' WHERE payment_method = 'bank_transfer';
UPDATE payments SET payment_method = 'Cash' WHERE payment_method = 'cash';
UPDATE payments SET payment_method = 'Credit Card' WHERE payment_method = 'credit_card';
UPDATE payments SET payment_method = 'Check' WHERE payment_method = 'check';
UPDATE payments SET payment_method = 'Other' WHERE payment_method = 'other';
ALTER TABLE payments MODIFY COLUMN payment_method ENUM('Cash', 'Bank Remittance', 'Bank Transfer', 'Credit Card', 'Check', 'Other') DEFAULT 'Bank Transfer';
