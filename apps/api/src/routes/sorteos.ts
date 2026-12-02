import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { pool, tx, type Tx } from '../db.js';
import { conflicto, invalido, noEncontrado } from '../lib/errores.js';
import { elegir } from '../lib/random.js';
import { emitir, pantallasConectadas } from '../realtime.js';
import { SQL_PREMIOS } from './premios.js';

/** Clave del bloqueo de PostgreSQL que serializa sorteos y reemplazos. */
const BLOQUEO_SORTEOS = 20261202;

interface Persona {
  documento: string;
  nombre: string;
}

async function presentes(c: Tx | typeof pool, dia: number): Promise<Persona[]> {
  const { rows } = await c.query<Persona>(
    `SELECT p.documento, p.nombre FROM asistencia a JOIN participante p ON p.documento = a.documento
     WHERE a.dia = $1 AND a.estado = 'PRESENTE' ORDER BY p.documento`,
    [dia],
  );
  return rows;
}

/**
 * Presentes del día que aún no ganaron ningún premio: cada persona gana como máximo un premio en todo el evento
 * (en cualquier día). No cuentan los sorteos anulados ni los ganadores reemplazados (no estaban para recogerlo).
 */
async function elegibles(c: Tx | typeof pool, dia: number): Promise<Persona[]> {
  const { rows } = await c.query<Persona>(
    `SELECT p.documento, p.nombre FROM asistencia a JOIN participante p ON p.documento = a.documento
     WHERE a.dia = $1 AND a.estado = 'PRESENTE'
       AND NOT EXISTS (
         SELECT 1 FROM ganador g JOIN sorteo s ON s.id = g.sorteo_id
         WHERE NOT s.anulado AND NOT g.reemplazado AND g.documento = p.documento)
     ORDER BY p.documento`,
    [dia],
  );
  return rows;
}

/** Nombres al azar del pool para la animación de la pantalla (no influyen en el resultado). */
const muestraAnimacion = (pool: Persona[]) => elegir(pool, Math.min(pool.length, 40)).map((p) => p.nombre);

