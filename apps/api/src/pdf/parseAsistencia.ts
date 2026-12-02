import { createRequire } from 'node:module';
import path from 'node:path';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const require = createRequire(import.meta.url);
const pdfjsRoot = path.dirname(require.resolve('pdfjs-dist/package.json'));
const standardFontDataUrl = path.join(pdfjsRoot, 'standard_fonts') + path.sep;

export type EstadoAsistencia = 'PRESENTE' | 'AUSENTE' | 'OTRO';

export interface FilaAsistencia {
  numero: number;
  nombre: string;
  tipoDocumento: string;
  documento: string; // número de documento normalizado, o clave derivada del nombre si no hay
  estadoTexto: string;
  estado: EstadoAsistencia;
  pagina: number;
}

export interface ResultadoParseo {
  dia: number | null;
  fecha: string | null; // dd/mm/yyyy tal como aparece en el PDF
  resumen: { total: number | null; presentes: number | null; ausentes: number | null };
  filas: FilaAsistencia[];
  advertencias: string[];
}

interface Item {
  str: string;
  x: number;
  y: number;
}

export function normalizar(s: string) {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

function estadoDesdeTexto(t: string): EstadoAsistencia {
  const n = normalizar(t);
  if (/\bAUSENTE\b/.test(n) || /\bFALTO\b/.test(n) || /\bNO ASISTIO\b/.test(n)) return 'AUSENTE';
  if (/\bPRESENTE\b/.test(n) || /\bASISTIO\b/.test(n)) return 'PRESENTE';
  return 'OTRO';
}

/** Agrupa items de una página en líneas por coordenada Y (tolerancia en puntos). */
function lineas(items: Item[], tol = 3) {
  const ordenados = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const out: { y: number; items: Item[] }[] = [];
  for (const it of ordenados) {
    const l = out.find((l) => Math.abs(l.y - it.y) <= tol);
    if (l) l.items.push(it);
    else out.push({ y: it.y, items: [it] });
  }
  for (const l of out) l.items.sort((a, b) => a.x - b.x);
  return out;
}

const textoLinea = (l: { items: Item[] }) => l.items.map((i) => i.str).join(' ').replace(/\s+/g, ' ').trim();

export async function parseAsistencia(buffer: Uint8Array): Promise<ResultadoParseo> {
  const doc = await getDocument({
    data: buffer,
    standardFontDataUrl,
    useSystemFonts: false,
    isEvalSupported: false,
    verbosity: 0,
  }).promise;

  const res: ResultadoParseo = {
    dia: null,
    fecha: null,
    resumen: { total: null, presentes: null, ausentes: null },
    filas: [],
    advertencias: [],
  };

  // Columnas detectadas en la última cabecera vista (se repite en cada página).
  let cols: { num: number; part: number; doc: number; asis: number } | null = null;
  let tablaTerminada = false;

  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    const items: Item[] = (tc.items as any[])
      .filter((i) => typeof i.str === 'string' && i.str.trim() !== '')
      .map((i) => ({ str: i.str, x: i.transform[4], y: i.transform[5] }));

    const ls = lineas(items);

    // Metadatos (día, fecha, resumen) — normalmente en la página 1.
    for (const l of ls) {
      const t = normalizar(textoLinea(l));
      let m;
      if (res.dia === null && (m = t.match(/REPORTE DE ASISTENCIA\s*·?\s*DIA\s*(\d+)/))) res.dia = Number(m[1]);
      if (res.fecha === null && (m = t.match(/ASISTENCIA DEL DIA\s*\d+\s*·?\s*(\d{2}\/\d{2}\/\d{4})/))) res.fecha = m[1];
      if (res.resumen.total === null && (m = t.match(/^PARTICIPANTES CON PAGO VALIDADO\s+(\d+)$/))) res.resumen.total = Number(m[1]);
      if (res.resumen.presentes === null && (m = t.match(/^PRESENTES\s+(\d+)$/))) res.resumen.presentes = Number(m[1]);
      if (res.resumen.ausentes === null && (m = t.match(/^AUSENTES\s+(\d+)$/))) res.resumen.ausentes = Number(m[1]);
    }

    if (tablaTerminada) continue;

    // Límite inferior: la sección "Talleres del día" no es parte de la tabla.
    const finLinea = ls.find((l) => /^TALLERES DEL DIA/.test(normalizar(textoLinea(l))));
    const yMin = finLinea ? finLinea.y + 2 : -Infinity;

    // Cabecera de la tabla en esta página.
    const cab = ls.find((l) => {
      const t = normalizar(textoLinea(l));
      return t.includes('PARTICIPANTE') && t.includes('DOCUMENTO') && t.includes('ASISTENCIA');
    });
    if (cab) {
      const find = (re: RegExp) => cab.items.find((i) => re.test(normalizar(i.str)))?.x;
      const num = find(/^N/) ?? cab.items[0].x;
      const part = find(/PARTICIPANTE/);
      const docX = find(/DOCUMENTO/);
      const asis = find(/ASISTENCIA/);
      if (part !== undefined && docX !== undefined && asis !== undefined) cols = { num, part, doc: docX, asis };
    }
    if (!cols) {
      if (finLinea) tablaTerminada = true;
      continue;
    }
    const yMax = cab ? cab.y - 2 : Infinity;

    const enTabla = items.filter((i) => i.y < yMax && i.y > yMin);
    const lim = { part: cols.part - 6, doc: cols.doc - 12, asis: cols.asis - 12 };

    // Anclas de fila: número entero en la columna N°.
    const anclas = enTabla
      .filter((i) => i.x < lim.part && /^\d{1,5}$/.test(i.str.trim()))
      .sort((a, b) => b.y - a.y);

    const filasPag = anclas.map((a) => ({ ancla: a, nombre: [] as Item[], doc: [] as Item[], estado: [] as Item[] }));
    if (filasPag.length) {
      for (const it of enTabla) {
        if (anclas.includes(it)) continue;
        // Fila más cercana en Y (absorbe nombres en dos líneas y el ícono desalineado).
        let mejor = filasPag[0];
        for (const f of filasPag) if (Math.abs(f.ancla.y - it.y) < Math.abs(mejor.ancla.y - it.y)) mejor = f;
        if (Math.abs(mejor.ancla.y - it.y) > 14) continue;
        if (it.x >= lim.asis) mejor.estado.push(it);
        else if (it.x >= lim.doc) mejor.doc.push(it);
        else if (it.x >= lim.part) mejor.nombre.push(it);
      }
    }

    for (const f of filasPag) {
      const ordenar = (arr: Item[]) => arr.sort((a, b) => b.y - a.y || a.x - b.x).map((i) => i.str).join(' ').replace(/\s+/g, ' ').trim();
      const nombre = ordenar(f.nombre);
      const docTxt = ordenar(f.doc);
      // Quita glifos de íconos (ZapfDingbats llega como "8"/"4" sueltos)
      const estadoTxt = ordenar(f.estado.filter((i) => /[A-Za-zÁÉÍÓÚáéíóú]{3,}/.test(i.str)));
      if (!nombre) {
        res.advertencias.push(`Página ${p}: fila N° ${f.ancla.str} sin nombre, se omitió.`);
        continue;
      }
      const dm = normalizar(docTxt).match(/^([A-Z.\s]*?)\s*[:\-]?\s*([A-Z0-9-]{5,})$/);
      const tipoDocumento = dm?.[1]?.replace(/\s|\./g, '') || (docTxt ? 'DOC' : 'SIN_DOC');
      const documento = dm?.[2] ?? `NOM:${normalizar(nombre)}`;
      if (!dm) res.advertencias.push(`Página ${p}: fila N° ${f.ancla.str} (${nombre}) sin documento legible; se usará el nombre como identificador.`);
      res.filas.push({
        numero: Number(f.ancla.str),
        nombre: normalizar(nombre),
        tipoDocumento,
        documento,
        estadoTexto: estadoTxt,
        estado: estadoDesdeTexto(estadoTxt),
        pagina: p,
      });
    }
    if (finLinea) tablaTerminada = true;
  }

  // Validaciones
  if (!res.filas.length) res.advertencias.push('No se encontró ninguna fila en la tabla de asistencia.');
  const presentes = res.filas.filter((f) => f.estado === 'PRESENTE').length;
  if (res.resumen.presentes !== null && res.resumen.presentes !== presentes)
    res.advertencias.push(`El resumen del PDF indica ${res.resumen.presentes} presentes, pero se leyeron ${presentes}.`);
  if (res.resumen.total !== null && res.resumen.total !== res.filas.length)
    res.advertencias.push(`El resumen del PDF indica ${res.resumen.total} participantes, pero se leyeron ${res.filas.length} filas.`);
  const otros = res.filas.filter((f) => f.estado === 'OTRO');
  if (otros.length) res.advertencias.push(`${otros.length} fila(s) con estado no reconocido (no participan): ${otros.slice(0, 3).map((o) => `N° ${o.numero} "${o.estadoTexto}"`).join(', ')}${otros.length > 3 ? '…' : ''}`);
  const vistos = new Map<string, number>();
  for (const f of res.filas) {
    if (vistos.has(f.documento)) res.advertencias.push(`Documento repetido ${f.documento} (N° ${vistos.get(f.documento)} y N° ${f.numero}).`);
    else vistos.set(f.documento, f.numero);
  }
  const numeros = res.filas.map((f) => f.numero);
  for (let i = 1; i < numeros.length; i++)
    if (numeros[i] !== numeros[i - 1] + 1) res.advertencias.push(`Salto en la numeración: después del N° ${numeros[i - 1]} viene el N° ${numeros[i]}.`);

  await doc.destroy();
  return res;
}
