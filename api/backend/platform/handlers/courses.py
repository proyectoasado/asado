"""
Cursos de la plataforma asado.

- Administración (``/api/admin/courses...``, rol admin): cursos con su
  período lectivo, archivo, docentes, estudiantes, inscripción por CSV y
  códigos de curso.
- Personas usuarias (``/api/courses...``): "Mis cursos" para docentes y
  estudiantes, sumarse a un curso con un código y el restablecimiento de
  contraseñas de estudiantes por parte de sus docentes.

El curso es un agrupamiento, no un origen de permisos: no habilita apps.
"""

import datetime
import re

from backend import ratelimit
from backend.database.courses import PERIODS, CourseCodeError, period_end
from backend.database.registration_codes import registration_code_error
from backend.platform.enrollment_csv import MAX_CSV_BYTES, enroll_from_csv
from backend.platform.handlers.admin import AdminBaseHandler
from backend.platform.handlers.base import BaseHandler, parse_int
from backend.security import validate_password_strength
from backend.sessions import sessions

SHORT_NAME_RE = re.compile(r"^[a-z0-9_-]{2,32}$")
JOIN_MAX_FAILURES = 10
JOIN_WINDOW_SECONDS = 15 * 60


def course_fields_error(name: str, year, period: str):
    """Valida nombre, año y período de un curso (None si están bien)."""
    if not name:
        return "Completá el nombre del curso."
    # Límite alineado con la columna (VARCHAR 128).
    if len(name) > 128:
        return "El nombre del curso no puede superar los 128 caracteres."
    if year is None or not 2000 <= year <= 2100:
        return "Indicá un año válido para el curso."
    if period not in PERIODS:
        return "Elegí un período lectivo válido."
    return None


# ----------------------------------------------------------------------
# Administración
# ----------------------------------------------------------------------
class AdminCoursesHandler(AdminBaseHandler):
    def get(self):
        # Dos modos: con course_id devuelve el detalle (docentes, alumnos con
        # su último ingreso y códigos); sin él, la lista de cursos.
        course_id_arg = self.get_argument("course_id", None)
        if course_id_arg is not None:
            course_id = parse_int(course_id_arg)
            if course_id is None:
                self.write_error_json(400, "ID de curso inválido.")
                return
            course = self.db.get_course_detail(course_id)
            if not course:
                self.write_error_json(404, "Curso no encontrado.")
                return
            self.write({"status": "ok", "course": course})
            return

        self.write({
            "status": "ok",
            "courses": self.db.list_courses(),
            "periods": [{"id": k, "label": v} for k, v in PERIODS.items()],
        })

    def post(self):
        data = self.json_body()
        name = self.body_str(data, "name").strip()
        short_name = self.body_str(data, "short_name").strip().lower()
        year = parse_int(data.get("year"))
        period = self.body_str(data, "period").strip()

        error = course_fields_error(name, year, period)
        if error:
            self.write_error_json(400, error)
            return
        # Lista blanca para el nombre corto, que se usa como clave en el CSV.
        if not SHORT_NAME_RE.match(short_name):
            self.write_error_json(400, "El nombre corto debe tener entre 2 y 32 caracteres "
                                       "(minúsculas, números, guion o guion bajo).")
            return
        if self.db.get_course_by_short_name(short_name):
            self.write_error_json(400, "Ya existe un curso con ese nombre corto.")
            return

        try:
            course = self.db.create_course(name, short_name, year, period)
        except Exception as exc:
            print(f"[admin] Error al crear curso: {exc}")
            self.write_error_json(500, "No se pudo crear el curso.")
            return

        self.audit("course.create", short_name,
                   {"course_id": course["id"], "name": name, "year": year, "period": period})
        self.write({"status": "ok", "course": course})

    def put(self):
        """Edita nombre y período, o archiva/desarchiva (``archived``)."""
        data = self.json_body()
        course_id = parse_int(data.get("id"))
        course = self.db.get_course_by_id(course_id) if course_id else None
        if not course:
            self.write_error_json(404, "Curso no encontrado.")
            return

        if isinstance(data.get("archived"), bool):
            updated = self.db.set_course_archived(course_id, data["archived"])
            self.audit("course.archive" if data["archived"] else "course.unarchive",
                       course["short_name"], {"course_id": course_id})
            self.write({"status": "ok", "course": updated})
            return

        name = self.body_str(data, "name").strip()
        year = parse_int(data.get("year"))
        period = self.body_str(data, "period").strip()
        error = course_fields_error(name, year, period)
        if error:
            self.write_error_json(400, error)
            return
        updated = self.db.update_course(course_id, name, year, period)
        self.audit("course.update", course["short_name"],
                   {"course_id": course_id, "name": name, "year": year, "period": period})
        self.write({"status": "ok", "course": updated})


