"""
Hora de la plataforma (``config.TIMEZONE``).

La base guarda las fechas como ``timestamptz`` y cada conexión usa la zona de
la plataforma, así que devuelve fechas con zona: para compararlas, usar
``now()`` (con zona), nunca ``datetime.now()`` a secas.
"""
import datetime

from backend import config


def now() -> datetime.datetime:
    """Ahora, con la zona de la plataforma."""
    return datetime.datetime.now(config.TZINFO)


def today() -> datetime.date:
    """Fecha de hoy en la zona de la plataforma."""
    return now().date()


def local(value: datetime.datetime) -> datetime.datetime:
    """Una fecha sin zona, entendida en la zona de la plataforma."""
    return value.replace(tzinfo=config.TZINFO) if value.tzinfo is None else value
