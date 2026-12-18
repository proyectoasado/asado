"""
Administración del IDE Online C23 (``/ide-c23/admin``): detalle de
ejecuciones. Los cursos pasaron a la administración de asado
(``backend/platform/handlers/courses.py``) y los códigos de invitado ya eran
de la plataforma. Exige el rol admin.
"""

from backend.platform.handlers.admin import AdminBaseHandler


class AdminExecutionDetailHandler(AdminBaseHandler):
    def get(self, log_id):
        execution = self.db.get_execution(int(log_id))
        if not execution:
            self.write_error_json(404, "Ejecución no encontrada.")
            return
        self.write({"status": "ok", "execution": execution})
