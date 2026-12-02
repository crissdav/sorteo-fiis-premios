import { timingSafeEqual, createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { config } from '../config.js';
import { ErrorApp } from '../lib/errores.js';

const intentos = new Map<string, { fallos: number; hasta: number }>();
const hash = (s: string) => createHash('sha256').update(s).digest();

export async function rutasAuth(app: FastifyInstance) {
  app.post('/api/auth/login', async (req) => {
    const { pin } = z.object({ pin: z.string().min(1).max(100) }).parse(req.body);
    const ip = req.ip;
    const reg = intentos.get(ip);
    if (reg && reg.hasta > Date.now()) throw new ErrorApp(429, 'Demasiados intentos. Espera un minuto y vuelve a intentarlo.');

    if (!timingSafeEqual(hash(pin), hash(config.adminPin))) {
      const fallos = (reg?.fallos ?? 0) + 1;
      intentos.set(ip, { fallos, hasta: fallos >= 5 ? Date.now() + 60_000 : 0 });
      throw new ErrorApp(401, 'Contraseña incorrecta.');
    }
    intentos.delete(ip);
    return nuevaSesion();
  });

  /** Sesión deslizante: el panel la renueva mientras hay actividad; sin actividad, caduca sola. */
  app.post('/api/auth/renovar', { preHandler: app.autenticar }, async () => nuevaSesion());

  app.get('/api/auth/yo', { preHandler: app.autenticar }, async () => ({ rol: 'admin' }));

  function nuevaSesion() {
    const token = app.jwt.sign({ rol: 'admin' }, { expiresIn: `${config.sesionMinutos}m` });
    return { token, minutos: config.sesionMinutos };
  }
}
