import { descargarActa } from '../lib/api';
import { useAvisar } from '../ui/Modales';
import { plural, useSorteos } from './hooks';
import { ResultadoSorteo } from './Sorteo';

export function PaginaHistorial() {
  const { data: sorteos, isLoading } = useSorteos();
  const avisar = useAvisar();
  const lista = sorteos ?? [];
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
            <button className="btn secundario" onClick={() => descargarActa().catch((e) => avisar({ tipo: 'error', texto: e.message }))} disabled={!sorteos?.length}>
              Descargar acta (CSV)
            </button>
          </div>
        </div>
        {isLoading && <p className="tenue">Cargando…</p>}
        {sorteos && !lista.length && <p className="tenue">Aún no hay sorteos.</p>}
      </section>
      {lista.map((s) => (
        <section key={s.id} className="panel">
          <ResultadoSorteo sorteo={s} />
        </section>
      ))}
    </div>
  );
}
