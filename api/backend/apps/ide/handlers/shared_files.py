"""
Archivos que un estudiante comparte con los docentes de sus cursos.

El estudiante elige con qué curso comparte cada archivo (puede estar en
varios). Los cursos son de la plataforma (``backend/database/courses.py``);
"Mis cursos" y el restablecimiento de contraseñas por docentes están en
``backend/platform/handlers/courses.py``.
"""

from backend.apps.ide.handlers.base import IdeHandler
from backend.platform.handlers.base import parse_int


class SharedFilesHandler(IdeHandler):
    """Archivos compartidos entre estudiantes y docentes.

    GET lista según el rol; POST (solo estudiantes) comparte una ruta con
    uno de sus cursos activos o deja de compartirla.
    """

    def get(self):
        user = self.require_roles("student", "teacher")
        if not user:
            return

        # El docente recibe los archivos agrupados por curso y estudiante
        # (los cursos archivados vienen marcados: solo lectura).
        if user.get("role") == "teacher":
            courses = self.db.list_shared_files_for_teacher(user["id"])
            self.write({"status": "ok", "role": "teacher", "courses": courses})
            return

        # El estudiante recibe sus cursos activos (para elegir con cuál
        # compartir) y las rutas compartidas con los cursos de cada una.
        self.write({
            "status": "ok",
            "role": "student",
            "courses": self.db.list_active_courses_for_student(user["id"]),
            "files": self.db.list_shared_files_for_student(user["id"]),
        })

    def post(self):
        user = self.require_roles("student")
        if not user:
            return

        data = self.json_body()
        action = self.body_str(data, "action", "share").strip().lower() or "share"
        raw_path = self.body_str(data, "path")
        # course_id es opcional: al compartir, si el estudiante tiene un solo
        # curso activo se usa ese; al dejar de compartir, sin curso se quita
        # de todos.
        course_id = None
        if data.get("course_id") not in (None, ""):
            course_id = parse_int(data.get("course_id"))
            if course_id is None:
                self.write_error_json(400, "Curso inválido.")
                return

        if not raw_path.strip():
            self.write_error_json(400, "La ruta del archivo no puede estar vacía.")
            return

        # La ruta se normaliza antes de tocar la base (sin "..", sin absolutas).
        path = self.valid_path_or_error(raw_path)
        if path is None:
            return

        if action == "unshare":
            removed = self.db.unshare_file(user["id"], path, course_id)
            if removed:
                self.audit("file.unshare", path, {"course_id": course_id})
            self.write({
                "status": "ok",
                "shared": False,
                "removed": removed > 0,
                "message": (
                    "El archivo dejó de compartirse con los docentes."
                    if removed else "El archivo no estaba compartido."
                ),
            })
            return

        if action != "share":
            self.write_error_json(400, "Acción inválida. Usá 'share' o 'unshare'.")
            return

        # Solo se comparten archivos existentes y que no sean carpetas.
        file_obj = self.db.get_file(user["id"], path)
        if not file_obj or file_obj["is_folder"]:
            self.write_error_json(404, "El archivo no existe o es una carpeta.")
            return

        # Sin curso activo no hay docentes a los que compartir.
        courses = self.db.list_active_courses_for_student(user["id"])
        if not courses:
            self.write_error_json(400, "No estás en ningún curso activo. Sumate a uno con su código "
                                       "desde Mis cursos para poder compartir archivos.")
            return
        if course_id is None:
            if len(courses) > 1:
                self.write_error_json(400, "Elegí con qué curso querés compartir el archivo.",
                                      courses=courses)
                return
            course_id = courses[0]["id"]

        info = self.db.share_file(user["id"], path, course_id)
        if not info:
            self.write_error_json(400, "No estás en ese curso o está archivado.")
            return
        course = info["course"]
        if not info["already_shared"]:
            self.audit("file.share", path, {"course": course["short_name"]})

        self.write({
            "status": "ok",
            "shared": True,
            "already_shared": info["already_shared"],
            "file": {"path": info["path"]},
            "course": course,
            "message": (
                f"El archivo ya estaba compartido con los docentes de {course['name']}."
                if info["already_shared"]
                else f"Archivo compartido con los docentes de {course['name']}."
            ),
        })


class SharedFileContentHandler(IdeHandler):
    """Contenido de un archivo compartido, solo para docentes del curso."""

    def get(self):
        user = self.require_roles("teacher")
        if not user:
            return

        # student_id y path llegan por query string; ambos se validan antes
        # de consultar. La autorización final la hace la consulta SQL.
        student_id = parse_int(self.get_argument("student_id", ""))
        if student_id is None:
            self.write_error_json(400, "Estudiante inválido.")
            return

        path = self.valid_path_or_error(self.get_argument("path", ""))
        if path is None:
            return

        shared = self.db.get_shared_file_for_teacher(user["id"], student_id, path)
        if not shared:
            # 404 tanto si no existe como si no está compartido: no se revela
            # información sobre archivos de otros cursos.
            self.write_error_json(404, "El archivo no está compartido con vos o el estudiante "
                                       "no pertenece a tus cursos.")
            return

        self.audit("teacher.view_shared", path, {
            "student_id": student_id,
            "student": (shared.get("student") or {}).get("username"),
        })
        # Se devuelve el contenido pero el frontend abre el editor en modo
        # solo lectura: el docente puede compilar/ejecutar, nunca guardar.
        self.write({
            "status": "ok",
            "file": {
                "path": shared["path"],
                "content": shared["content"],
                "updated_at": shared["updated_at"],
            },
            "student": shared["student"],
            "course": shared["course"],
        })
