"""Buyer-order value received in each of the last 12 months, in US dollars."""

import json
import time
from datetime import date
from decimal import Decimal, InvalidOperation
from urllib.error import URLError
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

from django.db.models import Count, Sum
from django.db.models.functions import TruncMonth
from django.utils import timezone

from .models import BuyerPO

IST = ZoneInfo('Asia/Kolkata')
MONTH_LABELS = ('Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec')
MONEY = Decimal('0.01')
FRANKFURTER_USD_INR = 'https://api.frankfurter.dev/v2/rate/USD/INR'
RATE_CACHE_SECONDS = 60 * 60
_RATE_CACHE = {'expires': 0, 'payload': None}


def _shift_month(year, month, delta):
    index = year * 12 + (month - 1) + delta
    return index // 12, index % 12 + 1


def _as_date(value):
    if hasattr(value, 'date') and not isinstance(value, date):
        return value.date()
    return value


def _money(value):
    return f'{Decimal(value or 0).quantize(MONEY)}'


def _rate_text(value):
    text = format(Decimal(str(value)), 'f')
    if '.' in text:
        text = text.rstrip('0').rstrip('.')
    return text or '0'


def clear_usd_inr_cache():
    _RATE_CACHE['expires'] = 0
    _RATE_CACHE['payload'] = None


def usd_inr_rate():
    """Current rupees per one US dollar, from Frankfurter. Cached for an hour."""
    now = time.time()
    if _RATE_CACHE['payload'] and _RATE_CACHE['expires'] > now:
        return _RATE_CACHE['payload']

    request = Request(
        FRANKFURTER_USD_INR,
        headers={'Accept': 'application/json', 'User-Agent': 'WeaveCore'},
    )
    try:
        with urlopen(request, timeout=8) as response:
            body = json.loads(response.read().decode())
        rate = Decimal(str(body['rate']))
        if rate <= 0:
            raise ValueError('rate')
        payload = {
            'date': str(body.get('date') or ''),
            'base': 'USD',
            'quote': 'INR',
            'rate': _rate_text(rate),
        }
    except (URLError, TimeoutError, json.JSONDecodeError, InvalidOperation, ValueError, OSError, KeyError):
        return _RATE_CACHE['payload']

    _RATE_CACHE['payload'] = payload
    _RATE_CACHE['expires'] = now + RATE_CACHE_SECONDS
    return payload


def _inr_to_usd(amount, rate):
    if not rate or rate <= 0:
        return Decimal('0')
    return (Decimal(amount or 0) / rate).quantize(MONEY)


def monthly_order_receipts(today=None, rate=None):
    """USD value of buyer POs by po_date. INR is converted at the current USD rate."""
    today = today or timezone.now().astimezone(IST).date()
    start_year, start_month = _shift_month(today.year, today.month, -11)
    end_year, end_month = _shift_month(today.year, today.month, 1)
    start = date(start_year, start_month, 1)
    end = date(end_year, end_month, 1)

    if rate is None:
        rate = usd_inr_rate()
    rate_value = None
    if rate and rate.get('rate'):
        try:
            rate_value = Decimal(str(rate['rate']))
        except (InvalidOperation, ValueError):
            rate_value = None
            rate = None
        if rate_value is not None and rate_value <= 0:
            rate_value = None
            rate = None

    rows = (
        BuyerPO.objects
        .exclude(status='CANCELLED')
        .filter(po_date__gte=start, po_date__lt=end)
        .annotate(month=TruncMonth('po_date'))
        .values('month', 'currency')
        .annotate(value=Sum('total_value'), orders=Count('id'))
    )

    buckets = {}
    for row in rows:
        month_date = _as_date(row['month'])
        if month_date is None:
            continue
        currency = (row['currency'] or 'USD').strip().upper() or 'USD'
        buckets[(month_date.year, month_date.month, currency)] = {
            'value': row['value'] or 0,
            'orders': row['orders'] or 0,
        }

    months = []
    year, month = start_year, start_month
    for _ in range(12):
        usd_bucket = buckets.get((year, month, 'USD'), {})
        inr_bucket = buckets.get((year, month, 'INR'), {})
        usd_value = Decimal(usd_bucket.get('value') or 0)
        inr_value = Decimal(inr_bucket.get('value') or 0)
        inr_usd = _inr_to_usd(inr_value, rate_value)
        months.append({
            'key': f'{year:04d}-{month:02d}',
            'label': MONTH_LABELS[month - 1],
            'year': year,
            'value': _money(usd_value + inr_usd),
            'usd': _money(usd_value),
            'inr': _money(inr_value),
            'inr_usd': _money(inr_usd),
            'count': int(usd_bucket.get('orders') or 0) + int(inr_bucket.get('orders') or 0),
        })
        year, month = _shift_month(year, month, 1)

    return {'currency': 'USD', 'rate': rate, 'months': months}
