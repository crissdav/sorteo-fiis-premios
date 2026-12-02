/*
 * Textos de conteo del sorteo, iguales en el panel, el modal y el proyector.
 *   participantes = presentes que aún no ganaron ese premio (los únicos que pueden salir sorteados)
 *   presentes     = total de asistentes del día
 */

const n = (cantidad: number, uno: string, varios: string) => `${cantidad} ${cantidad === 1 ? uno : varios}`;

/** "2 ganadores entre 43 participantes (50 presentes)" */
export const ganadoresEntre = (ganadores: number, participantes: number, presentes: number) =>
  `${n(ganadores, 'ganador', 'ganadores')} entre ${n(participantes, 'participante', 'participantes')} (${n(presentes, 'presente', 'presentes')})`;

/** "Hay 50 presentes; 9 ya ganaron este premio y no participan." o "Participan los 50 presentes." */
export const detallePresentes = (participantes: number, presentes: number) => {
  const fuera = presentes - participantes;
  if (fuera <= 0) return presentes === 1 ? 'Participa 1 presente.' : `Participan los ${presentes} presentes.`;
  return `Hay ${n(presentes, 'presente', 'presentes')}; ${fuera === 1 ? '1 ya ganó este premio y no participa' : `${fuera} ya ganaron este premio y no participan`}.`;
};
