from django.contrib import admin
from .models import (
    ProformaInvoice,
    ProformaInvoiceLine,
    TrimMaster,
    Indent,
    IndentFabricLine,
    IndentTrimLine,
    ItemIndentTemplate,
    BuyerPO,
    BuyerPOLine,
    PricingSheet,
    PricingStyle,
    PricingCategory,
    PricingLine,
    PricingStyleName,
)


class ProformaInvoiceLineInline(admin.TabularInline):
    model = ProformaInvoiceLine
    extra = 0


class IndentFabricLineInline(admin.TabularInline):
    model = IndentFabricLine
    extra = 0
    fields = ['sort_order', 'material', 'color', 'consumption_per_pc', 'unit', 'total_consumption', 'remarks']


class IndentTrimLineInline(admin.TabularInline):
    model = IndentTrimLine
    extra = 0
    fields = ['sort_order', 'trim_name', 'category', 'supplier', 'color_variant', 'size_variant', 'consumption_per_pc', 'unit', 'total_consumption', 'total_unit', 'parts', 'remarks']
    autocomplete_fields = ['supplier']


@admin.register(TrimMaster)
class TrimMasterAdmin(admin.ModelAdmin):
    list_display = ['name', 'category', 'supplier', 'default_unit', 'created_at']
    list_filter = ['category', 'supplier']
    search_fields = ['name', 'category', 'supplier__name']
    autocomplete_fields = ['supplier']


@admin.register(Indent)
class IndentAdmin(admin.ModelAdmin):
    list_display = ['indent_number', 'pi', 'indent_date', 'status', 'created_at']
    list_filter = ['status', 'indent_date']
    search_fields = ['indent_number', 'pi__pi_number']
    inlines = [IndentFabricLineInline, IndentTrimLineInline]
    date_hierarchy = 'indent_date'


@admin.register(ItemIndentTemplate)
class ItemIndentTemplateAdmin(admin.ModelAdmin):
    list_display = ['item_name', 'updated_at']
    search_fields = ['item_name']


@admin.register(ProformaInvoice)
class ProformaInvoiceAdmin(admin.ModelAdmin):
    list_display = ['pi_number', 'buyer_po_number', 'customer', 'client_name', 'quantity', 'status', 'order_date', 'created_at']
    list_filter = ['status', 'order_date']
    search_fields = ['pi_number', 'client_name', 'client_email', 'buyer_po_number']
    readonly_fields = ['created_at', 'updated_at']
    inlines = [ProformaInvoiceLineInline]
    date_hierarchy = 'order_date'


class BuyerPOLineInline(admin.TabularInline):
    model = BuyerPOLine
    extra = 0
    fields = ['line_number', 'item_code', 'item_name', 'is_fabric', 'fabric', 'color', 'customer_ref', 'quantity', 'uom', 'unit_price', 'discount', 'delivery_date', 'line_amount']


class PricingStyleInline(admin.TabularInline):
    model = PricingStyle
    extra = 0
    show_change_link = True


class PricingCategoryInline(admin.TabularInline):
    model = PricingCategory
    extra = 0
    show_change_link = True


class PricingLineInline(admin.TabularInline):
    model = PricingLine
    extra = 0
    raw_id_fields = ['trim']


@admin.register(PricingSheet)
class PricingSheetAdmin(admin.ModelAdmin):
    list_display = ['company_name', 'customer', 'updated_at']
    search_fields = ['company_name', 'styles__style_name']
    raw_id_fields = ['customer', 'created_by']
    inlines = [PricingStyleInline]


@admin.register(PricingStyle)
class PricingStyleAdmin(admin.ModelAdmin):
    list_display = ['style_name', 'sheet']
    inlines = [PricingCategoryInline]


@admin.register(PricingCategory)
class PricingCategoryAdmin(admin.ModelAdmin):
    list_display = ['name', 'style']
    inlines = [PricingLineInline]


@admin.register(PricingStyleName)
class PricingStyleNameAdmin(admin.ModelAdmin):
    list_display = ['name', 'created_at']
    search_fields = ['name']


@admin.register(BuyerPO)
class BuyerPOAdmin(admin.ModelAdmin):
    list_display = ['po_number', 'po_date', 'buyer_name', 'customer', 'ship_to_name', 'currency', 'total_qty', 'total_value', 'advance_received', 'status', 'ex_factory_date']
    list_filter = ['status', 'currency', 'po_date']
    search_fields = ['po_number', 'buyer_name', 'buyer_contact', 'ship_to_name', 'lines__item_code']
    readonly_fields = ['created_at', 'updated_at', 'total_qty', 'total_value']
    raw_id_fields = ['customer', 'ship_to_customer', 'pi']
    inlines = [BuyerPOLineInline]
    date_hierarchy = 'po_date'
