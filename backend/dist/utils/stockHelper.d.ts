export declare function adjustStock(conn: any, orgId: string, itemId: string, warehouseId: string, locationId: string, qty: number, // positive for increment, negative for decrement
transactionType: string, referenceId: string, notes: string, rate?: number, batchId?: string): Promise<void>;
export declare function getDefaultLocation(conn: any, orgId: string, warehouseId: string): Promise<string>;
//# sourceMappingURL=stockHelper.d.ts.map