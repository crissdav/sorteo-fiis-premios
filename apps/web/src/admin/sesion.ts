import { useEffect } from 'react';
import { api, token } from '../lib/api';
import { useConfirmar } from '../ui/Modales';

const EVENTOS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;
const AVISO_MS = 60_000; // el aviso aparece 1 minuto antes de cerrar

/**
 * Cierra la sesión del panel tras `minutos` sin actividad (mouse, teclado o toques).
 * - Mientras hay actividad, renueva el token como mucho una vez por minuto (el servidor lo hace caducar si no).
 * - Un minuto antes muestra "¿Sigues ahí?".
 * - Con la presentación del sorteo abierta cuenta como actividad: el proyector nunca cae al login.
 */
export function useInactividad(cerrar: (motivo: 'inactividad' | 'salir') => void) {
  const confirmar = useConfirmar();

  useEffect(() => {
    let ultima = Date.now();
    let avisando = false;
    let renovando = false;
    const marcar = () => { ultima = Date.now(); };

    const renovar = async () => {
      if (renovando) return;
      renovando = true;
      try {
        const r = await api<{ token: string; minutos: number }>('/api/auth/renovar', { method: 'POST' });
        token.set(r.token, r.minutos);
      } catch {
        // Si el token ya caducó, api() dispara "sesion-expirada" y el panel vuelve al login
      } finally {
        renovando = false;
      }
    };

    const revisar = () => {
      const ahora = Date.now();
      if (document.querySelector('dialog.presentacion[open]')) ultima = ahora;
      const { minutos, emitido } = token.info();
      const limite = minutos * 60_000;
      const inactivo = ahora - ultima;

      if (inactivo >= limite) return cerrar('inactividad');
      if (inactivo >= limite - AVISO_MS) {
        if (!avisando) {
          avisando = true;
          confirmar({
            titulo: '¿Sigues ahí?',
            mensaje: 'Por seguridad, la sesión se cerrará en 1 minuto por inactividad.',
            confirmar: 'Seguir conectado',
            cancelar: 'Salir',
          }).then((seguir) => {
            avisando = false;
            if (seguir) { marcar(); renovar(); } else cerrar('salir');
          });
        }
        return;
      }
      if (ultima > emitido && ahora - emitido > 60_000) renovar();
    };

    EVENTOS.forEach((e) => window.addEventListener(e, marcar, { passive: true }));
    const alVolver = () => { if (document.visibilityState === 'visible') revisar(); };
    document.addEventListener('visibilitychange', alVolver);
    const id = window.setInterval(revisar, 15_000);
    return () => {
      clearInterval(id);
      EVENTOS.forEach((e) => window.removeEventListener(e, marcar));
      document.removeEventListener('visibilitychange', alVolver);
    };
  }, [cerrar, confirmar]);
}
