import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Sorteo } from '../lib/api';
import { useAvisar, useConfirmar } from '../ui/Modales';
import { hora, plural, useDia, useDias, usePremios, useSorteos } from './hooks';

export function PaginaSorteo() {
  const qc = useQueryClient();
  const avisar = useAvisar();
  const confirmar = useConfirmar();
  const { dia } = useDia();
  const { data: dias } = useDias();
  const { data: premios } = usePremios();
  const { data: sorteos } = useSorteos();
  // Hasta qué sorteo se limpió (compartido con la pantalla del proyector)
  const { data: pantalla } = useQuery({ queryKey: ['pantalla'], queryFn: () => api<{ limpiaHasta: number }>('/api/pantalla/estado') });
  const [premioId, setPremioId] = useState<number | ''>('');
  const [cantidad, setCantidad] = useState(1);

  const presentes = dias?.find((d) => d.dia === dia)?.presentes ?? 0;
  const conStock = premios?.filter((p) => p.stockDisponible > 0) ?? [];
  const premio = conStock.find((p) => p.id === premioId);
  // Quienes ya ganaron este premio no vuelven a participar por él
  const { data: elegibles } = useQuery({
    queryKey: ['elegibles', premioId, dia],
    queryFn: () => api<{ elegibles: number }>(`/api/elegibles?premioId=${premioId}&dia=${dia}`),
    enabled: !!premio && !!dia,
  });
  const participantes = elegibles?.elegibles ?? presentes;
  const maximo = premio ? Math.min(premio.stockDisponible, participantes) : 0;

  // Si el premio elegido se agota o se elimina, se quita la selección
  useEffect(() => {
    if (premioId !== '' && premios && !premio) setPremioId('');
  }, [premios]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (maximo > 0 && cantidad > maximo) setCantidad(maximo);
  }, [maximo]); // eslint-disable-line react-hooks/exhaustive-deps

  const actual: Sorteo | undefined = useMemo(
    () => sorteos?.find((s) => s.dia === dia && s.id > (pantalla?.limpiaHasta ?? 0)),
    [sorteos, dia, pantalla],
  );

  const refrescar = () => {
    qc.invalidateQueries({ queryKey: ['sorteos'] });
    qc.invalidateQueries({ queryKey: ['premios'] });
    qc.invalidateQueries({ queryKey: ['elegibles'] });
  };

  const sortear = useMutation({
    mutationFn: () => api<Sorteo>('/api/sorteos', { body: { premioId, cantidad, dia } }),
    onSuccess: refrescar,
    onError: (e: Error) => avisar({ tipo: 'error', texto: e.message }),
  });

  const anunciar = useMutation({
    mutationFn: () => api<{ pantallas: number }>('/api/pantalla/anuncio', { body: { premioId, cantidad, dia } }),
    onSuccess: (r) =>
      r.pantallas > 0
        ? avisar({ tipo: 'ok', texto: 'Premio mostrado en la pantalla' })
        : avisar({ tipo: 'error', texto: 'No hay ninguna pantalla abierta. Pulsa “Abrir pantalla”; mostrará este premio al cargar.' }),
    onError: (e: Error) => avisar({ tipo: 'error', texto: e.message }),
  });

  const limpiar = useMutation({
    mutationFn: () => api<{ limpiaHasta: number }>('/api/pantalla/limpiar', { method: 'POST' }),
    onSuccess: (r) => {
      qc.setQueryData(['pantalla'], (v: object | undefined) => ({ ...v, limpiaHasta: r.limpiaHasta }));
      setPremioId('');
      setCantidad(1);
    },
    onError: (e: Error) => avisar({ tipo: 'error', texto: e.message }),
  });

  const pedirLimpiar = async () => {
    const ok = await confirmar({
      titulo: '¿Limpiar todo?',
      mensaje: 'Se quitan el premio elegido y los ganadores de esta vista y del proyector. Los sorteos siguen en el historial.',
      confirmar: 'Limpiar',
    });
    if (ok) limpiar.mutate();
  };

  if (dias && !dias.length)
    return (
      <section className="vacio">
        <h2>Primero carga la asistencia</h2>
        <p>Sube el PDF de asistencia del día para saber quiénes participan.</p>
        <Link className="btn primario grande" to="/admin/asistencia">Cargar asistencia</Link>
      </section>
    );

  if (premios && !premios.length)
    return (
      <section className="vacio">
        <h2>Aún no hay premios</h2>
        <p>Registra los premios para poder sortearlos.</p>
        <Link className="btn primario grande" to="/admin/premios">Agregar premios</Link>
      </section>
    );

  const hayAlgo = premioId !== '' || cantidad !== 1 || !!actual;
  const puedeSortear = !!premio && !!dia && cantidad >= 1 && cantidad <= maximo && !sortear.isPending;

  return (
    <div className="rejilla-sorteo">
      <section className="panel" aria-labelledby="t-sortear">
        <div className="cab-seccion">
          <h2 id="t-sortear">Nuevo sorteo</h2>
          <button className="btn texto" onClick={pedirLimpiar} disabled={!hayAlgo || limpiar.isPending}>Limpiar</button>
        </div>

        <label className="campo">
          <span>Premio</span>
          <select value={premioId} onChange={(e) => setPremioId(e.target.value ? Number(e.target.value) : '')}>
            <option value="">{conStock.length ? 'Elige un premio' : 'No quedan premios por sortear'}</option>
            {conStock.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
          </select>
        </label>

        <div className="campo">
          <span id="l-cantidad">Ganadores</span>
          <div className="contador" role="group" aria-labelledby="l-cantidad">
            <button type="button" className="btn secundario" onClick={() => setCantidad((c) => Math.max(1, c - 1))} disabled={!premio || cantidad <= 1} aria-label="Uno menos">−</button>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={maximo || 1}
              value={cantidad}
              disabled={!premio}
              onChange={(e) => setCantidad(Math.min(maximo || 1, Math.max(1, Math.floor(Number(e.target.value) || 1))))}
              aria-labelledby="l-cantidad"
            />
            <button type="button" className="btn secundario" onClick={() => setCantidad((c) => Math.min(maximo, c + 1))} disabled={!premio || cantidad >= maximo} aria-label="Uno más">+</button>
            <button type="button" className="btn texto" onClick={() => setCantidad(maximo)} disabled={!premio || cantidad === maximo}>Todos</button>
          </div>
          {premio && elegibles && maximo === 0 && <p className="error">Todos los presentes de hoy ya ganaron este premio.</p>}
        </div>

        <div className="acciones">
          <button className="btn secundario grande" disabled={!premio || anunciar.isPending} onClick={() => anunciar.mutate()}>
            Mostrar en pantalla
          </button>
          <button className="btn primario grande" disabled={!puedeSortear} onClick={() => sortear.mutate()}>
            {sortear.isPending ? 'Sorteando…' : 'Sortear'}
          </button>
        </div>
      </section>

      <section className="panel" aria-labelledby="t-resultado">
        <h2 id="t-resultado" className="sr">Ganadores</h2>
        {actual ? (
          <ResultadoSorteo sorteo={actual} />
        ) : (
          <div className="sin-resultado">
            <img src="/logos/ciclo-viii.webp" alt="" />
            <p className="tenue">Los ganadores aparecerán aquí y en el proyector.</p>
          </div>
        )}
      </section>
    </div>
  );
}

