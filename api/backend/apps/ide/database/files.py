"""
Árbol de archivos de cada usuario y archivos compartidos con docentes.

Las rutas que llegan a estos métodos ya deben estar validadas con
``backend.security.normalize_user_path``.
"""

from typing import Dict, List, Optional

from backend.apps.ide.database.templates import DEFAULT_TEMPLATES


def _like_prefix(path: str) -> str:
    """Patrón LIKE para los hijos de una carpeta, escapando comodines."""
    # Sin escapar, una carpeta llamada "a_b" matchearía también "axb" porque
    # "_" es comodín de un carácter, y "%" matchearía cualquier cosa.
    escaped = path.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return escaped + "/%"


# Se usa junto a _like_prefix en todas las consultas que comparan prefijos.
LIKE_ESCAPE = "ESCAPE '\\'"


class FilesMixin:
    # ----------------------------------------------------------------
    # Archivos y carpetas
    # ----------------------------------------------------------------
    def list_files(self, user_id: int) -> List[Dict]:
        # El filtro por user_id es el aislamiento entre estudiantes: no existe
        # consulta de archivos que no lo incluya.
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                f"SELECT id, path, content, is_folder, updated_at FROM files "
                f"WHERE user_id = %s ORDER BY is_folder DESC, path ASC",
                (user_id,),
            )
            rows = cur.fetchall()
        return [
            {
                "id": r[0],
                "path": r[1],
                "content": r[2] or "",
                "is_folder": bool(r[3]),
                "updated_at": str(r[4]),
            }
            for r in rows
        ]

    def count_files(self, user_id: int) -> int:
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(f"SELECT COUNT(*) FROM files WHERE user_id = %s", (user_id,))
            return int(cur.fetchone()[0])

    def get_file(self, user_id: int, path: str) -> Optional[Dict]:
        norm_path = path.strip("/")
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                f"SELECT id, path, content, is_folder FROM files WHERE user_id = %s AND path = %s",
                (user_id, norm_path),
            )
            r = cur.fetchone()
        if not r:
            return None
        return {"id": r[0], "path": r[1], "content": r[2] or "", "is_folder": bool(r[3])}

    def save_file(self, user_id: int, path: str, content: str = "", is_folder: bool = False) -> Dict:
        norm_path = path.strip("/")
        # Asegurarse de que las carpetas intermedias existan
        # (por ejemplo, guardar "tp1/ej1.c" crea "tp1" si no estaba).
        parts = norm_path.split("/")
        for i in range(1, len(parts)):
            self._ensure_folder(user_id, "/".join(parts[:i]))

        with self.connection() as conn:
            cur = conn.cursor()
            # Upsert atómico: UNIQUE(user_id, path) decide si inserta o
            # actualiza. En una carpeta solo se actualiza el timestamp; el
            # contenido de un archivo se reemplaza completo.
            cur.execute(f"""
                INSERT INTO files (user_id, path, content, is_folder, updated_at)
                VALUES (%s, %s, %s, %s, CURRENT_TIMESTAMP)
                ON CONFLICT (user_id, path)
                DO UPDATE SET content = excluded.content, updated_at = CURRENT_TIMESTAMP
            """, (user_id, norm_path, content, bool(is_folder)))
        return {"path": norm_path, "is_folder": is_folder}

    def _ensure_folder(self, user_id: int, folder_path: str):
        folder_path = folder_path.strip("/")
        if not folder_path:
            return
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(f"""
                INSERT INTO files (user_id, path, content, is_folder)
                VALUES (%s, %s, '', %s)
                ON CONFLICT (user_id, path) DO NOTHING
            """, (user_id, folder_path, True))

    def ensure_folder(self, user_id: int, folder_path: str):
        """Crea la carpeta y sus carpetas intermedias."""
        parts = folder_path.strip("/").split("/")
        for i in range(1, len(parts) + 1):
            self._ensure_folder(user_id, "/".join(parts[:i]))

    def delete_item(self, user_id: int, path: str) -> bool:
        norm_path = path.strip("/")
        # Coincide con el elemento y con todo lo que cuelga de él. El LIKE va
        # escapado para que "_" y "%" se traten como literales.
        like = _like_prefix(norm_path)
        with self.connection() as conn:
            cur = conn.cursor()
            # Eliminar el archivo o la carpeta y todos sus hijos
            cur.execute(
                f"DELETE FROM files WHERE user_id = %s AND (path = %s OR path LIKE %s {LIKE_ESCAPE})",
                (user_id, norm_path, like),
            )
            deleted = cur.rowcount > 0
            # Las referencias de archivos compartidos se borran en la misma
            # transacción para no dejar enlaces a archivos inexistentes.
            cur.execute(
                f"DELETE FROM shared_files WHERE student_id = %s AND (path = %s OR path LIKE %s {LIKE_ESCAPE})",
                (user_id, norm_path, like),
            )
            return deleted

    def rename_item(self, user_id: int, old_path: str, new_path: str) -> bool:
        old_p = old_path.strip("/")
        new_p = new_path.strip("/")
        like = _like_prefix(old_p)
        # SUBSTRING(path FROM n): conserva la parte relativa a partir de la
        # posición n (largo del prefijo viejo + 1) para reconstruir los hijos.
        substr = "SUBSTRING(path FROM %s)"

        # Carpetas intermedias del destino
        parent = new_p.rsplit("/", 1)[0] if "/" in new_p else ""
        if parent:
            self.ensure_folder(user_id, parent)

        with self.connection() as conn:
            cur = conn.cursor()
            # 1) El elemento en sí (archivo o carpeta).
            cur.execute(
                f"UPDATE files SET path = %s, updated_at = CURRENT_TIMESTAMP WHERE user_id = %s AND path = %s",
                (new_p, user_id, old_p),
            )
            renamed = cur.rowcount > 0
            # Renombrar hijos si era carpeta
            # 2) Los descendientes: se reemplaza el prefijo viejo por el nuevo
            # manteniendo el resto de la ruta.
            cur.execute(f"""
                UPDATE files
                SET path = %s || {substr}, updated_at = CURRENT_TIMESTAMP
                WHERE user_id = %s AND path LIKE %s {LIKE_ESCAPE}
            """, (new_p, len(old_p) + 1, user_id, like))
            # Mantener sincronizadas las referencias de archivos compartidos.
            # 3) Igual que (1) y (2) pero en shared_files, que guarda rutas y
            # no ids: si no se actualizara, el docente perdería el acceso.
            cur.execute(
                f"UPDATE shared_files SET path = %s WHERE student_id = %s AND path = %s",
                (new_p, user_id, old_p),
            )
            cur.execute(f"""
                UPDATE shared_files
                SET path = %s || {substr}
                WHERE student_id = %s AND path LIKE %s {LIKE_ESCAPE}
            """, (new_p, len(old_p) + 1, user_id, like))
            return renamed

    def move_item(self, user_id: int, source_path: str, target_folder: str) -> bool:
        # Mover es renombrar cambiando solo la carpeta padre: se reutiliza la
        # misma lógica (incluida la actualización de los hijos y de los
        # archivos compartidos).
        src = source_path.strip("/")
        tgt_dir = target_folder.strip("/")
        base_name = src.split("/")[-1]
        new_path = f"{tgt_dir}/{base_name}" if tgt_dir and tgt_dir != "." else base_name
        # Mover a la misma carpeta es un no-op exitoso.
        if src == new_path:
            return True
        return self.rename_item(user_id, src, new_path)

    def recreate_templates(self, user_id: int):
        # Se usa al crear la cuenta y con el botón "Restaurar plantillas".
        # save_file hace upsert, así que sobrescribe solo las plantillas
        # conocidas y no toca el resto del árbol del usuario.
        self._ensure_folder(user_id, "templates")
        for path, code in DEFAULT_TEMPLATES.items():
            self.save_file(user_id, path, code, is_folder=False)

    # ----------------------------------------------------------------
    # Archivos compartidos con docentes
    # ----------------------------------------------------------------
    def share_file(self, student_id: int, path: str, course_id: int) -> Optional[Dict]:
        """Comparte un archivo del estudiante con los docentes de uno de sus
        cursos.

        Devuelve None si el archivo no existe, es una carpeta o el estudiante
        no está en ese curso (o el curso está archivado).
        """
        norm_path = path.strip("/")
        # Solo se comparten archivos reales (no carpetas) y solo con un curso
        # activo del alumno: el curso define qué docentes verán el archivo.
        file_obj = self.get_file(student_id, norm_path)
        if not file_obj or file_obj["is_folder"]:
            return None

        course = next((c for c in self.list_active_courses_for_student(student_id)
                       if c["id"] == course_id), None)
        if not course:
            return None

        with self.connection() as conn:
            cur = conn.cursor()
            # Compartir dos veces con el mismo curso no duplica.
            cur.execute("""
                INSERT INTO shared_files (student_id, course_id, path)
                VALUES (%s, %s, %s)
                ON CONFLICT (student_id, path, course_id) DO NOTHING
            """, (student_id, course_id, norm_path))
            inserted = cur.rowcount > 0

        return {
            "student_id": student_id,
            "course": course,
            "path": norm_path,
            "already_shared": not inserted,
        }

    def unshare_file(self, student_id: int, path: str, course_id: Optional[int] = None) -> int:
        """Deja de compartir la ruta con un curso, o con todos si no se indica.
        Devuelve cuántas comparticiones se quitaron."""
        sql = "DELETE FROM shared_files WHERE student_id = %s AND path = %s"
        params = [student_id, path.strip("/")]
        if course_id is not None:
            sql += " AND course_id = %s"
            params.append(course_id)
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(sql, tuple(params))
            return cur.rowcount

    def list_shared_files_for_student(self, user_id: int) -> List[Dict]:
        """Rutas compartidas por el estudiante, cada una con los cursos con
        los que la compartió."""
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                "SELECT path, course_id, created_at FROM shared_files "
                "WHERE student_id = %s ORDER BY path ASC, course_id ASC",
                (user_id,),
            )
            rows = cur.fetchall()
        files: Dict[str, Dict] = {}
        for path, course_id, created_at in rows:
            entry = files.setdefault(path, {"path": path, "course_ids": [], "created_at": str(created_at)})
            entry["course_ids"].append(course_id)
        return list(files.values())

    def _not_folder_condition(self) -> str:
        return "f.is_folder = FALSE"

    def list_shared_files_for_teacher(self, teacher_id: int) -> List[Dict]:
        """Lista los archivos compartidos agrupados por curso y estudiante."""
        # Los JOIN encadenan las condiciones de autorización: el docente debe
        # estar en course_teachers del curso, el alumno en course_students del
        # mismo curso, y el archivo debe seguir existiendo (JOIN files).
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(f"""
                SELECT c.id, c.name, c.short_name,
                       u.id, u.username,
                       sf.path, sf.created_at, f.updated_at, c.archived_at
                FROM shared_files sf
                JOIN courses c ON c.id = sf.course_id
                JOIN course_teachers ct ON ct.course_id = c.id
                JOIN course_students cs ON cs.course_id = c.id AND cs.user_id = sf.student_id
                JOIN users u ON u.id = sf.student_id
                JOIN files f ON f.user_id = sf.student_id AND f.path = sf.path AND {self._not_folder_condition()}
                WHERE ct.user_id = %s
                ORDER BY (c.archived_at IS NOT NULL), c.name ASC, u.username ASC, sf.path ASC
            """, (teacher_id,))
            rows = cur.fetchall()

        courses: Dict[int, Dict] = {}
        # La consulta devuelve una fila por archivo; se agrupa en memoria en
        # curso → estudiante → archivos para que el frontend lo renderice sin
        # trabajo extra.
        for row in rows:
            course = courses.setdefault(row[0], {
                "id": row[0],
                "name": row[1],
                "short_name": row[2],
                "archived": row[8] is not None,
                "students": {},
            })
            student = course["students"].setdefault(row[3], {
                "id": row[3],
                "username": row[4],
                "files": [],
            })
            student["files"].append({
                "path": row[5],
                "shared_at": str(row[6]),
                "updated_at": str(row[7]),
            })

        return [
            {
                "id": c["id"],
                "name": c["name"],
                "short_name": c["short_name"],
                "archived": c["archived"],
                "students": list(c["students"].values()),
            }
            for c in courses.values()
        ]

    def get_shared_file_for_teacher(self, teacher_id: int, student_id: int, path: str) -> Optional[Dict]:
        """Devuelve el contenido de un archivo compartido si el docente
        dicta alguno de los cursos con los que el estudiante lo compartió
        (también archivados: el docente los consulta en solo lectura)."""
        # Toda la autorización está en el WHERE: el docente debe dictar el
        # curso del que el alumno es miembro y la ruta debe estar compartida.
        # Si cualquiera de esas condiciones falla, no hay fila (404 en el
        # handler) y nunca se filtra la existencia del archivo.
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(f"""
                SELECT f.path, f.content, f.updated_at,
                       c.id, c.name, c.short_name,
                       u.id, u.username
                FROM shared_files sf
                JOIN courses c ON c.id = sf.course_id
                JOIN course_teachers ct ON ct.course_id = c.id
                JOIN course_students cs ON cs.course_id = c.id AND cs.user_id = sf.student_id
                JOIN users u ON u.id = sf.student_id
                JOIN files f ON f.user_id = sf.student_id AND f.path = sf.path AND {self._not_folder_condition()}
                WHERE ct.user_id = %s
                  AND sf.student_id = %s
                  AND sf.path = %s
                ORDER BY (c.archived_at IS NOT NULL), c.id ASC
                LIMIT 1
            """, (teacher_id, student_id, path.strip("/")))
            row = cur.fetchone()
        if not row:
            return None
        return {
            "path": row[0],
            "content": row[1] or "",
            "updated_at": str(row[2]),
            "course": {"id": row[3], "name": row[4], "short_name": row[5]},
            "student": {"id": row[6], "username": row[7]},
        }
