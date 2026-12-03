# Sorteo FIIS

Plataforma web para sortear premios entre los asistentes del **VIII Ciclo de Conferencias y Talleres FIIS 2026**, organizado por la Facultad de Ingeniería en Informática y Sistemas de la Universidad Nacional Agraria de la Selva (UNAS), Tingo María.

Solo participan quienes estuvieron **presentes**. La lista no se escribe a mano: se obtiene del PDF de asistencia que exporta la plataforma del Ciclo.

![Pantalla del proyector con los ganadores](docs/mockup/5-pantalla-ganadores.png)

## ¿Qué problema resuelve?

En un evento con más de un centenar de participantes y varios premios, sortear a mano trae problemas:

- copiar la lista de asistentes y filtrar a los presentes toma tiempo y provoca errores,
- es fácil perder la cuenta de cuántas unidades quedan de cada premio,
- si un ganador ya se fue, no hay una forma ordenada de elegir a otra persona,
- al final no queda constancia de quién ganó qué.

Sorteo FIIS automatiza todo el proceso. Lee el PDF, mantiene el stock de cada premio, elige a los ganadores con aleatoriedad criptográfica, los muestra en el proyector y registra cada sorteo en un acta.

## ¿Cómo funciona?

```mermaid
flowchart LR
    A[PDF de asistencia<br/>del día] -->|se sube en /admin| B[Lectura y revisión<br/>solo “Presente”]
    B --> C[Presentes del día]
    D[Premios y stock] --> E{Sortear<br/>premio + cantidad}
    C --> E
    E -->|descuenta stock| D
    E -->|tiempo real| F[/pantalla<br/>proyector/]
    E --> G[Historial y<br/>acta CSV]
```

1. **Cargar asistencia.** El organizador sube el PDF del día. El sistema lee la tabla, se queda con las personas en estado *Presente* y compara su conteo con el resumen del propio PDF antes de confirmar.
2. **Registrar premios.** Cada premio se registra con su nombre y la cantidad disponible (por ejemplo, *Polo del Ciclo FIIS × 10*).
3. **Sortear.** Se elige el premio en un desplegable y cuántas unidades se sortean. Nunca se puede pedir más de lo que queda en stock.
4. **Mostrar en el proyector.** La pantalla anuncia el premio, hace girar los nombres y revela a los ganadores uno por uno.
5. **Registrar.** Cada sorteo queda en el historial. Al final se descarga el acta en CSV.

| Lectura del PDF | Premios |
|---|---|
| ![Revisión de la lectura del PDF](docs/mockup/1-lectura-pdf.png) | ![Gestión de premios](docs/mockup/2-premios.png) |

| Panel de sorteo | Anuncio en el proyector |
|---|---|
| ![Panel para sortear](docs/mockup/3-sortear.png) | ![Anuncio del premio en la pantalla](docs/mockup/4-pantalla-anuncio.png) |

> Los mockups usan nombres y documentos ficticios.

## Características

- **Lectura automática del PDF** de asistencia de la plataforma del Ciclo, sin OCR ni copiar a mano. Usa el DNI como identificador único y avisa si algo no cuadra (filas faltantes, documentos repetidos, diferencias con el resumen).
- **Una sola lista vigente.** Subir un PDF nuevo reemplaza la lista de presentes; los sorteos y ganadores anteriores se conservan.
- **Stock general por premio.** Se descuenta en cada sorteo dentro de una transacción, así ni dos clics simultáneos pueden sobrepasarlo.
- **Un premio por persona.** Cada persona gana como máximo un premio en todo el evento; quien ya ganó no vuelve a participar.
- **Reemplazar a un ganador ausente** con el botón *“No está, volver a sortear”*, sin alterar el stock.
- **Anular un sorteo** devuelve sus unidades al stock.
- **Pantalla para el proyector** sincronizada en tiempo real, en pantalla completa y con el documento parcialmente oculto (`Doc. ••••5610`).
- **Acta del sorteo** en CSV, lista para abrir en Excel.
- **Acceso protegido** al panel de administración con PIN. La pantalla del proyector es pública y solo de lectura.

