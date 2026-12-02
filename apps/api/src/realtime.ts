import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';

let io: Server | null = null;

/** La pantalla del proyector solo escucha; ningún evento entrante modifica datos. */
export function iniciarRealtime(server: HttpServer, corsOrigin: string) {
  io = new Server(server, {
    path: '/socket.io',
    cors: corsOrigin ? { origin: corsOrigin.split(',') } : undefined,
  });
  // Las pantallas del proyector se identifican al conectarse para saber cuántas hay abiertas
  io.on('connection', (s) => {
    if (s.handshake.query.rol === 'pantalla') s.join('pantallas');
    avisarPantallas();
    s.on('disconnect', avisarPantallas);
  });
  return io;
}

export const pantallasConectadas = () => io?.sockets.adapter.rooms.get('pantallas')?.size ?? 0;
const avisarPantallas = () => io?.emit('pantallas:conectadas', pantallasConectadas());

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
