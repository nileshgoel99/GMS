"""Pricing Studio: company costing sheets with remembered style names and trim-library lines."""

import re
from decimal import Decimal, ROUND_HALF_UP

from django.db.models import Sum
from rest_framework import serializers, viewsets, filters
from rest_framework.decorators import action
from rest_framework.response import Response

from .models import (
    PricingCategory,
    PricingLine,
    PricingSheet,
    PricingStyle,
    PricingStyleName,
)


def style_name_key(name):
    return re.sub(r'\s+', ' ', (name or '').strip()).upper()


def line_cost(quantity, rate):
    qty = Decimal(str(quantity or 0))
    price = Decimal(str(rate or 0))
    return (qty * price).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)


def remember_style_name(name):
    display = re.sub(r'\s+', ' ', (name or '').strip())
    key = style_name_key(display)
    if not key:
        return
    row, created = PricingStyleName.objects.get_or_create(
        name_key=key,
        defaults={'name': display},
    )
    if not created and row.name != display:
        row.name = display
        row.save(update_fields=['name'])


class PricingLineSerializer(serializers.ModelSerializer):
    class Meta:
        model = PricingLine
        fields = [
            'id', 'trim', 'item_name', 'color', 'gsm', 'roll_width', 'layer',
            'quantity', 'rate', 'unit', 'property_values', 'cost', 'sort_order',
        ]
        read_only_fields = ['id', 'cost']


class PricingCategorySerializer(serializers.ModelSerializer):
    lines = PricingLineSerializer(many=True)

    class Meta:
        model = PricingCategory
        fields = ['id', 'name', 'sort_order', 'lines']
        read_only_fields = ['id']


class PricingStyleSerializer(serializers.ModelSerializer):
    categories = PricingCategorySerializer(many=True)
    total_cost = serializers.SerializerMethodField()

    class Meta:
        model = PricingStyle
        fields = ['id', 'style_name', 'sort_order', 'categories', 'total_cost']
        read_only_fields = ['id', 'total_cost']

    def get_total_cost(self, obj):
        total = obj.categories.aggregate(total=Sum('lines__cost'))['total']
        return total or Decimal('0.00')


