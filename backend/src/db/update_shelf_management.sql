-- Drop the existing location_master to rebuild it with the new schema
DROP TABLE IF EXISTS item_shelf_assignment;
DROP TABLE IF EXISTS location_master;

CREATE TABLE location_master (
    location_id VARCHAR(100) NOT NULL,
    warehouse_id VARCHAR(36) NOT NULL,
    zone VARCHAR(50),
    aisle_number VARCHAR(50),
    rack_number VARCHAR(50),
    shelf_level VARCHAR(50),
    bin_position VARCHAR(50),
    location_type VARCHAR(50) DEFAULT 'Storage',
    barcode_qr VARCHAR(255),
    status VARCHAR(20) DEFAULT 'Active',
    length DECIMAL(10,2) DEFAULT NULL,
    width DECIMAL(10,2) DEFAULT NULL,
    height DECIMAL(10,2) DEFAULT NULL,
    max_weight_capacity DECIMAL(10,2) DEFAULT NULL,
    current_volume_utilization DECIMAL(5,2) DEFAULT 0.00,
    current_weight DECIMAL(10,2) DEFAULT 0.00,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (location_id),
    FOREIGN KEY (warehouse_id) REFERENCES warehouses(id) ON DELETE CASCADE
);

-- Recreate item_shelf_assignment pointing to the new location_master
CREATE TABLE item_shelf_assignment (
    id VARCHAR(36) NOT NULL,
    location_id VARCHAR(100) NOT NULL,
    item_id VARCHAR(36) NOT NULL,
    batch_number VARCHAR(100) DEFAULT NULL,
    quantity_on_hand DECIMAL(15,2) DEFAULT 0.00,
    quantity_allocated DECIMAL(15,2) DEFAULT 0.00,
    last_count_date TIMESTAMP NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    FOREIGN KEY (location_id) REFERENCES location_master(location_id) ON DELETE CASCADE,
    FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE CASCADE,
    UNIQUE KEY unique_item_location_batch (location_id, item_id, batch_number)
);
