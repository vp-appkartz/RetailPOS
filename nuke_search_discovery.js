const fs = require('fs');

function processFrontend(filePath) {
    let content = fs.readFileSync(filePath, 'utf8');
    
    // Remove the HTML section completely
    const searchSectionRegex = /\{\/\* Search & Discovery \*\/\}\s*<section>[\s\S]*?<h3[^>]*>Search & Discovery<\/h3>[\s\S]*?<\/section>/;
    content = content.replace(searchSectionRegex, '');
    
    // Remove from initial formData
    content = content.replace(/search_keywords:\s*'',?\s*/g, '');
    content = content.replace(/tags:\s*'',?\s*/g, '');
    content = content.replace(/search_keywords:\s*item\.search_keywords\s*\|\|\s*'',?\s*/g, '');
    content = content.replace(/tags:\s*Array\.isArray\(item\.tags\)\s*\?\s*item\.tags\.join\(\s*',\s*'\s*\)\s*:\s*\(typeof\s*item\.tags\s*===\s*'string'\s*\?\s*JSON\.parse\(item\.tags\)\.join\(\s*',\s*'\s*\)\s*:\s*''\),?\s*/g, '');
    
    // Fallback for tags in case it was mapped differently
    // E.g. tags: typeof item.tags === 'string' ? ...
    // Let's just remove anything matching `tags:.*,` inside setFormData or initial state, carefully.
    
    // Remove from payload
    content = content.replace(/tags:\s*formData\.tags[^,]*,?\s*/, '');
    // Remove search_keywords from payload if it exists
    content = content.replace(/search_keywords:\s*formData\.search_keywords[^,]*,?\s*/, '');

    fs.writeFileSync(filePath, content);
    console.log("Cleaned " + filePath);
}

processFrontend('frontend-nextjs/src/app/inventory/items/new/page.tsx');
processFrontend('frontend-nextjs/src/app/inventory/items/[id]/page.tsx');

function processBackend(filePath) {
    let content = fs.readFileSync(filePath, 'utf8');
    
    // Zod schema
    content = content.replace(/\s*search_keywords:\s*z\.string\(\)\.optional\(\)\.nullable\(\),/g, '');
    content = content.replace(/\s*tags:\s*z\.any\(\)\.optional\(\)\.nullable\(\),/g, '');
    
    // SQL list 1
    content = content.replace(/search_keywords,\s*/g, '');
    content = content.replace(/tags,\s*/g, '');
    
    // SQL insert values
    content = content.replace(/d\.search_keywords\s*\|\|\s*null,\s*/g, '');
    content = content.replace(/d\.tags\s*\?\s*JSON\.stringify\(d\.tags\)\s*:\s*null,\s*/g, '');
    
    // SQL search
    content = content.replace(/\s*OR i\.search_keywords LIKE \?/g, '');
    
    fs.writeFileSync(filePath, content);
    console.log("Cleaned " + filePath);
}

processBackend('backend/src/routes/items.ts');
