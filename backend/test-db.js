const mysql = require('mysql2/promise');
const { v4: uuidv4 } = require('uuid');

async function test() {
  const pool = mysql.createPool({
    host: 'localhost',
    user: 'root',
    password: 'Saiom3122',
    database: 'invoice_portal',
    port: 3306,
  });

  const conn = await pool.getConnection();
  try {
    console.log('Connected to DB');
    const [orgs] = await conn.query('SELECT id FROM organizations LIMIT 1');
    const orgId = orgs[0].id;
    console.log('Org ID:', orgId);

    const [custs] = await conn.query('SELECT id FROM customers LIMIT 1');
    const custId = custs[0].id;

    const [whs] = await conn.query('SELECT id FROM warehouses LIMIT 1');
    const whId = whs[0].id;

    const returnId = uuidv4();
    console.log('Trying INSERT into sales_returns...');
    
    // Simulate the exact query from returns.ts
    await conn.query(
      `INSERT INTO sales_returns (id, organization_id, customer_id, invoice_id, return_number, return_date, refund_amount, notes, created_by, affect_inventory)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
          returnId,
          orgId,
          custId,
          null,
          'SR-' + Math.floor(Math.random() * 100000),
          '2026-05-31',
          105.00,
          'Test notes',
          null,
          true
      ]
    );

    console.log('INSERT successful. Testing lines...');
    // test line items
    const [items] = await conn.query('SELECT id FROM items LIMIT 1');
    const itemId = items[0].id;

    const lineId = uuidv4();
    await conn.query(
      `INSERT INTO sales_return_line_items (id, organization_id, sales_return_id, item_id, description, quantity, unit_price, line_total, warehouse_location_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [lineId, orgId, returnId, itemId, 'Test Description', 1, 100.00, 100.00, null]
    );

    console.log('Lines INSERT successful. Testing adjustStock...');

    // adjustStock replica
    const { adjustStock, getDefaultLocation } = require('./src/utils/stockHelper');
    const locationId = await getDefaultLocation(conn, orgId, whId);
    
    await adjustStock(
      conn,
      orgId,
      itemId,
      whId,
      locationId,
      1,
      'Sales Return',
      returnId,
      'Customer returned items',
      100.00
    );

    console.log('adjustStock successful. Done.');

  } catch (err) {
    console.error('SQL ERROR:', err.message);
  } finally {
    conn.release();
    pool.end();
  }
}
test();