export async function detalleSorteo(c: Tx | typeof pool, id: number) {
  const { rows } = await c.query(
    `SELECT s.id, s.dia, s.cantidad, s.pool, COALESCE(s.presentes, s.pool) AS presentes, s.anulado, s.creado_en AS "creadoEn", s.anulado_en AS "anuladoEn",
            json_build_object('id', p.id, 'nombre', p.nombre, 'descripcion', p.descripcion) AS premio,
            COALESCE((SELECT json_agg(json_build_object('id', g.id, 'documento', g.documento, 'nombre', g.nombre,
                                                       'orden', g.orden, 'reemplazado', g.reemplazado) ORDER BY g.orden, g.id)
                      FROM ganador g WHERE g.sorteo_id = s.id), '[]') AS ganadores
     FROM sorteo s JOIN premio p ON p.id = s.premio_id WHERE s.id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

export async function rutasSorteos(app: FastifyInstance) {
  app.addHook('preHandler', app.autenticar);

  /** Ejecuta un sorteo: descuenta stock y elige N ganadores distintos entre los presentes del día. */
  app.post('/api/sorteos', async (req) => {
    const b = z
      .object({
        premioId: z.coerce.number().int(),
        cantidad: z.coerce.number().int().min(1, 'La cantidad debe ser al menos 1').max(1000),
        dia: z.coerce.number().int().min(1),
      })
      .parse(req.body);

    const { id, muestra } = await tx(async (c) => {
      // Un sorteo a la vez: así dos sorteos simultáneos (aunque sean de premios distintos) no eligen a la misma persona
      await c.query('SELECT pg_advisory_xact_lock($1)', [BLOQUEO_SORTEOS]);
      const { rows } = await c.query('SELECT * FROM premio WHERE id = $1 FOR UPDATE', [b.premioId]);
      const premio = rows[0];
      if (!premio || premio.eliminado) throw noEncontrado('Premio no encontrado.');
      if (premio.stock_disponible < b.cantidad)
        throw conflicto(
          premio.stock_disponible === 1
            ? `Solo queda 1 unidad de "${premio.nombre}".`
            : `Solo quedan ${premio.stock_disponible} unidades de "${premio.nombre}".`,
        );

      const candidatos = await elegibles(c, b.dia);
      if (!candidatos.length) {
        const hay = (await presentes(c, b.dia)).length;
        throw invalido(hay ? `Todos los presentes del día ${b.dia} ya ganaron un premio.` : `No hay presentes cargados para el día ${b.dia}.`);
      }
      if (candidatos.length < b.cantidad)
        throw invalido(`Solo ${candidatos.length} presentes aún no ganaron ningún premio. Elige como máximo ${candidatos.length} ganadores.`);

      const ganadores = elegir(candidatos, b.cantidad);
      const totalPresentes = (await presentes(c, b.dia)).length;
      const s = await c.query('INSERT INTO sorteo (premio_id, dia, cantidad, pool, presentes) VALUES ($1,$2,$3,$4,$5) RETURNING id', [
        b.premioId,
        b.dia,
        b.cantidad,
        candidatos.length,
        totalPresentes,
      ]);
      const sorteoId: number = s.rows[0].id;
      await c.query(
        `INSERT INTO ganador (sorteo_id, documento, nombre, orden)
         SELECT $1, d, n, o FROM unnest($2::text[], $3::text[], $4::int[]) AS t(d, n, o)`,
        [sorteoId, ganadores.map((g) => g.documento), ganadores.map((g) => g.nombre), ganadores.map((_, i) => i + 1)],
      );
      await c.query('UPDATE premio SET stock_disponible = stock_disponible - $2 WHERE id = $1', [b.premioId, b.cantidad]);
      return { id: sorteoId, muestra: muestraAnimacion(candidatos) };
    });

    const sorteo = await detalleSorteo(pool, id);
    await pool.query(`DELETE FROM ajuste WHERE clave = 'pantalla_anuncio'`); // el resultado reemplaza al anuncio
    emitir('sorteo:resultado', { sorteo, muestra });
    emitir('premios:actualizados', (await pool.query(SQL_PREMIOS)).rows);
    return { ...sorteo, muestra }; // muestra: nombres para la animación del panel
  });

  /** Anula un sorteo completo y devuelve el stock. */
  app.post('/api/sorteos/:id/anular', async (req) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    await tx(async (c) => {
      const { rows } = await c.query('SELECT * FROM sorteo WHERE id = $1 FOR UPDATE', [id]);
      const s = rows[0];
      if (!s) throw noEncontrado('Sorteo no encontrado.');
      if (s.anulado) throw conflicto('El sorteo ya estaba anulado.');
      await c.query('SELECT 1 FROM premio WHERE id = $1 FOR UPDATE', [s.premio_id]);
      await c.query('UPDATE sorteo SET anulado = true, anulado_en = now() WHERE id = $1', [id]);
      await c.query('UPDATE premio SET stock_disponible = stock_disponible + $2 WHERE id = $1', [s.premio_id, s.cantidad]);
    });
    emitir('sorteo:anulado', { id });
    emitir('premios:actualizados', (await pool.query(SQL_PREMIOS)).rows);
    return detalleSorteo(pool, id);
  });

  /**
   * Reemplaza a un ganador que no está para recoger su premio: se sortea 1 persona entre los presentes
   * que aún no ganaron ningún premio, excluyendo también a los reemplazados de ese mismo sorteo.
   */
  app.post('/api/ganadores/:id/reemplazar', async (req) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const r = await tx(async (c) => {
      const { rows } = await c.query(
        `SELECT g.*, s.dia, s.anulado, s.premio_id FROM ganador g JOIN sorteo s ON s.id = g.sorteo_id WHERE g.id = $1 FOR UPDATE OF s, g`,
        [id],
      );
      const g = rows[0];
      if (!g) throw noEncontrado('Ganador no encontrado.');
      if (g.anulado) throw conflicto('Este sorteo está anulado.');
      if (g.reemplazado) throw conflicto('Este ganador ya fue reemplazado.');
      await c.query('SELECT pg_advisory_xact_lock($1)', [BLOQUEO_SORTEOS]);

      const excluir = new Set(
        (await c.query<{ documento: string }>('SELECT documento FROM ganador WHERE sorteo_id = $1', [g.sorteo_id])).rows.map((x) => x.documento),
      );
      const candidatos = (await elegibles(c, g.dia)).filter((p) => !excluir.has(p.documento));
      if (!candidatos.length) throw invalido('Todos los presentes ya ganaron un premio; no hay a quién sortear.');
      const [nuevo] = elegir(candidatos, 1);
      await c.query('UPDATE ganador SET reemplazado = true WHERE id = $1', [id]);
      const ins = await c.query('INSERT INTO ganador (sorteo_id, documento, nombre, orden) VALUES ($1,$2,$3,$4) RETURNING id', [
        g.sorteo_id,
        nuevo.documento,
        nuevo.nombre,
        g.orden,
      ]);
      return { sorteoId: g.sorteo_id as number, anterior: { id, nombre: g.nombre as string }, nuevo: { id: ins.rows[0].id, ...nuevo, orden: g.orden }, muestra: muestraAnimacion(candidatos) };
    });
    const sorteo = await detalleSorteo(pool, r.sorteoId);
    emitir('ganador:reemplazado', { sorteo, anterior: r.anterior, nuevo: r.nuevo, muestra: r.muestra });
    return { sorteo, anterior: r.anterior, nuevo: r.nuevo, muestra: r.muestra };
  });

  /** Cuántos presentes del día pueden ganar (los que aún no ganaron ningún premio). */
  app.get('/api/elegibles', async (req) => {
    const q = z.object({ dia: z.coerce.number().int() }).parse(req.query);
    return { elegibles: (await elegibles(pool, q.dia)).length, presentes: (await presentes(pool, q.dia)).length };
  });

  app.get('/api/sorteos', async (req) => {
    const q = z.object({ dia: z.coerce.number().int().optional() }).parse(req.query);
    const { rows } = await pool.query(`SELECT id FROM sorteo ${q.dia ? 'WHERE dia = $1' : ''} ORDER BY id DESC`, q.dia ? [q.dia] : []);
    return Promise.all(rows.map((r) => detalleSorteo(pool, r.id)));
  });

  /** Acta del sorteo en CSV (separador ";" y BOM para que Excel en español lo abra bien). */
  app.get('/api/sorteos/export.csv', async (_req, reply) => {
    const { rows } = await pool.query(
      `SELECT s.id AS sorteo, s.dia, to_char(s.creado_en AT TIME ZONE 'America/Lima', 'DD/MM/YYYY HH24:MI:SS') AS fecha,
              p.nombre AS premio, g.orden, g.nombre, g.documento,
              CASE WHEN s.anulado THEN 'SORTEO ANULADO' WHEN g.reemplazado THEN 'REEMPLAZADO' ELSE 'GANADOR' END AS estado
       FROM ganador g JOIN sorteo s ON s.id = g.sorteo_id JOIN premio p ON p.id = s.premio_id
       ORDER BY s.id, g.orden, g.id`,
    );
    const esc = (v: unknown) => {
      const s = String(v ?? '');
      return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const cab = ['Sorteo', 'Día', 'Fecha y hora', 'Premio', 'Puesto', 'Nombre', 'Documento', 'Estado'];
    const csv = '﻿' + [cab, ...rows.map((r) => [r.sorteo, r.dia, r.fecha, r.premio, r.orden, r.nombre, r.documento, r.estado])]
      .map((l) => l.map(esc).join(';'))
      .join('\r\n');
    reply.header('Content-Type', 'text/csv; charset=utf-8').header('Content-Disposition', 'attachment; filename="acta-sorteo-fiis.csv"');
    return csv;
  });

  /** Anuncia en la pantalla el premio que se va a sortear (antes de pulsar "Sortear"). */
  app.post('/api/pantalla/anuncio', async (req) => {
    const b = z.object({ premioId: z.coerce.number().int(), cantidad: z.coerce.number().int().min(1), dia: z.coerce.number().int() }).parse(req.body);
    const { rows } = await pool.query('SELECT id, nombre, descripcion, stock_disponible AS "stockDisponible" FROM premio WHERE id = $1 AND NOT eliminado', [b.premioId]);
    if (!rows[0]) throw noEncontrado('Premio no encontrado.');
    const participantes = (await elegibles(pool, b.dia)).length;
    const totalPresentes = (await presentes(pool, b.dia)).length;
    const anuncio = { premio: rows[0], cantidad: b.cantidad, dia: b.dia, participantes, presentes: totalPresentes };
    await pool.query(
      `INSERT INTO ajuste (clave, valor) VALUES ('pantalla_anuncio', $1) ON CONFLICT (clave) DO UPDATE SET valor = EXCLUDED.valor`,
      [JSON.stringify(anuncio)],
    );
    emitir('pantalla:anuncio', anuncio);
    return { ok: true, pantallas: pantallasConectadas() };
  });

  /** Deja la pantalla en espera. Persiste: si el proyector se recarga, no vuelve a mostrar el último sorteo. */
  app.post('/api/pantalla/limpiar', async () => {
    const { rows } = await pool.query(
      `INSERT INTO ajuste (clave, valor) SELECT 'pantalla_limpia_hasta', COALESCE(MAX(id), 0)::text FROM sorteo
       ON CONFLICT (clave) DO UPDATE SET valor = EXCLUDED.valor RETURNING valor`,
    );
    const limpiaHasta = Number(rows[0].valor);
    await pool.query(`DELETE FROM ajuste WHERE clave = 'pantalla_anuncio'`);
    emitir('pantalla:limpiar', { limpiaHasta });
    return { limpiaHasta };
  });
}

/** Rutas públicas para la pantalla del proyector (solo lectura). */
export async function rutasPantallaPublica(app: FastifyInstance, opts: { titulo: string }) {
  app.get('/api/pantalla/estado', async () => {
    const aj = await pool.query(`SELECT clave, valor FROM ajuste WHERE clave IN ('pantalla_limpia_hasta', 'pantalla_anuncio')`);
    const ajuste = (clave: string) => aj.rows.find((r) => r.clave === clave)?.valor;
    const limpiaHasta = Number(ajuste('pantalla_limpia_hasta') ?? 0);
    const anuncio = ajuste('pantalla_anuncio') ? JSON.parse(ajuste('pantalla_anuncio')) : null;
    const { rows } = await pool.query('SELECT id FROM sorteo WHERE NOT anulado AND id > $1 ORDER BY id DESC LIMIT 1', [limpiaHasta]);
    const ultimo = rows[0] ? await detalleSorteo(pool, rows[0].id) : null;
    return { titulo: opts.titulo, ultimo, anuncio, limpiaHasta, pantallas: pantallasConectadas() };
  });
}
