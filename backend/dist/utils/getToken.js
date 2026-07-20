"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const db_1 = require("../config/db");
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config({ path: '../../.env' }); // Adjust if needed
async function run() {
    const [users] = await db_1.pool.query('SELECT * FROM users LIMIT 1');
    if (!users.length) {
        console.log("No users found in database!");
        process.exit(1);
    }
    const user = users[0];
    const token = jsonwebtoken_1.default.sign({ userId: user.id, orgId: user.organization_id, role: user.role }, process.env.JWT_SECRET || 'fallback-secret', { expiresIn: '7d' });
    console.log("TEST_TOKEN=" + token);
    process.exit(0);
}
run();
//# sourceMappingURL=getToken.js.map