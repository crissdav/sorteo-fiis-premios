import { useState } from 'react';
import { descargarActa } from '../lib/api';
import { useAvisar } from '../ui/Modales';
import { plural, useSorteos } from './hooks';
import { ResultadoSorteo } from './Sorteo';

export function PaginaHistorial() {
  const { data: sorteos, isLoading } = useSorteos();
  const avisar = useAvisar();
  const [filtro, setFiltro] = useState<number | 'todos'>('todos');
  const dias = [...new Set(sorteos?.map((s) => s.dia) ?? [])].sort();
  const lista = sorteos?.filter((s) => filtro === 'todos' || s.dia === filtro) ?? [];
  const entregados = lista.filter((s) => !s.anulado).reduce((a, s) => a + s.cantidad, 0);

  return (
    <div className="pila">
      <section className="panel">
        <div className="cab-seccion">
          <div>
            <h2>Historial</h2>
            {!!lista.length && <span className="tenue">{plural(entregados, 'premio entregado', 'premios entregados')}</span>}
          </div>
          <div className="filtros">
            {dias.length > 1 && (
              <select value={filtro} onChange={(e) => setFiltro(e.target.value === 'todos' ? 'todos' : Number(e.target.value))} aria-label="Filtrar por día">
                <option value="todos">Todos los días</option>
                {dias.map((d) => <option key={d} value={d}>Día {d}</option>)}
              </select>
            )}
            <button className="btn secundario" onClick={() => descargarActa().catch((e) => avisar({ tipo: 'error', texto: e.message }))} disabled={!sorteos?.length}>
              Descargar acta (CSV)
            </button>
          </div>
        </div>
        {isLoading && <p className="tenue">Cargando…</p>}
        {sorteos && !lista.length && <p className="tenue">Todavía no se ha realizado ningún sorteo.</p>}
      </section>
      {lista.map((s) => (
        <section key={s.id} className="panel">
          <ResultadoSorteo sorteo={s} />
        </section>
      ))}
    </div>
  );
}
