CREATE TABLE IF NOT EXISTS location_master (
    location_id VARCHAR(50) NOT NULL,
    warehouse_id VARCHAR(36) NOT NULL,
    
    length DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    width DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    height DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    
    max_weight_capacity DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    current_volume_utilization DECIMAL(5, 2) NOT NULL DEFAULT 0.00,
    current_weight DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    
    status ENUM('Active', 'Inactive', 'Damaged') NOT NULL DEFAULT 'Active',
    barcode_symbology VARCHAR(255) NULL,
    
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    
    PRIMARY KEY (location_id),
    INDEX idx_warehouse (warehouse_id),
    INDEX idx_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS item_shelf_assignment (
    id VARCHAR(36) NOT NULL,
    location_id VARCHAR(50) NOT NULL,
    item_sku VARCHAR(100) NOT NULL,
    batch_lot_number VARCHAR(100) DEFAULT 'N/A',
    
    quantity_on_hand DECIMAL(15, 4) NOT NULL DEFAULT 0.0000,
    allocated_quantity DECIMAL(15, 4) NOT NULL DEFAULT 0.0000,
    
    last_movement_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    
    PRIMARY KEY (id),
    UNIQUE KEY uniq_loc_item_batch (location_id, item_sku, batch_lot_number),
    
    CONSTRAINT fk_assignment_location 
        FOREIGN KEY (location_id) REFERENCES location_master(location_id) 
        ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX idx_item_lookup ON item_shelf_assignment (item_sku, location_id);
CREATE INDEX idx_batch_lookup ON item_shelf_assignment (batch_lot_number);

DELIMITER //

DROP PROCEDURE IF EXISTS GetPutawaySuggestions //
CREATE PROCEDURE GetPutawaySuggestions(
    IN p_warehouse_id VARCHAR(36),
    IN p_item_sku VARCHAR(100),
    IN p_incoming_weight DECIMAL(10, 2),
    IN p_incoming_volume_percent DECIMAL(5, 2)
)
BEGIN
    SELECT 
        lm.location_id,
        lm.current_volume_utilization,
        (lm.max_weight_capacity - lm.current_weight) AS available_weight
    FROM location_master lm
    LEFT JOIN item_shelf_assignment isa ON lm.location_id = isa.location_id AND isa.item_sku = p_item_sku
    WHERE lm.warehouse_id = p_warehouse_id
      AND lm.status = 'Active'
      AND (lm.current_weight + p_incoming_weight) <= lm.max_weight_capacity
      AND (lm.current_volume_utilization + p_incoming_volume_percent) <= 100.00
    ORDER BY 
        isa.item_sku IS NOT NULL DESC,
        lm.current_volume_utilization ASC
    LIMIT 5;
END //

DROP PROCEDURE IF EXISTS TransferShelfStock //
CREATE PROCEDURE TransferShelfStock(
    IN p_source_location VARCHAR(50),
    IN p_dest_location VARCHAR(50),
    IN p_item_sku VARCHAR(100),
    IN p_batch_number VARCHAR(100),
    IN p_transfer_qty DECIMAL(15, 4)
)
BEGIN
    DECLARE v_available DECIMAL(15, 4);
    
    START TRANSACTION;
    
    SELECT (quantity_on_hand - allocated_quantity) INTO v_available
    FROM item_shelf_assignment
    WHERE location_id = p_source_location 
      AND item_sku = p_item_sku 
      AND batch_lot_number = p_batch_number
    FOR UPDATE;
    
    IF v_available < p_transfer_qty THEN
        ROLLBACK;
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Insufficient available stock for transfer';
    END IF;
    
    UPDATE item_shelf_assignment
    SET quantity_on_hand = quantity_on_hand - p_transfer_qty
    WHERE location_id = p_source_location 
      AND item_sku = p_item_sku 
      AND batch_lot_number = p_batch_number;
      
    INSERT INTO item_shelf_assignment (id, location_id, item_sku, batch_lot_number, quantity_on_hand)
    VALUES (UUID(), p_dest_location, p_item_sku, p_batch_number, p_transfer_qty)
    ON DUPLICATE KEY UPDATE 
        quantity_on_hand = quantity_on_hand + p_transfer_qty;
        
    COMMIT;
END //

DROP PROCEDURE IF EXISTS AllocateShelfStock //
CREATE PROCEDURE AllocateShelfStock(
    IN p_location_id VARCHAR(50),
    IN p_item_sku VARCHAR(100),
    IN p_batch_number VARCHAR(100),
    IN p_allocate_qty DECIMAL(15, 4)
)
BEGIN
    DECLARE v_unallocated DECIMAL(15, 4);
    
    START TRANSACTION;
    
    SELECT (quantity_on_hand - allocated_quantity) INTO v_unallocated
    FROM item_shelf_assignment
    WHERE location_id = p_location_id 
      AND item_sku = p_item_sku 
      AND batch_lot_number = p_batch_number
    FOR UPDATE;
    
    IF v_unallocated < p_allocate_qty THEN
        ROLLBACK;
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Cannot allocate: Quantity exceeds unallocated stock on shelf';
    END IF;
    
    UPDATE item_shelf_assignment
    SET allocated_quantity = allocated_quantity + p_allocate_qty
    WHERE location_id = p_location_id 
      AND item_sku = p_item_sku 
      AND batch_lot_number = p_batch_number;
      
    COMMIT;
END //

DELIMITER ;
