"""Cấu hình giới hạn lượt gọi cho các endpoint API."""

from slowapi import Limiter
from slowapi.util import get_remote_address


limiter = Limiter(key_func=get_remote_address)
