import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { NavLink, Navigate, Route, Routes } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { api, token } from '../lib/api';
import { useConectado } from '../lib/socket';
import { ModalesProvider } from '../ui/Modales';
import { DiaContext, useDias, useSincronizacion } from './hooks';
import { useInactividad } from './sesion';
import { PaginaSorteo } from './Sorteo';
import { PaginaAsistencia } from './Asistencia';
import { PaginaPremios } from './Premios';
import { PaginaHistorial } from './Historial';

export function AdminLayout() {
  const [sesion, setSesion] = useState(() => !!token.get());
  const [aviso, setAviso] = useState('');
  useEffect(() => {
    const fuera = () => { setAviso('Tu sesión expiró. Vuelve a ingresar la contraseña.'); setSesion(false); };
    window.addEventListener('sesion-expirada', fuera);
    return () => window.removeEventListener('sesion-expirada', fuera);
  }, []);
  const salir = useCallback((motivo: 'inactividad' | 'salir') => {
    token.borrar();
    setAviso(motivo === 'inactividad' ? 'Tu sesión se cerró por inactividad.' : '');
    setSesion(false);
  }, []);
  if (!sesion) return <Login aviso={aviso} onEntrar={() => { setAviso(''); setSesion(true); }} />;
  return (
    <ModalesProvider>
      <Panel onSalir={salir} />
    </ModalesProvider>
  );
}

function Login({ aviso, onEntrar }: { aviso: string; onEntrar: () => void }) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(false);
  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setCargando(true);
    setError('');
    try {
      const r = await api<{ token: string; minutos: number }>('/api/auth/login', { body: { pin } });
      token.set(r.token, r.minutos);
      onEntrar();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setCargando(false);
    }
  };
  return (
    <main className="login">
      <form className="login-caja" onSubmit={enviar}>
        <Logos />
        <h1>Sorteo de premios</h1>
        <p className="tenue">VIII Ciclo de Conferencias y Talleres FIIS 2026</p>
        <label className="campo">
          <span>Contraseña</span>
          <input type="password" autoFocus value={pin} onChange={(e) => setPin(e.target.value)} autoComplete="current-password" />
        </label>
        {aviso && !error && <p className="nota-sesion" role="status">{aviso}</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn primario grande" disabled={!pin || cargando}>{cargando ? 'Verificando…' : 'Entrar'}</button>
      </form>
    </main>
  );
}

function Panel({ onSalir }: { onSalir: (motivo: 'inactividad' | 'salir') => void }) {
  useSincronizacion();
  useInactividad(onSalir);
  const qc = useQueryClient();
  const conectado = useConectado();
  const { data: dias } = useDias();
  const [dia, setDiaState] = useState<number | null>(() => Number(localStorage.getItem('sorteo-fiis-dia')) || null);
  const setDia = (d: number) => {
    localStorage.setItem('sorteo-fiis-dia', String(d));
    setDiaState(d);
    qc.invalidateQueries({ queryKey: ['participantes'] });
  };
  // Si no hay día elegido, usar el último día cargado.
  useEffect(() => {
    if (dias?.length && (dia === null || !dias.some((d) => d.dia === dia))) setDia(dias[dias.length - 1].dia);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dias]);

  const opcionesDia = dias?.length ? dias : [];
  return (
    <DiaContext.Provider value={{ dia, setDia }}>
      <div className="admin">
        <header className="barra">
          <div className="marca">
            <img className="marca-logo" src="/logos/ciclo-viii.webp" alt="VIII Ciclo de Conferencias FIIS" />
            <strong>Sorteo FIIS</strong>
          </div>
          {/* En el celular es la barra de pestañas inferior; en escritorio, el menú superior */}
          <nav className="pestanas" aria-label="Secciones">
            <NavLink to="/admin/sorteo"><Icono d={ICONOS.sortear} />Sortear</NavLink>
            <NavLink to="/admin/premios"><Icono d={ICONOS.premios} />Premios</NavLink>
            <NavLink to="/admin/asistencia"><Icono d={ICONOS.asistencia} />Asistencia</NavLink>
            <NavLink to="/admin/historial"><Icono d={ICONOS.historial} />Historial</NavLink>
          </nav>
          <label className="selector-dia">
            <span>Día</span>
            <select value={dia ?? ''} onChange={(e) => setDia(Number(e.target.value))} disabled={!opcionesDia.length}>
              {!opcionesDia.length && <option value="">Sin asistencia cargada</option>}
              {opcionesDia.map((d) => (
                <option key={d.dia} value={d.dia}>Día {d.dia} · {d.presentes} presentes</option>
              ))}
            </select>
          </label>
          <div className="barra-der">
            <span className={`punto ${conectado ? 'ok' : ''}`} title={conectado ? 'Conectado en tiempo real' : 'Sin conexión en tiempo real'} />
            <button className="btn texto boton-icono" onClick={() => onSalir('salir')} aria-label="Salir">
              <Icono d={ICONOS.salir} /><span className="solo-ancho">Salir</span>
            </button>
          </div>
        </header>
        <main className="contenido">
          <Routes>
            <Route path="sorteo" element={<PaginaSorteo />} />
            <Route path="premios" element={<PaginaPremios />} />
            <Route path="asistencia" element={<PaginaAsistencia />} />
            <Route path="historial" element={<PaginaHistorial />} />
            <Route path="*" element={<Navigate to={dias && !dias.length ? 'asistencia' : 'sorteo'} replace />} />
          </Routes>
        </main>
      </div>
    </DiaContext.Provider>
  );
}

const ICONOS = {
  sortear: 'M3 8a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2v-2a2 2 0 0 0 0-4zM9 6v12',
  premios: 'M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7c-1.5-3-5-3-5-1s3 1 5 1c2 0 5 1 5-1s-3.5-2-5 1',
  asistencia: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M15.5 12l2 2 4-4',
  historial: 'M12 7v5l3 2M3.5 12a8.5 8.5 0 1 0 2.5-6M3 4v4h4',
  salir: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10',
};

function Icono({ d }: { d: string }) {
  return (
    <svg className="icono" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

/** Logos institucionales: UNAS, FIIS y VIII Ciclo de Conferencias. */
export function Logos({ className = '' }: { className?: string }) {
  return (
    <div className={`logos ${className}`}>
      <img src="/logos/unas.webp" alt="Universidad Nacional Agraria de la Selva" />
      <img src="/logos/fiis.webp" alt="Facultad de Ingeniería en Informática y Sistemas" />
      <img src="/logos/ciclo-viii.webp" alt="VIII Ciclo de Conferencias FIIS" />
    </div>
  );
}
