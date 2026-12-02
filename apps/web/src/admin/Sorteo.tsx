import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, type Sorteo } from '../lib/api';
import { hora, plural, useDia, useDias, usePremios, useSorteos } from './hooks';

export function PaginaSorteo() {
  const qc = useQueryClient();
  const { dia } = useDia();
  const { data: dias } = useDias();
  const { data: premios } = usePremios();
  const { data: sorteos } = useSorteos();
  const [premioId, setPremioId] = useState<number | ''>('');
  const [cantidad, setCantidad] = useState(1);
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null);

  const infoDia = dias?.find((d) => d.dia === dia);
  const presentes = infoDia?.presentes ?? 0;
  const premio = premios?.find((p) => p.id === premioId);
  const maximo = premio ? Math.min(premio.stockDisponible, presentes) : 0;

  // Selecciona el primer premio con stock al cargar o si el elegido se agotó
  useEffect(() => {
    if (!premios) return;
    if (!premio || premio.stockDisponible === 0) {
      const primero = premios.find((p) => p.stockDisponible > 0);
      setPremioId(primero?.id ?? '');
    }
  }, [premios]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (maximo > 0 && cantidad > maximo) setCantidad(maximo);
    if (cantidad < 1) setCantidad(1);
  }, [maximo]); // eslint-disable-line react-hooks/exhaustive-deps

  const actual: Sorteo | undefined = useMemo(() => sorteos?.find((s) => s.dia === dia), [sorteos, dia]);

  const sortear = useMutation({
    mutationFn: () => api<Sorteo>('/api/sorteos', { body: { premioId, cantidad, dia } }),
    onSuccess: (s) => {
      setAviso({ tipo: 'ok', texto: `Sorteo realizado: ${plural(s.ganadores.length, 'ganador', 'ganadores')} de ${s.premio.nombre}.` });
      qc.invalidateQueries({ queryKey: ['sorteos'] });
      qc.invalidateQueries({ queryKey: ['premios'] });
    },
    onError: (e: Error) => setAviso({ tipo: 'error', texto: e.message }),
  });

  const anunciar = useMutation({
    mutationFn: () => api('/api/pantalla/anuncio', { body: { premioId, cantidad, dia } }),
    onSuccess: () => setAviso({ tipo: 'ok', texto: 'El premio se muestra en la pantalla.' }),
    onError: (e: Error) => setAviso({ tipo: 'error', texto: e.message }),
  });

  if (dias && !dias.length)
    return (
      <section className="vacio">
        <h2>Primero carga la asistencia</h2>
        <p>Sube el PDF de asistencia del día para saber quiénes participan en el sorteo.</p>
        <Link className="btn primario" to="/admin/asistencia">Cargar asistencia</Link>
      </section>
    );

  if (premios && !premios.length)
    return (
      <section className="vacio">
        <h2>Aún no hay premios</h2>
        <p>Registra los premios y su cantidad para poder sortearlos.</p>
        <Link className="btn primario" to="/admin/premios">Agregar premios</Link>
      </section>
    );

  const sinStock = premios?.every((p) => p.stockDisponible === 0);
  const puedeSortear = !!premio && !!dia && cantidad >= 1 && cantidad <= maximo && !sortear.isPending;

  return (
    <div className="rejilla-sorteo">
      <section className="panel formulario-sorteo" aria-labelledby="t-sortear">
        <h2 id="t-sortear">Nuevo sorteo</h2>
        <p className="tenue">
          Participan los {plural(presentes, 'presente', 'presentes')} del día {dia ?? '—'}. Una misma persona puede ganar en varios sorteos.
        </p>

        <label className="campo">
          <span>Premio</span>
          <select value={premioId} onChange={(e) => setPremioId(e.target.value ? Number(e.target.value) : '')}>
            {sinStock && <option value="">Todos los premios están agotados</option>}
            {premios?.map((p) => (
              <option key={p.id} value={p.id} disabled={p.stockDisponible === 0}>
                {p.nombre} — {p.stockDisponible === 0 ? 'agotado' : `quedan ${p.stockDisponible} de ${p.stockTotal}`}
              </option>
            ))}
          </select>
        </label>

        <div className="campo">
          <span id="l-cantidad">Cantidad a sortear</span>
          <div className="contador" role="group" aria-labelledby="l-cantidad">
            <button type="button" className="btn secundario" onClick={() => setCantidad((c) => Math.max(1, c - 1))} disabled={cantidad <= 1} aria-label="Restar uno">−</button>
            <input
              type="number"
              min={1}
              max={maximo || 1}
              value={cantidad}
              onChange={(e) => setCantidad(Math.max(1, Math.floor(Number(e.target.value) || 1)))}
              aria-labelledby="l-cantidad"
            />
            <button type="button" className="btn secundario" onClick={() => setCantidad((c) => Math.min(maximo, c + 1))} disabled={cantidad >= maximo} aria-label="Sumar uno">+</button>
            <button type="button" className="btn texto" onClick={() => setCantidad(maximo)} disabled={!maximo}>Todo ({maximo})</button>
          </div>
          {premio && cantidad > maximo && (
            <p className="error">
              {premio.stockDisponible < presentes
                ? `Solo quedan ${premio.stockDisponible} unidades de este premio.`
                : `Solo hay ${presentes} presentes este día.`}
            </p>
          )}
        </div>

        {premio && cantidad <= maximo && (
          <p className="resumen-sorteo">
            Se elegirán <strong>{plural(cantidad, 'persona', 'personas distintas')}</strong> para <strong>{premio.nombre}</strong>. Después
            quedarán {premio.stockDisponible - cantidad} de {premio.stockTotal}.
          </p>
        )}

        <div className="acciones">
          <button className="btn secundario" disabled={!premio || anunciar.isPending} onClick={() => anunciar.mutate()}>
            Mostrar en pantalla
          </button>
          <button className="btn primario grande" disabled={!puedeSortear} onClick={() => sortear.mutate()}>
            {sortear.isPending ? 'Sorteando…' : 'Sortear'}
          </button>
        </div>
        {aviso && <p className={aviso.tipo === 'ok' ? 'aviso' : 'error'} role="status">{aviso.texto}</p>}

        <h3 className="subtitulo">Stock de premios</h3>
        <ul className="lista-stock">
          {premios?.map((p) => (
            <li key={p.id} className={p.stockDisponible === 0 ? 'agotado' : ''}>
              <span>{p.nombre}</span>
              <span className="barra-stock" aria-hidden="true">
                <span style={{ width: `${p.stockTotal ? (p.stockDisponible / p.stockTotal) * 100 : 0}%` }} />
              </span>
              <span className="cifra">{p.stockDisponible}/{p.stockTotal}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="panel" aria-labelledby="t-resultado">
        <h2 id="t-resultado">Último sorteo del día {dia ?? ''}</h2>
        {actual ? <ResultadoSorteo sorteo={actual} onAviso={setAviso} /> : <p className="tenue">Cuando sortees, los ganadores aparecerán aquí y en la pantalla del proyector.</p>}
      </section>
    </div>
  );
}

export function ResultadoSorteo({ sorteo, onAviso }: { sorteo: Sorteo; onAviso?: (a: { tipo: 'ok' | 'error'; texto: string }) => void }) {
  const qc = useQueryClient();
  const refrescar = () => {
    qc.invalidateQueries({ queryKey: ['sorteos'] });
    qc.invalidateQueries({ queryKey: ['premios'] });
  };
  const reemplazar = useMutation({
    mutationFn: (id: number) => api<{ nuevo: { nombre: string } }>(`/api/ganadores/${id}/reemplazar`, { method: 'POST' }),
    onSuccess: (r) => { refrescar(); onAviso?.({ tipo: 'ok', texto: `Nuevo ganador: ${r.nuevo.nombre}.` }); },
    onError: (e: Error) => onAviso?.({ tipo: 'error', texto: e.message }),
  });
  const anular = useMutation({
    mutationFn: () => api(`/api/sorteos/${sorteo.id}/anular`, { method: 'POST' }),
    onSuccess: () => { refrescar(); onAviso?.({ tipo: 'ok', texto: `Sorteo anulado. Se devolvieron ${sorteo.cantidad} unidades de ${sorteo.premio.nombre} al stock.` }); },
    onError: (e: Error) => onAviso?.({ tipo: 'error', texto: e.message }),
  });

  const activos = sorteo.ganadores.filter((g) => !g.reemplazado);
  const reemplazados = sorteo.ganadores.filter((g) => g.reemplazado);

  return (
    <div className={`resultado ${sorteo.anulado ? 'anulado' : ''}`}>
      <div className="resultado-cab">
        <div>
          <strong className="resultado-premio">{sorteo.premio.nombre}</strong>
          <span className="tenue">
            Sorteo #{sorteo.id} · {hora(sorteo.creadoEn)} · {plural(sorteo.cantidad, 'unidad', 'unidades')} entre {sorteo.pool} presentes
          </span>
        </div>
        {sorteo.anulado ? (
          <span className="etiqueta alerta">Anulado</span>
        ) : (
          <button
            className="btn peligro"
            disabled={anular.isPending}
            onClick={() => confirm(`¿Anular el sorteo #${sorteo.id}? Se devolverán ${sorteo.cantidad} unidades de ${sorteo.premio.nombre} al stock.`) && anular.mutate()}
          >
            Anular sorteo
          </button>
        )}
      </div>
      <ol className="ganadores">
        {activos.map((g) => (
          <li key={g.id} className="ganador">
            <span className="puesto">{g.orden}</span>
            <span className="ganador-datos">
              <strong>{g.nombre}</strong>
              <span className="tenue">{g.documento}</span>
            </span>
            {!sorteo.anulado && (
              <button
                className="btn texto"
                disabled={reemplazar.isPending}
                onClick={() => confirm(`¿${g.nombre} no está presente? Se sorteará a otra persona para el puesto ${g.orden}.`) && reemplazar.mutate(g.id)}
              >
                No está, volver a sortear
              </button>
            )}
          </li>
        ))}
      </ol>
      {reemplazados.length > 0 && (
        <p className="tenue pequeno">No estaban presentes al recoger: {reemplazados.map((g) => g.nombre).join(', ')}.</p>
      )}
    </div>
  );
}
