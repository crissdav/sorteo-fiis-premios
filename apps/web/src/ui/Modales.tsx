import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

/* Modales con estilo iOS: alerta centrada (confirmar), hoja (formularios) y aviso flotante. */

interface OpcionesConfirmar {
  titulo: string;
  mensaje?: ReactNode;
  confirmar: string;
  cancelar?: string;
  destructivo?: boolean;
}
type Aviso = { tipo: 'ok' | 'error'; texto: string };

const Ctx = createContext<{
  confirmar: (o: OpcionesConfirmar) => Promise<boolean>;
  avisar: (a: Aviso) => void;
}>({ confirmar: async () => false, avisar: () => {} });

export const useConfirmar = () => useContext(Ctx).confirmar;
export const useAvisar = () => useContext(Ctx).avisar;

export function ModalesProvider({ children }: { children: ReactNode }) {
  const [alerta, setAlerta] = useState<(OpcionesConfirmar & { resolver: (v: boolean) => void }) | null>(null);
  const [aviso, setAviso] = useState<(Aviso & { id: number }) | null>(null);

  const confirmar = useCallback(
    (o: OpcionesConfirmar) => new Promise<boolean>((resolver) => setAlerta({ ...o, resolver })),
    [],
  );
  const avisar = useCallback((a: Aviso) => setAviso({ ...a, id: Date.now() }), []);

  useEffect(() => {
    if (!aviso) return;
    const t = window.setTimeout(() => setAviso(null), aviso.tipo === 'error' ? 6000 : 3500);
    return () => clearTimeout(t);
  }, [aviso]);

  const cerrar = (v: boolean) => {
    alerta?.resolver(v);
    setAlerta(null);
  };

  return (
    <Ctx.Provider value={{ confirmar, avisar }}>
      {children}
      {alerta && (
        <Dialogo className="ios-alerta" onCancelar={() => cerrar(false)} etiqueta={alerta.titulo}>
          <div className="ios-alerta-texto">
            <h2>{alerta.titulo}</h2>
            {alerta.mensaje && <p>{alerta.mensaje}</p>}
          </div>
          <div className="ios-alerta-botones">
            <button type="button" onClick={() => cerrar(false)}>{alerta.cancelar ?? 'Cancelar'}</button>
            <button type="button" className={alerta.destructivo ? 'destructivo' : 'principal'} onClick={() => cerrar(true)} data-foco>
              {alerta.confirmar}
            </button>
          </div>
        </Dialogo>
      )}
      {aviso && (
        <div key={aviso.id} className={`ios-aviso ${aviso.tipo}`} role={aviso.tipo === 'error' ? 'alert' : 'status'} onClick={() => setAviso(null)}>
          <span className="ios-aviso-icono" aria-hidden="true">{aviso.tipo === 'ok' ? '✓' : '!'}</span>
          {aviso.texto}
        </div>
      )}
    </Ctx.Provider>
  );
}

/** <dialog> nativo: atrapa el foco, cierra con Esc y oscurece el fondo. */
function Dialogo({ className, onCancelar, etiqueta, children }: { className: string; onCancelar: () => void; etiqueta: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    // showModal() enfoca el primer botón; se mueve el foco a la acción principal (Enter = confirmar)
    d?.querySelector<HTMLElement>('[data-foco]')?.focus();
  }, []);
  return (
    <dialog
      ref={ref}
      className={className}
      aria-label={etiqueta}
      onCancel={(e) => { e.preventDefault(); onCancelar(); }}
      onClick={(e) => { if (e.target === ref.current) onCancelar(); }}
    >
      {children}
    </dialog>
  );
}

/** Hoja para formularios: barra con Cancelar · Título · acción, como en iOS. */
export function Hoja({
  titulo, accion, onAccion, onCerrar, ocupado, deshabilitado, children,
}: {
  titulo: string;
  accion: string;
  onAccion: () => void;
  onCerrar: () => void;
  ocupado?: boolean;
  deshabilitado?: boolean;
  children: ReactNode;
}) {
  return (
    <Dialogo className="ios-hoja" onCancelar={onCerrar} etiqueta={titulo}>
      <form method="dialog" onSubmit={(e) => { e.preventDefault(); if (!deshabilitado && !ocupado) onAccion(); }}>
        <header className="ios-hoja-barra">
          <button type="button" className="ios-enlace" onClick={onCerrar}>Cancelar</button>
          <h2>{titulo}</h2>
          <button type="submit" className="ios-enlace fuerte" disabled={deshabilitado || ocupado}>{ocupado ? 'Guardando…' : accion}</button>
        </header>
        <div className="ios-hoja-cuerpo">{children}</div>
      </form>
    </Dialogo>
  );
}
