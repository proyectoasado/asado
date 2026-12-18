"""
Cursos de la plataforma asado.

Un curso es un **agrupamiento** de docentes y estudiantes, no un origen de
permisos: no habilita ni quita apps. Define a qué estudiantes acompaña cada
docente (archivos compartidos en el IDE, restablecer contraseñas) y cada app
decide qué hace con esa relación. Un estudiante puede estar en varios cursos.

Cada curso tiene año y período lectivo y se puede archivar: un curso
archivado queda en solo lectura (el docente lo consulta, pero no restablece
contraseñas, no se comparten archivos nuevos y sus códigos no funcionan).

Los **códigos de curso** (``course_codes``) permiten que un estudiante se
sume solo. Los maneja únicamente el administrador.
"""

import datetime
from typing import Dict, List, Optional

from backend import clock

# Períodos lectivos admitidos (la base los valida con un CHECK).
PERIODS: Dict[str, str] = {
    "anual": "Anual",
    "1c": "1.er cuatrimestre",
    "2c": "2.º cuatrimestre",
    "1t": "1.er trimestre",
    "2t": "2.º trimestre",
    "3t": "3.er trimestre",
    "verano": "Verano",
    "invierno": "Invierno",
}

# Fin de cada período (mes, día), para el vencimiento por defecto de los
# códigos de curso. Es una aproximación generosa del calendario argentino:
# el administrador puede elegir otra fecha al crear el código.
PERIOD_END = {
    "anual": (12, 31),
    "1c": (7, 31),
    "2c": (12, 31),
    "1t": (4, 30),
    "2t": (8, 31),
    "3t": (12, 31),
    "verano": (3, 31),
    "invierno": (8, 31),
}

COURSE_COLUMNS = "c.id, c.name, c.short_name, c.year, c.period, c.archived_at"


class CourseCodeError(ValueError):
    """El código no suma a ningún curso (mensaje para la persona usuaria)."""

    def __init__(self, message: str, not_found: bool = False):
        super().__init__(message)
        # El código no existe (no es que venció o se agotó): el canje único
        # prueba entonces con el otro tipo de código.
        self.not_found = not_found


def period_end(year: int, period: str) -> datetime.datetime:
    """Último instante del período: vencimiento por defecto de sus códigos."""
    month, day = PERIOD_END.get(period, (12, 31))
    return clock.local(datetime.datetime(year, month, day, 23, 59, 59))


def _course(row) -> Dict:
    """Arma el dict de un curso a partir de las columnas de COURSE_COLUMNS."""
    return {
        "id": row[0],
        "name": row[1],
        "short_name": row[2],
        "year": row[3],
        "period": row[4],
        "period_label": PERIODS.get(row[4], row[4]),
        "archived": row[5] is not None,
        "archived_at": str(row[5]) if row[5] is not None else None,
    }


