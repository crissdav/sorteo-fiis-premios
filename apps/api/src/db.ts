import pg from 'pg';
import { config } from './config.js';

export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 });

export type Tx = pg.PoolClient;

export async function tx<T>(fn: (c: Tx) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const r = await fn(c);
    await c.query('COMMIT');
    return r;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

/** Migraciones versionadas. Agregar nuevas al final; nunca editar las ya aplicadas. */
const MIGRACIONES: { id: number; sql: string }[] = [
  {
    id: 1,
    sql: `
CREATE TABLE participante (
  documento       TEXT PRIMARY KEY,
  tipo_documento  TEXT NOT NULL,
  nombre          TEXT NOT NULL,
  actualizado_en  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE importacion (
  id                 SERIAL PRIMARY KEY,
  dia                INT,
  fecha              TEXT,
  archivo            TEXT NOT NULL,
  total_filas        INT NOT NULL,
  presentes          INT NOT NULL,
  resumen_total      INT,
  resumen_presentes  INT,
  advertencias       JSONB NOT NULL DEFAULT '[]',
  filas              JSONB NOT NULL,
  estado             TEXT NOT NULL DEFAULT 'PENDIENTE'
                     CHECK (estado IN ('PENDIENTE','CONFIRMADA','REEMPLAZADA','DESCARTADA')),
  creada_en          TIMESTAMPTZ NOT NULL DEFAULT now(),
  confirmada_en      TIMESTAMPTZ
);

CREATE TABLE asistencia (
  dia             INT  NOT NULL,
  documento       TEXT NOT NULL REFERENCES participante(documento),
  estado          TEXT NOT NULL CHECK (estado IN ('PRESENTE','AUSENTE','OTRO')),
  importacion_id  INT  NOT NULL REFERENCES importacion(id),
  PRIMARY KEY (dia, documento)
);
CREATE INDEX asistencia_presentes ON asistencia (dia) WHERE estado = 'PRESENTE';

CREATE TABLE premio (
  id                SERIAL PRIMARY KEY,
  nombre            TEXT NOT NULL,
  descripcion       TEXT,
  stock_total       INT NOT NULL CHECK (stock_total >= 0),
  stock_disponible  INT NOT NULL CHECK (stock_disponible >= 0),
  creado_en         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (stock_disponible <= stock_total)
);

CREATE TABLE sorteo (
  id          SERIAL PRIMARY KEY,
  premio_id   INT NOT NULL REFERENCES premio(id),
  dia         INT NOT NULL,
  cantidad    INT NOT NULL CHECK (cantidad > 0),
  pool        INT NOT NULL,
  anulado     BOOLEAN NOT NULL DEFAULT false,
  creado_en   TIMESTAMPTZ NOT NULL DEFAULT now(),
  anulado_en  TIMESTAMPTZ
);

CREATE TABLE ganador (
  id           SERIAL PRIMARY KEY,
  sorteo_id    INT  NOT NULL REFERENCES sorteo(id),
  documento    TEXT NOT NULL REFERENCES participante(documento),
  nombre       TEXT NOT NULL,
  orden        INT  NOT NULL,
  reemplazado  BOOLEAN NOT NULL DEFAULT false,
  creado_en    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ganador_sorteo ON ganador (sorteo_id);
`,
  },
  {
    id: 2,
    sql: `
-- Un premio con sorteos no se borra: se oculta y su historial se conserva.
ALTER TABLE premio ADD COLUMN eliminado BOOLEAN NOT NULL DEFAULT false;

-- Ajustes clave/valor (por ejemplo, hasta qué sorteo se limpió la pantalla).
CREATE TABLE ajuste (
  clave  TEXT PRIMARY KEY,
  valor  TEXT NOT NULL
);
`,
  },
  {
    id: 3,
    sql: `
-- pool = quienes podían ganar (presentes que aún no tenían ese premio); presentes = asistentes del día.
ALTER TABLE sorteo ADD COLUMN presentes INT;
UPDATE sorteo s SET presentes = GREATEST(s.pool,
  (SELECT count(*) FROM asistencia a WHERE a.dia = s.dia AND a.estado = 'PRESENTE'));
`,
  },
];

export async function migrar() {
  await pool.query(`CREATE TABLE IF NOT EXISTS _migracion (id INT PRIMARY KEY, aplicada_en TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await tx(async (c) => {
    // Evita que dos instancias migren a la vez
    await c.query('SELECT pg_advisory_xact_lock(424242)');
    const { rows } = await c.query<{ id: number }>('SELECT id FROM _migracion');
    const hechas = new Set(rows.map((r) => r.id));
    for (const m of MIGRACIONES) {
      if (hechas.has(m.id)) continue;
      await c.query(m.sql);
      await c.query('INSERT INTO _migracion (id) VALUES ($1)', [m.id]);
      console.log(`Migración ${m.id} aplicada`);
    }
  });
}
