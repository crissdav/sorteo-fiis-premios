import { useCallback, useEffect, useRef, useState } from 'react';
import type { Ganador, Sorteo } from '../lib/api';
import { useConectado, useEvento } from '../lib/socket';
import { Logos } from '../admin/AdminLayout';

type Estado =
  | { tipo: 'espera' }
  | { tipo: 'anuncio'; premio: string; descripcion: string | null; cantidad: number; participantes: number; dia: number }
  | { tipo: 'sorteo'; sorteo: Sorteo; muestra: string[]; revelados: number; girando: boolean; reemplazo?: number };

const reducirMovimiento = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const ocultarDoc = (doc: string) => (doc.startsWith('NOM:') ? '' : `Doc. ••••${doc.slice(-4)}`);

export function Pantalla() {
  const [titulo, setTitulo] = useState('VIII Ciclo de Conferencias y Talleres FIIS 2026');
  const [estado, setEstado] = useState<Estado>({ tipo: 'espera' });
  const [nombreGiro, setNombreGiro] = useState('');
  const conectado = useConectado();
  const temporizadores = useRef<number[]>([]);

  const limpiarTiempos = () => {
    temporizadores.current.forEach(clearTimeout);
    temporizadores.current = [];
  };
  const despues = (ms: number, fn: () => void) => temporizadores.current.push(window.setTimeout(fn, ms));

  // Estado inicial: el último sorteo válido (por si se recarga la pantalla)
  useEffect(() => {
    fetch('/api/pantalla/estado')
      .then((r) => r.json())
      .then((d) => {
        if (d.titulo) setTitulo(d.titulo);
        if (d.anuncio) {
          const a = d.anuncio;
          setEstado({ tipo: 'anuncio', premio: a.premio.nombre, descripcion: a.premio.descripcion, cantidad: a.cantidad, participantes: a.participantes, dia: a.dia });
        } else if (d.ultimo) setEstado({ tipo: 'sorteo', sorteo: d.ultimo, muestra: [], revelados: Infinity, girando: false });
      })
      .catch(() => {});
    return limpiarTiempos;
  }, []);

  /** Hace girar nombres al azar y desacelera; al final llama a `alTerminar`. */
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
      const activos = sorteo.ganadores.filter((g) => !g.reemplazado);
      const n = activos.length;
      setEstado({ tipo: 'sorteo', sorteo, muestra, revelados: 0, girando: true });
      // Duración por ganador: el primero tiene más suspenso; con muchos ganadores se acelera.
      const primero = 3200;
      const siguiente = n > 10 ? 500 : n > 5 ? 900 : 1500;
      const revelar = (k: number) => {
        setEstado((e) => (e.tipo === 'sorteo' && e.sorteo.id === sorteo.id ? { ...e, revelados: k, girando: k < n } : e));
        if (k < n) girar(muestra, siguiente, () => revelar(k + 1));
      };
      girar(muestra, primero, () => revelar(1));
    },
    [girar],
  );

  useEvento(
    'sorteo:resultado',
    useCallback((d: { sorteo: Sorteo; muestra: string[] }) => revelarSorteo(d.sorteo, d.muestra), [revelarSorteo]),
  );

  useEvento(
    'ganador:reemplazado',
    useCallback(
      (d: { sorteo: Sorteo; nuevo: { orden: number }; muestra: string[] }) => {
        limpiarTiempos();
        setEstado({ tipo: 'sorteo', sorteo: d.sorteo, muestra: d.muestra, revelados: Infinity, girando: true, reemplazo: d.nuevo.orden });
        girar(d.muestra, 2600, () =>
          setEstado((e) => (e.tipo === 'sorteo' ? { ...e, girando: false } : e)),
        );
      },
      [girar],
    ),
  );

  useEvento(
    'sorteo:anulado',
    useCallback((d: { id: number }) => {
      setEstado((e) => (e.tipo === 'sorteo' && e.sorteo.id === d.id ? { ...e, sorteo: { ...e.sorteo, anulado: true }, girando: false, revelados: Infinity } : e));
    }, []),
  );

  useEvento(
    'pantalla:anuncio',
    useCallback((d: { premio: { nombre: string; descripcion: string | null }; cantidad: number; participantes: number; dia: number }) => {
      limpiarTiempos();
      setEstado({ tipo: 'anuncio', premio: d.premio.nombre, descripcion: d.premio.descripcion, cantidad: d.cantidad, participantes: d.participantes, dia: d.dia });
    }, []),
  );

  useEvento('pantalla:limpiar', useCallback(() => { limpiarTiempos(); setEstado({ tipo: 'espera' }); }, []));

  return (
    <div className="pantalla">
      <header className="pantalla-cab">
        <div className="pantalla-marca">
          <Logos className="logos-pantalla" />
          <span className="pantalla-evento">{titulo}</span>
        </div>
        <BotonCompleta />
      </header>

      {estado.tipo === 'espera' && (
        <main className="escena espera">
          <img className="espera-logo" src="/logos/ciclo-viii.webp" alt="" />
          <h1 className="titular">Sorteo de premios</h1>
          <p className="bajada">Participan las personas presentes hoy.</p>
        </main>
      )}

      {estado.tipo === 'anuncio' && (
        <main className="escena anuncio" key={`a-${estado.premio}-${estado.cantidad}`}>
          <p className="bajada">Ahora sorteamos</p>
          <h1 className="titular premio-anuncio">{estado.premio}</h1>
          {estado.descripcion && <p className="bajada tenue-p">{estado.descripcion}</p>}
          <p className="detalle-anuncio">
            <strong>{estado.cantidad}</strong> {estado.cantidad === 1 ? 'ganador' : 'ganadores'} entre <strong>{estado.participantes}</strong> presentes del día {estado.dia}
          </p>
        </main>
      )}

      {estado.tipo === 'sorteo' && <EscenaSorteo e={estado} nombreGiro={nombreGiro} />}

      {!conectado && <p className="pantalla-desconectada">Reconectando con el servidor…</p>}
    </div>
  );
}

function EscenaSorteo({ e, nombreGiro }: { e: Extract<Estado, { tipo: 'sorteo' }>; nombreGiro: string }) {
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
              ? `Sorteando ${n === 1 ? '1 ganador' : `${n} ganadores`} entre ${e.sorteo.pool} presentes`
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

function BotonCompleta() {
  const [completa, setCompleta] = useState(!!document.fullscreenElement);
  useEffect(() => {
    const f = () => setCompleta(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', f);
    return () => document.removeEventListener('fullscreenchange', f);
  }, []);
  if (completa) return null;
  return (
    <button className="btn-completa" onClick={() => document.documentElement.requestFullscreen?.()}>
      Pantalla completa
    </button>
  );
}
