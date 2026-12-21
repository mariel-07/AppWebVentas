
from datetime import date, datetime
from typing import Optional

from pydantic import BaseModel, Field, ConfigDict


class ProductIn(BaseModel):
    sku: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=1, max_length=150)
    description: Optional[str] = None
    category_id: Optional[int] = None
    purchase_price: float = Field(ge=0)
    sale_price: float = Field(ge=0)
    stock: int = Field(ge=0)
    min_stock: int = Field(default=0, ge=0)
    active: bool = True


class ProductOut(ProductIn):
    id: int
    category_name: Optional[str] = None
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class SaleItemIn(BaseModel):
    product_id: int
    quantity: int = Field(gt=0)
    unit_price: Optional[float] = Field(default=None, ge=0)
    discount: float = Field(default=0, ge=0)


class SaleIn(BaseModel):
    customer_id: Optional[int] = None
    items: list[SaleItemIn] = Field(min_length=1)
    discount: float = Field(default=0, ge=0)
    tax: float = Field(default=0, ge=0)
    payment_method: str = "Efectivo"
    status: str = "Completada"
    notes: Optional[str] = None


class SaleItemOut(BaseModel):
    id: int
    sale_id: int
    product_id: int
    product_name: Optional[str] = None
    category_id: Optional[int] = None
    category_name: Optional[str] = None
    quantity: int
    unit_price: float
    discount: float
    line_total: float

    model_config = ConfigDict(from_attributes=True)


class SaleOut(BaseModel):
    id: int
    sale_number: str
    customer_id: Optional[int] = None
    sale_date: datetime
    subtotal: float
    discount: float
    tax: float
    total: float
    payment_method: str
    status: str
    notes: Optional[str] = None
    items: list[SaleItemOut] = []

    model_config = ConfigDict(from_attributes=True)


class ReceivableIn(BaseModel):
    customer_id: int
    sale_id: Optional[int] = None
    description: Optional[str] = None
    original_amount: float = Field(gt=0)
    paid_amount: float = Field(default=0, ge=0)
    due_date: Optional[date] = None


class ReceivableOut(BaseModel):
    id: int
    sale_id: Optional[int] = None
    customer_id: int
    description: Optional[str] = None
    original_amount: float
    paid_amount: float
    balance: Optional[float] = None
    due_date: Optional[date] = None
    status: str
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class LoginIn(BaseModel):
    username: str = Field(min_length=1, max_length=60)
    password: str = Field(min_length=1, max_length=200)


class ChangePasswordIn(BaseModel):
    current_password: str = Field(min_length=1, max_length=200)
    new_password: str = Field(min_length=6, max_length=200)


class UserCreateIn(BaseModel):
    username: str = Field(min_length=3, max_length=60)
    full_name: str = Field(min_length=2, max_length=150)
    email: Optional[str] = None
    role: str = Field(default="cajero")
    password: str = Field(min_length=6, max_length=200)


class UserOut(BaseModel):
    id: int
    username: str
    full_name: str
    email: Optional[str] = None
    role: str
    active: bool
    last_login_at: Optional[datetime] = None
    created_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class CashClosingIn(BaseModel):
    business_date: Optional[date] = None
    opening_amount: float = Field(default=0, ge=0)
    bills_amount: float = Field(default=0, ge=0)
    coins_amount: float = Field(default=0, ge=0)
    digital_amount: float = Field(default=0, ge=0)
    other_counted_amount: float = Field(default=0, ge=0)
    expenses: float = Field(default=0, ge=0)
    notes: Optional[str] = Field(default=None, max_length=500)


class CashClosingOut(BaseModel):
    id: int
    business_date: Optional[date] = None
    closing_date: datetime
    opening_amount: float
    cash_sales: float
    card_sales: float
    transfer_sales: float
    digital_wallet_sales: float
    other_income: float
    expenses: float
    bills_amount: float
    coins_amount: float
    digital_amount: float
    other_counted_amount: float
    expected_amount: float
    counted_amount: float
    difference: Optional[float] = None
    notes: Optional[str] = None
    status: str
    created_by: Optional[int] = None
    created_by_name: Optional[str] = None
    created_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)
