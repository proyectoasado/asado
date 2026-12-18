"""
Operaciones sobre el árbol de archivos del usuario y descargas ZIP.
"""

import datetime
import io
import os
import zipfile

from backend import config
from backend.apps.ide.handlers.base import IdeHandler


class FilesBaseHandler(IdeHandler):
    def prepare(self):
        # Todas las operaciones de archivos requieren sesión.
        # prepare() se ejecuta antes del verbo; si no hay sesión, 401 y finish.
        if not self.require_user():
            self.finish()
            return
        # Además, la cuenta tiene que tener habilitada la app IDE.
        super().prepare()

    def check_quota(self, user_id: int, path: str) -> bool:
        """Verifica el límite de cantidad de archivos al crear uno nuevo."""
        # Actualizar un archivo existente no consume cupo; solo las altas.
        if self.db.get_file(user_id, path):
            return True
        if self.db.count_files(user_id) >= config.MAX_FILES_PER_USER:
            self.write_error_json(
                400, f"Alcanzaste el máximo de {config.MAX_FILES_PER_USER} archivos y carpetas."
            )
            return False
        return True


def content_too_large(content: str) -> bool:
    # Se mide en bytes UTF-8 (no en caracteres) para que el límite coincida
    # con lo que realmente se almacena.
    return len(content.encode("utf-8")) > config.MAX_FILE_SIZE_KB * 1024


class FilesHandler(FilesBaseHandler):
    def get(self):
        # Devuelve el árbol completo del usuario (metadatos + contenido).
        self.write({"status": "ok", "files": self.db.list_files(self.current_user["id"])})

    def post(self):
        user = self.current_user
        data = self.json_body()
        raw_path = self.body_str(data, "path")
        content = self.body_str(data, "content")
        is_folder = bool(data.get("is_folder", False))

        if not raw_path.strip():
            self.write_error_json(400, "La ruta del archivo no puede estar vacía.")
            return

        # Normalización de ruta: bloquea "../", rutas absolutas y caracteres
        # de control antes de cualquier acceso a la base.
        path = self.valid_path_or_error(raw_path)
        if path is None:
            return

        if content_too_large(content):
            self.write_error_json(400, f"El archivo supera el tamaño máximo de {config.MAX_FILE_SIZE_KB} KB.")
            return

        # No se permite que un archivo pise una carpeta (o viceversa): el tipo
        # es parte de la identidad del elemento.
        existing = self.db.get_file(user["id"], path)
        if existing and existing["is_folder"] != is_folder:
            self.write_error_json(400, "Ya existe una carpeta o archivo con ese nombre.")
            return

        if not self.check_quota(user["id"], path):
            return

        # save_file crea las carpetas intermedias y hace upsert del contenido.
        item = self.db.save_file(user["id"], path, content, is_folder=is_folder)
        # Solo las altas van a la bitácora: los guardados (autoguardado cada
        # 5 s) no se registran.
        if existing is None:
            self.audit("folder.create" if is_folder else "file.create", path)
        self.write({"status": "ok", "item": item})

    def delete(self):
        user = self.current_user
        data = self.json_body()
        raw_path = self.body_str(data, "path")
        if not raw_path.strip():
            self.write_error_json(400, "Ruta no especificada.")
            return

        path = self.valid_path_or_error(raw_path)
        if path is None:
            return

        # delete_item borra en cascada los hijos y las referencias de
        # archivos compartidos.
        deleted = self.db.delete_item(user["id"], path)
        if deleted:
            self.audit("file.delete", path)
        self.write({"status": "ok", "deleted": deleted})


class FileContentHandler(FilesBaseHandler):
    def get(self):
        # Lectura puntual de un archivo (al abrir una pestaña).
        path = self.valid_path_or_error(self.get_argument("path", ""))
        if path is None:
            return

        file_obj = self.db.get_file(self.current_user["id"], path)
        if not file_obj:
            self.write_error_json(404, "Archivo no encontrado.")
            return

        self.write({"status": "ok", "file": file_obj})


class FoldersHandler(FilesBaseHandler):
    def post(self):
        user = self.current_user
        data = self.json_body()
        path = self.valid_path_or_error(self.body_str(data, "path"), "Ruta de carpeta inválida.")
        if path is None:
            return

        # Una carpeta no puede reemplazar a un archivo existente.
        existing = self.db.get_file(user["id"], path)
        if existing and not existing["is_folder"]:
            self.write_error_json(400, "Ya existe un archivo con ese nombre.")
            return

        if not self.check_quota(user["id"], path):
            return

        # ensure_folder crea la carpeta y todos sus padres.
        self.db.ensure_folder(user["id"], path)
        if existing is None:
            self.audit("folder.create", path)
        self.write({"status": "ok", "path": path})


