"""
Gestión de usuarios, roles, contraseñas e historial de inicios de sesión.
"""

from typing import Dict, List, Optional

from backend.security import (
    burn_password_check,
    hash_password,
    password_needs_rehash,
    verify_password,
)

# Roles disponibles. Todos los usuarios nuevos son estudiantes salvo que un
# administrador indique otro rol, o que ingresen como invitados volátiles.
VALID_ROLES = ("student", "teacher", "admin", "guest")
DEFAULT_ROLE = "student"


class UsersMixin:
    # ----------------------------------------------------------------
    # Alta y consulta
    # ----------------------------------------------------------------
    @staticmethod
    def _insert_user(cur, username: str, email: str, password: str, role: str,
                     registration_code_id: Optional[int] = None, apps=()) -> int:
        # Defensa en profundidad: aunque los handlers ya validan el rol, aquí
        # se vuelve a comprobar contra la lista blanca. Un valor inesperado
        # cae a 'student' en lugar de guardarse.
        if role not in VALID_ROLES:
            role = DEFAULT_ROLE
        # El hash se calcula fuera de SQL (PBKDF2 es costoso en CPU).
        pwd_hash, salt = hash_password(password)
        cur.execute(
            "INSERT INTO users (username, email, password_hash, salt, role, registration_code_id) "
            "VALUES (%s, %s, %s, %s, %s, %s) RETURNING id",
            (username, email, pwd_hash, salt, role, registration_code_id),
        )
        user_id = cur.fetchone()[0]
        # Toda cuenta nace con Soporte y con las apps que eligió el
        # administrador (ninguna por defecto). Los invitados no tienen cuenta
        # de la plataforma: entran directo a la app de su código.
        if role != "guest":
            from backend.database.platform import PlatformMixin
            PlatformMixin._enable_initial_apps(cur, user_id, apps)
        return user_id

    def create_user(self, username: str, email: str, password: str,
                    role: str = DEFAULT_ROLE, apps=()) -> Optional[Dict]:
        with self.connection() as conn:
            # El cursor se crea dentro de la transacción: si el INSERT falla
            # (por ejemplo por username duplicado) se hace rollback y no queda
            # un usuario a medias.
            user_id = self._insert_user(conn.cursor(), username, email, password, role, apps=apps)

        # Crear carpeta de plantillas y archivos por defecto
        # (en su propia transacción, después de confirmar el alta).
        self.recreate_templates(user_id)
        return self.get_user_by_id(user_id)

    def register_user_with_code(self, username: str, email: str, password: str,
                                code: Optional[str], email_verified: bool = True) -> Optional[Dict]:
        """Registra una cuenta de la plataforma (rol estudiante).

        Con ``code``, el código se valida y se descuenta en la misma
        transacción que el alta (con bloqueo de fila), así un código con cupo
        no se puede usar más veces de las permitidas; devuelve None si no es
        válido. Sin ``code`` (registro sin código habilitado en el panel) la
        cuenta se crea igual.
        """
        with self.connection() as conn:
            cur = conn.cursor()
            # _consume_registration_code hace SELECT ... FOR UPDATE y suma el
            # uso en la MISMA transacción que el alta: si el INSERT del usuario
            # falla, el uso también se revierte.
            code_id = None
            if code:
                code_id = self._consume_registration_code(cur, code)
                if code_id is None:
                    return None
            user_id = self._insert_user(cur, username, email, password, DEFAULT_ROLE, code_id)
            if not email_verified:
                # Con mails activos, la cuenta espera la confirmación del email.
                cur.execute("UPDATE users SET email_verified = FALSE WHERE id = %s", (user_id,))

        self.recreate_templates(user_id)
        return self.get_user_by_id(user_id)

    def delete_user(self, user_id: int) -> bool:
        """Elimina una cuenta. Sus archivos y vínculos se borran en cascada
        (ON DELETE CASCADE) y la auditoría queda con user_id NULL."""
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute("DELETE FROM users WHERE id = %s", (user_id,))
            return cur.rowcount > 0

    def get_user_by_username(self, username: str) -> Optional[Dict]:
        """Busca por nombre de usuario o email (incluye hash y salt)."""
        # Se acepta cualquiera de los dos identificadores en el mismo campo de
        # login. Devuelve el hash y el salt porque lo usa authenticate_user;
        # los handlers deben quitar esas claves antes de responder al cliente.
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                f"SELECT id, username, email, password_hash, salt, role, email_verified FROM users "
                f"WHERE username = %s OR email = %s",
                (username, username),
            )
            row = cur.fetchone()
        if not row:
            return None
        return {
            "id": row[0],
            "username": row[1],
            "email": row[2],
            "password_hash": row[3],
            "salt": row[4],
            "role": row[5] or DEFAULT_ROLE,
            "email_verified": bool(row[6]),
        }

    def get_user_by_email(self, email: str) -> Optional[Dict]:
        # Búsqueda insensible a mayúsculas: el email se normaliza a minúsculas
        # al registrarse, pero puede venir de un CSV con otro formato.
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                "SELECT id, username, email, role FROM users WHERE LOWER(email) = LOWER(%s)",
                ((email or "").strip(),),
            )
            row = cur.fetchone()
        if not row:
            return None
        return {"id": row[0], "username": row[1], "email": row[2], "role": row[3] or DEFAULT_ROLE}

    def get_user_by_id(self, user_id: int) -> Optional[Dict]:
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(f"SELECT id, username, email, role FROM users WHERE id = %s", (user_id,))
            row = cur.fetchone()
        if not row:
            return None
        return {"id": row[0], "username": row[1], "email": row[2], "role": row[3] or DEFAULT_ROLE}

    def count_users_with_role(self, role: str) -> int:
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(f"SELECT COUNT(*) FROM users WHERE role = %s", (role,))
            return int(cur.fetchone()[0])

    def list_users(self, search: str = "", role: str = "") -> List[Dict]:
        # Filtros opcionales combinados con AND. El texto de búsqueda se pasa
        # como parámetro y se envuelve en %...% para LIKE; nunca se interpola
        # en el SQL.
        search = (search or "").strip().lower()
        role = (role or "").strip().lower()

        conditions = []
        params: List = []
        if search:
            # LOWER(...) para que la búsqueda sea insensible a mayúsculas.
            conditions.append(f"(LOWER(u.username) LIKE %s OR LOWER(u.email) LIKE %s)")
            like_value = f"%{search}%"
            params.extend([like_value, like_value])
        if role:
            conditions.append(f"u.role = %s")
            params.append(role)

        where_clause = f"WHERE {' AND '.join(conditions)}" if conditions else ""
        with self.connection() as conn:
            cur = conn.cursor()
            # La subconsulta trae el último login exitoso; se resuelve por
            # usuario y usa el índice (user_id, login_at).
            cur.execute(f"""
                SELECT u.id, u.username, u.email, u.role, u.created_at, u.email_verified,
                       (SELECT MAX(lh.login_at)
                        FROM login_history lh
                        WHERE lh.user_id = u.id AND lh.success = 1) AS last_login
                FROM users u
                {where_clause}
                ORDER BY u.role ASC, u.username ASC
            """, tuple(params))
            rows = cur.fetchall()

        return [
            {
                "id": r[0],
                "username": r[1],
                "email": r[2],
                "role": r[3] or DEFAULT_ROLE,
                "created_at": str(r[4]),
                "email_verified": bool(r[5]),
                "last_login": str(r[6]) if r[6] is not None else None,
                "courses": self.list_course_names_for_user(r[0]),
            }
            for r in rows
        ]

    def user_identity_in_use(self, username: str, email: str,
                             exclude_user_id: Optional[int] = None) -> bool:
        # Comprueba las cuatro combinaciones cruzadas: el username no puede
        # coincidir con otro username ni con el email de otra cuenta (y el
        # email tampoco con un username ajeno), porque el login acepta ambos.
        query = f"SELECT id FROM users WHERE (username = %s OR email = %s OR username = %s OR email = %s)"
        params: List = [username, username, email, email]
        if exclude_user_id is not None:
            query += f" AND id <> %s"
            params.append(exclude_user_id)
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(query, tuple(params))
            return cur.fetchone() is not None

    def update_user(self, user_id: int, username: str, email: str, role: str) -> Optional[Dict]:
        """Actualiza los datos de un usuario.

        Si el rol cambia se eliminan sus inscripciones, asociaciones docentes
        y archivos compartidos para no dejar relaciones inconsistentes.
        """
        current = self.get_user_by_id(user_id)
        if not current:
            return None

        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                f"UPDATE users SET username = %s, email = %s, role = %s WHERE id = %s",
                (username, email, role, user_id),
            )
            # Al cambiar el rol, las relaciones del rol anterior dejan de ser
            # válidas (un docente convertido en alumno no debe seguir a cargo
            # de cursos). Se limpian en la misma transacción.
            if current.get("role") != role:
                cur.execute(f"DELETE FROM course_students WHERE user_id = %s", (user_id,))
                cur.execute(f"DELETE FROM course_teachers WHERE user_id = %s", (user_id,))
                cur.execute(f"DELETE FROM shared_files WHERE student_id = %s", (user_id,))

        return self.get_user_by_id(user_id)

    # ----------------------------------------------------------------
    # Contraseñas
    # ----------------------------------------------------------------
    def set_user_password(self, user_id: int, new_password: str) -> bool:
        pwd_hash, salt = hash_password(new_password)
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                f"UPDATE users SET password_hash = %s, salt = %s WHERE id = %s",
                (pwd_hash, salt, user_id),
            )
            return cur.rowcount > 0

    def authenticate_user(self, username_or_email: str, password: str) -> Optional[Dict]:
        user = self.get_user_by_username(username_or_email)
        if not user:
            # Usuario inexistente: se gasta el mismo tiempo de CPU que una
            # verificación real para no filtrar qué nombres existen.
            burn_password_check(password)
            return None
        if not verify_password(password, user["password_hash"], user["salt"]):
            return None
        if password_needs_rehash(user["password_hash"]):
            # Migrar hashes antiguos al algoritmo actual.
            # Se reutiliza la contraseña en claro solo en memoria y se
            # descarta: la respuesta no incluye hash ni salt.
            self.set_user_password(user["id"], password)
        return {"id": user["id"], "username": user["username"],
                "email": user["email"], "role": user["role"],
                "email_verified": user["email_verified"]}

    def change_password(self, user_id: int, current_password: str, new_password: str) -> bool:
        """Actualiza la contraseña solo si la contraseña actual es correcta."""
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(f"SELECT password_hash, salt FROM users WHERE id = %s", (user_id,))
            row = cur.fetchone()
        # La verificación se hace fuera de la transacción: no hace falta
        # mantener una conexión del pool bloqueada durante el PBKDF2.
        if not row or not verify_password(current_password, row[0], row[1]):
            return False
        return self.set_user_password(user_id, new_password)

    def verify_user_password(self, user_id: int, password: str) -> bool:
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(f"SELECT password_hash, salt FROM users WHERE id = %s", (user_id,))
            row = cur.fetchone()
        return bool(row) and verify_password(password, row[0], row[1])

    def record_password_reset(self, target: Dict, actor: Optional[Dict], actor_role: str,
                              course_id: Optional[int] = None, ip: str = "",
                              user_agent: str = "") -> None:
        """Deja constancia de un cambio de contraseña hecho por otra persona.

        ``actor`` es None cuando el cambio se hace desde la consola del
        servidor (./gestionar.sh).
        """
        with self.connection() as conn:
            cur = conn.cursor()
            # Se recortan los campos a la longitud de las columnas para que un
            # User-Agent o una IP absurdamente largos no hagan fallar el log
            # de auditoría (un fallo aquí no debe impedir el cambio de clave).
            cur.execute(
                """
                INSERT INTO password_reset_audit
                    (target_user_id, target_username, actor_user_id, actor_username,
                     actor_role, course_id, ip, user_agent)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    target["id"], target["username"][:64],
                    actor["id"] if actor else None,
                    (actor["username"] if actor else "consola")[:64],
                    actor_role[:16], course_id, (ip or "")[:64], (user_agent or "")[:512],
                ),
            )

    def list_password_resets(self, target_user_id: Optional[int] = None,
                             limit: int = 100) -> List[Dict]:
        where = "WHERE a.target_user_id = %s" if target_user_id is not None else ""
        params: List = [target_user_id] if target_user_id is not None else []
        params.append(int(limit))
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                f"""
                SELECT a.created_at, a.target_username, a.actor_username, a.actor_role,
                       c.short_name, a.ip
                FROM password_reset_audit a
                LEFT JOIN courses c ON c.id = a.course_id
                {where}
                ORDER BY a.created_at DESC, a.id DESC
                LIMIT %s
                """,
                tuple(params),
            )
            rows = cur.fetchall()
        return [
            {
                "created_at": str(r[0]),
                "target_username": r[1],
                "actor_username": r[2],
                "actor_role": r[3],
                "course": r[4],
                "ip": r[5] or "",
            }
            for r in rows
        ]

    # ----------------------------------------------------------------
    # Historial de inicios de sesión
    # ----------------------------------------------------------------
    def record_login(self, user_id: Optional[int], username: str,
                     ip: str = "", user_agent: str = "", success: bool = True) -> None:
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                f"""
                INSERT INTO login_history (user_id, username, ip, user_agent, success)
                VALUES (%s, %s, %s, %s, %s)
                """,
                ((user_id, (username or "")[:64].lower(), (ip or "")[:64],
                  (user_agent or "")[:512], 1 if success else 0)),
            )

    def list_login_history(self, user_id: int, limit: int = 50) -> List[Dict]:
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                f"""
                SELECT id, username, ip, user_agent, success, login_at
                FROM login_history
                WHERE user_id = %s
                ORDER BY login_at DESC, id DESC
                LIMIT %s
                """,
                (user_id, int(limit)),
            )
            rows = cur.fetchall()
        return [
            {
                "id": r[0],
                "username": r[1],
                "ip": r[2] or "",
                "user_agent": r[3] or "",
                "success": bool(r[4]),
                "login_at": str(r[5]),
            }
            for r in rows
        ]

    @staticmethod
    def _age_seconds_expr() -> str:
        # CURRENT_TIMESTAMP en una columna TIMESTAMP guarda la hora local de
        # la sesión, que coincide con LOCALTIMESTAMP.
        return "EXTRACT(EPOCH FROM (LOCALTIMESTAMP - login_at))"

    def _recent_attempts(self, column: str, value: str, window_seconds: int) -> List[tuple]:
        """Intentos (antigüedad_en_segundos, éxito) en la ventana, del más
        antiguo al más reciente."""
        age = self._age_seconds_expr()
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute(
                f"""
                SELECT {age} AS age, success FROM login_history
                WHERE {column} = %s AND {age} < %s
                ORDER BY login_at ASC, id ASC
                """,
                (value, window_seconds),
            )
            return [(float(r[0]), bool(r[1])) for r in cur.fetchall()]

    def recent_failed_logins_for_username(self, username: str, window_seconds: int) -> List[float]:
        """Antigüedad de los intentos fallidos posteriores al último ingreso
        exitoso del usuario dentro de la ventana."""
        failures: List[float] = []
        for age, success in self._recent_attempts("username", username.lower()[:64], window_seconds):
            # Un login exitoso reinicia el contador: los fallos anteriores ya
            # no cuentan para el bloqueo (evita castigar al usuario legítimo
            # que recordó su contraseña).
            if success:
                failures = []
            else:
                failures.append(age)
        return failures

    def recent_failed_logins_for_ip(self, ip: str, window_seconds: int) -> List[float]:
        return [
            age for age, success in self._recent_attempts("ip", ip[:64], window_seconds)
            if not success
        ]
