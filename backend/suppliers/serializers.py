from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from rest_framework import serializers

from .models import Supplier


def clean_email_list(value):
    if value is None:
        return []
    if isinstance(value, str):
        value = [part.strip() for part in value.replace(';', ',').split(',')]
    if not isinstance(value, list):
        raise serializers.ValidationError('Enter each email address separately.')
    cleaned = []
    seen = set()
    for item in value:
        address = str(item or '').strip()
        if not address:
            continue
        try:
            validate_email(address)
        except ValidationError:
            raise serializers.ValidationError(f'{address} is not a valid email address.')
        key = address.lower()
        if key in seen:
            continue
        seen.add(key)
        cleaned.append(address)
    return cleaned


class SupplierListSerializer(serializers.ModelSerializer):
    created_by_name = serializers.CharField(source='created_by.username', read_only=True)

    class Meta:
        model = Supplier
        fields = [
            'id', 'name', 'address', 'city', 'state_province', 'postal_code', 'country',
            'contact_person', 'email', 'emails', 'phone', 'website',
            'is_international', 'tax_id_type', 'gst', 'currency',
            'payment_terms', 'notes', 'supplies_in',
            'is_active', 'created_by_name', 'created_at',
        ]


class SupplierSerializer(serializers.ModelSerializer):
    created_by_name = serializers.CharField(source='created_by.username', read_only=True)

    class Meta:
        model = Supplier
        fields = '__all__'
        read_only_fields = ('created_by', 'created_at', 'updated_at')

    def validate_name(self, value):
        name = (value or '').strip()
        if not name:
            raise serializers.ValidationError('Supplier name is required.')
        return name

    def validate_country(self, value):
        country = (value or '').strip()
        if not country:
            raise serializers.ValidationError('Country is required.')
        return country

    def validate_emails(self, value):
        return clean_email_list(value)

    def validate(self, attrs):
        emails = attrs.get('emails')
        if emails is not None:
            attrs['email'] = emails[0] if emails else ''
            return attrs
        if 'email' not in attrs:
            return attrs
        primary = (attrs.get('email') or '').strip()
        if primary:
            try:
                validate_email(primary)
            except ValidationError:
                raise serializers.ValidationError({'email': 'Enter a valid email address.'})
        existing = list(self.instance.email_addresses()) if self.instance else []
        if primary and primary.lower() not in {item.lower() for item in existing}:
            attrs['emails'] = [primary, *existing]
        elif not existing:
            attrs['emails'] = [primary] if primary else []
        return attrs
