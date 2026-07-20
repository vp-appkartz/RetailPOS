-- Fix: Add Sales Return and Purchase Return to stock_ledger_transactions ENUM

ALTER TABLE stock_ledger_transactions MODIFY COLUMN transaction_type ENUM('Opening Balance', 'Sales Invoice', 'Stock Adjustment', 'Stock Take', 'Sales Return', 'Purchase Return') NOT NULL;
