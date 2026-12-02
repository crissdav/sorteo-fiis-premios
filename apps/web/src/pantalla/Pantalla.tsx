import { useCallback, useEffect, useRef, useState } from 'react';
import type { Ganador, Sorteo } from '../lib/api';
import { useConectado, useEvento } from '../lib/socket';
import { Logos } from '../admin/AdminLayout';

/** Escena de un sorteo: cuántos ganadores se ven y si la ruleta está girando. */
export interface EscenaSorteoEstado {
  sorteo: Sorteo;
  revelados: number;
  girando: boolean;
  reemplazo?: number; // puesto que se está volviendo a sortear
}

export interface Anuncio {
  premio: string;
  descripcion: string | null;
  cantidad: number;
  participantes: number; // presentes que aún no ganaron este premio
  presentes?: number; // asistentes del día
  dia: number;
}

type AnuncioServidor = { premio: { nombre: string; descripcion: string | null }; cantidad: number; participantes: number; presentes?: number; dia: number };
const aAnuncio = (a: AnuncioServidor): Anuncio => ({
  premio: a.premio.nombre, descripcion: a.premio.descripcion, cantidad: a.cantidad, participantes: a.participantes, presentes: a.presentes, dia: a.dia,
});

const reducirMovimiento = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const ocultarDoc = (doc: string) => (doc.startsWith('NOM:') ? '' : `Doc. ••••${doc.slice(-4)}`);

/**
 * Animación de la revelación: hace girar nombres al azar (solo efecto visual; el resultado ya lo decidió
 * el servidor) y revela a los ganadores uno por uno. La usan el proyector y el modal del panel.
 */
export function useRevelacion() {
  const [escena, setEscena] = useState<EscenaSorteoEstado | null>(null);
  const [nombreGiro, setNombreGiro] = useState('');
  const temporizadores = useRef<number[]>([]);

  const limpiarTiempos = useCallback(() => {
    temporizadores.current.forEach(clearTimeout);
    temporizadores.current = [];
  }, []);
  const despues = (ms: number, fn: () => void) => temporizadores.current.push(window.setTimeout(fn, ms));
  useEffect(() => limpiarTiempos, [limpiarTiempos]);

  /** Hace girar nombres y desacelera; al final llama a `alTerminar`. */
  const girar = useCallback((muestra: string[], duracion: number, alTerminar: () => void) => {
    if (!muestra.length || reducirMovimiento()) return alTerminar();
    let t = 0;
    let i = Math.floor(Math.random() * muestra.length);
    while (t < duracion) {
      const p = t / duracion;
      const paso = 45 + 260 * p * p * p; // ease-out: cada vez más lento
      const nombre = muestra[i++ % muestra.length];
      despues(t, () => setNombreGiro(nombre));
      t += paso;
    }
    despues(duracion, alTerminar);
  }, []);

  const revelarSorteo = useCallback(
    (sorteo: Sorteo, muestra: string[]) => {
      limpiarTiempos();
      const n = sorteo.ganadores.filter((g) => !g.reemplazado).length;
      setEscena({ sorteo, revelados: 0, girando: true });
      // El primero tiene más suspenso; con muchos ganadores se acelera.
      const primero = 3200;
      const siguiente = n > 10 ? 500 : n > 5 ? 900 : 1500;
      const revelar = (k: number) => {
        setEscena((e) => (e && e.sorteo.id === sorteo.id ? { ...e, revelados: k, girando: k < n } : e));
        if (k < n) girar(muestra, siguiente, () => revelar(k + 1));
      };
      girar(muestra, primero, () => revelar(1));
    },
    [girar, limpiarTiempos],
  );

  const revelarReemplazo = useCallback(
    (sorteo: Sorteo, muestra: string[], orden: number) => {
      limpiarTiempos();
      setEscena({ sorteo, revelados: Infinity, girando: true, reemplazo: orden });
      girar(muestra, 2600, () => setEscena((e) => (e ? { ...e, girando: false } : e)));
    },
    [girar, limpiarTiempos],
  );

  /** Muestra todo de inmediato (botón "Saltar" o al recargar). */
  const mostrarTodo = useCallback(
    (sorteo?: Sorteo) => {
      limpiarTiempos();
      setEscena((e) => {
        const s = sorteo ?? e?.sorteo;
        return s ? { sorteo: s, revelados: Infinity, girando: false, reemplazo: e?.reemplazo } : null;
      });
    },
    [limpiarTiempos],
  );

  const marcarAnulado = useCallback((id: number) => {
    setEscena((e) => (e && e.sorteo.id === id ? { ...e, sorteo: { ...e.sorteo, anulado: true }, girando: false, revelados: Infinity } : e));
  }, []);

  const detener = useCallback(() => {
    limpiarTiempos();
    setEscena(null);
  }, [limpiarTiempos]);

  const terminado = !!escena && !escena.girando && escena.revelados >= escena.sorteo.ganadores.filter((g) => !g.reemplazado).length;

  return { escena, nombreGiro, terminado, revelarSorteo, revelarReemplazo, mostrarTodo, marcarAnulado, detener };
}

