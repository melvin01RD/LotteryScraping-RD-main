"""Validación explícita del destino antes de preparar una operación en Neon QA.

El hostname esperado debe obtenerse independientemente en la consola de Neon;
esta función no demuestra por sí sola que la rama sea la correcta.
"""
from urllib.parse import urlsplit
import re


class QAIsolationError(ValueError):
    """Error sanitizado de configuración de QA."""


def _host(url):
    try:
        parts = urlsplit(url or '')
        hostname = (parts.hostname or '').lower().rstrip('.')
        if (parts.scheme not in ('postgres', 'postgresql') or not parts.username
                or not parts.password or parts.path != '/neondb'
                or parts.port not in (None, 5432)
                or not re.fullmatch(r'ep-[a-z0-9-]+(?:\.[a-z0-9-]+)+\.aws\.neon\.tech', hostname)):
            raise ValueError
        return hostname
    except (ValueError, TypeError):
        raise QAIsolationError('URL de base de datos ausente o inválida') from None


def _direct(host):
    first, rest = host.split('.', 1)
    return first.removesuffix('-pooler') + '.' + rest


def validate_qa_destination(qa_url, production_url, verified_qa_hostname, *, allow_pooler=False):
    """Requiere dos URLs válidas y un hostname QA verificado por separado.

    No abre conexiones, no escribe y no utiliza DATABASE_URL como fallback.
    El llamador sigue obligado a validar esquema, permisos y línea base.
    """
    qa_host = _host(qa_url)
    production_host = _host(production_url)
    expected = (verified_qa_hostname or '').strip().lower().rstrip('.')
    if not expected or qa_host != expected:
        raise QAIsolationError('El hostname QA no coincide con el verificado independientemente')
    if qa_host != _direct(qa_host) and not allow_pooler:
        raise QAIsolationError('La conexión QA debe usar el endpoint directo')
    if _direct(qa_host) == _direct(production_host):
        raise QAIsolationError('Los endpoints QA y producción no están aislados')
    return qa_url
