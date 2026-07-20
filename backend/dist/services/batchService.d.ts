export interface BatchRequestItem {
    item_id: string;
    description?: string;
    requested_quantity: number;
    batch_id?: string | null;
}
export interface ResolvedBatch {
    batch_id: string;
    item_id: string;
    quantity_deducted: number;
}
export declare function resolveAndValidateBatches(conn: any, orgId: string, items: BatchRequestItem[]): Promise<ResolvedBatch[]>;
//# sourceMappingURL=batchService.d.ts.map