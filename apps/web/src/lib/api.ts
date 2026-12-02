export interface Premio {
  id: number;
  nombre: string;
  descripcion: string | null;
  stockTotal: number;
  stockDisponible: number;
  entregados: number;
  tieneSorteos: boolean;
}

export interface Ganador {
  id: number;
  documento: string;
  nombre: string;
  orden: number;
  reemplazado: boolean;
}

export interface Sorteo {
  id: number;
  dia: number;
  cantidad: number;
  pool: number; // participantes: presentes que aún no habían ganado ningún premio
  presentes: number; // asistentes del día
  anulado: boolean;
  creadoEn: string;
  anuladoEn: string | null;
  premio: { id: number; nombre: string; descripcion: string | null };
  ganadores: Ganador[];
}

export interface Dia {
  dia: number;
  total: number;
  presentes: number;
  archivo: string;
  fecha: string | null;
  confirmadaEn: string;
}

export interface FilaAsistencia {
  numero: number;
  nombre: string;
  tipoDocumento: string;
  documento: string;
  estadoTexto: string;
  estado: 'PRESENTE' | 'AUSENTE' | 'OTRO';
  pagina: number;
}

export interface VistaPrevia {
  id: number;
  archivo: string;
  dia: number | null;
  fecha: string | null;
  resumen: { total: number | null; presentes: number | null; ausentes: number | null };
  totalFilas: number;
  presentes: number;
  ausentes: number;
  advertencias: string[];
  filas: FilaAsistencia[];
}

export interface Participante {
  documento: string;
  tipoDocumento: string;
  nombre: string;
  estado: string;
  premiosGanados: number;
}

// La sesión vive en sessionStorage: se cierra al cerrar el navegador o la pestaña.
const CLAVE_TOKEN = 'sorteo-fiis-token';
const CLAVE_SESION = 'sorteo-fiis-sesion';
localStorage.removeItem(CLAVE_TOKEN); // versiones anteriores lo guardaban en localStorage

export const token = {
  get: () => sessionStorage.getItem(CLAVE_TOKEN),
  /** Guarda el token, cuántos minutos dura y cuándo se emitió (para renovarlo a tiempo). */
  set: (t: string, minutos: number) => {
    sessionStorage.setItem(CLAVE_TOKEN, t);
    sessionStorage.setItem(CLAVE_SESION, JSON.stringify({ minutos, emitido: Date.now() }));
  },
  info: (): { minutos: number; emitido: number } => {
    try {
      return JSON.parse(sessionStorage.getItem(CLAVE_SESION) ?? '');
    } catch {
      return { minutos: 30, emitido: Date.now() };
    }
  },
  borrar: () => {
    sessionStorage.removeItem(CLAVE_TOKEN);
    sessionStorage.removeItem(CLAVE_SESION);
  },
};

export class ErrorApi extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T = unknown>(ruta: string, opts: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  const t = token.get();
  if (t) headers.authorization = `Bearer ${t}`;
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  let res: Response;
  try {
    res = await fetch(ruta, { method: opts.method ?? (body ? 'POST' : 'GET'), headers, body });
  } catch {
    throw new ErrorApi(0, 'Sin conexión con el servidor. Revisa la red e intenta de nuevo.');
  }
  if (res.status === 401 && ruta !== '/api/auth/login') {
    token.borrar();
    window.dispatchEvent(new Event('sesion-expirada'));
  }
  const tipo = res.headers.get('content-type') ?? '';
  const data = tipo.includes('application/json') ? await res.json() : await res.text();
  if (!res.ok) throw new ErrorApi(res.status, (data as any)?.error ?? `Error ${res.status}`);
  return data as T;
}

export async function descargarActa() {
  const res = await fetch('/api/sorteos/export.csv', { headers: { authorization: `Bearer ${token.get()}` } });
  if (!res.ok) throw new ErrorApi(res.status, 'No se pudo descargar el acta.');
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = `acta-sorteo-fiis-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
