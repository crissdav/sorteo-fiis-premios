import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Sorteo } from '../lib/api';
import { useAvisar, useConfirmar } from '../ui/Modales';
import type { Anuncio } from '../pantalla/Pantalla';
import { ganadoresEntre } from '../lib/textos';
import { hora, useDia, useDias, usePremios, useSorteos } from './hooks';
import { Presentacion } from './Presentacion';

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
  // Modal de presentación abierto con el anuncio del premio a sortear
  const [presentacion, setPresentacion] = useState<{ anuncio: Anuncio; premioId: number; cantidad: number } | null>(null);

  const presentes = dias?.find((d) => d.dia === dia)?.presentes ?? 0;
  const conStock = premios?.filter((p) => p.stockDisponible > 0) ?? [];
  const premio = conStock.find((p) => p.id === premioId);
  // Quienes ya ganaron este premio no vuelven a participar por él
  const { data: elegibles } = useQuery({
    queryKey: ['elegibles', premioId, dia],
    queryFn: () => api<{ elegibles: number; presentes: number }>(`/api/elegibles?premioId=${premioId}&dia=${dia}`),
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

  /** Abre el modal con el anuncio del premio. Si hay un proyector externo abierto, también lo anuncia ahí. */
  const abrirPresentacion = () => {
    if (!premio || !dia) return;
    setPresentacion({
      premioId: premio.id,
      cantidad,
      anuncio: { premio: premio.nombre, descripcion: premio.descripcion, cantidad, participantes, presentes, dia },
    });
    api('/api/pantalla/anuncio', { body: { premioId: premio.id, cantidad, dia } }).catch(() => {});
  };

  const sortear = (p: { premioId: number; cantidad: number }) =>
    api<Sorteo & { muestra: string[] }>('/api/sorteos', { body: { ...p, dia } }).then(({ muestra, ...sorteo }) => {
      refrescar();
      return { sorteo, muestra };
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
      titulo: '¿Limpiar el sorteo?',
      mensaje: 'Se quitan el premio elegido y los últimos ganadores de la vista. Todo queda guardado en el historial.',
      confirmar: 'Limpiar',
    });
    if (ok) limpiar.mutate();
  };

  if (dias && !dias.length)
    return (
      <section className="vacio">
        <h2>Primero carga la asistencia</h2>
        <p>Sube el reporte de asistencia del día: solo participan quienes figuran como presentes.</p>
        <Link className="btn primario grande" to="/admin/asistencia">Cargar asistencia</Link>
      </section>
    );

  if (premios && !premios.length)
    return (
      <section className="vacio">
        <h2>Aún no hay premios</h2>
        <p>Registra cada premio con su cantidad para empezar a sortear.</p>
        <Link className="btn primario grande" to="/admin/premios">Agregar premios</Link>
      </section>
    );

  const hayAlgo = premioId !== '' || cantidad !== 1 || !!actual;
  const puedeSortear = !!premio && !!dia && cantidad >= 1 && cantidad <= maximo;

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
          {premio && elegibles && elegibles.elegibles > 0 && elegibles.elegibles < elegibles.presentes && (
            <span className="pista">Participan {elegibles.elegibles} de {elegibles.presentes} presentes; {elegibles.presentes - elegibles.elegibles} ya {elegibles.presentes - elegibles.elegibles === 1 ? 'ganó' : 'ganaron'} este premio.</span>
          )}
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

        <button className="btn primario grande ancho" disabled={!puedeSortear} onClick={abrirPresentacion}>
          Sortear
        </button>
      </section>

      <section className="panel" aria-labelledby="t-resultado">
        <h2 id="t-resultado" className="sr">Ganadores</h2>
        {/* El resultado aparece recién al cerrar la presentación */}
        {actual && !presentacion ? (
          <ResultadoSorteo sorteo={actual} />
        ) : (
          <div className="sin-resultado">
            <img src="/logos/ciclo-viii.webp" alt="" />
            <p className="tenue">Los ganadores aparecerán aquí después del sorteo.</p>
          </div>
        )}
      </section>

      {presentacion && (
        <Presentacion
          anuncio={presentacion.anuncio}
          sortear={() => sortear(presentacion)}
          onCerrar={() => setPresentacion(null)}
        />
      )}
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
  // El nuevo ganador se revela en el modal de presentación
  const [revelacion, setRevelacion] = useState<{ sorteo: Sorteo; muestra: string[]; orden: number } | null>(null);
  const reemplazar = useMutation({
    mutationFn: (id: number) =>
      api<{ sorteo: Sorteo; nuevo: { orden: number }; muestra: string[] }>(`/api/ganadores/${id}/reemplazar`, { method: 'POST' }),
    onSuccess: (r) => { refrescar(); setRevelacion({ sorteo: r.sorteo, muestra: r.muestra, orden: r.nuevo.orden }); },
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
      mensaje: `Las ${sorteo.cantidad === 1 ? 'unidad vuelve' : `${sorteo.cantidad} unidades vuelven`} al stock y sus ganadores podrán participar de nuevo por “${sorteo.premio.nombre}”.`,
      confirmar: 'Anular',
      destructivo: true,
    });
    if (ok) anular.mutate();
  };
  const pedirReemplazo = async (id: number, nombre: string, orden: number) => {
    const ok = await confirmar({
      titulo: `¿${nombre} no está?`,
      mensaje: `Se elegirá a otra persona para el puesto ${orden} entre quienes aún no ganaron este premio.`,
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
          <span className="tenue">{ganadoresEntre(sorteo.cantidad, sorteo.pool, sorteo.presentes)} · Día {sorteo.dia}, {hora(sorteo.creadoEn)}</span>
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
        <p className="tenue pequeno">Reemplazados por no estar presentes: {reemplazados.map((g) => g.nombre).join(', ')}.</p>
      )}
      {revelacion && <Presentacion reemplazo={revelacion} onCerrar={() => setRevelacion(null)} />}
    </div>
  );
}
