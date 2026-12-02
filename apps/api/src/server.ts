import fs from 'node:fs';
import path from 'node:path';
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { ZodError } from 'zod';
import { config } from './config.js';
import { migrar, pool } from './db.js';
import { ErrorApp } from './lib/errores.js';
import { iniciarRealtime } from './realtime.js';
import { rutasAuth } from './routes/auth.js';
import { rutasAsistencia } from './routes/asistencia.js';
import { rutasPremios } from './routes/premios.js';
import { rutasPantallaPublica, rutasSorteos } from './routes/sorteos.js';

declare module 'fastify' {
  interface FastifyInstance {
    autenticar: (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}

const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? 'info' }, trustProxy: true });

if (config.corsOrigin) await app.register(cors, { origin: config.corsOrigin.split(',') });
await app.register(jwt, { secret: config.jwtSecret });
await app.register(multipart, { limits: { fileSize: 15 * 1024 * 1024, files: 1 } });

app.decorate('autenticar', async (req: FastifyRequest) => {
  try {
    await req.jwtVerify();
  } catch {
    throw new ErrorApp(401, 'Sesión no válida o expirada. Vuelve a ingresar el PIN.');
  }
});

app.setErrorHandler((err: any, req, reply) => {
  if (err instanceof ZodError) {
    return reply.status(400).send({ error: err.issues.map((i) => i.message).join('. ') });
  }
  if (err instanceof ErrorApp) return reply.status(err.status).send({ error: err.message });
  if (err.code === 'FST_REQ_FILE_TOO_LARGE') return reply.status(413).send({ error: 'El PDF supera los 15 MB.' });
  if (err.statusCode && err.statusCode < 500) return reply.status(err.statusCode).send({ error: err.message });
  req.log.error(err);
  return reply.status(500).send({ error: 'Error interno del servidor.' });
});

app.get('/api/salud', async () => {
  await pool.query('SELECT 1');
  return { ok: true };
});

await app.register(rutasAuth);
await app.register(rutasAsistencia);
await app.register(rutasPremios);
await app.register(rutasSorteos);
await app.register(rutasPantallaPublica, { titulo: config.eventoTitulo });

// Frontend compilado (producción): SPA con fallback a index.html
if (config.webDist && fs.existsSync(path.join(config.webDist, 'index.html'))) {
  await app.register(fastifyStatic, { root: path.resolve(config.webDist), wildcard: false });
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api') || req.url.startsWith('/socket.io')) return reply.status(404).send({ error: 'No encontrado' });
    return reply.type('text/html').sendFile('index.html');
  });
}

await migrar();
iniciarRealtime(app.server, config.corsOrigin);
await app.listen({ port: config.port, host: config.host });

for (const s of ['SIGINT', 'SIGTERM'] as const)
  process.on(s, async () => {
    await app.close();
    await pool.end();
    process.exit(0);
  });
