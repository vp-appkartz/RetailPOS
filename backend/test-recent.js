

(async () => {
    try {
        const fallbackToken = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VySWQiOiJjODQwNzUwNC1hNGE5LTRlZmEtOTBmMy1lZmNmN2Y2YThkNGMiLCJvcmdJZCI6Ijc2ZDgwNGFkLWMwMWItNGYwZi1hNTU1LThhMjY0NWE5YmJjMyIsInJvbGUiOiJvcmdfYWRtaW4iLCJpYXQiOjE3NzY1NzUzNjcsImV4cCI6MjA5MTkzNTM2N30.58pYTO8UCeP4MXeaqj_ghmzIN4iybhZXu--fqw07rbs';
        // Need any item ID and customer ID. Since we just want to see the SQL error, we can pass any valid-looking IDs.
        const res = await fetch('http://localhost:3002/api/items/123/recent-transactions?customer_id=123', {
            headers: { 'Authorization': `Bearer ${fallbackToken}` }
        });
        const text = await res.text();
        console.log("Status:", res.status);
        console.log("Body:", text);
    } catch (e) {
        console.error(e);
    }
})();
