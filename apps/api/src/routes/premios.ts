import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { pool, tx } from '../db.js';
import { invalido, noEncontrado } from '../lib/errores.js';
import { emitir } from '../realtime.js';

export const SQL_PREMIOS = `
  SELECT id, nombre, descripcion, stock_total AS "stockTotal", stock_disponible AS "stockDisponible",
         (stock_total - stock_disponible) AS entregados,
         EXISTS (SELECT 1 FROM sorteo s WHERE s.premio_id = premio.id) AS "tieneSorteos"
  FROM premio WHERE NOT eliminado ORDER BY id`;

const cuerpo = z.object({
  nombre: z.string().trim().min(1, 'El nombre es obligatorio').max(120),
  descripcion: z.string().trim().max(300).nullish(),
  stockTotal: z.coerce.number().int().min(0).max(100000),
});

export async function rutasPremios(app: FastifyInstance) {
  app.addHook('preHandler', app.autenticar);

  const avisar = async () => emitir('premios:actualizados', (await pool.query(SQL_PREMIOS)).rows);

  app.get('/api/premios', async () => (await pool.query(SQL_PREMIOS)).rows);

  app.post('/api/premios', async (req) => {
    const b = cuerpo.parse(req.body);
    const { rows } = await pool.query(
      'INSERT INTO premio (nombre, descripcion, stock_total, stock_disponible) VALUES ($1,$2,$3,$3) RETURNING id',
      [b.nombre, b.descripcion ?? null, b.stockTotal],
    );
    await avisar();
    return { id: rows[0].id };
  });

  /** Editar: al cambiar el stock total se conserva lo ya entregado. */
  app.patch('/api/premios/:id', async (req) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const b = cuerpo.partial().parse(req.body);
    await tx(async (c) => {
      const { rows } = await c.query('SELECT * FROM premio WHERE id = $1 AND NOT eliminado FOR UPDATE', [id]);
      const p = rows[0];
      if (!p) throw noEncontrado('Premio no encontrado.');
      let total = p.stock_total;
      let disp = p.stock_disponible;
      if (b.stockTotal !== undefined) {
        const entregados = p.stock_total - p.stock_disponible;
        if (b.stockTotal < entregados) throw invalido(`Ya se sortearon ${entregados} unidades; el stock total no puede ser menor.`);
        total = b.stockTotal;
        disp = total - entregados;
      }
      await c.query('UPDATE premio SET nombre = $2, descripcion = $3, stock_total = $4, stock_disponible = $5 WHERE id = $1', [
        id,
        b.nombre ?? p.nombre,
        b.descripcion === undefined ? p.descripcion : b.descripcion,
        total,
        disp,
      ]);
    });
    await avisar();
    return { ok: true };
  });

  /** Sin sorteos se borra; con sorteos se oculta para conservar el historial y el acta. */
  app.delete('/api/premios/:id', async (req) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const { rows } = await pool.query('SELECT 1 FROM sorteo WHERE premio_id = $1 LIMIT 1', [id]);
    const r = rows.length
      ? await pool.query('UPDATE premio SET eliminado = true WHERE id = $1 AND NOT eliminado', [id])
      : await pool.query('DELETE FROM premio WHERE id = $1', [id]);
    if (!r.rowCount) throw noEncontrado('Premio no encontrado.');
    await avisar();
    return { ok: true };
  });
}
