import 'dotenv/config';
import 'express-async-errors';
import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';

import authRoutes from './routes/auth';
import organizationRoutes from './routes/organizations';
import userRoutes from './routes/users';
import customerRoutes from './routes/customers';
import warehouseTransfersRouter from './routes/warehouse_transfers';
import itemRoutes from './routes/items';
import itemGroupRoutes from './routes/item_groups';
import itemCategoryRoutes from './routes/item_categories';
import quoteRoutes from './routes/quotes';
import invoiceRoutes from './routes/invoices';
import paymentRoutes from './routes/payments';
import dashboardRoutes from './routes/dashboard';
import reportRoutes from './routes/reports';
import taxRoutes from './routes/taxes';
import uomRoutes from './routes/uoms';
import customerPaymentRoutes from './routes/customer_payments';
import projectRoutes from './routes/projects';
import stockAdjustmentRoutes from './routes/stock_adjustments';
import warehouseRoutes from './routes/warehouses';
import purchaseRoutes from './routes/purchases';
import returnRoutes from './routes/returns';
import salesWorkflowRoutes from './routes/sales_workflow';
import purchaseWorkflowRoutes from './routes/purchase_workflow';
import priceListRoutes from './routes/price_lists';
import tenderTypeRoutes from './routes/tender_types';
import purchasePriceListRoutes from './routes/purchase_price_lists';
import batchRoutes from './routes/batches';
import brandRoutes from './routes/brands';
import locationRoutes from './routes/locations';
import openingStockRoutes from './routes/opening_stock';

const app = express();
const PORT = process.env.PORT || 3002;

// Middleware
app.use(cors({
    origin: [process.env.FRONTEND_URL || 'http://localhost:3001'],
    credentials: true,
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/organizations', organizationRoutes);
app.use('/api/users', userRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/items', itemRoutes);
app.use('/api/item_groups', itemGroupRoutes);
app.use('/api/item_categories', itemCategoryRoutes);
app.use('/api/quotes', quoteRoutes);
app.use('/api/invoices', invoiceRoutes);
app.use('/api/invoices/:invoiceId/payments', paymentRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/taxes', taxRoutes);
app.use('/api/uoms', uomRoutes);
app.use('/api/customer_payments', customerPaymentRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api/stock-adjustments', stockAdjustmentRoutes);
app.use('/api/warehouses', warehouseRoutes);
app.use('/api/locations', locationRoutes);
app.use('/api/warehouse-transfers', warehouseTransfersRouter);
app.use('/api/purchases', purchaseRoutes);
app.use('/api/purchases', purchaseWorkflowRoutes);
app.use('/api/returns', returnRoutes);
app.use('/api/sales', salesWorkflowRoutes);
app.use('/api/price-lists', priceListRoutes);
app.use('/api/tender-types', tenderTypeRoutes);
app.use('/api/purchase-price-lists', purchasePriceListRoutes);
app.use('/api/batches', batchRoutes);
app.use('/api/brands', brandRoutes);
app.use('/api/opening-stock', openingStockRoutes);

// Health check
app.get('/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Global error handler
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[Error]', err.message, err.stack);
    const status = err.status || 500;
    res.status(status).json({
        message: err.message || 'Internal server error',
        ...(process.env.NODE_ENV === 'development' ? { stack: err.stack } : {}),
    });
});

app.listen(PORT, () => {
    console.log(`🚀 Invoice Portal API running on http://localhost:${PORT}`);
    console.log(`   Environment: ${process.env.NODE_ENV}`);
    console.log(`   Frontend URL: ${process.env.FRONTEND_URL}`);
});

export default app;
