-- migrate:up

-- ---------------------------------------------------------------------
-- Soporte: categorías para consultas sobre Pampero SQL y el Visualizador
-- Algoritmos y Estructuras. "consulta" sigue siendo la del IDE Online C23.
-- ---------------------------------------------------------------------
ALTER TABLE support_tickets DROP CONSTRAINT support_tickets_category_check;
ALTER TABLE support_tickets ADD CONSTRAINT support_tickets_category_check
    CHECK (category IN ('bloqueo', 'cuenta', 'consulta', 'pampero', 'visualizador', 'otro'));

-- migrate:down

-- Las consultas de las apps nuevas pasan a "otro" para poder volver atrás.
UPDATE support_tickets SET category = 'otro' WHERE category IN ('pampero', 'visualizador');
ALTER TABLE support_tickets DROP CONSTRAINT support_tickets_category_check;
ALTER TABLE support_tickets ADD CONSTRAINT support_tickets_category_check
    CHECK (category IN ('bloqueo', 'cuenta', 'consulta', 'otro'));
