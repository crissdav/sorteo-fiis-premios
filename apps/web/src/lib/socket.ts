import { useEffect, useState } from 'react';
import { io, type Socket } from 'socket.io-client';

let socket: Socket | null = null;

export function getSocket() {
  if (!socket)
    socket = io({
      path: '/socket.io',
      transports: ['websocket', 'polling'],
      query: { rol: location.pathname.startsWith('/pantalla') ? 'pantalla' : 'admin' },
    });
  return socket;
}

export function useEvento<T = any>(evento: string, fn: (data: T) => void) {
  useEffect(() => {
    const s = getSocket();
    s.on(evento, fn);
    return () => {
      s.off(evento, fn);
    };
  }, [evento, fn]);
}

export function useConectado() {
  const [ok, setOk] = useState(() => getSocket().connected);
  useEffect(() => {
    const s = getSocket();
    const on = () => setOk(true);
    const off = () => setOk(false);
    s.on('connect', on);
    s.on('disconnect', off);
    return () => {
      s.off('connect', on);
      s.off('disconnect', off);
    };
  }, []);
  return ok;
}
