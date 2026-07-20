-- =====================================================
-- Add Opening Balance Date to Customers & Opening Balance and Date to Vendors
-- =====================================================
USE invoice_portal;

ALTER TABLE customers
  ADD COLUMN opening_balance_date DATE NULL;

ALTER TABLE vendors
  ADD COLUMN opening_balance DECIMAL(15,2) NULL DEFAULT 0.00,
  ADD COLUMN opening_balance_date DATE NULL;
