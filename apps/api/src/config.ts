function requerida(nombre: string, porDefecto?: string) {
  const v = process.env[nombre] ?? porDefecto;
  if (v === undefined || v === '') throw new Error(`Falta la variable de entorno ${nombre}`);
  return v;
}

export const config = {
  port: Number(process.env.PORT ?? 3000),
  host: process.env.HOST ?? '0.0.0.0',
  databaseUrl: requerida('DATABASE_URL'),
  adminPin: requerida('ADMIN_PIN'),
  jwtSecret: requerida('JWT_SECRET'),
  // Minutos sin actividad tras los que la sesión del panel caduca (se renueva sola mientras se usa)
  sesionMinutos: Math.max(1, Number(process.env.SESION_MINUTOS ?? 30) || 30),
  eventoTitulo: process.env.EVENTO_TITULO ?? 'VIII Ciclo de Conferencias y Talleres FIIS 2026',
  // Carpeta con el build del frontend (en producción la sirve el mismo servidor)
  webDist: process.env.WEB_DIST ?? '',
  corsOrigin: process.env.CORS_ORIGIN ?? '',
};