export function ResultadoSorteo({ sorteo }: { sorteo: Sorteo }) {
  const qc = useQueryClient();
  const avisar = useAvisar();
  const confirmar = useConfirmar();
  const refrescar = () => {
    qc.invalidateQueries({ queryKey: ['sorteos'] });
    qc.invalidateQueries({ queryKey: ['premios'] });
    qc.invalidateQueries({ queryKey: ['elegibles'] });
  };
  const reemplazar = useMutation({
    mutationFn: (id: number) => api<{ nuevo: { nombre: string } }>(`/api/ganadores/${id}/reemplazar`, { method: 'POST' }),
    onSuccess: (r) => { refrescar(); avisar({ tipo: 'ok', texto: `Nuevo ganador: ${r.nuevo.nombre}` }); },
    onError: (e: Error) => avisar({ tipo: 'error', texto: e.message }),
  });
  const anular = useMutation({
    mutationFn: () => api(`/api/sorteos/${sorteo.id}/anular`, { method: 'POST' }),
    onSuccess: () => { refrescar(); avisar({ tipo: 'ok', texto: 'Sorteo anulado' }); },
    onError: (e: Error) => avisar({ tipo: 'error', texto: e.message }),
  });

  const pedirAnular = async () => {
    const ok = await confirmar({
      titulo: '¿Anular este sorteo?',
      mensaje: `${sorteo.premio.nombre} vuelve a estar disponible para sortear.`,
      confirmar: 'Anular',
      destructivo: true,
    });
    if (ok) anular.mutate();
  };
  const pedirReemplazo = async (id: number, nombre: string, orden: number) => {
    const ok = await confirmar({
      titulo: `¿${nombre} no está?`,
      mensaje: `Se sorteará a otra persona presente para el puesto ${orden}.`,
      confirmar: 'Volver a sortear',
    });
    if (ok) reemplazar.mutate(id);
  };

  const activos = sorteo.ganadores.filter((g) => !g.reemplazado);
  const reemplazados = sorteo.ganadores.filter((g) => g.reemplazado);

  return (
    <div className={`resultado ${sorteo.anulado ? 'anulado' : ''}`}>
      <div className="resultado-cab">
        <div>
          <strong className="resultado-premio">{sorteo.premio.nombre}</strong>
          <span className="tenue">Día {sorteo.dia} · {hora(sorteo.creadoEn)} · entre {plural(sorteo.pool, 'presente', 'presentes')}</span>
        </div>
        {sorteo.anulado ? (
          <span className="etiqueta alerta">Anulado</span>
        ) : (
          <button className="btn peligro" disabled={anular.isPending} onClick={pedirAnular}>Anular</button>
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
              <button className="btn secundario chico" disabled={reemplazar.isPending} onClick={() => pedirReemplazo(g.id, g.nombre, g.orden)}>
                No está
              </button>
            )}
          </li>
        ))}
      </ol>
      {reemplazados.length > 0 && (
        <p className="tenue pequeno">No estaban: {reemplazados.map((g) => g.nombre).join(', ')}.</p>
      )}
    </div>
  );
}
