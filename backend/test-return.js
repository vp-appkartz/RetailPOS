async function run() {
  try {
    const token = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VySWQiOiJjODQwNzUwNC1hNGE5LTRlZmEtOTBmMy1lZmNmN2Y2YThkNGMiLCJvcmdJZCI6Ijc2ZDgwNGFkLWMwMWItNGYwZi1hNTU1LThhMjY0NWE5YmJjMyIsInJvbGUiOiJvcmdfYWRtaW4iLCJpYXQiOjE3NzY1NzUzNjcsImV4cCI6MjA5MTkzNTM2N30.58pYTO8UCeP4MXeaqj_ghmzIN4iybhZXu--fqw07rbs';

    // Need to get valid customer and warehouse first
    const resOrg = await fetch('http://localhost:3002/api/customers', {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const customers = await resOrg.json();
    const customerId = customers[0]?.id;

    const resWh = await fetch('http://localhost:3002/api/inventory/warehouses', {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const whs = await resWh.json();
    const warehouseId = whs[0]?.id;

    const resItem = await fetch('http://localhost:3002/api/inventory/items', {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const items = await resItem.json();
    const itemId = items[0]?.id;

    if (!customerId || !warehouseId || !itemId) {
      console.log('Missing customer, warehouse, or item');
      return;
    }

    const payload = {
      customer_id: customerId,
      warehouse_id: warehouseId,
      reference_number: 'TEST1234',
      return_date: '2026-05-31',
      notes: 'Testing',
      refund_amount: 105.00,
      affect_inventory: true,
      line_items: [
        {
          item_id: itemId,
          description: 'Test Item',
          quantity: 1,
          unit_price: 100
        }
      ]
    };

    const res = await fetch('http://localhost:3002/api/returns/sales', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify(payload)
    });

    const data = await res.text();
    console.log(res.status, data);

  } catch (err) {
    console.error(err);
  }
}

run();
