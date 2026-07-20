const fs = require('fs');

let content = fs.readFileSync('backend/src/routes/items.ts', 'utf8');

// 1. Add RowDataPacket import
content = content.replace("import { pool } from '../config/db';", "import { pool } from '../config/db';\nimport { RowDataPacket } from 'mysql2';");

// 2. Separate baseItemSchema and itemSchema
content = content.replace("const itemSchema = z.object({", "const baseItemSchema = z.object({");
content = content.replace("}).superRefine((data, ctx) => {", "});\n\nconst itemSchema = baseItemSchema.superRefine((data, ctx) => {");

// 3. Fix partial() usage
content = content.replace("const parsed = itemSchema.partial().safeParse(req.body);", "const parsed = baseItemSchema.partial().safeParse(req.body);");

fs.writeFileSync('backend/src/routes/items.ts', content);
console.log("Fixed backend TS errors");
