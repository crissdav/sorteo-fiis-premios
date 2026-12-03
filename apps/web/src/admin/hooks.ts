import { createContext, useCallback, useContext } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Dia, type Premio, type Sorteo } from '../lib/api';
import { useEvento } from '../lib/socket';

/** Hay una sola lista de asistencia vigente (internamente, la lista 1): subir un PDF nuevo la reemplaza. */
export const LISTA = 1;

export const DiaContext = createContext<{ dia: number | null; setDia: (d: number) => void }>({ dia: null, setDia: () => {} });
export const useDia = () => useContext(DiaContext);

export const useDias = () => useQuery({ queryKey: ['dias'], queryFn: () => api<Dia[]>('/api/dias') });
export const usePremios = () => useQuery({ queryKey: ['premios'], queryFn: () => api<Premio[]>('/api/premios') });
export const useSorteos = () => useQuery({ queryKey: ['sorteos'], queryFn: () => api<Sorteo[]>('/api/sorteos') });

/** Mantiene los datos al día si hay otra pestaña de admin abierta. */
export function useSincronizacion() {
  const qc = useQueryClient();
  const premios = useCallback((data: Premio[]) => qc.setQueryData(['premios'], data), [qc]);
  const sorteos = useCallback(() => {
    qc.invalidateQueries({ queryKey: ['sorteos'] });
    qc.invalidateQueries({ queryKey: ['elegibles'] });
  }, [qc]);
  const asistencia = useCallback(() => {
    qc.invalidateQueries({ queryKey: ['elegibles'] });
    qc.invalidateQueries({ queryKey: ['dias'] });
    qc.invalidateQueries({ queryKey: ['participantes'] });
    qc.invalidateQueries({ queryKey: ['importaciones'] });
  }, [qc]);
  useEvento('premios:actualizados', premios);
  useEvento('sorteo:resultado', sorteos);
  useEvento('sorteo:anulado', sorteos);
  useEvento('ganador:reemplazado', sorteos);
  useEvento('asistencia:actualizada', asistencia);
  useEvento('pantalla:limpiar', useCallback(() => qc.invalidateQueries({ queryKey: ['pantalla'] }), [qc]));
}

export const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

export const hora = (iso: string) =>
  new Date(iso).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Lima' });
