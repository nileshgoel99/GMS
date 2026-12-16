"""Indent numbers are IND/YY-YY/NNN for the Indian fiscal year (April–March)."""
from datetime import date

from .models import Indent


def fiscal_year_label(today=None):
    today = today or date.today()
    if today.month >= 4:
        start, end = today.year, today.year + 1
    else:
        start, end = today.year - 1, today.year
    return f'{str(start)[-2:]}-{str(end)[-2:]}'


def next_indent_number(today=None):
    """Next unused indent number. A missing earlier number must not reuse a later one."""
    label = fiscal_year_label(today)
    prefix = f'IND/{label}/'
    highest = 0
    for number in Indent.objects.filter(indent_number__startswith=prefix).values_list('indent_number', flat=True):
        suffix = str(number)[len(prefix):]
        if suffix.isdigit():
            highest = max(highest, int(suffix))
    seq = highest + 1
    while True:
        candidate = f'{prefix}{seq:03d}'
        if not Indent.objects.filter(indent_number=candidate).exists():
            return candidate
        seq += 1
