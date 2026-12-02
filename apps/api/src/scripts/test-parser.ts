import fs from 'node:fs';
import { parseAsistencia } from '../pdf/parseAsistencia.js';
for (const f of process.argv.slice(2)) {
  const r = await parseAsistencia(new Uint8Array(fs.readFileSync(f)));
  const pres = r.filas.filter((x) => x.estado === 'PRESENTE');
  console.log('\n==', f);
  console.log({ dia: r.dia, fecha: r.fecha, resumen: r.resumen, filas: r.filas.length, presentes: pres.length });
  console.log('primeras:', r.filas.slice(0, 2), 'ultima:', r.filas.at(-1));
  console.log('fila 10:', r.filas[9]);
  console.log('advertencias:', r.advertencias);
}