/** Pantalla pública del proyector (segunda pantalla opcional, sincronizada en tiempo real). */
export function Pantalla() {
  const [titulo, setTitulo] = useState('VIII Ciclo de Conferencias y Talleres FIIS 2026');
  const [anuncio, setAnuncio] = useState<Anuncio | null>(null);
  const conectado = useConectado();
  const r = useRevelacion();
  const { revelarSorteo, revelarReemplazo, mostrarTodo, marcarAnulado, detener } = r;

  // Estado inicial (por si se recarga): el anuncio pendiente o el último sorteo válido
  useEffect(() => {
    fetch('/api/pantalla/estado')
      .then((res) => res.json())
      .then((d) => {
        if (d.titulo) setTitulo(d.titulo);
        if (d.anuncio) setAnuncio(aAnuncio(d.anuncio));
        else if (d.ultimo) mostrarTodo(d.ultimo);
      })
      .catch(() => {});
  }, [mostrarTodo]);

  useEvento(
    'sorteo:resultado',
    useCallback((d: { sorteo: Sorteo; muestra: string[] }) => { setAnuncio(null); revelarSorteo(d.sorteo, d.muestra); }, [revelarSorteo]),
  );
  useEvento(
    'ganador:reemplazado',
    useCallback((d: { sorteo: Sorteo; nuevo: { orden: number }; muestra: string[] }) => { setAnuncio(null); revelarReemplazo(d.sorteo, d.muestra, d.nuevo.orden); }, [revelarReemplazo]),
  );
  useEvento('sorteo:anulado', useCallback((d: { id: number }) => marcarAnulado(d.id), [marcarAnulado]));
  useEvento(
    'pantalla:anuncio',
    useCallback((d: AnuncioServidor) => { detener(); setAnuncio(aAnuncio(d)); }, [detener]),
  );
  useEvento('pantalla:limpiar', useCallback(() => { detener(); setAnuncio(null); }, [detener]));

  return (
    <div className="pantalla">
      <header className="pantalla-cab">
        <div className="pantalla-marca">
          <Logos className="logos-pantalla" />
          <span className="pantalla-evento">{titulo}</span>
        </div>
        <BotonCompleta />
      </header>

      {r.escena ? (
        <EscenaSorteo e={r.escena} nombreGiro={r.nombreGiro} />
      ) : anuncio ? (
        <EscenaAnuncio a={anuncio} />
      ) : (
        <main className="escena espera">
          <img className="espera-logo" src="/logos/ciclo-viii.webp" alt="" />
          <h1 className="titular">Sorteo de premios</h1>
          <p className="bajada">Participan todas las personas presentes hoy.</p>
        </main>
      )}

      {!conectado && <p className="pantalla-desconectada">Reconectando con el servidor…</p>}
    </div>
  );
}