class AdminCourseTeachersHandler(AdminBaseHandler):
    def post(self):
        self._change_teacher(add=True)

    def delete(self):
        self._change_teacher(add=False)

    def _change_teacher(self, add: bool):
        data = self.json_body()
        course_id = self.id_from_body_or_query(data, "course_id")
        user_id = self.id_from_body_or_query(data, "user_id")
        if course_id is None or user_id is None:
            self.write_error_json(400, "Curso o docente inválido.")
            return

        # Se valida que existan y que el usuario tenga el rol correcto: no se
        # puede asociar un estudiante como docente (el frontend podría
        # mandarlo, el backend no debe confiar).
        if not self.db.get_course_by_id(course_id):
            self.write_error_json(404, "Curso no encontrado.")
            return

        teacher = self.db.get_user_by_id(user_id)
        if not teacher or teacher.get("role") != "teacher":
            self.write_error_json(400, "El usuario seleccionado no es un docente.")
            return

        # POST agrega y DELETE quita; changed indica si hubo efecto real
        # (idempotente si ya estaba/no estaba).
        if add:
            changed = self.db.add_teacher_to_course(course_id, user_id)
            message = "Docente asociado al curso." if changed else "El docente ya estaba asociado a ese curso."
        else:
            changed = self.db.remove_teacher_from_course(course_id, user_id)
            message = "Docente desasociado del curso." if changed else "El docente no estaba asociado a ese curso."

        if changed:
            self.audit("course.teacher_add" if add else "course.teacher_remove", teacher["username"],
                       {"course_id": course_id, "user_id": user_id})
        self.write({"status": "ok", "changed": changed, "message": message})


class AdminCourseStudentsHandler(AdminBaseHandler):
    def get(self):
        # Alimenta el selector de "inscribir estudiante": los estudiantes que
        # todavía no están en este curso (pueden estar en otros).
        course_id = parse_int(self.get_argument("course_id", ""))
        if course_id is None or not self.db.get_course_by_id(course_id):
            self.write_error_json(404, "Curso no encontrado.")
            return
        self.write({"status": "ok", "students": self.db.list_students_not_in_course(course_id)})

    def post(self):
        self._change_student(add=True)

    def delete(self):
        self._change_student(add=False)

    def _change_student(self, add: bool):
        data = self.json_body()
        course_id = self.id_from_body_or_query(data, "course_id")
        user_id = self.id_from_body_or_query(data, "user_id")
        if course_id is None or user_id is None:
            self.write_error_json(400, "Curso o estudiante inválido.")
            return

        course = self.db.get_course_by_id(course_id)
        if not course:
            self.write_error_json(404, "Curso no encontrado.")
            return

        # Igual que con docentes: se exige que el usuario exista y sea
        # realmente estudiante.
        student = self.db.get_user_by_id(user_id)
        if not student or student.get("role") != "student":
            self.write_error_json(400, "El usuario seleccionado no es un estudiante.")
            return

        if add:
            if course["archived"]:
                self.write_error_json(400, "El curso está archivado: no recibe inscripciones.")
                return
            changed = self.db.add_student_to_course(course_id, user_id)
            message = (f"Estudiante '{student['username']}' inscripto en '{course['name']}'."
                       if changed else "El estudiante ya estaba inscripto en este curso.")
        else:
            # Al quitarlo también se borra lo que compartió con ese curso (lo
            # hace remove_student_from_course).
            changed = self.db.remove_student_from_course(course_id, user_id)
            message = (
                f"Estudiante '{student['username']}' quitado del curso '{course['name']}'."
                if changed else "El estudiante no estaba inscripto en este curso."
            )

        if changed:
            self.audit("course.student_add" if add else "course.student_remove", student["username"],
                       {"course_id": course_id, "course": course["short_name"], "user_id": user_id})
        self.write({"status": "ok", "changed": changed, "message": message})