class PricingSheetSerializer(serializers.ModelSerializer):
    styles = PricingStyleSerializer(many=True)
    total_cost = serializers.SerializerMethodField()
    style_count = serializers.SerializerMethodField()

    class Meta:
        model = PricingSheet
        fields = [
            'id', 'customer', 'company_name', 'priced_on', 'status', 'notes',
            'styles', 'style_count', 'total_cost',
            'created_at', 'updated_at',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at', 'total_cost', 'style_count']

    def get_total_cost(self, obj):
        total = PricingLine.objects.filter(category__style__sheet=obj).aggregate(total=Sum('cost'))['total']
        return total or Decimal('0.00')

    def get_style_count(self, obj):
        return obj.styles.count()

    def validate(self, attrs):
        is_draft = attrs.get('status') == 'draft'
        styles = attrs.get('styles', [])
        seen = set()
        for style in styles:
            key = style_name_key(style.get('style_name'))
            if not key:
                if not is_draft:
                    raise serializers.ValidationError({'styles': 'Each style needs a name.'})
            elif key in seen:
                raise serializers.ValidationError({'styles': 'Each style name can appear only once on a sheet.'})
            else:
                seen.add(key)
            for category in style.get('categories') or []:
                if not (category.get('name') or '').strip():
                    raise serializers.ValidationError({'styles': 'Each category needs a name.'})
                fabric = (category.get('name') or '').strip().lower().startswith('fabric')
                for line in category.get('lines') or []:
                    item_name = (line.get('item_name') or '').strip()
                    if item_name and not line.get('trim') and not fabric and not is_draft:
                        raise serializers.ValidationError({
                            'styles': f'"{item_name}" is not in the trim library. Create it there before saving.',
                        })
                    quantity = line.get('quantity') or 0
                    rate = line.get('rate') or 0
                    if quantity < 0 or rate < 0:
                        raise serializers.ValidationError({'styles': 'Quantity and rate cannot be negative.'})
        return attrs

    def create(self, validated_data):
        styles = validated_data.pop('styles', [])
        request = self.context.get('request')
        user = getattr(request, 'user', None)
        sheet = PricingSheet.objects.create(
            created_by=user if user and user.is_authenticated else None,
            **validated_data,
        )
        self._write_styles(sheet, styles)
        return sheet

    def update(self, instance, validated_data):
        styles = validated_data.pop('styles', None)
        for field, value in validated_data.items():
            setattr(instance, field, value)
        instance.save()
        if styles is not None:
            instance.styles.all().delete()
            self._write_styles(instance, styles)
        return instance

    def _write_styles(self, sheet, styles):
        for style_index, style_data in enumerate(styles):
            categories = style_data.pop('categories', [])
            display = re.sub(r'\s+', ' ', (style_data.get('style_name') or '').strip())
            remember_style_name(display)
            style = PricingStyle.objects.create(
                sheet=sheet,
                style_name=display,
                sort_order=style_data.get('sort_order', style_index),
            )
            for category_index, category_data in enumerate(categories):
                lines = category_data.pop('lines', [])
                category = PricingCategory.objects.create(
                    style=style,
                    name=re.sub(r'\s+', ' ', (category_data.get('name') or '').strip()),
                    sort_order=category_data.get('sort_order', category_index),
                )
                line_index = 0
                for line_data in lines:
                    item_name = re.sub(r'\s+', ' ', (line_data.get('item_name') or '').strip())
                    trim = line_data.get('trim')
                    color = (line_data.get('color') or '').strip()
                    gsm = (line_data.get('gsm') or '').strip()
                    roll_width = (line_data.get('roll_width') or '').strip()
                    layer = (line_data.get('layer') or '').strip()
                    if not any([
                        item_name, trim, color, gsm, roll_width, layer,
                        line_data.get('quantity'), line_data.get('rate'),
                    ]):
                        continue
                    if not item_name and trim:
                        item_name = trim.name
                    raw_values = line_data.get('property_values') or {}
                    if not isinstance(raw_values, dict):
                        raw_values = {}
                    property_values = {
                        str(key).strip(): '' if value is None else str(value)
                        for key, value in raw_values.items()
                        if str(key).strip()
                    }
                    PricingLine.objects.create(
                        category=category,
                        trim=trim,
                        item_name=item_name,
                        color=color,
                        gsm=gsm,
                        roll_width=roll_width,
                        layer=layer,
                        quantity=line_data.get('quantity') or 0,
                        rate=line_data.get('rate') or 0,
                        unit=(line_data.get('unit') or '').strip(),
                        property_values=property_values,
                        cost=line_cost(line_data.get('quantity'), line_data.get('rate')),
                        sort_order=line_data.get('sort_order', line_index),
                    )
                    line_index += 1


class PricingSheetListSerializer(serializers.ModelSerializer):
    total_cost = serializers.SerializerMethodField()
    style_names = serializers.SerializerMethodField()

    class Meta:
        model = PricingSheet
        fields = ['id', 'customer', 'company_name', 'priced_on', 'status', 'style_names', 'total_cost', 'updated_at']

    def get_total_cost(self, obj):
        total = Decimal('0')
        for style in obj.styles.all():
            for category in style.categories.all():
                for line in category.lines.all():
                    total += line.cost or 0
        return total

    def get_style_names(self, obj):
        return [style.style_name for style in obj.styles.all()]


class PricingSheetViewSet(viewsets.ModelViewSet):
    queryset = PricingSheet.objects.all().select_related('customer').prefetch_related(
        'styles__categories__lines',
    )
    pagination_class = None
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['company_name', 'styles__style_name']
    ordering_fields = ['updated_at', 'company_name']
    ordering = ['-updated_at']

    def get_serializer_class(self):
        if self.action == 'list':
            return PricingSheetListSerializer
        return PricingSheetSerializer

    def filter_queryset(self, queryset):
        return super().filter_queryset(queryset).distinct()

    @action(detail=False, methods=['get'], url_path='style-names')
    def style_names(self, request):
        names = list(PricingStyleName.objects.order_by('name').values_list('name', flat=True))
        return Response(names)

    @action(detail=False, methods=['get'], url_path='company-names')
    def company_names(self, request):
        names = (
            PricingSheet.objects.exclude(company_name='')
            .order_by('company_name')
            .values_list('company_name', flat=True)
            .distinct()
        )
        return Response(list(names))
