import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, type Premio } from '../lib/api';
import { usePremios } from './hooks';

export function PaginaPremios() {
  const qc = useQueryClient();
  const { data: premios, isLoading } = usePremios();
  const [nombre, setNombre] = useState('');
  const [stock, setStock] = useState('1');
  const [descripcion, setDescripcion] = useState('');
  const [error, setError] = useState('');

  const crear = useMutation({
    mutationFn: () => api('/api/premios', { body: { nombre, stockTotal: Number(stock), descripcion: descripcion || null } }),
    onSuccess: () => {
      setNombre('');
      setStock('1');
      setDescripcion('');
      setError('');
      qc.invalidateQueries({ queryKey: ['premios'] });
      document.getElementById('nuevo-nombre')?.focus();
    },
    onError: (e: Error) => setError(e.message),
  });

  const enviar = (e: FormEvent) => {
    e.preventDefault();
    if (!nombre.trim()) return setError('Escribe el nombre del premio.');
    if (!(Number(stock) >= 1)) return setError('La cantidad debe ser al menos 1.');
    crear.mutate();
  };

  const totalUnidades = premios?.reduce((a, p) => a + p.stockTotal, 0) ?? 0;
  const disponibles = premios?.reduce((a, p) => a + p.stockDisponible, 0) ?? 0;

  return (
    <div className="pila">
      <section className="panel">
        <h2>Agregar premio</h2>
        <form className="form-premio" onSubmit={enviar}>
          <label className="campo crece">
            <span>Nombre</span>
            <input id="nuevo-nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej. Polo del Ciclo FIIS" maxLength={120} />
          </label>
          <label className="campo corto">
            <span>Cantidad</span>
            <input type="number" min={1} value={stock} onChange={(e) => setStock(e.target.value)} />
          </label>
          <label className="campo crece">
            <span>Detalle (opcional)</span>
            <input value={descripcion} onChange={(e) => setDescripcion(e.target.value)} placeholder="Ej. Auspiciado por…" maxLength={300} />
          </label>
          <button className="btn primario" disabled={crear.isPending}>Agregar premio</button>
        </form>
        {error && <p className="error" role="alert">{error}</p>}
      </section>

      <section className="panel">
        <div className="cab-seccion">
          <h2>Premios</h2>
          {!!premios?.length && <span className="tenue">{disponibles} de {totalUnidades} unidades por sortear</span>}
        </div>
        {isLoading && <p className="tenue">Cargando…</p>}
        {premios && !premios.length && <p className="tenue">Todavía no hay premios. Agrega el primero arriba.</p>}
        {!!premios?.length && (
          <table className="tabla">
            <thead>
              <tr>
                <th>Premio</th>
                <th className="num">Total</th>
                <th className="num">Sorteados</th>
                <th className="num">Disponibles</th>
                <th><span className="sr">Acciones</span></th>
              </tr>
            </thead>
            <tbody>
              {premios.map((p) => <FilaPremio key={p.id} p={p} />)}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

function FilaPremio({ p }: { p: Premio }) {
  const qc = useQueryClient();
  const [editando, setEditando] = useState(false);
  const [nombre, setNombre] = useState(p.nombre);
  const [total, setTotal] = useState(String(p.stockTotal));
  const [error, setError] = useState('');
  const refrescar = () => qc.invalidateQueries({ queryKey: ['premios'] });

  const guardar = useMutation({
    mutationFn: () => api(`/api/premios/${p.id}`, { method: 'PATCH', body: { nombre, stockTotal: Number(total) } }),
    onSuccess: () => { setEditando(false); setError(''); refrescar(); },
    onError: (e: Error) => setError(e.message),
  });
  const eliminar = useMutation({
    mutationFn: () => api(`/api/premios/${p.id}`, { method: 'DELETE' }),
    onSuccess: refrescar,
    onError: (e: Error) => setError(e.message),
  });

  if (editando)
    return (
      <tr className="editando">
        <td>
          <input value={nombre} onChange={(e) => setNombre(e.target.value)} aria-label="Nombre del premio" autoFocus />
          {error && <p className="error">{error}</p>}
        </td>
        <td className="num">
          <input type="number" min={p.entregados} value={total} onChange={(e) => setTotal(e.target.value)} aria-label="Stock total" className="num-input" />
        </td>
        <td className="num">{p.entregados}</td>
        <td className="num">{Math.max(0, Number(total) - p.entregados)}</td>
        <td className="acciones-fila">
          <button className="btn primario" onClick={() => guardar.mutate()} disabled={guardar.isPending}>Guardar</button>
          <button className="btn texto" onClick={() => { setEditando(false); setNombre(p.nombre); setTotal(String(p.stockTotal)); setError(''); }}>Cancelar</button>
        </td>
      </tr>
    );

  return (
    <tr className={p.stockDisponible === 0 ? 'agotado' : ''}>
      <td>
        <strong>{p.nombre}</strong>
        {p.descripcion && <span className="tenue bloque">{p.descripcion}</span>}
        {error && <p className="error">{error}</p>}
      </td>
      <td className="num">{p.stockTotal}</td>
      <td className="num">{p.entregados}</td>
      <td className="num"><span className={`etiqueta ${p.stockDisponible === 0 ? 'alerta' : 'stock'}`}>{p.stockDisponible === 0 ? 'Agotado' : p.stockDisponible}</span></td>
      <td className="acciones-fila">
        <button className="btn texto" onClick={() => setEditando(true)}>Editar</button>
        {!p.tieneSorteos && (
          <button className="btn texto peligro-texto" onClick={() => confirm(`¿Eliminar "${p.nombre}"?`) && eliminar.mutate()}>Eliminar</button>
        )}
      </td>
    </tr>
  );
}