export function EscenaAnuncio({ a, children }: { a: Anuncio; children?: React.ReactNode }) {
  return (
    <main className="escena anuncio" key={`a-${a.premio}-${a.cantidad}`}>
      <p className="bajada">Ahora sorteamos</p>
      <h1 className={`titular premio-anuncio ${a.premio.length > 24 ? 'largo' : ''}`}>{a.premio}</h1>
      {a.descripcion && <p className="bajada tenue-p">{a.descripcion}</p>}
      <p className="detalle-anuncio">
        <strong>{a.cantidad}</strong> {a.cantidad === 1 ? 'ganador' : 'ganadores'} entre <strong>{a.participantes}</strong> {a.participantes === 1 ? 'participante' : 'participantes'}
      </p>
      {!!a.presentes && a.presentes > a.participantes && (
        <p className="bajada tenue-p nota-anuncio">
          {a.presentes - a.participantes === 1 ? '1 presente ya ganó' : `${a.presentes - a.participantes} presentes ya ganaron`} este premio y no participa{a.presentes - a.participantes === 1 ? '' : 'n'}.
        </p>
      )}
      {children}
    </main>
  );
}

export function EscenaSorteo({ e, nombreGiro }: { e: EscenaSorteoEstado; nombreGiro: string }) {
  const activos = e.sorteo.ganadores.filter((g) => !g.reemplazado).sort((a, b) => a.orden - b.orden);
  const visibles = activos.slice(0, e.revelados);
  const n = activos.length;
  const tam = n === 1 ? 'uno' : n <= 4 ? 'pocos' : n <= 9 ? 'varios' : 'muchos';
  const enReemplazo = e.reemplazo !== undefined && e.girando;

  return (
    <main className={`escena sorteo tam-${tam}`}>
      <div className="sorteo-cab">
        <h1 className="premio-titulo">{e.sorteo.premio.nombre}</h1>
        <span className="premio-sub">
          {e.sorteo.anulado
            ? 'Este sorteo fue anulado'
            : e.girando && !enReemplazo
              ? `Sorteando ${n === 1 ? '1 ganador' : `${n} ganadores`} entre ${e.sorteo.pool} ${e.sorteo.pool === 1 ? 'participante' : 'participantes'}`
              : n === 1 ? 'Ganador' : `${n} ganadores`}
        </span>
      </div>

      {e.girando && (
        <div className="ruleta" aria-live="off">
          {enReemplazo && <span className="ruleta-nota">Nuevo ganador del puesto {e.reemplazo}</span>}
          <span className="ruleta-nombre" key={nombreGiro}>{nombreGiro}</span>
        </div>
      )}

      {!enReemplazo && visibles.length > 0 && (
        <ol className={`boletos ${e.sorteo.anulado ? 'anulado' : ''}`} aria-live="polite">
          {visibles.map((g, i) => (
            <BoletoGanador
              key={g.id}
              g={g}
              nuevo={(e.revelados !== Infinity && i === visibles.length - 1) || (e.reemplazo === g.orden && !e.girando)}
            />
          ))}
        </ol>
      )}
    </main>
  );
}

function BoletoGanador({ g, nuevo }: { g: Ganador; nuevo: boolean }) {
  return (
    <li className={`boleto ${nuevo ? 'recien' : ''}`}>
      <span className="boleto-talon" aria-label={`Puesto ${g.orden}`}>{g.orden}</span>
      <span className="boleto-cuerpo">
        <span className="boleto-nombre">{g.nombre}</span>
        <span className="boleto-doc">{ocultarDoc(g.documento)}</span>
      </span>
    </li>
  );
}

export function BotonCompleta({ elemento }: { elemento?: () => HTMLElement | null }) {
  const [completa, setCompleta] = useState(!!document.fullscreenElement);
  useEffect(() => {
    const f = () => setCompleta(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', f);
    return () => document.removeEventListener('fullscreenchange', f);
  }, []);
  if (completa) return null;
  return (
    <button className="btn-completa" onClick={() => (elemento?.() ?? document.documentElement).requestFullscreen?.()}>
      Pantalla completa
    </button>
  );
}
