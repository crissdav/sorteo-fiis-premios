import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';

let io: Server | null = null;

/** La pantalla del proyector solo escucha; ningún evento entrante modifica datos. */
export function iniciarRealtime(server: HttpServer, corsOrigin: string) {
  io = new Server(server, {
    path: '/socket.io',
    cors: corsOrigin ? { origin: corsOrigin.split(',') } : undefined,
  });
  return io;
}

export type EventoPantalla =
  | 'pantalla:anuncio'
  | 'pantalla:limpiar'
  | 'sorteo:resultado'
  | 'sorteo:anulado'
  | 'ganador:reemplazado'
  | 'premios:actualizados'
  | 'asistencia:actualizada';

export function emitir(evento: EventoPantalla, data?: unknown) {
  io?.emit(evento, data);
}