class AdminCourseCodesHandler(AdminBaseHandler):
    """Códigos para que un estudiante se sume solo a un curso. Solo los
    maneja el administrador; no se borran, se desactivan."""

    def post(self):
        data = self.json_body()
        course_id = parse_int(data.get("course_id"))
        course = self.db.get_course_by_id(course_id) if course_id else None
        if not course:
            self.write_error_json(404, "Curso no encontrado.")
            return
        if course["archived"]:
            self.write_error_json(400, "El curso está archivado: no se le pueden crear códigos.")
            return
        code = self.body_str(data, "code").strip()
        code_error = registration_code_error(code)
        if code_error:
            self.write_error_json(400, code_error)
            return
        limits = self.code_limits(data)
        if limits is None:
            return
        max_uses, expires = limits
        # Sin fecha, el código vence al terminar el período del curso.
        if expires is None:
            end = period_end(course["year"], course["period"])
            if end < datetime.datetime.now():
                self.write_error_json(400, "El período del curso ya terminó: indicá una fecha de vencimiento.")
                return
            expires = end.isoformat(sep=" ")
        description = self.body_str(data, "description").strip()
        if not self.db.create_course_code(course_id, code, description, expires, max_uses,
                                          self.current_user.get("username")):
            self.write_error_json(409, f"El código '{code.upper()}' ya existe.")
            return
        self.audit("course_code.create", code.upper(),
                   {"course_id": course_id, "max_uses": max_uses, "expires_at": expires})
        self.write({"status": "ok", "message": "Código de curso creado.",
                    "codes": self.db.list_course_codes(course_id)})

    def patch(self):
        data = self.json_body()
        code_id = parse_int(data.get("id"))
        if not code_id or not isinstance(data.get("active"), bool):
            self.write_error_json(400, "Se requiere el código y el estado (active).")
            return
        changed = self.db.set_course_code_active(code_id, data["active"])
        if not changed:
            self.write_error_json(404, "No existe ese código.")
            return
        self.audit("course_code.activate" if data["active"] else "course_code.deactivate",
                   changed["code"], {"course_id": changed["course_id"]})
        self.write({"status": "ok", "codes": self.db.list_course_codes(changed["course_id"])})


class AdminCourseCsvHandler(AdminBaseHandler):
    def post(self):
        data = self.json_body()
        raw_csv = data.get("csv", "")
        # El CSV viaja como texto dentro del JSON (lo lee el navegador con
        # FileReader). Se exige string no vacío.
        if not isinstance(raw_csv, str) or not raw_csv.strip():
            self.write_error_json(400, "El archivo CSV está vacío.")
            return

        # El límite se mide en bytes UTF-8, no en caracteres: así una planilla
        # con acentos no evade el tope.
        if len(raw_csv.encode("utf-8")) > MAX_CSV_BYTES:
            self.write_error_json(400, "El archivo CSV supera el tamaño máximo permitido (1 MB).")
            return

        # enroll_from_csv valida fila por fila y devuelve un resumen con los
        # errores; no aborta todo el lote por una fila mala.
        result = enroll_from_csv(self.db, raw_csv)
        summary = {k: v for k, v in result.items() if isinstance(v, (int, float, str, bool))}
        summary["errors"] = len(result.get("errors") or [])
        self.audit("course.csv_enroll", "", summary)
        self.write({"status": "ok", **result})


