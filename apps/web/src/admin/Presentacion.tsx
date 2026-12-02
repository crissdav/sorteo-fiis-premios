import { useEffect, useRef, useState } from 'react';
import type { Sorteo } from '../lib/api';
import { BotonCompleta, EscenaAnuncio, EscenaSorteo, useRevelacion, type Anuncio } from '../pantalla/Pantalla';
import { Logos } from './AdminLayout';

type Resultado = { sorteo: Sorteo; muestra: string[] };

/**
 * Modal a pantalla completa con la misma escena del proyector.
 * - Con `anuncio`: muestra el premio y un botón "¡Sortear!"; al pulsarlo llama a `sortear` y revela a los ganadores.
 * - Con `reemplazo`: revela directamente al nuevo ganador del puesto indicado.
 * Al cerrar, el panel muestra el resultado.
 */
export function Presentacion({
  anuncio, sortear, reemplazo, onCerrar,
}: {
  anuncio?: Anuncio;
  sortear?: () => Promise<Resultado>;
  reemplazo?: Resultado & { orden: number };
  onCerrar: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const r = useRevelacion();
  const [pidiendo, setPidiendo] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    if (reemplazo) r.revelarReemplazo(reemplazo.sorteo, reemplazo.muestra, reemplazo.orden);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const cerrar = () => {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    r.detener();
    onCerrar();
  };

  const iniciar = async () => {
    if (!sortear || pidiendo) return;
    setPidiendo(true);
    setError('');
    try {
      const { sorteo, muestra } = await sortear();
      r.revelarSorteo(sorteo, muestra);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPidiendo(false);
    }
  };

  const animando = !!r.escena && !r.terminado;

  return (
    <dialog ref={ref} className="pantalla presentacion" aria-label="Presentación del sorteo" onCancel={(e) => { e.preventDefault(); cerrar(); }}>
      <header className="pantalla-cab">
        <div className="pantalla-marca">
          <Logos className="logos-pantalla" />
          <span className="pantalla-evento">VIII Ciclo de Conferencias y Talleres FIIS 2026</span>
        </div>
        <div className="presentacion-controles">
          <BotonCompleta elemento={() => ref.current} />
          {animando && <button className="btn-completa visible" onClick={() => r.mostrarTodo()}>Saltar</button>}
          <button className="presentacion-cerrar" onClick={cerrar} aria-label="Cerrar">✕</button>
        </div>
      </header>

      {r.escena ? (
        <EscenaSorteo e={r.escena} nombreGiro={r.nombreGiro} />
      ) : anuncio ? (
        <EscenaAnuncio a={anuncio}>
          <button className="btn-sortear-grande" onClick={iniciar} disabled={pidiendo} autoFocus>
            {pidiendo ? 'Preparando…' : '¡Sortear!'}
          </button>
          {error && <p className="error presentacion-error" role="alert">{error}</p>}
        </EscenaAnuncio>
      ) : null}

      {r.terminado && (
        <footer className="presentacion-pie">
          <button className="btn-sortear-grande" onClick={cerrar} autoFocus>Listo</button>
        </footer>
      )}
    </dialog>
  );
}
