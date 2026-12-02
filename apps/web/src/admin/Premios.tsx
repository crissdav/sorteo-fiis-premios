import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, type Premio } from '../lib/api';
import { Hoja, useAvisar, useConfirmar } from '../ui/Modales';
import { usePremios } from './hooks';

export function PaginaPremios() {
  const { data: premios, isLoading } = usePremios();
  // null: cerrada · 'nuevo': agregar · Premio: editar
  const [hoja, setHoja] = useState<null | 'nuevo' | Premio>(null);
  const eliminar = useEliminarPremio();

  return (
    <section className="panel">
      <div className="cab-seccion">
        <h2>Premios</h2>
        <button className="btn primario" onClick={() => setHoja('nuevo')}>Agregar premio</button>
      </div>
      {isLoading && <p className="tenue">Cargando…</p>}
      {premios && !premios.length && <p className="tenue">Aún no hay premios. Agrega el primero.</p>}
      {!!premios?.length && (
        <table className="tabla responsiva">
          <thead>
            <tr>
              <th>Premio</th>
              <th className="num">Cantidad</th>
              <th className="num">Sorteados</th>
              <th><span className="sr">Acciones</span></th>
            </tr>
          </thead>
          <tbody>
            {premios.map((p) => (
              <tr key={p.id} className={p.stockDisponible === 0 ? 'agotado' : ''}>
                <td className="celda-titulo">
                  <strong>{p.nombre}</strong>
                  {p.stockDisponible === 0 && <span className="etiqueta alerta en-linea">Agotado</span>}
                  {p.descripcion && <span className="tenue bloque">{p.descripcion}</span>}
                </td>
                <td className="num" data-label="Cantidad">{p.stockTotal}</td>
                <td className="num" data-label="Sorteados">{p.entregados}</td>
                <td className="acciones-fila">
                  <button className="btn texto" onClick={() => setHoja(p)}>Editar</button>
                  <button className="btn texto peligro-texto" onClick={() => eliminar(p)}>Eliminar</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {hoja && <HojaPremio premio={hoja === 'nuevo' ? null : hoja} onCerrar={() => setHoja(null)} />}
    </section>
  );
}

/** Pide confirmación y elimina. Si el premio ya tiene sorteos, se oculta y su historial se conserva. */
function useEliminarPremio() {
  const qc = useQueryClient();
  const avisar = useAvisar();
  const confirmar = useConfirmar();
  const m = useMutation({
    mutationFn: (id: number) => api(`/api/premios/${id}`, { method: 'DELETE' }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['premios'] }); avisar({ tipo: 'ok', texto: 'Premio eliminado' }); },
    onError: (e: Error) => avisar({ tipo: 'error', texto: e.message }),
  });
  return async (p: Premio, alTerminar?: () => void) => {
    const ok = await confirmar({
      titulo: `¿Eliminar “${p.nombre}”?`,
      mensaje: p.tieneSorteos ? 'Dejará de aparecer para sortear. Sus ganadores se conservan en el historial.' : 'Esta acción no se puede deshacer.',
      confirmar: 'Eliminar',
      destructivo: true,
    });
    if (ok) m.mutate(p.id, { onSuccess: alTerminar });
  };
}

function HojaPremio({ premio, onCerrar }: { premio: Premio | null; onCerrar: () => void }) {
  const qc = useQueryClient();
  const avisar = useAvisar();
  const eliminar = useEliminarPremio();
  const [nombre, setNombre] = useState(premio?.nombre ?? '');
  const [cantidad, setCantidad] = useState(String(premio?.stockTotal ?? 1));
  const [detalle, setDetalle] = useState(premio?.descripcion ?? '');
  const [error, setError] = useState('');

  const minimo = Math.max(1, premio?.entregados ?? 0);
  const guardar = useMutation({
    mutationFn: () => {
      const body = { nombre, stockTotal: Number(cantidad), descripcion: detalle.trim() || null };
      return premio ? api(`/api/premios/${premio.id}`, { method: 'PATCH', body }) : api('/api/premios', { body });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['premios'] });
      avisar({ tipo: 'ok', texto: premio ? 'Premio actualizado' : 'Premio agregado' });
      onCerrar();
    },
    onError: (e: Error) => setError(e.message),
  });

  const enviar = () => {
    if (!nombre.trim()) return setError('Escribe el nombre del premio.');
    if (!(Number(cantidad) >= minimo))
      return setError(premio?.entregados ? `Ya se sortearon ${premio.entregados}; la cantidad no puede ser menor.` : 'La cantidad debe ser al menos 1.');
    setError('');
    guardar.mutate();
  };

  return (
    <Hoja titulo={premio ? 'Editar premio' : 'Nuevo premio'} accion={premio ? 'Guardar' : 'Agregar'} onAccion={enviar} onCerrar={onCerrar} ocupado={guardar.isPending}>
      <div className="ios-grupo">
        <label className="ios-fila">
          <span>Nombre</span>
          <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Polo del Ciclo FIIS" maxLength={120} autoFocus />
        </label>
        <label className="ios-fila">
          <span>Cantidad</span>
          <input type="number" inputMode="numeric" min={minimo} value={cantidad} onChange={(e) => setCantidad(e.target.value)} />
        </label>
        <label className="ios-fila">
          <span>Detalle</span>
          <input value={detalle} onChange={(e) => setDetalle(e.target.value)} placeholder="Opcional, p. ej. auspiciador" maxLength={300} />
        </label>
      </div>
      {premio && premio.entregados > 0 && <p className="ios-nota">Ya se sortearon {premio.entregados}.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {premio && (
        <div className="ios-grupo">
          <button type="button" className="ios-fila-boton destructivo" onClick={() => eliminar(premio, onCerrar)}>Eliminar premio</button>
        </div>
      )}
    </Hoja>
  );
}