## Reglas del sorteo

| Regla | Comportamiento |
|---|---|
| Quién participa | Las personas en estado *Presente* en el PDF del día elegido |
| Ganadores en un mismo sorteo | Siempre personas distintas |
| Un premio por persona | Quien ya ganó un premio (cualquier premio, cualquier día) no participa en los siguientes sorteos |
| Stock | Cada sorteo descuenta la cantidad sorteada; no se puede pedir más de lo disponible |
| Anular sorteo | Devuelve la cantidad al stock y sus ganadores vuelven a participar |
| Ganador ausente | Se sortea a otra persona presente que aún no ganó ningún premio; quien no estaba puede volver a participar |
| Subir un PDF nuevo | Reemplaza la lista vigente; los sorteos hechos se conservan y quienes ya ganaron siguen sin participar |
| Aleatoriedad | `crypto.randomInt` + Fisher-Yates en el servidor; el navegador no decide quién gana |

## Arquitectura

```mermaid
flowchart LR
    subgraph Navegador
      ADM["/admin<br/>React"]
      PAN["/pantalla<br/>React"]
    end
    subgraph Servidor
      CAD[Caddy<br/>HTTPS] --> API[Fastify + Socket.IO<br/>Node.js 22]
      API --> PDF[pdfjs-dist<br/>lector del PDF]
      API --> DB[(PostgreSQL 16)]
    end
    ADM -- REST + JWT --> CAD
    PAN -- WebSocket --> CAD
```

