-- migrate:up

-- ---------------------------------------------------------------------
-- Los cursos pasan a ser de la plataforma asado, como agrupamiento de
-- docentes y estudiantes (no habilitan apps).
-- ---------------------------------------------------------------------

-- Un estudiante puede estar en varios cursos (por ejemplo, Programación y
-- Bases de Datos). La unicidad por curso la sigue dando UNIQUE(course_id, user_id).
DROP INDEX IF EXISTS idx_course_students_user;
CREATE INDEX idx_course_students_user ON course_students (user_id);
CREATE INDEX idx_course_teachers_user ON course_teachers (user_id);

-- Período lectivo y archivo. Los cursos existentes toman el año en que se
-- crearon y el período "anual"; el administrador puede corregirlos.
ALTER TABLE courses ADD COLUMN year SMALLINT;
ALTER TABLE courses ADD COLUMN period VARCHAR(16);
UPDATE courses SET year = EXTRACT(YEAR FROM COALESCE(created_at, CURRENT_TIMESTAMP))::SMALLINT,
                   period = 'anual';
ALTER TABLE courses ALTER COLUMN year SET NOT NULL;
ALTER TABLE courses ALTER COLUMN period SET NOT NULL;
ALTER TABLE courses ADD CONSTRAINT courses_year_check CHECK (year BETWEEN 2000 AND 2100);
ALTER TABLE courses ADD CONSTRAINT courses_period_check CHECK (
    period IN ('anual', '1c', '2c', '1t', '2t', '3t', 'verano', 'invierno')
);
-- Curso archivado: el docente lo consulta en solo lectura, no se comparten
-- archivos nuevos y sus códigos dejan de funcionar.
ALTER TABLE courses ADD COLUMN archived_at TIMESTAMP NULL;

-- ---------------------------------------------------------------------
-- Códigos de curso: el estudiante se suma solo a un curso. Los maneja
-- únicamente el administrador; tienen cupo y vencimiento opcionales (por
-- defecto, el fin del período del curso). No se borran: se desactivan.
-- ---------------------------------------------------------------------
CREATE TABLE course_codes (
    id SERIAL PRIMARY KEY,
    course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    code VARCHAR(64) UNIQUE NOT NULL,
    description VARCHAR(256) NOT NULL DEFAULT '',
    active BOOLEAN NOT NULL DEFAULT TRUE,
    expires_at TIMESTAMP NULL,
    max_uses INTEGER NULL,
    uses INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_by VARCHAR(64)
);
CREATE INDEX course_codes_course_idx ON course_codes (course_id);

-- Con qué código se sumó cada estudiante (NULL: lo inscribió el administrador).
ALTER TABLE course_students ADD COLUMN course_code_id INTEGER
    REFERENCES course_codes(id) ON DELETE SET NULL;

-- ---------------------------------------------------------------------
-- Archivos compartidos (IDE): el estudiante elige con qué curso comparte,
-- así que una ruta puede estar compartida con varios cursos.
-- ---------------------------------------------------------------------
ALTER TABLE shared_files DROP CONSTRAINT IF EXISTS shared_files_student_id_path_key;
ALTER TABLE shared_files ADD CONSTRAINT shared_files_student_path_course_key
    UNIQUE (student_id, path, course_id);

-- migrate:down

-- Al volver a "un curso por estudiante" se conserva la inscripción más
-- antigua de cada uno y, por archivo, la compartición más antigua.
DELETE FROM shared_files a USING shared_files b
WHERE a.student_id = b.student_id AND a.path = b.path AND a.id > b.id;
ALTER TABLE shared_files DROP CONSTRAINT shared_files_student_path_course_key;
ALTER TABLE shared_files ADD CONSTRAINT shared_files_student_id_path_key UNIQUE (student_id, path);

ALTER TABLE course_students DROP COLUMN course_code_id;
DROP TABLE course_codes;

ALTER TABLE courses DROP COLUMN archived_at;
ALTER TABLE courses DROP CONSTRAINT courses_period_check;
ALTER TABLE courses DROP CONSTRAINT courses_year_check;
ALTER TABLE courses DROP COLUMN period;
ALTER TABLE courses DROP COLUMN year;

DROP INDEX idx_course_teachers_user;
DROP INDEX idx_course_students_user;
DELETE FROM course_students a USING course_students b
WHERE a.user_id = b.user_id AND a.ctid > b.ctid;
CREATE UNIQUE INDEX idx_course_students_user ON course_students (user_id);
