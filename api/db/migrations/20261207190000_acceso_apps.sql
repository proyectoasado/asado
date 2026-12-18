-- migrate:up

-- ---------------------------------------------------------------------
-- Ninguna app nace habilitada: una
-- app se habilita con un código de acceso o desde la administración. Deja
-- de existir el ajuste "exige código" por app, que decidía cuáles se
-- habilitaban solas en las cuentas nuevas. Las cuentas existentes conservan
-- las apps que ya tienen (user_apps no cambia).
-- ---------------------------------------------------------------------
DELETE FROM platform_settings WHERE key = 'apps_requiring_code';

-- migrate:down

-- Vuelve el ajuste, sin apps que exijan código (como estaba al crearlo).
INSERT INTO platform_settings (key, value) VALUES ('apps_requiring_code', '[]')
ON CONFLICT (key) DO NOTHING;
