# Pruebas con listas de asistencia

Carpeta para probar el lector del PDF y el sorteo con listas modificadas.

```
pruebas/
├─ originales/    PDF tal como lo exporta la plataforma del Ciclo
└─ modificadas/   copias editadas para probar casos (ausentes, DNI repetidos, filas faltantes, etc.)
```

Los PDF de esta carpeta **no se suben a git** (tienen nombres y DNI reales); ver `.gitignore`.

## Probar el lector

Con el entorno de desarrollo levantado:

```powershell
docker compose -f docker-compose.dev.yml exec api npx tsx src/scripts/test-parser.ts ../../pruebas/modificadas/archivo.pdf
```

Muestra el día, la fecha, el resumen del PDF, cuántas filas y presentes leyó, y las advertencias.

## Probar en la app

Sube el PDF en http://localhost:5173/admin → **Asistencia**.

## Generar una lista modificada

`scripts/marcar_presentes.py` toma un PDF, marca **N personas al azar** como *Presente* y actualiza el resumen (presentes, ausentes y porcentaje) para que cuadre con la tabla. Corre en un contenedor de Python, no hace falta instalar nada:

```powershell
docker run --rm -v "${PWD}/pruebas:/p" python:3.13-slim sh -c "pip install -q pymupdf && python -I /p/scripts/marcar_presentes.py /p/originales/asistencia-dia-1.pdf /p/modificadas/salida.pdf 50"
```

Argumentos: `entrada salida N [semilla]`. El script imprime la semilla usada; pásala de nuevo para obtener las mismas personas.

| Archivo | Origen | Presentes | Semilla |
|---|---|---|---|
| `modificadas/asistencia-dia-1-50-presentes.pdf` | `originales/asistencia-dia-1.pdf` (145, todos ausentes) | 50 | 68008 |
