import { Router, Request, Response } from 'express';
import { pool } from '../config/db';
import { requireAuth, getOrgId } from '../middleware/auth';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';

const router = Router();

const projectSchema = z.object({
    customer_id: z.string().min(1),
    name: z.string().min(1),
    status: z.string().optional().default('Active'),
    description: z.string().optional().nullable(),
});

// GET /api/projects
router.get('/', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const customerId = req.query.customer_id as string | undefined;

    let sql = 'SELECT * FROM projects WHERE organization_id = ?';
    const params: any[] = [orgId];

    if (customerId) {
        sql += ' AND customer_id = ?';
        params.push(customerId);
    }

    sql += ' ORDER BY name ASC';

    try {
        const [rows] = await pool.query<any[]>(sql, params);
        return res.json(rows);
    } catch (err) {
        console.error(err);
        return res.status(500).json({ message: 'Error fetching projects' });
    }
});

// POST /api/projects
router.post('/', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const parsed = projectSchema.safeParse(req.body);
    if (!parsed.success) {
        return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });
    }

    const data = parsed.data;
    const id = uuidv4();

    try {
        await pool.query(
            `INSERT INTO projects (id, organization_id, customer_id, name, status, description)
       VALUES (?, ?, ?, ?, ?, ?)`,
            [id, orgId, data.customer_id, data.name, data.status, data.description || null]
        );

        const [rows] = await pool.query<any[]>('SELECT * FROM projects WHERE id = ?', [id]);
        return res.status(201).json(rows[0]);
    } catch (err) {
        console.error(err);
        return res.status(500).json({ message: 'Error creating project' });
    }
});

export default router;