# ----------------------------------------------------------------------
# Personas usuarias
# ----------------------------------------------------------------------
class MyCoursesHandler(BaseHandler):
    """Cursos de la cuenta (página /cursos). El docente ve sus cursos con los
    estudiantes y su último ingreso; el estudiante, sus cursos con los
    docentes. Los archivados vienen marcados (solo lectura)."""

    def get(self):
        user = self.require_roles("student", "teacher")
        if not user:
            return
        if user.get("role") == "teacher":
            courses = self.db.list_courses_for_teacher(user["id"])
        else:
            courses = self.db.list_courses_for_student(user["id"])
        self.write({"status": "ok", "role": user.get("role"), "courses": courses})


class JoinCourseHandler(BaseHandler):
    """El estudiante se suma a un curso con su código."""

    async def post(self):
        user = self.require_roles("student")
        if not user:
            return
        key = f"coursecode:{user['id']}"
        if ratelimit.failures(key) >= JOIN_MAX_FAILURES:
            self.write_error_json(429, "Demasiados códigos incorrectos. Esperá unos minutos y volvé a intentar.")
            return
        code = self.body_str(self.json_body(), "code").strip()
        try:
            result = await self.run_blocking(self.db.redeem_course_code, user["id"], code)
        except CourseCodeError as exc:
            ratelimit.add_failure(key, JOIN_WINDOW_SECONDS)
            self.write_error_json(400, str(exc))
            return
        course = result["course"]
        if not result["already"]:
            self.audit("course_code.redeem", code.upper(), {"course_id": course["id"]})
        self.write({
            "status": "ok",
            "course": course,
            "already": result["already"],
            "message": (f"Ya estabas en {course['name']}." if result["already"]
                        else f"Listo: te sumaste a {course['name']}."),
        })


class TeacherStudentPasswordHandler(BaseHandler):
    """Un docente restablece la contraseña de un estudiante de uno de sus
    cursos activos.

    Cada cambio queda registrado en password_reset_audit (docente, alumno,
    curso, IP y navegador) y se cierran las sesiones abiertas del alumno.
    """

    async def post(self):
        user = self.require_roles("teacher")
        if not user:
            return

        data = self.json_body()
        student_id = parse_int(data.get("student_id"))
        new_password = self.body_str(data, "new_password")
        if student_id is None:
            self.write_error_json(400, "Estudiante inválido.")
            return

        # Control de autorización: el docente solo puede tocar alumnos que
        # comparten alguno de sus cursos activos. Devuelve el curso concreto.
        course = await self.run_blocking(self.db.teacher_course_for_student, user["id"], student_id)
        if not course:
            self.write_error_json(403, "El estudiante no pertenece a ninguno de tus cursos activos.")
            return

        student = await self.run_blocking(self.db.get_user_by_id, student_id)
        # La política se valida con los datos del estudiante objetivo.
        error = validate_password_strength(new_password, student["username"], student["email"])
        if error:
            self.write_error_json(400, error)
            return

        if not await self.run_blocking(self.db.set_user_password, student_id, new_password):
            self.write_error_json(500, "No se pudo actualizar la contraseña.")
            return

        # Cierre de sesiones del alumno: si tenía una sesión abierta (o la
        # tenía un tercero), deja de ser válida de inmediato.
        sessions.invalidate_user(student_id)
        await self.run_blocking(
            self.db.record_password_reset, student, user, "teacher", course["id"],
            self.get_client_ip(), self.get_user_agent(),
        )
        self.audit("teacher.reset_password", student["username"],
                   {"student_id": student_id, "course": course["short_name"]})
        print(f"[auditoría] {user['username']} cambió la contraseña de {student['username']} "
              f"(curso {course['short_name']}).")
        self.write({
            "status": "ok",
            "message": f"Contraseña de {student['username']} actualizada. "
                       "Se cerraron sus sesiones abiertas.",
        })
