ALTER TABLE purchase_orders
ADD COLUMN shipping_charges DECIMAL(15,2) NOT NULL DEFAULT 0.00 AFTER notes,
ADD COLUMN adjustment DECIMAL(15,2) NOT NULL DEFAULT 0.00 AFTER shipping_charges,
ADD COLUMN discount_amount DECIMAL(15,2) NOT NULL DEFAULT 0.00 AFTER adjustment,
ADD COLUMN is_discount_percent BOOLEAN NOT NULL DEFAULT FALSE AFTER discount_amount;

ALTER TABLE purchase_order_line_items
ADD COLUMN discount_amount DECIMAL(15,2) NOT NULL DEFAULT 0.00 AFTER unit_price,
ADD COLUMN is_discount_percent BOOLEAN NOT NULL DEFAULT FALSE AFTER discount_amount;