class CoursesMixin:
    # ----------------------------------------------------------------
    # Cursos
    # ----------------------------------------------------------------
    def create_course(self, name: str, short_name: str, year: int, period: str) -> Dict:
        # short_name es la clave estable que usan el CSV y la consola; se
        # normaliza a minúsculas para que "FP-2027" y "fp-2027" no convivan.
        # La unicidad la garantiza el índice UNIQUE de la tabla.
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                "INSERT INTO courses (name, short_name, year, period) VALUES (%s, %s, %s, %s) RETURNING id",
                (name.strip(), short_name.strip().lower(), year, period),
            )
            course_id = cur.fetchone()[0]
        return self.get_course_by_id(course_id)

    def update_course(self, course_id: int, name: str, year: int, period: str) -> Optional[Dict]:
        """Cambia nombre y período (el nombre corto no cambia: lo usa el CSV)."""
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute("UPDATE courses SET name = %s, year = %s, period = %s WHERE id = %s",
                        (name.strip(), year, period, course_id))
            if cur.rowcount == 0:
                return None
        return self.get_course_by_id(course_id)

    def set_course_archived(self, course_id: int, archived: bool) -> Optional[Dict]:
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                "UPDATE courses SET archived_at = CASE WHEN %s THEN COALESCE(archived_at, CURRENT_TIMESTAMP) "
                "ELSE NULL END WHERE id = %s",
                (bool(archived), course_id),
            )
            if cur.rowcount == 0:
                return None
        return self.get_course_by_id(course_id)

    def get_course_by_id(self, course_id: int) -> Optional[Dict]:
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(f"SELECT {COURSE_COLUMNS} FROM courses c WHERE c.id = %s", (course_id,))
            row = cur.fetchone()
        return _course(row) if row else None

    def get_course_by_short_name(self, short_name: str) -> Optional[Dict]:
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(f"SELECT {COURSE_COLUMNS} FROM courses c WHERE LOWER(c.short_name) = %s",
                        (short_name.strip().lower(),))
            row = cur.fetchone()
        return _course(row) if row else None

    def list_courses(self) -> List[Dict]:
        # Para cada curso se resuelven docentes y cantidad de estudiantes con
        # consultas adicionales. Es aceptable porque la cantidad de cursos es
        # chica y solo lo usa el panel de administración. Primero los activos,
        # del período más reciente al más viejo.
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(f"SELECT {COURSE_COLUMNS} FROM courses c "
                        "ORDER BY (c.archived_at IS NOT NULL), c.year DESC, c.name ASC")
            rows = cur.fetchall()
        courses = []
        for row in rows:
            course = _course(row)
            course["teachers"] = self.list_teachers_in_course(course["id"])
            course["students_count"] = self.count_students_in_course(course["id"])
            courses.append(course)
        return courses

    def get_course_detail(self, course_id: int) -> Optional[Dict]:
        course = self.get_course_by_id(course_id)
        if not course:
            return None
        course["teachers"] = self.list_teachers_in_course(course_id)
        course["students"] = self.list_students_in_course(course_id)
        course["students_count"] = len(course["students"])
        course["codes"] = self.list_course_codes(course_id)
        return course

    def list_course_names_for_user(self, user_id: int) -> List[str]:
        # UNION (no UNION ALL) elimina duplicados si el usuario fuera alumno y
        # docente del mismo curso. Solo cursos activos.
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute("""
                SELECT c.name FROM courses c
                JOIN course_students cs ON cs.course_id = c.id
                WHERE cs.user_id = %s AND c.archived_at IS NULL
                UNION
                SELECT c.name FROM courses c
                JOIN course_teachers ct ON ct.course_id = c.id
                WHERE ct.user_id = %s AND c.archived_at IS NULL
                ORDER BY name ASC
            """, (user_id, user_id))
            return [row[0] for row in cur.fetchall()]

    # ----------------------------------------------------------------
    # Integrantes
    # ----------------------------------------------------------------
    def list_students_in_course(self, course_id: int) -> List[Dict]:
        """Estudiantes del curso con la fecha de su último ingreso exitoso."""
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute("""
                SELECT u.id, u.username, u.email,
                       (SELECT MAX(lh.login_at) FROM login_history lh
                        WHERE lh.user_id = u.id AND lh.success = 1) AS last_login,
                       cs.course_code_id IS NOT NULL AS by_code
                FROM users u
                JOIN course_students cs ON cs.user_id = u.id
                WHERE cs.course_id = %s
                ORDER BY u.username ASC
            """, (course_id,))
            return [
                {"id": r[0], "username": r[1], "email": r[2],
                 "last_login": str(r[3]) if r[3] is not None else None,
                 "joined_with_code": bool(r[4])}
                for r in cur.fetchall()
            ]

    def count_students_in_course(self, course_id: int) -> int:
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute("SELECT COUNT(*) FROM course_students WHERE course_id = %s", (course_id,))
            return int(cur.fetchone()[0])

    def list_teachers_in_course(self, course_id: int) -> List[Dict]:
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute("""
                SELECT u.id, u.username, u.email FROM users u
                JOIN course_teachers ct ON ct.user_id = u.id
                WHERE ct.course_id = %s
                ORDER BY u.username ASC
            """, (course_id,))
            return [{"id": r[0], "username": r[1], "email": r[2]} for r in cur.fetchall()]

    def list_students_not_in_course(self, course_id: int) -> List[Dict]:
        """Estudiantes que todavía no están en el curso (para inscribirlos)."""
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute("""
                SELECT u.id, u.username, u.email
                FROM users u
                WHERE u.role = 'student'
                  AND NOT EXISTS (
                      SELECT 1 FROM course_students cs WHERE cs.user_id = u.id AND cs.course_id = %s
                  )
                ORDER BY u.username ASC
            """, (course_id,))
            return [{"id": r[0], "username": r[1], "email": r[2]} for r in cur.fetchall()]

    def is_student_in_course(self, course_id: int, user_id: int) -> bool:
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute("SELECT 1 FROM course_students WHERE course_id = %s AND user_id = %s",
                        (course_id, user_id))
            return cur.fetchone() is not None

    def add_student_to_course(self, course_id: int, user_id: int,
                              course_code_id: Optional[int] = None) -> bool:
        """Inscribe al estudiante. False si ya estaba en ese curso."""
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute("""
                INSERT INTO course_students (course_id, user_id, course_code_id)
                VALUES (%s, %s, %s)
                ON CONFLICT (course_id, user_id) DO NOTHING
            """, (course_id, user_id, course_code_id))
            return cur.rowcount > 0

    def remove_student_from_course(self, course_id: int, user_id: int) -> bool:
        """Quita a un estudiante del curso y elimina lo que compartió con ese
        curso (sus archivos compartidos con otros cursos siguen)."""
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute("DELETE FROM course_students WHERE course_id = %s AND user_id = %s",
                        (course_id, user_id))
            removed = cur.rowcount > 0
            # Los docentes del curso no deben seguir viendo sus archivos. Se
            # hace en la misma transacción que la baja de la inscripción.
            if removed:
                cur.execute("DELETE FROM shared_files WHERE student_id = %s AND course_id = %s",
                            (user_id, course_id))
            return removed

    def add_teacher_to_course(self, course_id: int, user_id: int) -> bool:
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute("""
                INSERT INTO course_teachers (course_id, user_id)
                VALUES (%s, %s)
                ON CONFLICT (course_id, user_id) DO NOTHING
            """, (course_id, user_id))
            return cur.rowcount > 0

    def remove_teacher_from_course(self, course_id: int, user_id: int) -> bool:
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute("DELETE FROM course_teachers WHERE course_id = %s AND user_id = %s",
                        (course_id, user_id))
            return cur.rowcount > 0

    # ----------------------------------------------------------------
    # Vistas de docentes y estudiantes
    # ----------------------------------------------------------------
    def teacher_course_for_student(self, teacher_id: int, student_id: int) -> Optional[Dict]:
        """Un curso **activo** que el docente dicta y en el que está el
        estudiante (o None).

        Es el control de autorización para que un docente restablezca la
        contraseña de un alumno: deben compartir un curso no archivado y el
        objetivo debe seguir siendo estudiante.
        """
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(f"""
                SELECT {COURSE_COLUMNS} FROM courses c
                JOIN course_students cs ON cs.course_id = c.id
                JOIN course_teachers ct ON ct.course_id = c.id
                JOIN users u ON u.id = cs.user_id
                WHERE cs.user_id = %s AND ct.user_id = %s AND u.role = 'student'
                  AND c.archived_at IS NULL
                ORDER BY c.id ASC
                LIMIT 1
            """, (student_id, teacher_id))
            row = cur.fetchone()
        return _course(row) if row else None

    def list_courses_for_teacher(self, user_id: int) -> List[Dict]:
        """Cursos del docente (activos primero) con sus estudiantes y el último
        ingreso de cada uno."""
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(f"""
                SELECT {COURSE_COLUMNS} FROM courses c
                JOIN course_teachers ct ON ct.course_id = c.id
                WHERE ct.user_id = %s
                ORDER BY (c.archived_at IS NOT NULL), c.year DESC, c.name ASC
            """, (user_id,))
            rows = cur.fetchall()
        courses = []
        for row in rows:
            course = _course(row)
            course["students"] = self.list_students_in_course(course["id"])
            courses.append(course)
        return courses

    def list_courses_for_student(self, user_id: int) -> List[Dict]:
        """Cursos del estudiante (activos primero) con sus docentes, para que
        sepa a quién pedirle ayuda."""
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(f"""
                SELECT {COURSE_COLUMNS} FROM courses c
                JOIN course_students cs ON cs.course_id = c.id
                WHERE cs.user_id = %s
                ORDER BY (c.archived_at IS NOT NULL), c.year DESC, c.name ASC
            """, (user_id,))
            rows = cur.fetchall()
        courses = []
        for row in rows:
            course = _course(row)
            course["teachers"] = self.list_teachers_in_course(course["id"])
            courses.append(course)
        return courses

    def list_active_courses_for_student(self, user_id: int) -> List[Dict]:
        """Cursos no archivados del estudiante (con los que puede compartir)."""
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(f"""
                SELECT {COURSE_COLUMNS} FROM courses c
                JOIN course_students cs ON cs.course_id = c.id
                WHERE cs.user_id = %s AND c.archived_at IS NULL
                ORDER BY c.year DESC, c.name ASC
            """, (user_id,))
            return [_course(r) for r in cur.fetchall()]

    # ----------------------------------------------------------------
    # Códigos de curso
    # ----------------------------------------------------------------
    def list_course_codes(self, course_id: int) -> List[Dict]:
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                "SELECT id, course_id, code, description, active, expires_at, max_uses, uses, "
                "created_at, created_by FROM course_codes WHERE course_id = %s "
                "ORDER BY created_at DESC, id DESC",
                (course_id,),
            )
            rows = cur.fetchall()
        return [
            {
                "id": r[0], "course_id": r[1], "code": r[2], "description": r[3], "active": bool(r[4]),
                "expires_at": str(r[5]) if r[5] is not None else None,
                "max_uses": r[6], "uses": r[7], "created_at": str(r[8]), "created_by": r[9],
            }
            for r in rows
        ]

    def create_course_code(self, course_id: int, code: str, description: str = "",
                           expires_at: Optional[datetime.datetime] = None,
                           max_uses: Optional[int] = None,
                           created_by: Optional[str] = None) -> bool:
        """Crea un código (se guarda en mayúsculas). False si ya existe, también
        como código de app: se ingresan en el mismo campo."""
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute("SELECT 1 FROM app_access_codes WHERE code = %s", (code.strip().upper(),))
            if cur.fetchone():
                return False
            cur.execute(
                "INSERT INTO course_codes (course_id, code, description, expires_at, max_uses, created_by) "
                "VALUES (%s, %s, %s, %s, %s, %s) ON CONFLICT (code) DO NOTHING",
                (course_id, code.strip().upper(), (description or "")[:256], expires_at, max_uses,
                 created_by),
            )
            return cur.rowcount > 0

    def set_course_code_active(self, code_id: int, active: bool) -> Optional[Dict]:
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute("UPDATE course_codes SET active = %s WHERE id = %s RETURNING course_id, code",
                        (bool(active), code_id))
            row = cur.fetchone()
        return {"course_id": row[0], "code": row[1]} if row else None

    def user_has_courses(self, user_id: int) -> bool:
        """Si la cuenta está en algún curso, como estudiante o docente (también
        archivado: lo sigue consultando). Sin cursos, la interfaz no muestra
        nada de cursos."""
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                "SELECT EXISTS (SELECT 1 FROM course_students WHERE user_id = %s) "
                "OR EXISTS (SELECT 1 FROM course_teachers WHERE user_id = %s)",
                (user_id, user_id),
            )
            return bool(cur.fetchone()[0])

    def redeem_course_code(self, user_id: int, code: str) -> Dict:
        """Suma al estudiante al curso del código y cuenta un uso.

        Devuelve ``{"course": {...}, "already": bool}``. Si ya estaba en el
        curso no se consume el código. Lanza ``CourseCodeError`` si el código
        no existe, no está vigente o el curso está archivado.
        """
        norm = (code or "").strip().upper()
        if not norm or len(norm) > 64:
            raise CourseCodeError("El código no es válido.")
        with self.connection() as conn:
            cur = conn.cursor()
            # FOR UPDATE: dos canjes simultáneos no pueden superar el cupo.
            cur.execute(
                "SELECT id, course_id, active, expires_at, max_uses, uses FROM course_codes "
                "WHERE code = %s FOR UPDATE",
                (norm,),
            )
            row = cur.fetchone()
            if not row:
                raise CourseCodeError("El código no es válido.", not_found=True)
            code_id, course_id, active, expires_at, max_uses, uses = row
            cur.execute(f"SELECT {COURSE_COLUMNS} FROM courses c WHERE c.id = %s", (course_id,))
            course = _course(cur.fetchone())
            if not active or course["archived"]:
                raise CourseCodeError("Este código ya no está activo.")
            if expires_at is not None and expires_at <= clock.now():
                raise CourseCodeError("Este código venció.")
            cur.execute("SELECT 1 FROM course_students WHERE course_id = %s AND user_id = %s",
                        (course_id, user_id))
            if cur.fetchone():
                return {"course": course, "already": True}
            if max_uses is not None and uses >= max_uses:
                raise CourseCodeError("Este código alcanzó su límite de usos.")
            cur.execute(
                "INSERT INTO course_students (course_id, user_id, course_code_id) VALUES (%s, %s, %s)",
                (course_id, user_id, code_id),
            )
            cur.execute("UPDATE course_codes SET uses = uses + 1 WHERE id = %s", (code_id,))
            return {"course": course, "already": False}
