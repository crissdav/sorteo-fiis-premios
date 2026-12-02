export class ErrorApp extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export const noEncontrado = (m: string) => new ErrorApp(404, m);
export const conflicto = (m: string) => new ErrorApp(409, m);
export const invalido = (m: string) => new ErrorApp(400, m);
