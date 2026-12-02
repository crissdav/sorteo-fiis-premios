import { useEffect, useState, type FormEvent } from 'react';
import { NavLink, Navigate, Route, Routes } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { api, token } from '../lib/api';
import { useConectado } from '../lib/socket';
import { DiaContext, useDias, useSincronizacion } from './hooks';
import { PaginaSorteo } from './Sorteo';
import { PaginaAsistencia } from './Asistencia';
import { PaginaPremios } from './Premios';
import { PaginaHistorial } from './Historial';

export function AdminLayout() {
  const [sesion, setSesion] = useState(() => !!token.get());
  useEffect(() => {
    const fuera = () => setSesion(false);
    window.addEventListener('sesion-expirada', fuera);
    return () => window.removeEventListener('sesion-expirada', fuera);
  }, []);
  if (!sesion) return <Login onEntrar={() => setSesion(true)} />;
  return <Panel onSalir={() => { token.borrar(); setSesion(false); }} />;
}

function Login({ onEntrar }: { onEntrar: () => void }) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(false);
  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setCargando(true);
    setError('');
    try {
      const r = await api<{ token: string }>('/api/auth/login', { body: { pin } });
      token.set(r.token);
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
        <Boleto />
        <h1>Sorteo del Ciclo de Conferencias FIIS</h1>
        <p className="tenue">Ingresa el PIN de administración para gestionar la asistencia, los premios y los sorteos.</p>
        <label className="campo">
          <span>PIN</span>
          <input type="password" autoFocus value={pin} onChange={(e) => setPin(e.target.value)} autoComplete="current-password" />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn primario grande" disabled={!pin || cargando}>{cargando ? 'Verificando…' : 'Entrar'}</button>
        <a className="enlace" href="/pantalla" target="_blank" rel="noreferrer">Abrir la pantalla del proyector</a>
      </form>
    </main>
  );
}

function Panel({ onSalir }: { onSalir: () => void }) {
  useSincronizacion();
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
            <Boleto pequeno />
            <div>
              <strong>Sorteo FIIS</strong>
              <span className="tenue">VIII Ciclo de Conferencias</span>
            </div>
          </div>
          <nav className="pestanas" aria-label="Secciones">
            <NavLink to="/admin/sorteo">Sortear</NavLink>
            <NavLink to="/admin/premios">Premios</NavLink>
            <NavLink to="/admin/asistencia">Asistencia</NavLink>
            <NavLink to="/admin/historial">Historial</NavLink>
          </nav>
          <div className="barra-der">
            <label className="selector-dia">
              <span>Día</span>
              <select value={dia ?? ''} onChange={(e) => setDia(Number(e.target.value))} disabled={!opcionesDia.length}>
                {!opcionesDia.length && <option value="">Sin asistencia</option>}
                {opcionesDia.map((d) => (
                  <option key={d.dia} value={d.dia}>Día {d.dia} · {d.presentes} presentes</option>
                ))}
              </select>
            </label>
            <span className={`punto ${conectado ? 'ok' : ''}`} title={conectado ? 'Conectado en tiempo real' : 'Sin conexión en tiempo real'} />
            <a className="btn secundario" href="/pantalla" target="_blank" rel="noreferrer">Abrir pantalla</a>
            <button className="btn texto" onClick={onSalir}>Salir</button>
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

export function Boleto({ pequeno }: { pequeno?: boolean }) {
  return (
    <svg className={`logo-boleto ${pequeno ? 'pequeno' : ''}`} viewBox="0 0 32 32" aria-hidden="true">
      <rect x="2" y="7" width="28" height="18" rx="3" fill="var(--boleto)" />
      <circle cx="2" cy="16" r="4" fill="var(--fondo-logo, var(--papel))" />
      <circle cx="30" cy="16" r="4" fill="var(--fondo-logo, var(--papel))" />
      <path d="M11 9v14" stroke="var(--selva)" strokeWidth="1.6" strokeDasharray="2 2" />
    </svg>
  );
}
