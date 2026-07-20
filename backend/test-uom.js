const axios = require('axios');
const jwt = require('jsonwebtoken');

const token = jwt.sign({ userId: 'test-admin', orgId: '1c00fa88-2fc8-11ec-8d3d-0242ac130003', role: 'org_admin' }, 'invoice-portal-jwt-secret-dev-2024');

axios.post('http://localhost:3001/api/uoms', 
    { name: 'Grams', short_name: 'g', decimal_places: 0 },
    { headers: { Authorization: `Bearer ${token}` } }
).then(() => console.log('success')).catch(e => {
    console.error(e.response?.data);
    console.error(e.response?.status);
});
