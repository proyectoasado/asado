"""
Inscripción masiva de estudiantes a cursos desde un CSV.

Formato (una fila por estudiante, cabecera opcional):

    email,curso_nombre_corto
    ana.perez@ejemplo.com,fp-2027-k1

Se acepta coma o punto y coma como separador (Excel en español usa ";").
Lo usan la administración de asado (/api/admin/courses/csv) y
``manage.py inscribir-csv`` (./gestionar.sh inscribir-csv).
"""

import csv
import io
from typing import Dict

MAX_CSV_BYTES = 1_000_000
MAX_ROWS = 5000

EMAIL_HEADERS = ("email", "e-mail", "mail", "correo", "correo electronico", "correo electrónico")
EXPECTED_COLUMNS = "email,curso_nombre_corto"


def _reader(text: str):
    # El separador se detecta con la primera porción del archivo: Excel en
    # español exporta con ";" y con "," en inglés. Contar en la cabecera
    # evita que una coma decimal en los datos confunda la elección.
    sample = text[:4096]
    delimiter = ";" if sample.count(";") > sample.count(",") else ","
    return csv.reader(io.StringIO(text), delimiter=delimiter)


def enroll_from_csv(db, raw_csv: str) -> Dict:
    """Procesa el CSV e inscribe a los estudiantes.

    Devuelve un resumen: filas procesadas, inscriptos, ya inscriptos y la
    lista de errores por línea. No se detiene ante filas con errores.
    """
    # lstrip("\ufeff") elimina el BOM que agrega Excel al guardar UTF-8.
    text = (raw_csv or "").lstrip("﻿")
    processed = enrolled = already = 0
    errors = []
    first_content_row = True

    for line_number, row in enumerate(_reader(text), start=1):
        # Tope de filas: el archivo ya tiene un límite de bytes, pero esto
        # evita procesar un millón de líneas vacías.
        if line_number > MAX_ROWS + 1:
            errors.append({"line": line_number, "message": f"Se superó el máximo de {MAX_ROWS} filas."})
            break

        cells = [cell.strip() for cell in row]
        # Se ignoran líneas totalmente vacías (frecuentes al final del CSV).
        if not cells or all(not cell for cell in cells):
            continue

        if len(cells) < 2:
            errors.append({"line": line_number,
                           "message": f"Se esperaban dos columnas: {EXPECTED_COLUMNS}."})
            continue

        email, short_name = cells[0], cells[1]

        # Cabecera opcional (aunque haya líneas vacías antes).
        # Solo se evalúa la primera fila con contenido; si es "email,..." se
        # descarta y no cuenta como procesada.
        if first_content_row:
            first_content_row = False
            if email.lower() in EMAIL_HEADERS:
                continue

        processed += 1

        if not email or not short_name:
            errors.append({"line": line_number, "message": "Email o nombre corto del curso vacío."})
            continue

        # Chequeo mínimo de email. No se valida el formato completo porque el
        # usuario ya existe: lo importante es encontrarlo.
        if "@" not in email:
            errors.append({"line": line_number,
                           "message": f"'{email}' no es un email. Columnas esperadas: {EXPECTED_COLUMNS}."})
            continue

        # El alumno debe estar registrado previamente: el CSV inscribe, no
        # crea cuentas.
        user = db.get_user_by_email(email)
        if not user:
            errors.append({"line": line_number, "message": f"No hay ningún usuario registrado con el email {email}."})
            continue

        if user.get("role") != "student":
            errors.append({"line": line_number, "message": f"{email} no es un estudiante."})
            continue

        course = db.get_course_by_short_name(short_name)
        if not course:
            errors.append({"line": line_number, "message": f"Curso no encontrado: {short_name}."})
            continue

        # Un curso archivado no recibe inscripciones nuevas.
        if course["archived"]:
            errors.append({"line": line_number, "message": f"El curso {short_name} está archivado."})
            continue

        # Un estudiante puede estar en varios cursos: si ya estaba en este,
        # se cuenta como "ya inscripto".
        if db.add_student_to_course(course["id"], user["id"]):
            enrolled += 1
        else:
            already += 1

    return {
        "processed": processed,
        "enrolled": enrolled,
        "already": already,
        "errors": errors,
    }
