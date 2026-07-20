const fs = require('fs');
const path = '/Users/vp/Invoice App/backend/src/routes/purchase_workflow.ts';
let content = fs.readFileSync(path, 'utf-8');

const idRouteStart = content.indexOf('// GET /api/purchases/vendor-quotes/:id');
const compareRouteStart = content.indexOf('// GET /api/purchases/vendor-quotes/compare (Side-by-side matrices)');
const postRouteStart = content.indexOf('// POST /api/purchases/vendor-quotes');

if (idRouteStart !== -1 && compareRouteStart !== -1 && postRouteStart !== -1) {
  const idRoute = content.slice(idRouteStart, compareRouteStart);
  const compareRoute = content.slice(compareRouteStart, postRouteStart);
  
  content = content.slice(0, idRouteStart) + compareRoute + idRoute + content.slice(postRouteStart);
  fs.writeFileSync(path, content);
  console.log('Swapped routes!');
} else {
  console.log('Could not find route markers');
}