| Capa | Tecnología |
|---|---|
| Frontend | React 19, Vite, TypeScript, TanStack Query, Socket.IO client |
| Backend | Node.js 22, Fastify 5, TypeScript, Zod |
| Lectura del PDF | `pdfjs-dist`: reconstruye la tabla por coordenadas y valida contra el “Resumen” |
| Tiempo real | Socket.IO (panel de administración → pantalla del proyector) |
| Base de datos | PostgreSQL 16 con `pg` y migraciones versionadas (se aplican al iniciar) |
| Seguridad | PIN de administrador + JWT; límite de intentos de acceso |
| Despliegue | Docker Compose: app + PostgreSQL + Caddy (HTTPS automático con Let's Encrypt) en AWS EC2 |

### Estructura del repositorio

```
sorteo-fiis-premios/
├─ apps/
│  ├─ api/src/
│  │  ├─ pdf/parseAsistencia.ts   lector del PDF de asistencia
│  │  ├─ routes/asistencia.ts     importaciones, días y participantes
│  │  ├─ routes/premios.ts        premios y stock
│  │  ├─ routes/sorteos.ts        sortear, anular, reemplazar, acta CSV, pantalla
│  │  ├─ db.ts                    conexión, transacciones y migraciones
│  │  └─ server.ts
│  └─ web/src/
│     ├─ admin/                   Sortear · Premios · Asistencia · Historial
│     └─ pantalla/                vista del proyector
├─ docs/mockup/                  mockups de las pantallas
├─ Dockerfile
├─ docker-compose.yml             producción (app + db + caddy)
├─ docker-compose.dev.yml         desarrollo: db + api + web con recarga en caliente
├─ Caddyfile
├─ DEPLOY.md                      guía de despliegue en AWS
├─ .env.dev.example               variables para desarrollo local
└─ .env.example                   variables para producción
```

### Modelo de datos

```
participante (documento PK, tipo_documento, nombre)
importacion  (id, dia, archivo, presentes, advertencias, filas, estado)
asistencia   (dia, documento → participante, estado, importacion_id)   PK (dia, documento)
premio       (id, nombre, descripcion, stock_total, stock_disponible)
sorteo       (id, premio_id → premio, dia, cantidad, pool, anulado)
ganador      (id, sorteo_id → sorteo, documento, nombre, orden, reemplazado)
```

### API

| Método | Ruta | Descripción |
|---|---|---|
| POST | `/api/auth/login` | Ingresa con el PIN y devuelve un token |
| POST | `/api/importaciones` | Sube el PDF y devuelve la vista previa |
| POST | `/api/importaciones/:id/confirmar` | Usa esa asistencia para el día |
| GET | `/api/dias` · `/api/participantes` | Resumen de la lista vigente y sus participantes |
| GET/POST/PATCH/DELETE | `/api/premios` | Gestión de premios y stock |
| POST | `/api/sorteos` | Sortea `{ premioId, cantidad, dia }` |
| POST | `/api/sorteos/:id/anular` | Anula y devuelve el stock |
| POST | `/api/ganadores/:id/reemplazar` | Sortea un reemplazo para un ganador ausente |
| GET | `/api/sorteos` · `/api/sorteos/export.csv` | Historial y acta |
| POST | `/api/pantalla/anuncio` · `/api/pantalla/limpiar` | Controla la pantalla del proyector |
| GET | `/api/pantalla/estado` | Último sorteo (público, para la pantalla) |

Eventos en tiempo real: `pantalla:anuncio`, `sorteo:resultado`, `sorteo:anulado`, `ganador:reemplazado`, `premios:actualizados`, `asistencia:actualizada`.

## Desarrollo local

Todo corre en Docker; solo necesitas **Docker Desktop** (no hace falta instalar Node.js).

```bash
copy .env.dev.example .env.dev                     # macOS/Linux: cp .env.dev.example .env.dev
docker compose -f docker-compose.dev.yml up -d
```

| Servicio | URL |
|---|---|
| Panel | http://localhost:5173/admin (PIN `1234`) |
| Proyector | http://localhost:5173/pantalla |
| API | http://localhost:3000/api/salud |
| PostgreSQL | `localhost:5432`, usuario/clave/base `sorteo` |

La API y la web se recargan solas al guardar cambios. Comandos útiles:

```bash
docker compose -f docker-compose.dev.yml logs -f api web        # ver logs
docker compose -f docker-compose.dev.yml up -d --force-recreate install api web  # tras cambiar package.json
docker compose -f docker-compose.dev.yml down                    # detener (conserva datos)
docker compose -f docker-compose.dev.yml down -v                 # detener y borrar la BD
```

Para probar solo el lector con un PDF (cópialo dentro del proyecto):

```bash
docker compose -f docker-compose.dev.yml exec api npx tsx src/scripts/test-parser.ts ../../reporte-asistencia.pdf
```

## Despliegue

El paso a paso para AWS (EC2, Elastic IP, dominio, DNS y HTTPS) está en **[DEPLOY.md](DEPLOY.md)**. En resumen:

```bash
cp .env.example .env      # DOMINIO, POSTGRES_PASSWORD, ADMIN_PIN, JWT_SECRET
docker compose up -d --build
```

## Uso durante el evento

1. En la laptop conectada al proyector entra a `https://TU-DOMINIO/admin` con el PIN.
2. **Asistencia** → sube el PDF → verifica que los presentes coincidan con el resumen → **Usar esta lista**. Para el segundo día, sube el PDF nuevo: reemplaza la lista y quienes ya ganaron no vuelven a participar.
3. **Premios** → agrega cada premio con su cantidad.
4. **Sortear** → elige el premio y la cantidad → **Sortear**. Se abre la presentación: pulsa **Pantalla completa** y luego **¡Sortear!**. Al terminar, **Listo** muestra el resultado en el panel.
5. Si un ganador no está, pulsa **No está**: el reemplazo también se presenta en pantalla completa.
6. Al cerrar el día: **Historial → Descargar acta (CSV)**.

Opcional: `https://TU-DOMINIO/pantalla` es una segunda pantalla de solo lectura que se sincroniza en tiempo real (útil si el panel se maneja desde otro equipo).

## Autor

Desarrollado por **Cristopher Leandro Dávila Isidro** ([@crissdav](https://github.com/crissdav)), estudiante de la Facultad de Ingeniería en Informática y Sistemas — UNAS.
