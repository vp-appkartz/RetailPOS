"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
require("dotenv/config");
require("express-async-errors");
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const auth_1 = __importDefault(require("./routes/auth"));
const organizations_1 = __importDefault(require("./routes/organizations"));
const users_1 = __importDefault(require("./routes/users"));
const customers_1 = __importDefault(require("./routes/customers"));
const items_1 = __importDefault(require("./routes/items"));
const item_groups_1 = __importDefault(require("./routes/item_groups"));
const item_categories_1 = __importDefault(require("./routes/item_categories"));
const quotes_1 = __importDefault(require("./routes/quotes"));
const invoices_1 = __importDefault(require("./routes/invoices"));
const payments_1 = __importDefault(require("./routes/payments"));
const dashboard_1 = __importDefault(require("./routes/dashboard"));
const reports_1 = __importDefault(require("./routes/reports"));
const taxes_1 = __importDefault(require("./routes/taxes"));
const uoms_1 = __importDefault(require("./routes/uoms"));
const customer_payments_1 = __importDefault(require("./routes/customer_payments"));
const projects_1 = __importDefault(require("./routes/projects"));
const stock_adjustments_1 = __importDefault(require("./routes/stock_adjustments"));
const warehouses_1 = __importDefault(require("./routes/warehouses"));
const purchases_1 = __importDefault(require("./routes/purchases"));
const returns_1 = __importDefault(require("./routes/returns"));
const sales_workflow_1 = __importDefault(require("./routes/sales_workflow"));
const purchase_workflow_1 = __importDefault(require("./routes/purchase_workflow"));
const price_lists_1 = __importDefault(require("./routes/price_lists"));
const tender_types_1 = __importDefault(require("./routes/tender_types"));
const purchase_price_lists_1 = __importDefault(require("./routes/purchase_price_lists"));
const batches_1 = __importDefault(require("./routes/batches"));
const app = (0, express_1.default)();
const PORT = process.env.PORT || 3002;
// Middleware
app.use((0, cors_1.default)({
    origin: [process.env.FRONTEND_URL || 'http://localhost:3001'],
    credentials: true,
}));
app.use(express_1.default.json());
app.use(express_1.default.urlencoded({ extended: true }));
// Routes
app.use('/api/auth', auth_1.default);
app.use('/api/organizations', organizations_1.default);
app.use('/api/users', users_1.default);
app.use('/api/customers', customers_1.default);
app.use('/api/items', items_1.default);
app.use('/api/item_groups', item_groups_1.default);
app.use('/api/item_categories', item_categories_1.default);
app.use('/api/quotes', quotes_1.default);
app.use('/api/invoices', invoices_1.default);
app.use('/api/invoices/:invoiceId/payments', payments_1.default);
app.use('/api/dashboard', dashboard_1.default);
app.use('/api/reports', reports_1.default);
app.use('/api/taxes', taxes_1.default);
app.use('/api/uoms', uoms_1.default);
app.use('/api/customer_payments', customer_payments_1.default);
app.use('/api/projects', projects_1.default);
app.use('/api/stock-adjustments', stock_adjustments_1.default);
app.use('/api/warehouses', warehouses_1.default);
app.use('/api/purchases', purchases_1.default);
app.use('/api/purchases', purchase_workflow_1.default);
app.use('/api/returns', returns_1.default);
app.use('/api/sales', sales_workflow_1.default);
app.use('/api/price-lists', price_lists_1.default);
app.use('/api/tender-types', tender_types_1.default);
app.use('/api/purchase-price-lists', purchase_price_lists_1.default);
app.use('/api/batches', batches_1.default);
// Health check
app.get('/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
});
// Global error handler
app.use((err, _req, res, _next) => {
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
exports.default = app;
//# sourceMappingURL=index.js.map