class RenameHandler(FilesBaseHandler):
    def _validate_move(self, user_id: int, old_path: str, new_path: str) -> bool:
        """Validaciones comunes a renombrar y mover."""
        if old_path == new_path:
            return True
        # El origen debe existir y pertenecer al usuario.
        if not self.db.get_file(user_id, old_path):
            self.write_error_json(404, "El elemento a mover o renombrar no existe.")
            return False
        # Evita mover una carpeta dentro de sí misma (crearía un ciclo).
        if new_path.startswith(old_path + "/"):
            self.write_error_json(400, "No se puede mover una carpeta dentro de sí misma.")
            return False
        # No se sobrescribe nada: el destino debe estar libre.
        if self.db.get_file(user_id, new_path):
            self.write_error_json(400, "Ya existe un archivo o carpeta con ese nombre en el destino.")
            return False
        return True

    def put(self):
        user = self.current_user
        data = self.json_body()
        old_path = self.valid_path_or_error(self.body_str(data, "old_path"), "Rutas inválidas.")
        if old_path is None:
            return
        new_path = self.valid_path_or_error(self.body_str(data, "new_path"), "Rutas inválidas.")
        if new_path is None:
            return

        if not self._validate_move(user["id"], old_path, new_path):
            return

        renamed = old_path == new_path or self.db.rename_item(user["id"], old_path, new_path)
        if renamed and old_path != new_path:
            self.audit("file.rename", new_path, {"desde": old_path})
        self.write({"status": "ok", "renamed": renamed})


class MoveHandler(RenameHandler):
    def put(self):
        user = self.current_user
        data = self.json_body()
        source_path = self.valid_path_or_error(self.body_str(data, "source_path"), "Rutas inválidas.")
        if source_path is None:
            return
        # "." y "" representan la raíz del espacio del usuario.
        target_folder = self.body_str(data, "target_folder").strip()
        if target_folder == ".":
            target_folder = ""
        target_folder = self.valid_path_or_error(target_folder, "Rutas inválidas.", allow_empty=True)
        if target_folder is None:
            return

        # El nombre final es el mismo del origen: mover solo cambia la carpeta.
        base_name = source_path.split("/")[-1]
        new_path = f"{target_folder}/{base_name}" if target_folder else base_name
        if not self._validate_move(user["id"], source_path, new_path):
            return

        # El destino, si existe, debe ser una carpeta.
        if target_folder:
            target = self.db.get_file(user["id"], target_folder)
            if target and not target["is_folder"]:
                self.write_error_json(400, "El destino no es una carpeta.")
                return

        moved = self.db.move_item(user["id"], source_path, target_folder)
        if moved:
            self.audit("file.move", new_path, {"desde": source_path})
        self.write({"status": "ok", "moved": moved})


class ResetTemplatesHandler(FilesBaseHandler):
    def post(self):
        # Restaura las plantillas de ejemplo sin borrar el trabajo del alumno:
        # save_file solo sobrescribe las rutas templates/*.c.
        user = self.current_user
        self.db.recreate_templates(user["id"])
        self.audit("file.restore_templates")
        self.write({
            "status": "ok",
            "message": "Plantillas recreadas con éxito.",
            "files": self.db.list_files(user["id"]),
        })


class DownloadHandler(FilesBaseHandler):
    def _send_zip(self, entries, filename: str):
        """Construye el ZIP en memoria y lo envía como adjunto."""
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
            for arcname, content in entries:
                # writestr comprime el texto sin tocar el disco.
                zf.writestr(arcname, content)
        self.set_header("Content-Type", "application/zip")
        # filename va entre comillas; los nombres se generan en el servidor
        # (username + timestamp), no vienen del cliente.
        self.set_header("Content-Disposition", f'attachment; filename="{filename}"')
        self.write(buf.getvalue())

    def get(self):
        user = self.current_user
        target_path = self.valid_path_or_error(self.get_argument("path", ""), allow_empty=True)
        if target_path is None:
            return

        timestamp = datetime.datetime.now().strftime("%Y_%m_%d_%H%M")
        files = self.db.list_files(user["id"])

        # Caso 1: Descargar TODO el contenido del usuario en un ZIP
        if not target_path:
            entries = [(f["path"], f["content"]) for f in files if not f["is_folder"]]
            self._send_zip(entries, f"codigo_{user['username']}_{timestamp}.zip")
            return

        selected = next((f for f in files if f["path"] == target_path), None)

        # Caso 2: Es un archivo individual
        # Se agrega el timestamp al nombre para no pisar descargas previas.
        if selected and not selected["is_folder"]:
            name_part, ext_part = os.path.splitext(os.path.basename(target_path))
            self.set_header("Content-Type", "text/plain; charset=utf-8")
            self.set_header("Content-Disposition",
                            f'attachment; filename="{name_part}_{timestamp}{ext_part}"')
            self.write(selected["content"].encode("utf-8"))
            return

        # Caso 3: Es una carpeta (descargar como ZIP)
        # El prefijo incluye "/" para no capturar por error "tp1bis" al
        # descargar "tp1". Los nombres dentro del ZIP son relativos.
        prefix = target_path + "/"
        entries = [
            (f["path"][len(prefix):], f["content"])
            for f in files
            if f["path"].startswith(prefix) and not f["is_folder"]
        ]
        folder_name = os.path.basename(target_path) or "carpeta"
        self._send_zip(entries, f"{folder_name}_{timestamp}.zip")
