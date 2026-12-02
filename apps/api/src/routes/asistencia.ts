import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { pool, tx } from '../db.js';
import { invalido, noEncontrado, conflicto } from '../lib/errores.js';
import { parseAsistencia, normalizar, type FilaAsistencia } from '../pdf/parseAsistencia.js';
import { emitir } from '../realtime.js';

export async function rutasAsistencia(app: FastifyInstance) {
  app.addHook('preHandler', app.autenticar);

  /** Sube el PDF, lo lee y guarda una importación PENDIENTE para revisar antes de confirmar. */
  app.post('/api/importaciones', async (req) => {
    const archivo = await req.file();
    if (!archivo) throw invalido('Adjunta el PDF de asistencia.');
    const buf = await archivo.toBuffer();
    if (buf.subarray(0, 5).toString() !== '%PDF-') throw invalido('El archivo no es un PDF válido.');

    let r;
    try {
      r = await parseAsistencia(new Uint8Array(buf));
    } catch (e) {
      req.log.error(e);
      throw invalido('No se pudo leer el PDF. Verifica que sea el reporte de asistencia exportado de la plataforma del Ciclo.');
    }
    if (!r.filas.length) throw invalido('No se encontró la tabla de asistencia en el PDF.');

    const presentes = r.filas.filter((f) => f.estado === 'PRESENTE').length;
    const { rows } = await pool.query(
      `INSERT INTO importacion (dia, fecha, archivo, total_filas, presentes, resumen_total, resumen_presentes, advertencias, filas)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id, creada_en`,
      [r.dia, r.fecha, archivo.filename, r.filas.length, presentes, r.resumen.total, r.resumen.presentes, JSON.stringify(r.advertencias), JSON.stringify(r.filas)],
    );
    return {
      id: rows[0].id,
      archivo: archivo.filename,
      dia: r.dia,
      fecha: r.fecha,
      resumen: r.resumen,
      totalFilas: r.filas.length,
      presentes,
      ausentes: r.filas.filter((f) => f.estado === 'AUSENTE').length,
      advertencias: r.advertencias,
      filas: r.filas,
    };
  });

  /** Confirma la importación: reemplaza la asistencia de ese día. */
  app.post('/api/importaciones/:id/confirmar', async (req) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const body = z.object({ dia: z.coerce.number().int().min(1).max(30).optional() }).parse(req.body ?? {});

    const resultado = await tx(async (c) => {
      const { rows } = await c.query('SELECT * FROM importacion WHERE id = $1 FOR UPDATE', [id]);
      const imp = rows[0];
      if (!imp) throw noEncontrado('Importación no encontrada.');
      if (imp.estado !== 'PENDIENTE') throw conflicto(`Esta importación ya está ${imp.estado.toLowerCase()}.`);
      const dia: number | null = body.dia ?? imp.dia;
      if (!dia) throw invalido('El PDF no indica el día; elígelo antes de confirmar.');

      const filas: FilaAsistencia[] = imp.filas;
      // Si el mismo documento aparece dos veces, prevalece "PRESENTE".
      const porDoc = new Map<string, FilaAsistencia>();
      for (const f of filas) {
        const prev = porDoc.get(f.documento);
        if (!prev || (prev.estado !== 'PRESENTE' && f.estado === 'PRESENTE')) porDoc.set(f.documento, f);
      }
      const unicos = [...porDoc.values()];

      await c.query(
        `INSERT INTO participante (documento, tipo_documento, nombre)
         SELECT * FROM unnest($1::text[], $2::text[], $3::text[])
         ON CONFLICT (documento) DO UPDATE SET nombre = EXCLUDED.nombre, tipo_documento = EXCLUDED.tipo_documento, actualizado_en = now()`,
        [unicos.map((f) => f.documento), unicos.map((f) => f.tipoDocumento), unicos.map((f) => f.nombre)],
      );
      await c.query('DELETE FROM asistencia WHERE dia = $1', [dia]);
      await c.query(
        `INSERT INTO asistencia (dia, documento, estado, importacion_id)
         SELECT $1, d, e, $2 FROM unnest($3::text[], $4::text[]) AS t(d, e)`,
        [dia, id, unicos.map((f) => f.documento), unicos.map((f) => f.estado)],
      );
      await c.query(`UPDATE importacion SET estado = 'REEMPLAZADA' WHERE dia = $1 AND estado = 'CONFIRMADA'`, [dia]);
      await c.query(`UPDATE importacion SET estado = 'CONFIRMADA', dia = $2, confirmada_en = now() WHERE id = $1`, [id, dia]);
      return { dia, participantes: unicos.length, presentes: unicos.filter((f) => f.estado === 'PRESENTE').length };
    });
    emitir('asistencia:actualizada', resultado);
    return resultado;
  });

  app.post('/api/importaciones/:id/descartar', async (req) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const { rowCount } = await pool.query(`UPDATE importacion SET estado = 'DESCARTADA' WHERE id = $1 AND estado = 'PENDIENTE'`, [id]);
    if (!rowCount) throw conflicto('Solo se pueden descartar importaciones pendientes.');
    return { ok: true };
  });

  app.get('/api/importaciones', async () => {
    const { rows } = await pool.query(
      `SELECT id, dia, fecha, archivo, total_filas AS "totalFilas", presentes, resumen_presentes AS "resumenPresentes",
              advertencias, estado, creada_en AS "creadaEn", confirmada_en AS "confirmadaEn"
       FROM importacion ORDER BY id DESC LIMIT 50`,
    );
    return rows;
  });

  /** Resumen por día confirmado. */
  app.get('/api/dias', async () => {
    const { rows } = await pool.query(
      `SELECT a.dia,
              count(*)::int AS total,
              count(*) FILTER (WHERE a.estado = 'PRESENTE')::int AS presentes,
              max(i.archivo) AS archivo, max(i.fecha) AS fecha, max(i.confirmada_en) AS "confirmadaEn"
       FROM asistencia a JOIN importacion i ON i.id = a.importacion_id
       GROUP BY a.dia ORDER BY a.dia`,
    );
    return rows;
  });

  app.get('/api/participantes', async (req) => {
    const q = z
      .object({
        dia: z.coerce.number().int(),
        estado: z.enum(['PRESENTE', 'AUSENTE', 'OTRO', 'TODOS']).default('PRESENTE'),
        buscar: z.string().optional(),
      })
      .parse(req.query);
    const params: unknown[] = [q.dia];
    let sql = `SELECT p.documento, p.tipo_documento AS "tipoDocumento", p.nombre, a.estado,
                      (SELECT count(*)::int FROM ganador g JOIN sorteo s ON s.id = g.sorteo_id
                        WHERE g.documento = p.documento AND NOT g.reemplazado AND NOT s.anulado) AS "premiosGanados"
               FROM asistencia a JOIN participante p ON p.documento = a.documento WHERE a.dia = $1`;
    if (q.estado !== 'TODOS') {
      params.push(q.estado);
      sql += ` AND a.estado = $${params.length}`;
    }
    if (q.buscar) {
      params.push(`%${normalizar(q.buscar)}%`);
      sql += ` AND (p.nombre LIKE $${params.length} OR p.documento LIKE $${params.length})`;
    }
    sql += ' ORDER BY p.nombre';
    const { rows } = await pool.query(sql, params);
    return rows;
  });
}
