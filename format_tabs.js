const fs = require('fs');

function formatTabs(filePath) {
    let content = fs.readFileSync(filePath, 'utf8');

    // We will do a generic replacement for the column structure.
    // Instead of simple string replace, we'll use regex to handle varying whitespace.

    // 1. Replace the wrapper
    const wrapperRegex = /<div className="bg-white rounded-xl shadow-sm p-8">\s*<div className="grid grid-cols-1 lg:grid-cols-2 gap-12">/g;
    content = content.replace(wrapperRegex, '<div className="bg-white rounded-xl shadow-sm p-8 space-y-8">');

    // 2. Remove Left Column start
    const leftColRegex = /\{\/\* Left Column \*\/\}\s*<div className="space-y-8">/g;
    content = content.replace(leftColRegex, '');

    // 3. Remove Left Column end and Right Column start
    const rightColRegex = /<\/div>\s*\{\/\* Right Column \*\/\}\s*<div className="space-y-8">/g;
    content = content.replace(rightColRegex, '');

    // 4. Fix the closing tags.
    // The tabs currently end with:
    //               </div>
    //             </div>
    //           </div>
    //         )}
    // We want to replace it with:
    //           </div>
    //         )}
    // But we have to be careful not to replace OTHER closing divs.
    const closingRegex = /<\/div>\s*<\/div>\s*<\/div>\s*\)\}/g;
    content = content.replace(closingRegex, '</div>\n        )}');

    fs.writeFileSync(filePath, content);
    console.log("Reformatted tabs in " + filePath);
}

formatTabs('frontend-nextjs/src/app/inventory/items/new/page.tsx');
formatTabs('frontend-nextjs/src/app/inventory/items/[id]/page.tsx');
