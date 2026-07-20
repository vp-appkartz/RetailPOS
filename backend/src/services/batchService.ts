import { RowDataPacket } from 'mysql2';

export interface BatchRequestItem {
    item_id: string;
    description?: string;
    requested_quantity: number;
    batch_id?: string | null; // Used in MANUAL mode
}

export interface ResolvedBatch {
    batch_id: string;
    item_id: string;
    quantity_deducted: number;
}

export async function resolveAndValidateBatches(
    conn: any,
    orgId: string,
    items: BatchRequestItem[]
): Promise<ResolvedBatch[]> {
    if (!items || items.length === 0) return [];

    const resolvedBatches: ResolvedBatch[] = [];

    // 1. Fetch has_batch_tracking and batch_strategy for all items
    const itemIds = items.map(i => i.item_id);
    const [itemRecords] = await conn.query(
        'SELECT id, has_batch_tracking, batch_strategy FROM items WHERE organization_id = ? AND id IN (?)',
        [orgId, itemIds]
    ) as [RowDataPacket[], any];
    
    const itemMap = new Map<string, { tracked: boolean, strategy: string }>(
        itemRecords.map((r: any) => [r.id, { 
            tracked: !!r.has_batch_tracking, 
            strategy: r.batch_strategy || 'MANUAL' 
        }])
    );

    // 2. Process each requested item
    for (const reqItem of items) {
        if (!reqItem.item_id || reqItem.requested_quantity <= 0) continue;

        const itemData = itemMap.get(reqItem.item_id);
        if (!itemData || !itemData.tracked) {
            // Bypass batch resolution for non-tracked items
            resolvedBatches.push({
                batch_id: null as any, // passed safely to adjustStock
                item_id: reqItem.item_id,
                quantity_deducted: reqItem.requested_quantity
            });
            continue;
        }

        const strategy = itemData.strategy;
        let remainingQty = reqItem.requested_quantity;

        if (strategy === 'FEFO' || strategy === 'FIFO') {
            const orderByClause = strategy === 'FEFO' ? 'expiry_date ASC' : 'created_at ASC';
            
            // Auto-select batches
            const [batches] = await conn.query(
                `SELECT id, quantity, expiry_date 
                 FROM inventory_batches 
                 WHERE organization_id = ? AND item_id = ? AND quantity > 0 
                 ORDER BY ${orderByClause}`,
                [orgId, reqItem.item_id]
            ) as [RowDataPacket[], any];

            for (const b of batches) {
                if (remainingQty <= 0) break;

                const batchQty = parseFloat(b.quantity);
                const deductQty = Math.min(batchQty, remainingQty);
                
                resolvedBatches.push({
                    batch_id: b.id,
                    item_id: reqItem.item_id,
                    quantity_deducted: deductQty
                });

                remainingQty -= deductQty;
            }

            if (remainingQty > 0) {
                const desc = reqItem.description ? ` (${reqItem.description})` : '';
                throw new Error(`Insufficient stock in valid batches for item${desc}. Missing ${remainingQty}.`);
            }
        } else {
            // MANUAL Mode: Require and validate specific batch
            if (!reqItem.batch_id) {
                const desc = reqItem.description ? ` (${reqItem.description})` : '';
                throw new Error(`Manual batch selection is required for item${desc}.`);
            }

            const [batches] = await conn.query(
                `SELECT id, quantity, expiry_date 
                 FROM inventory_batches 
                 WHERE id = ? AND organization_id = ? AND item_id = ?`,
                [reqItem.batch_id, orgId, reqItem.item_id]
            ) as [RowDataPacket[], any];

            if (batches.length === 0) {
                const desc = reqItem.description ? ` (${reqItem.description})` : '';
                throw new Error(`Selected batch not found for item${desc}.`);
            }

            const b = batches[0];
            
            // Check expiry
            const today = new Date();
            const expiry = new Date(b.expiry_date);
            if (expiry < today) {
                throw new Error(`Selected batch is expired (Expiry: ${b.expiry_date}).`);
            }

            // Check stock
            const batchQty = parseFloat(b.quantity);
            if (batchQty < remainingQty) {
                throw new Error(`Insufficient stock in selected batch. Available: ${batchQty}, Requested: ${remainingQty}.`);
            }

            resolvedBatches.push({
                batch_id: b.id,
                item_id: reqItem.item_id,
                quantity_deducted: remainingQty
            });
        }
    }

    return resolvedBatches;
}
