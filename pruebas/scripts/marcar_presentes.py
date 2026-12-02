"""Marca N filas al azar como 'Presente' y actualiza el resumen. Uso: entrada salida N [semilla]"""
import random, sys
import pymupdf

entrada, salida, n = sys.argv[1], sys.argv[2], int(sys.argv[3])
semilla = int(sys.argv[4]) if len(sys.argv) > 4 else random.randrange(1_000_000)
VERDE = (0x06/255, 0x76/255, 0x47/255)   # #067647
doc = pymupdf.open(entrada)

# 1) Ubicar cada fila: número (columna N°) y su celda de estado
filas = []  # (pagina, numero, y0, y1)
for pno, page in enumerate(doc):
    spans = [s for b in page.get_text("dict")["blocks"] for l in b.get("lines", []) for s in l["spans"]]
    for s in spans:
        if s["text"].strip() == "Ausente":
            y0, y1 = s["bbox"][1], s["bbox"][3]
            num = [t for t in spans if t["bbox"][0] < 75 and abs(t["bbox"][1] - y0) < 3 and t["text"].strip().isdigit()]
            filas.append((pno, int(num[0]["text"]), y0, y1))
total = len(filas)
assert n <= total, f"Solo hay {total} filas"

elegidas = sorted(random.Random(semilla).sample(filas, n), key=lambda f: f[1])

# 2) Reemplazar "✘ Ausente" por "✔ Presente" (se borra solo el texto, el fondo de la fila queda)
for pno, num, y0, y1 in elegidas:
    page = doc[pno]
    page.add_redact_annot(pymupdf.Rect(478, y0 - 2, 545, y1 + 1))
for page in doc:
    page.apply_redactions(images=pymupdf.PDF_REDACT_IMAGE_NONE, graphics=pymupdf.PDF_REDACT_LINE_ART_NONE)
for pno, num, y0, y1 in elegidas:
    base = y1 - 2.2
    doc[pno].insert_text((479.8, base + 0.2), "4", fontname="zadb", fontsize=9, color=VERDE)
    doc[pno].insert_text((488.7, base), "Presente", fontname="helv", fontsize=8.5, color=VERDE)

# 3) Actualizar el resumen (página 1), alineado a la derecha como el original
p = doc[0]
presentes, ausentes = n, total - n
nuevos = {"Presentes": str(presentes), "Ausentes": str(ausentes),
          "Porcentaje de asistencia": f"{round(presentes * 100 / total)} %"}
spans = [s for b in p.get_text("dict")["blocks"] for l in b.get("lines", []) for s in l["spans"]]
cambios = []
for etiqueta, valor in nuevos.items():
    lab = next(s for s in spans if s["text"].strip() == etiqueta and s["bbox"][0] < 60)
    val = next(s for s in spans if s["bbox"][0] > 500 and abs(s["bbox"][1] - lab["bbox"][1]) < 2)
    p.add_redact_annot(pymupdf.Rect(val["bbox"]) + (-1, -1, 1, 1))
    cambios.append((val, valor))
p.apply_redactions(images=pymupdf.PDF_REDACT_IMAGE_NONE, graphics=pymupdf.PDF_REDACT_LINE_ART_NONE)
for val, valor in cambios:
    color = pymupdf.sRGB_to_pdf(val["color"])
    ancho = pymupdf.get_text_length(valor, fontname="hebo", fontsize=val["size"])
    p.insert_text((val["bbox"][2] - ancho, val["origin"][1]), valor, fontname="hebo", fontsize=val["size"], color=color)

doc.save(salida, garbage=3, deflate=True)
print(f"semilla={semilla} total={total} presentes={presentes} ausentes={ausentes}")
print("filas marcadas como Presente:", [f[1] for f in elegidas])
