const fs = require('fs');

const newPageLines = fs.readFileSync('frontend-nextjs/src/app/inventory/items/new/page.tsx', 'utf8').split('\n');
// new/page.tsx tabs are from line 613 (index 612) to 1383 (index 1382).
const newTabs = newPageLines.slice(612, 1383);

const idPageLines = fs.readFileSync('frontend-nextjs/src/app/inventory/items/[id]/page.tsx', 'utf8').split('\n');
// id/page.tsx before tabs: 0 to 776 (index 0 to 775)
const idBefore = idPageLines.slice(0, 776);
// id/page.tsx after tabs (starts with Barcode Modal): 1571 (index 1570) to end
const idAfter = idPageLines.slice(1570);

const finalLines = [...idBefore, ...newTabs, ...idAfter];
fs.writeFileSync('frontend-nextjs/src/app/inventory/items/[id]/page.tsx', finalLines.join('\n'));
console.log('Successfully copied tabs from new/page.tsx to [id]/page.tsx');
