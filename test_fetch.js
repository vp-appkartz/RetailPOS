fetch('http://localhost:3002/api/warehouses', {
  headers: { 'Authorization': `Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VySWQiOiJjODQwNzUwNC1hNGE5LTRlZmEtOTBmMy1lZmNmN2Y2YThkNGMiLCJvcmdJZCI6Ijc2ZDgwNGFkLWMwMWItNGYwZi1hNTU1LThhMjY0NWE5YmJjMyIsInJvbGUiOiJvcmdfYWRtaW4iLCJpYXQiOjE3NzY1NzUzNjcsImV4cCI6MjA5MTkzNTM2N30.58pYTO8UCeP4MXeaqj_ghmzIN4iybhZXu--fqw07rbs` }
})
.then(res => res.json())
.then(data => {
  console.log("Data length:", data.length);
  if(data.length > 0) {
    console.log("Types:", data.map(w => w.type));
    console.log("Filtered:", data.filter(w => w.type === 'Warehouse').length);
  } else {
    console.log(data);
  }
})
.catch(err => console.error(err));
