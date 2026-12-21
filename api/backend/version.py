"""Versión de la API.

Se mantiene igual a la del sistema (archivo VERSION en la raíz del repositorio)
y a la del frontend (frontend/package.json); scripts/pruebas.sh verifica que
coincidan. La versión del esquema de la base la dan las migraciones de dbmate
(api/db/migrations/).
"""

__version__ = "0.1.1"
