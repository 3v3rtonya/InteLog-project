"""
limiter.py - Shared SlowAPI rate-limiter instance.

Imported by both main.py and auth.py to avoid circular imports.
"""
from slowapi import Limiter
from slowapi.util import get_remote_address

limiter = Limiter(key_func=get_remote_address, default_limits=["200/minute"])
