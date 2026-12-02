import { useEffect, useRef, useState, type DragEvent } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Participante, type VistaPrevia } from '../lib/api';
import { hora, plural, useDia, useDias } from './hooks';

export function PaginaAsistencia() {
  const [previa, setPrevia] = useState<VistaPrevia | null>(null);
  return (
    <div className="pila">
      {previa ? <Revision previa={previa} onCerrar={() => setPrevia(null)} /> : <Subida onLeido={setPrevia} />}
      <DiasCargados />
      <ListaParticipantes />
    </div>
  );
}

function Subida({ onLeido }: { onLeido: (p: VistaPrevia) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [encima, setEncima] = useState(false);
  const [error, setError] = useState('');
  const subir = useMutation({
    mutationFn: (f: File) => {
      const form = new FormData();
      form.append('file', f);
      return api<VistaPrevia>('/api/importaciones', { form });
    },
    onSuccess: onLeido,
    onError: (e: Error) => setError(e.message),
  });
  const elegir = (f?: File) => {
    if (!f) return;
    setError('');
    if (!f.name.toLowerCase().endsWith('.pdf')) return setError('El archivo debe ser un PDF.');
    subir.mutate(f);
  };
  const soltar = (e: DragEvent) => {
    e.preventDefault();
    setEncima(false);
    elegir(e.dataTransfer.files[0]);
  };
  return (
    <section className="panel">
      <h2>Cargar asistencia</h2>
      <div
        className={`zona-pdf ${encima ? 'encima' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setEncima(true); }}
        onDragLeave={() => setEncima(false)}
        onDrop={soltar}
      >
        <p><strong>Sube el reporte de asistencia en PDF</strong></p>
        <p className="tenue">Expórtalo desde la plataforma del Ciclo. Solo participan quienes figuran como “Presente”. También puedes arrastrarlo aquí.</p>
        <button className="btn primario" onClick={() => input.current?.click()} disabled={subir.isPending}>
          {subir.isPending ? 'Leyendo el PDF…' : 'Elegir PDF'}
        </button>
        <input ref={input} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => { elegir(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

function Revision({ previa, onCerrar }: { previa: VistaPrevia; onCerrar: () => void }) {
  const qc = useQueryClient();
  const { data: dias } = useDias();
  const { setDia } = useDia();
  const [dia, setDiaLocal] = useState<number>(previa.dia ?? 1);
  const [soloPresentes, setSoloPresentes] = useState(true);
  const [error, setError] = useState('');
  const existente = dias?.find((d) => d.dia === dia);

  const confirmar = useMutation({
    mutationFn: () => api<{ dia: number; presentes: number }>(`/api/importaciones/${previa.id}/confirmar`, { body: { dia } }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['dias'] });
      qc.invalidateQueries({ queryKey: ['participantes'] });
      setDia(r.dia);
      onCerrar();
    },
    onError: (e: Error) => setError(e.message),
  });
  const descartar = useMutation({
    mutationFn: () => api(`/api/importaciones/${previa.id}/descartar`, { method: 'POST' }),
    onSettled: onCerrar,
  });

  const cuadra = previa.resumen.presentes === null || previa.resumen.presentes === previa.presentes;
  const filas = soloPresentes ? previa.filas.filter((f) => f.estado === 'PRESENTE') : previa.filas;

  return (
    <section className="panel revision" aria-labelledby="t-revision">
      <div className="cab-seccion">
        <h2 id="t-revision">Revisa antes de confirmar</h2>
        <span className="tenue">{previa.archivo}</span>
      </div>

      <dl className="cifras">
        <div className="cifra-destacada">
          <dt>Presentes</dt>
          <dd>{previa.presentes}</dd>
        </div>
        <div>
          <dt>Ausentes</dt>
          <dd>{previa.ausentes}</dd>
        </div>
        <div>
          <dt>Total en el PDF</dt>
          <dd>{previa.totalFilas}</dd>
        </div>
        <div>
          <dt>Fecha</dt>
          <dd className="texto-dd">{previa.fecha ?? 'No indicada'}</dd>
        </div>
      </dl>

      {previa.resumen.presentes !== null && (
        <p className={cuadra ? 'aviso' : 'error'}>
          {cuadra
            ? `Coincide con el resumen del PDF: ${previa.resumen.presentes} presentes de ${previa.resumen.total}.`
            : `El resumen del PDF indica ${previa.resumen.presentes} presentes, pero se leyeron ${previa.presentes}. Revisa la lista antes de confirmar.`}
        </p>
      )}
      {previa.presentes === 0 && (
        <p className="error">Nadie figura como “Presente” en este PDF. Si se exportó antes de tomar asistencia, vuelve a exportarlo.</p>
      )}
      {previa.advertencias.length > 0 && (
        <details className="advertencias">
          <summary>{plural(previa.advertencias.length, 'advertencia', 'advertencias')} al leer el PDF</summary>
          <ul>{previa.advertencias.map((a, i) => <li key={i}>{a}</li>)}</ul>
        </details>
      )}

      <div className="fila-confirmar">
        <label className="campo corto">
          <span>Día del evento</span>
          <select value={dia} onChange={(e) => setDiaLocal(Number(e.target.value))}>
            {[1, 2, 3, 4, 5].map((d) => <option key={d} value={d}>Día {d}</option>)}
          </select>
        </label>
        <p className="tenue crece">
          {previa.dia === null ? 'El PDF no indica el día; elígelo. ' : ''}
          {existente
            ? `Reemplazará la asistencia del día ${dia} (${existente.presentes} presentes, ${existente.archivo}). Los sorteos ya hechos se conservan.`
            : `Se usará como asistencia del día ${dia}.`}
        </p>
        <button className="btn texto" onClick={() => descartar.mutate()} disabled={descartar.isPending || confirmar.isPending}>Descartar</button>
        <button className="btn primario grande" onClick={() => confirmar.mutate()} disabled={confirmar.isPending}>
          {confirmar.isPending ? 'Guardando…' : `Usar para el día ${dia}`}
        </button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}

      <div className="cab-seccion">
        <h3 className="subtitulo">Personas en el PDF</h3>
        <label className="interruptor">
          <input type="checkbox" checked={soloPresentes} onChange={(e) => setSoloPresentes(e.target.checked)} />
          Solo presentes
        </label>
      </div>
      <div className="tabla-scroll">
        <table className="tabla compacta responsiva">
          <thead>
            <tr><th className="num">N°</th><th>Participante</th><th>Documento</th><th>Asistencia</th></tr>
          </thead>
          <tbody>
            {filas.map((f) => (
              <tr key={`${f.numero}-${f.documento}`}>
                <td className="num celda-num">{f.numero}</td>
                <td className="celda-titulo">{f.nombre}</td>
                <td className="celda-sub">{f.tipoDocumento} {f.documento.startsWith('NOM:') ? '—' : f.documento}</td>
                <td className="celda-etiqueta"><span className={`etiqueta ${f.estado === 'PRESENTE' ? 'presente' : f.estado === 'OTRO' ? 'alerta' : ''}`}>{f.estadoTexto || 'Sin estado'}</span></td>
              </tr>
            ))}
            {!filas.length && <tr><td colSpan={4} className="tenue">No hay personas para mostrar.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function DiasCargados() {
  const { data: dias } = useDias();
  const { dia, setDia } = useDia();
  if (!dias?.length) return null;
  return (
    <section className="dias">
      {dias.map((d) => (
        <button key={d.dia} className={`dia-tarjeta ${d.dia === dia ? 'activo' : ''}`} onClick={() => setDia(d.dia)} aria-pressed={d.dia === dia}>
          <span className="dia-num">Día {d.dia}</span>
          <span className="dia-presentes">{d.presentes}</span>
          <span className="tenue">presentes de {d.total} · {d.fecha ?? ''}</span>
          <span className="tenue pequeno">{d.archivo} · cargado {hora(d.confirmadaEn)}</span>
        </button>
      ))}
    </section>
  );
}

function ListaParticipantes() {
  const { dia } = useDia();
  const [buscar, setBuscar] = useState('');
  const [termino, setTermino] = useState(''); // lo que se envía al servidor, 250 ms después de dejar de escribir
  const [estado, setEstado] = useState('PRESENTE');
  useEffect(() => {
    const t = window.setTimeout(() => setTermino(buscar.trim()), 250);
    return () => clearTimeout(t);
  }, [buscar]);
  const { data, isLoading } = useQuery({
    queryKey: ['participantes', dia, estado, termino],
    queryFn: () => api<Participante[]>(`/api/participantes?dia=${dia}&estado=${estado}&buscar=${encodeURIComponent(termino)}`),
    enabled: !!dia,
    // Mientras llega la nueva búsqueda se siguen mostrando los resultados anteriores (sin parpadeo ni saltos)
    placeholderData: keepPreviousData,
  });
  if (!dia) return null;
  return (
    <section className="panel">
      <div className="cab-seccion">
        <h2>Participantes del día {dia}</h2>
        <div className="filtros">
          <input type="search" placeholder="Buscar por nombre o DNI" value={buscar} onChange={(e) => setBuscar(e.target.value)} aria-label="Buscar participante" />
          <select value={estado} onChange={(e) => setEstado(e.target.value)} aria-label="Filtrar por asistencia">
            <option value="PRESENTE">Presentes</option>
            <option value="AUSENTE">Ausentes</option>
            <option value="TODOS">Todos</option>
          </select>
        </div>
      </div>
      {isLoading ? <p className="tenue">Cargando…</p> : (
        <div className="tabla-scroll alto-fijo">
          <table className="tabla compacta responsiva">
            <thead><tr><th>Participante</th><th>Documento</th><th>Asistencia</th><th className="num">Premios ganados</th></tr></thead>
            <tbody>
              {data?.map((p) => (
                <tr key={p.documento}>
                  <td className="celda-titulo">{p.nombre}</td>
                  <td className="celda-sub">{p.tipoDocumento} {p.documento.startsWith('NOM:') ? '—' : p.documento}</td>
                  <td className="celda-etiqueta"><span className={`etiqueta ${p.estado === 'PRESENTE' ? 'presente' : ''}`}>{p.estado === 'PRESENTE' ? 'Presente' : p.estado === 'AUSENTE' ? 'Ausente' : 'Otro'}</span></td>
                  <td className="num celda-premios" data-label="Premios">{p.premiosGanados || ''}</td>
                </tr>
              ))}
              {!data?.length && <tr><td colSpan={4} className="tenue">{termino ? 'Nadie coincide con la búsqueda.' : 'No hay personas en esta lista.'}</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
