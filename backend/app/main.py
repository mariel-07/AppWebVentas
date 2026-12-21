from contextlib import asynccontextmanager
from datetime import datetime, timezone, date, timedelta
from decimal import Decimal
from uuid import uuid4

from fastapi import Depends, FastAPI, HTTPException, Query, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from .auth import (
    bearer_scheme,
    create_session,
    get_current_user,
    hash_password,
    require_admin,
    revoke_session,
    serialize_user,
    verify_password,
)
from .config import settings
from .db import get_db
from .init_db import init_database
from .models import (
    CashClosing,
    CashMovement,
    Category,
    Customer,
    Product,
    Receivable,
    ReceivablePayment,
    Sale,
    SaleItem,
    User,
)
from .schemas import (
    CashClosingIn,
    CashClosingOut,
    ChangePasswordIn,
    LoginIn,
    ProductIn,
    ProductOut,
    ReceivableIn,
    ReceivableOut,
    SaleIn,
    SaleOut,
    UserCreateIn,
    UserOut,
)

# Zona horaria de negocio (Perú, UTC-5)
LIMA_TZ = timezone(timedelta(hours=-5))


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_database()
    yield


app = FastAPI(
    title="Ventas, Caja e Inventario API",
    version="2.0.0",
    lifespan=lifespan,
)


# =====================================================
# ESQUEMAS LOCALES
# =====================================================

class CustomerCreate(BaseModel):
    name: str = Field(min_length=1, max_length=150)
    document_type: str | None = None
    document_number: str | None = None
    phone: str | None = None
    email: str | None = None
    address: str | None = None


class ReceivablePaymentIn(BaseModel):
    amount: Decimal = Field(gt=0)
    payment_method: str = Field(min_length=1, max_length=50)


class ReceivableUpdate(BaseModel):
    description: str = Field(min_length=1, max_length=250)
    original_amount: Decimal = Field(gt=0)


# =====================================================
# CORS
# =====================================================

allowed_origins = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]

configured_origin = getattr(settings, "frontend_origin", None)

if configured_origin:
    for origin in str(configured_origin).split(","):
        clean_origin = origin.strip().rstrip("/")
        if clean_origin and clean_origin not in allowed_origins:
            allowed_origins.append(clean_origin)

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# =====================================================
# FUNCIONES AUXILIARES
# =====================================================

def money(value) -> Decimal:
    return Decimal(str(value or 0)).quantize(Decimal("0.01"))


def local_today() -> date:
    return datetime.now(LIMA_TZ).date()


def day_bounds_utc(target_date: date) -> tuple[datetime, datetime]:
    start_local = datetime(
        target_date.year,
        target_date.month,
        target_date.day,
        tzinfo=LIMA_TZ,
    )
    end_local = start_local + timedelta(days=1)
    return start_local.astimezone(timezone.utc), end_local.astimezone(timezone.utc)


def normalize_payment_method(value: str) -> str:
    method = (value or "efectivo").strip().lower()

    aliases = {
        "crédito": "credito",
        "fiado": "credito",
        "por cobrar": "credito",
        "cash": "efectivo",
        "yape/plin": "yape",
        "billetera digital": "yape",
        "pago digital": "yape",
    }

    method = aliases.get(method, method)

    allowed = {
        "efectivo",
        "tarjeta",
        "transferencia",
        "yape",
        "plin",
        "credito",
        "mixto",
    }

    if method not in allowed:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Método de pago no válido: {value}. "
                f"Usa uno de estos: {', '.join(sorted(allowed))}."
            ),
        )

    return method


def normalize_cash_payment_method(value: str) -> str:
    method = normalize_payment_method(value)

    if method in {"credito", "mixto"}:
        return "otro"

    return method


def normalize_sale_status(value: str) -> str:
    status_val = (value or "completada").strip().lower()

    aliases = {
        "completada": "completada",
        "completado": "completada",
        "pendiente": "pendiente",
        "anulada": "anulada",
        "anulado": "anulada",
    }

    status_val = aliases.get(status_val, status_val)

    if status_val not in {"pendiente", "completada", "anulada"}:
        raise HTTPException(
            status_code=400,
            detail="Estado no válido. Usa pendiente, completada o anulada.",
        )

    return status_val


def update_receivable_status(item: Receivable) -> None:
    original = money(item.original_amount)
    paid = money(item.paid_amount)

    if original <= 0:
        raise HTTPException(
            status_code=400,
            detail="El importe original debe ser mayor que cero.",
        )

    if paid < 0 or paid > original:
        raise HTTPException(
            status_code=400,
            detail="El importe abonado no puede superar la deuda original.",
        )

    item.original_amount = original
    item.paid_amount = paid

    if paid == original:
        item.status = "pagada"
    elif paid > 0:
        item.status = "parcial"
    else:
        item.status = "pendiente"


def serialize_product(product: Product) -> dict:
    return {
        "id": product.id,
        "sku": product.sku,
        "name": product.name,
        "description": product.description,
        "category_id": product.category_id,
        "category_name": product.category.name if product.category else None,
        "purchase_price": float(money(product.purchase_price)),
        "sale_price": float(money(product.sale_price)),
        "stock": product.stock,
        "min_stock": product.min_stock,
        "active": product.active,
        "created_at": product.created_at,
        "updated_at": product.updated_at,
    }


def serialize_sale(sale: Sale) -> dict:
    return {
        "id": sale.id,
        "sale_number": sale.sale_number,
        "customer_id": sale.customer_id,
        "sale_date": sale.sale_date,
        "subtotal": float(money(sale.subtotal)),
        "discount": float(money(sale.discount)),
        "tax": float(money(sale.tax)),
        "total": float(money(sale.total)),
        "payment_method": sale.payment_method,
        "status": sale.status,
        "notes": sale.notes,
        "items": [
            {
                "id": item.id,
                "sale_id": item.sale_id,
                "product_id": item.product_id,
                "product_name": item.product.name if item.product else None,
                "category_id": item.product.category_id if item.product else None,
                "category_name": (
                    item.product.category.name
                    if item.product and item.product.category
                    else "Sin categoría"
                ),
                "quantity": item.quantity,
                "unit_price": float(money(item.unit_price)),
                "discount": float(money(item.discount)),
                "line_total": float(money(item.line_total)),
            }
            for item in sale.items
        ],
    }


def serialize_cash_closing(closing: CashClosing, users_map: dict[int, str] | None = None) -> dict:
    created_by_name = None
    if closing.created_by is not None and users_map:
        created_by_name = users_map.get(closing.created_by)

    return {
        "id": closing.id,
        "business_date": closing.business_date,
        "closing_date": closing.closing_date,
        "opening_amount": float(money(closing.opening_amount)),
        "cash_sales": float(money(closing.cash_sales)),
        "card_sales": float(money(closing.card_sales)),
        "transfer_sales": float(money(closing.transfer_sales)),
        "digital_wallet_sales": float(money(closing.digital_wallet_sales)),
        "other_income": float(money(closing.other_income)),
        "expenses": float(money(closing.expenses)),
        "bills_amount": float(money(closing.bills_amount)),
        "coins_amount": float(money(closing.coins_amount)),
        "digital_amount": float(money(closing.digital_amount)),
        "other_counted_amount": float(money(closing.other_counted_amount)),
        "expected_amount": float(money(closing.expected_amount)),
        "counted_amount": float(money(closing.counted_amount)),
        "difference": float(money(closing.difference)) if closing.difference is not None else 0.0,
        "notes": closing.notes,
        "status": closing.status,
        "created_by": closing.created_by,
        "created_by_name": created_by_name,
        "created_at": closing.created_at,
    }


def compute_cash_summary_for_date(db: Session, target_date: date) -> dict:
    start_dt, end_dt = day_bounds_utc(target_date)

    # Categorías activas en orden consistente
    categories = db.scalars(
        select(Category).where(Category.active.is_(True)).order_by(Category.id.asc())
    ).all()

    # Ventas del día (no anuladas)
    sales = db.scalars(
        select(Sale)
        .options(
            selectinload(Sale.items)
            .selectinload(SaleItem.product)
            .selectinload(Product.category)
        )
        .where(
            Sale.sale_date >= start_dt,
            Sale.sale_date < end_dt,
            Sale.status != "anulada",
        )
        .order_by(Sale.sale_date.desc())
    ).all()

    # Abonos recibidos hoy
    paid_today = money(
        db.scalar(
            select(func.coalesce(func.sum(ReceivablePayment.amount), 0)).where(
                ReceivablePayment.payment_date >= start_dt,
                ReceivablePayment.payment_date < end_dt,
            )
        )
    )

    # Desglose por método de pago
    cash_sales = Decimal("0.00")
    yape_sales = Decimal("0.00")
    plin_sales = Decimal("0.00")
    card_sales = Decimal("0.00")
    transfer_sales = Decimal("0.00")
    credit_sales = Decimal("0.00")
    other_sales = Decimal("0.00")
    sales_total = Decimal("0.00")

    # Desglose por categoría
    cat_buckets: dict[str, dict] = {}
    for cat in categories:
        cat_buckets[cat.name] = {
            "category_id": cat.id,
            "name": cat.name,
            "total": Decimal("0.00"),
            "cash_total": Decimal("0.00"),
            "digital_total": Decimal("0.00"),
            "card_total": Decimal("0.00"),
            "transfer_total": Decimal("0.00"),
            "credit_total": Decimal("0.00"),
            "other_total": Decimal("0.00"),
            "quantity": 0,
        }

    for sale in sales:
        method = (sale.payment_method or "efectivo").strip().lower()
        total = money(sale.total)
        sales_total += total

        if method == "efectivo":
            cash_sales += total
        elif method == "yape":
            yape_sales += total
        elif method == "plin":
            plin_sales += total
        elif method == "tarjeta":
            card_sales += total
        elif method == "transferencia":
            transfer_sales += total
        elif method == "credito":
            credit_sales += total
        else:
            other_sales += total

        # Acumular cada línea vendida en la categoría de su producto
        for item in sale.items:
            cat_obj = item.product.category if item.product else None
            cat_name = cat_obj.name if cat_obj else "Sin categoría"
            cat_id = cat_obj.id if cat_obj else None

            if cat_name not in cat_buckets:
                cat_buckets[cat_name] = {
                    "category_id": cat_id,
                    "name": cat_name,
                    "total": Decimal("0.00"),
                    "cash_total": Decimal("0.00"),
                    "digital_total": Decimal("0.00"),
                    "card_total": Decimal("0.00"),
                    "transfer_total": Decimal("0.00"),
                    "credit_total": Decimal("0.00"),
                    "other_total": Decimal("0.00"),
                    "quantity": 0,
                }

            bucket = cat_buckets[cat_name]
            line_total = money(item.line_total)
            bucket["quantity"] += int(item.quantity or 0)

            if method == "credito":
                bucket["credit_total"] += line_total
            else:
                bucket["total"] += line_total
                if method == "efectivo":
                    bucket["cash_total"] += line_total
                elif method in {"yape", "plin"}:
                    bucket["digital_total"] += line_total
                elif method == "tarjeta":
                    bucket["card_total"] += line_total
                elif method == "transferencia":
                    bucket["transfer_total"] += line_total
                else:
                    bucket["other_total"] += line_total

    digital_sales = yape_sales + plin_sales
    collected_total = money(
        cash_sales
        + digital_sales
        + card_sales
        + transfer_sales
        + other_sales
        + paid_today
    )

    latest_closing = db.scalar(
        select(CashClosing)
        .where(CashClosing.business_date == target_date)
        .order_by(CashClosing.created_at.desc(), CashClosing.id.desc())
        .limit(1)
    )

    users_map: dict[int, str] = {}
    if latest_closing and latest_closing.created_by is not None:
        owner = db.get(User, latest_closing.created_by)
        if owner:
            users_map[owner.id] = owner.full_name

    formatted_categories = [
        {
            "category_id": b["category_id"],
            "name": b["name"],
            "total": float(money(b["total"])),
            "cash_total": float(money(b["cash_total"])),
            "digital_total": float(money(b["digital_total"])),
            "card_total": float(money(b["card_total"])),
            "transfer_total": float(money(b["transfer_total"])),
            "credit_total": float(money(b["credit_total"])),
            "other_total": float(money(b["other_total"])),
            "quantity": b["quantity"],
        }
        for b in cat_buckets.values()
    ]

    return {
        "date": target_date.isoformat(),
        "sales_count": len(sales),
        "sales_total": float(money(sales_total)),
        "collected_total": float(collected_total),
        "payment_methods": {
            "cash": float(money(cash_sales)),
            "yape": float(money(yape_sales)),
            "plin": float(money(plin_sales)),
            "digital": float(money(digital_sales)),
            "card": float(money(card_sales)),
            "transfer": float(money(transfer_sales)),
            "credit": float(money(credit_sales)),
            "other": float(money(other_sales)),
            "paid_today": float(paid_today),
        },
        "categories": formatted_categories,
        "latest_closing": (
            serialize_cash_closing(latest_closing, users_map)
            if latest_closing
            else None
        ),
    }


# =====================================================
# SALUD (PÚBLICO)
# =====================================================

@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "service": "ventas-caja-inventario",
    }


# =====================================================
# AUTENTICACIÓN Y USUARIOS
# =====================================================

@app.post("/api/auth/login")
def login(payload: LoginIn, db: Session = Depends(get_db)):
    username = payload.username.strip()
    user = db.scalar(
        select(User).where(func.lower(User.username) == username.lower())
    )

    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Usuario o contraseña incorrectos.",
        )

    if not user.active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Tu usuario está desactivado. Contacta al administrador.",
        )

    token, expires_at = create_session(db, user)

    return {
        "token": token,
        "expires_at": expires_at,
        "user": serialize_user(user),
    }


@app.post("/api/auth/logout")
def logout(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if credentials and credentials.credentials:
        revoke_session(db, credentials.credentials)
    return {"message": "Sesión cerrada correctamente."}


@app.get("/api/auth/me", response_model=UserOut)
def me(current_user: User = Depends(get_current_user)):
    return serialize_user(current_user)


@app.post("/api/auth/change-password")
def change_password(
    payload: ChangePasswordIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(
            status_code=400,
            detail="La contraseña actual no es correcta.",
        )

    current_user.password_hash = hash_password(payload.new_password)
    db.commit()
    return {"message": "Contraseña actualizada correctamente."}


@app.get("/api/users", response_model=list[UserOut])
def list_users(
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    users = db.scalars(select(User).order_by(User.created_at.asc())).all()
    return [serialize_user(u) for u in users]


@app.post("/api/users", response_model=UserOut, status_code=201)
def create_user(
    payload: UserCreateIn,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    username = payload.username.strip()
    existing = db.scalar(
        select(User).where(func.lower(User.username) == username.lower())
    )
    if existing:
        raise HTTPException(
            status_code=409,
            detail="Ya existe un usuario con ese nombre de usuario.",
        )

    role = payload.role.strip().lower()
    if role not in {"admin", "cajero"}:
        raise HTTPException(
            status_code=400,
            detail="Rol no válido. Usa 'admin' o 'cajero'.",
        )

    user = User(
        username=username,
        full_name=payload.full_name.strip(),
        email=payload.email.strip() if payload.email else None,
        role=role,
        password_hash=hash_password(payload.password),
        active=True,
    )
    db.add(user)
    try:
        db.commit()
        db.refresh(user)
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="No se pudo crear el usuario. Verifica usuario o correo duplicado.",
        )

    return serialize_user(user)


# =====================================================
# CLIENTES
# =====================================================

@app.get("/api/customers")
def list_customers(
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    customers = db.scalars(
        select(Customer).order_by(Customer.name.asc())
    ).all()

    return [
        {
            "id": customer.id,
            "name": customer.name,
            "document_type": customer.document_type,
            "document_number": customer.document_number,
            "phone": customer.phone,
            "email": customer.email,
            "address": customer.address,
            "active": customer.active,
            "created_at": customer.created_at,
        }
        for customer in customers
    ]


@app.post("/api/customers", status_code=201)
def create_customer(
    payload: CustomerCreate,
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    name = payload.name.strip()

    if not name:
        raise HTTPException(
            status_code=400,
            detail="El nombre del cliente es obligatorio.",
        )

    customer = Customer(
        name=name,
        document_type=payload.document_type,
        document_number=payload.document_number,
        phone=payload.phone,
        email=payload.email,
        address=payload.address,
        active=True,
    )

    db.add(customer)

    try:
        db.commit()
        db.refresh(customer)
    except IntegrityError as e:
        db.rollback()
        print("ERROR AL REGISTRAR CLIENTE:", repr(e.orig))
        raise HTTPException(
            status_code=409,
            detail=(
                "No se pudo registrar el cliente. "
                "Verifica si el documento ya existe."
            ),
        )

    return {
        "id": customer.id,
        "name": customer.name,
        "document_type": customer.document_type,
        "document_number": customer.document_number,
        "phone": customer.phone,
        "email": customer.email,
        "address": customer.address,
        "active": customer.active,
        "created_at": customer.created_at,
    }


# =====================================================
# CATEGORÍAS
# =====================================================

@app.get("/api/categories")
def list_categories(
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    categories = db.scalars(
        select(Category).order_by(Category.id.asc())
    ).all()

    return [
        {
            "id": category.id,
            "name": category.name,
            "description": category.description,
            "active": category.active,
            "created_at": category.created_at,
        }
        for category in categories
    ]


# =====================================================
# PRODUCTOS
# =====================================================

@app.get("/api/products", response_model=list[ProductOut])
def list_products(
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    products = db.scalars(
        select(Product)
        .options(selectinload(Product.category))
        .order_by(Product.created_at.desc())
    ).all()
    return [serialize_product(p) for p in products]


@app.post(
    "/api/products",
    response_model=ProductOut,
    status_code=201,
)
def create_product(
    payload: ProductIn,
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    existing = db.scalar(
        select(Product).where(Product.sku == payload.sku)
    )

    if existing:
        raise HTTPException(
            status_code=409,
            detail="Ya existe un producto con ese SKU.",
        )

    if payload.category_id is not None:
        if not db.get(Category, payload.category_id):
            raise HTTPException(404, "Categoría no encontrada.")

    item = Product(**payload.model_dump())
    db.add(item)

    try:
        db.commit()
    except IntegrityError as e:
        db.rollback()
        print("ERROR AL CREAR PRODUCTO:", repr(e.orig))
        raise HTTPException(
            status_code=400,
            detail=f"No se pudo crear el producto: {str(e.orig)}",
        )

    saved = db.scalar(
        select(Product)
        .options(selectinload(Product.category))
        .where(Product.id == item.id)
    )
    return serialize_product(saved)


@app.put(
    "/api/products/{product_id}",
    response_model=ProductOut,
)
def update_product(
    product_id: int,
    payload: ProductIn,
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    item = db.get(Product, product_id)

    if not item:
        raise HTTPException(404, "Producto no encontrado.")

    duplicate = db.scalar(
        select(Product).where(
            Product.sku == payload.sku,
            Product.id != product_id,
        )
    )

    if duplicate:
        raise HTTPException(
            status_code=409,
            detail="Ya existe otro producto con ese SKU.",
        )

    if payload.category_id is not None:
        if not db.get(Category, payload.category_id):
            raise HTTPException(404, "Categoría no encontrada.")

    for key, value in payload.model_dump().items():
        setattr(item, key, value)

    try:
        db.commit()
    except IntegrityError as e:
        db.rollback()
        print("ERROR AL ACTUALIZAR PRODUCTO:", repr(e.orig))
        raise HTTPException(
            status_code=400,
            detail=f"No se pudo actualizar el producto: {str(e.orig)}",
        )

    saved = db.scalar(
        select(Product)
        .options(selectinload(Product.category))
        .where(Product.id == item.id)
    )
    return serialize_product(saved)


@app.delete("/api/products/{product_id}", status_code=204)
def delete_product(
    product_id: int,
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    item = db.get(Product, product_id)

    if not item:
        raise HTTPException(404, "Producto no encontrado.")

    used_in_sales = db.scalar(
        select(SaleItem.id)
        .where(SaleItem.product_id == product_id)
        .limit(1)
    )

    try:
        if used_in_sales:
            item.active = False
        else:
            db.delete(item)

        db.commit()

    except IntegrityError as e:
        db.rollback()
        print("ERROR AL ELIMINAR PRODUCTO:", repr(e.orig))
        raise HTTPException(
            status_code=409,
            detail=(
                "No se puede eliminar el producto "
                "porque tiene registros relacionados."
            ),
        )


# =====================================================
# CUENTAS POR COBRAR
# =====================================================

@app.get(
    "/api/receivables",
    response_model=list[ReceivableOut],
)
def list_receivables(
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return list(
        db.scalars(
            select(Receivable).order_by(Receivable.created_at.desc())
        ).all()
    )


@app.post(
    "/api/receivables",
    response_model=ReceivableOut,
    status_code=201,
)
def create_receivable(
    payload: ReceivableIn,
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    customer = db.get(Customer, payload.customer_id)

    if not customer:
        raise HTTPException(404, "Cliente no encontrado.")

    original = money(payload.original_amount)
    paid = money(payload.paid_amount)

    if original <= 0:
        raise HTTPException(
            status_code=400,
            detail="El importe debe ser mayor que cero.",
        )

    if paid < 0 or paid > original:
        raise HTTPException(
            status_code=400,
            detail=(
                "El importe abonado debe estar entre cero "
                "y el importe original."
            ),
        )

    if payload.sale_id is not None and not db.get(Sale, payload.sale_id):
        raise HTTPException(404, "Venta asociada no encontrada.")

    item = Receivable(
        customer_id=payload.customer_id,
        sale_id=payload.sale_id,
        description=payload.description,
        original_amount=original,
        paid_amount=paid,
        due_date=payload.due_date,
        status="pendiente",
    )

    update_receivable_status(item)
    db.add(item)

    try:
        db.commit()
        db.refresh(item)
    except IntegrityError as e:
        db.rollback()
        print("ERROR AL CREAR CUENTA POR COBRAR:", repr(e.orig))
        raise HTTPException(
            status_code=400,
            detail=f"No se pudo registrar la cuenta por cobrar: {str(e.orig)}",
        )

    return item


@app.put(
    "/api/receivables/{item_id}",
    response_model=ReceivableOut,
)
def update_receivable(
    item_id: int,
    payload: ReceivableUpdate,
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    item = db.scalar(
        select(Receivable)
        .where(Receivable.id == item_id)
        .with_for_update()
    )

    if not item:
        raise HTTPException(
            status_code=404,
            detail="Cuenta por cobrar no encontrada.",
        )

    new_amount = money(payload.original_amount)
    paid = money(item.paid_amount)
    description = payload.description.strip()

    if new_amount <= 0:
        raise HTTPException(
            status_code=400,
            detail="El monto debe ser mayor que cero.",
        )

    if new_amount < paid:
        raise HTTPException(
            status_code=400,
            detail=(
                f"El monto no puede ser menor que lo ya abonado: "
                f"S/ {paid:.2f}."
            ),
        )

    if not description:
        raise HTTPException(
            status_code=400,
            detail="El concepto de la deuda es obligatorio.",
        )

    try:
        item.description = description
        item.original_amount = new_amount
        update_receivable_status(item)

        db.commit()
        db.refresh(item)

    except IntegrityError as e:
        db.rollback()
        print("ERROR AL EDITAR CUENTA POR COBRAR:", repr(e.orig))
        raise HTTPException(
            status_code=400,
            detail="No se pudo actualizar la deuda.",
        )

    return item


@app.post(
    "/api/receivables/{item_id}/pay",
    response_model=ReceivableOut,
)
def pay_receivable(
    item_id: int,
    payload: ReceivablePaymentIn,
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    item = db.scalar(
        select(Receivable)
        .where(Receivable.id == item_id)
        .with_for_update()
    )

    if not item:
        raise HTTPException(
            status_code=404,
            detail="Cuenta por cobrar no encontrada.",
        )

    balance = money(item.balance)

    if balance <= 0:
        raise HTTPException(400, "Esta cuenta ya está pagada.")

    amount = money(payload.amount)

    if amount <= 0:
        raise HTTPException(400, "El abono debe ser mayor que cero.")

    if amount > balance:
        raise HTTPException(
            status_code=400,
            detail=f"El abono no puede superar el saldo pendiente de S/ {balance:.2f}.",
        )

    payment_method = normalize_payment_method(payload.payment_method)

    if payment_method in {"credito", "mixto"}:
        raise HTTPException(
            status_code=400,
            detail=(
                "Para registrar un abono, selecciona efectivo, tarjeta, "
                "transferencia, yape o plin."
            ),
        )

    now = datetime.now(timezone.utc)

    try:
        item.paid_amount = money(item.paid_amount) + amount
        update_receivable_status(item)

        payment = ReceivablePayment(
            receivable_id=item.id,
            amount=amount,
            payment_method=payment_method,
            payment_date=now,
            notes=f"Abono de cuenta por cobrar #{item.id}",
        )

        db.add(payment)
        db.flush()

        db.add(
            CashMovement(
                receivable_payment_id=payment.id,
                movement_type="ingreso",
                concept=f"Abono de cuenta por cobrar #{item.id}",
                amount=amount,
                payment_method=normalize_cash_payment_method(payment_method),
                movement_date=now,
                notes="Ingreso generado por un abono",
            )
        )

        db.commit()
        db.refresh(item)

    except IntegrityError as e:
        db.rollback()
        print("ERROR AL REGISTRAR ABONO:", repr(e.orig))
        raise HTTPException(
            status_code=400,
            detail=f"No se pudo registrar el abono: {str(e.orig)}",
        )

    return item


# =====================================================
# VENTAS
# =====================================================

@app.get("/api/sales", response_model=list[SaleOut])
def list_sales(
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    statement = (
        select(Sale)
        .options(
            selectinload(Sale.items)
            .selectinload(SaleItem.product)
            .selectinload(Product.category)
        )
        .order_by(Sale.created_at.desc())
        .limit(100)
    )

    return [serialize_sale(s) for s in db.scalars(statement).all()]


@app.post(
    "/api/sales",
    response_model=SaleOut,
    status_code=201,
)
def create_sale(
    payload: SaleIn,
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.customer_id is not None:
        customer = db.get(Customer, payload.customer_id)

        if not customer:
            raise HTTPException(404, "Cliente no encontrado.")

    if not payload.items:
        raise HTTPException(
            status_code=400,
            detail="Agrega al menos un producto a la venta.",
        )

    payment_method = normalize_payment_method(payload.payment_method)
    sale_status = normalize_sale_status(payload.status)

    sale_items = []
    category_names: list[str] = []
    subtotal = Decimal("0.00")

    try:
        for requested in payload.items:
            product = db.scalar(
                select(Product)
                .options(selectinload(Product.category))
                .where(Product.id == requested.product_id)
                .with_for_update(of=Product)
            )

            if not product or not product.active:
                raise HTTPException(
                    status_code=404,
                    detail=(
                        f"Producto {requested.product_id} "
                        "no encontrado o inactivo."
                    ),
                )

            if requested.quantity <= 0:
                raise HTTPException(
                    status_code=400,
                    detail="La cantidad debe ser mayor que cero.",
                )

            unit_price = (
                money(requested.unit_price)
                if requested.unit_price is not None
                else money(product.sale_price)
            )

            if unit_price < 0:
                raise HTTPException(
                    status_code=400,
                    detail="El precio no puede ser negativo.",
                )

            line_gross = money(unit_price * requested.quantity)
            line_discount = money(requested.discount)

            if line_discount < 0 or line_discount > line_gross:
                raise HTTPException(
                    status_code=400,
                    detail=f"Descuento no válido para {product.name}.",
                )

            line_total = money(line_gross - line_discount)
            subtotal += line_total

            cat_label = product.category.name if product.category else "Sin categoría"
            if cat_label not in category_names:
                category_names.append(cat_label)

            sale_items.append({
                "product": product,
                "quantity": requested.quantity,
                "unit_price": unit_price,
                "discount": line_discount,
                "line_total": line_total,
            })

        subtotal = money(subtotal)
        sale_discount = money(payload.discount)
        tax = money(payload.tax)

        if sale_discount < 0 or sale_discount > subtotal:
            raise HTTPException(
                status_code=400,
                detail="El descuento general no puede superar el subtotal.",
            )

        if tax < 0:
            raise HTTPException(
                status_code=400,
                detail="El impuesto no puede ser negativo.",
            )

        total = money(subtotal - sale_discount + tax)

        now = datetime.now(timezone.utc)
        sale_number = (
            f"V-{now.astimezone(LIMA_TZ).strftime('%Y%m%d%H%M%S')}-"
            f"{uuid4().hex[:6].upper()}"
        )

        sale = Sale(
            sale_number=sale_number,
            customer_id=payload.customer_id,
            sale_date=now,
            subtotal=subtotal,
            discount=sale_discount,
            tax=tax,
            total=total,
            payment_method=payment_method,
            status=sale_status,
            notes=payload.notes,
        )

        db.add(sale)
        db.flush()

        for detail in sale_items:
            product = detail["product"]
            # Permite vender productos sin control obligatorio de stock
            # respetando la restricción CHECK (stock >= 0) de PostgreSQL.
            if product.stock > 0:
                product.stock = max(0, product.stock - detail["quantity"])

            db.add(
                SaleItem(
                    sale_id=sale.id,
                    product_id=product.id,
                    quantity=detail["quantity"],
                    unit_price=detail["unit_price"],
                    discount=detail["discount"],
                    line_total=detail["line_total"],
                )
            )

        db.flush()

        if total > 0 and payment_method != "credito" and sale_status == "completada":
            cats_text = ", ".join(category_names)
            concept_text = f"Venta {sale.sale_number} ({cats_text})"[:200]
            db.add(
                CashMovement(
                    sale_id=sale.id,
                    movement_type="ingreso",
                    concept=concept_text,
                    amount=total,
                    payment_method=normalize_cash_payment_method(
                        payment_method
                    ),
                    movement_date=now,
                    notes=f"Categorías: {cats_text}",
                )
            )

        db.commit()

        saved = db.scalar(
            select(Sale)
            .options(
                selectinload(Sale.items)
                .selectinload(SaleItem.product)
                .selectinload(Product.category)
            )
            .where(Sale.id == sale.id)
        )
        return serialize_sale(saved)

    except HTTPException:
        db.rollback()
        raise

    except IntegrityError as e:
        db.rollback()
        print("ERROR AL REGISTRAR VENTA:", repr(e.orig))
        raise HTTPException(
            status_code=400,
            detail=f"Error de base de datos al registrar venta: {str(e.orig)}",
        )


# =====================================================
# CAJA Y ARQUEO POR CATEGORÍA
# =====================================================

@app.get("/api/cash/summary")
def cash_summary(
    target_date: date | None = Query(default=None, alias="date"),
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    effective_date = target_date or local_today()
    return compute_cash_summary_for_date(db, effective_date)


@app.get("/api/cash/closings", response_model=list[CashClosingOut])
def list_cash_closings(
    limit: int = Query(default=20, ge=1, le=100),
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    closings = db.scalars(
        select(CashClosing)
        .order_by(CashClosing.created_at.desc(), CashClosing.id.desc())
        .limit(limit)
    ).all()

    user_ids = {c.created_by for c in closings if c.created_by is not None}
    users_map: dict[int, str] = {}
    if user_ids:
        rows = db.scalars(select(User).where(User.id.in_(user_ids))).all()
        users_map = {u.id: u.full_name for u in rows}

    return [serialize_cash_closing(c, users_map) for c in closings]


@app.post("/api/cash/closings", response_model=CashClosingOut, status_code=201)
def create_cash_closing(
    payload: CashClosingIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    effective_date = payload.business_date or local_today()
    summary = compute_cash_summary_for_date(db, effective_date)
    pm = summary["payment_methods"]

    opening_amount = money(payload.opening_amount)
    bills_amount = money(payload.bills_amount)
    coins_amount = money(payload.coins_amount)
    digital_amount = money(payload.digital_amount)
    other_counted_amount = money(payload.other_counted_amount)
    expenses = money(payload.expenses)

    cash_sales = money(pm["cash"])
    digital_wallet_sales = money(pm["digital"])
    card_sales = money(pm["card"])
    transfer_sales = money(pm["transfer"])
    other_income = money(pm["other"] + pm["paid_today"])

    collected_total = money(
        cash_sales + digital_wallet_sales + card_sales + transfer_sales + other_income
    )
    # expected_amount incluye el monto que se queda en caja (opening_amount) menos egresos
    # Por lo tanto la columna generada difference = counted_amount - expected_amount
    # equivale exactamente a: (counted_amount - opening_amount) - (collected_total - expenses)
    expected_amount = money(collected_total + opening_amount - expenses)
    counted_amount = money(
        bills_amount + coins_amount + digital_amount + other_counted_amount
    )

    closing = CashClosing(
        business_date=effective_date,
        closing_date=datetime.now(timezone.utc),
        opening_amount=opening_amount,
        cash_sales=cash_sales,
        card_sales=card_sales,
        transfer_sales=transfer_sales,
        digital_wallet_sales=digital_wallet_sales,
        other_income=other_income,
        expenses=expenses,
        bills_amount=bills_amount,
        coins_amount=coins_amount,
        digital_amount=digital_amount,
        other_counted_amount=other_counted_amount,
        expected_amount=expected_amount,
        counted_amount=counted_amount,
        notes=payload.notes.strip() if payload.notes else None,
        status="cerrada",
        created_by=current_user.id,
    )

    db.add(closing)

    try:
        db.commit()
        db.refresh(closing)
    except IntegrityError as e:
        db.rollback()
        print("ERROR AL GUARDAR ARQUEO:", repr(e.orig))
        raise HTTPException(
            status_code=400,
            detail=f"No se pudo guardar el arqueo de caja: {str(e.orig)}",
        )

    return serialize_cash_closing(closing, {current_user.id: current_user.full_name})


# =====================================================
# DASHBOARD
# =====================================================

@app.get("/api/dashboard")
def dashboard(
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    today = local_today()
    start_dt, end_dt = day_bounds_utc(today)

    products_count = (
        db.scalar(select(func.count()).select_from(Product)) or 0
    )

    low_stock = (
        db.scalar(
            select(func.count())
            .select_from(Product)
            .where(
                Product.active.is_(True),
                Product.stock <= Product.min_stock,
            )
        ) or 0
    )

    pending = (
        db.scalar(
            select(func.coalesce(func.sum(Receivable.balance), 0))
            .where(Receivable.balance > 0)
        ) or 0
    )

    paid_today = (
        db.scalar(
            select(func.coalesce(func.sum(ReceivablePayment.amount), 0))
            .where(
                ReceivablePayment.payment_date >= start_dt,
                ReceivablePayment.payment_date < end_dt,
            )
        ) or 0
    )

    sales_today = (
        db.scalar(
            select(func.coalesce(func.sum(Sale.total), 0))
            .where(
                Sale.sale_date >= start_dt,
                Sale.sale_date < end_dt,
                Sale.status != "anulada",
            )
        ) or 0
    )

    return {
        "products": products_count,
        "low_stock": low_stock,
        "pending": float(pending),
        "paid_today": float(paid_today),
        "sales_today": float(sales_today),
    }


# =====================================================
# REPORTES
# =====================================================

@app.get("/api/reports/cash")
def cash_report(
    start_date: date,
    end_date: date,
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if end_date < start_date:
        raise HTTPException(
            status_code=400,
            detail="La fecha final no puede ser menor que la fecha inicial.",
        )

    start_datetime, _ = day_bounds_utc(start_date)
    _, end_datetime = day_bounds_utc(end_date)

    sales = db.scalars(
        select(Sale)
        .options(
            selectinload(Sale.items)
            .selectinload(SaleItem.product)
            .selectinload(Product.category)
        )
        .where(
            Sale.sale_date >= start_datetime,
            Sale.sale_date < end_datetime,
            Sale.status != "anulada",
        )
        .order_by(Sale.sale_date.desc())
    ).all()

    movements = db.scalars(
        select(CashMovement)
        .where(
            CashMovement.movement_date >= start_datetime,
            CashMovement.movement_date < end_datetime,
        )
        .order_by(CashMovement.movement_date.desc())
    ).all()

    total_sales = Decimal("0.00")
    total_income = Decimal("0.00")
    total_expenses = Decimal("0.00")

    cash = Decimal("0.00")
    yape = Decimal("0.00")
    plin = Decimal("0.00")
    card = Decimal("0.00")
    transfer = Decimal("0.00")
    other = Decimal("0.00")

    income_movements = 0
    expense_movements = 0

    by_category: dict[str, Decimal] = {}

    for sale in sales:
        total_sales += money(sale.total)
        for item in sale.items:
            cat_name = (
                item.product.category.name
                if item.product and item.product.category
                else "Sin categoría"
            )
            by_category[cat_name] = by_category.get(cat_name, Decimal("0.00")) + money(item.line_total)

    for movement in movements:
        amount = money(movement.amount)

        if movement.movement_type.lower() == "ingreso":
            total_income += amount
            income_movements += 1

            method = normalize_cash_payment_method(movement.payment_method)

            if method == "efectivo":
                cash += amount
            elif method == "yape":
                yape += amount
            elif method == "plin":
                plin += amount
            elif method == "tarjeta":
                card += amount
            elif method == "transferencia":
                transfer += amount
            else:
                other += amount

        elif movement.movement_type.lower() == "egreso":
            total_expenses += amount
            expense_movements += 1

    net = money(total_income - total_expenses)

    daily = {}
    current_date = start_date

    while current_date <= end_date:
        key = current_date.isoformat()
        daily[key] = {
            "date": key,
            "sales": Decimal("0.00"),
            "income": Decimal("0.00"),
            "expenses": Decimal("0.00"),
            "net": Decimal("0.00"),
        }
        current_date += timedelta(days=1)

    for sale in sales:
        sd = sale.sale_date
        if sd.tzinfo is None:
            sd = sd.replace(tzinfo=timezone.utc)
        key = sd.astimezone(LIMA_TZ).date().isoformat()
        if key in daily:
            daily[key]["sales"] += money(sale.total)

    for movement in movements:
        md = movement.movement_date
        if md.tzinfo is None:
            md = md.replace(tzinfo=timezone.utc)
        key = md.astimezone(LIMA_TZ).date().isoformat()
        if key not in daily:
            continue

        amount = money(movement.amount)
        if movement.movement_type.lower() == "ingreso":
            daily[key]["income"] += amount
        elif movement.movement_type.lower() == "egreso":
            daily[key]["expenses"] += amount

    for item in daily.values():
        item["sales"] = float(money(item["sales"]))
        item["income"] = float(money(item["income"]))
        item["expenses"] = float(money(item["expenses"]))
        item["net"] = float(money(item["income"] - item["expenses"]))

    movement_rows = [
        {
            "id": movement.id,
            "date": movement.movement_date,
            "type": movement.movement_type,
            "concept": movement.concept,
            "amount": float(money(movement.amount)),
            "payment_method": movement.payment_method,
            "sale_id": movement.sale_id,
            "receivable_payment_id": movement.receivable_payment_id,
            "notes": movement.notes,
        }
        for movement in movements
    ]

    return {
        "start_date": start_date.isoformat(),
        "end_date": end_date.isoformat(),
        "summary": {
            "sales": float(money(total_sales)),
            "income": float(money(total_income)),
            "expenses": float(money(total_expenses)),
            "net": float(net),
            "sales_count": len(sales),
            "income_movements": income_movements,
            "expense_movements": expense_movements,
        },
        "payment_methods": {
            "cash": float(money(cash)),
            "yape": float(money(yape)),
            "plin": float(money(plin)),
            "card": float(money(card)),
            "transfer": float(money(transfer)),
            "other": float(money(other)),
        },
        "categories": [
            {"name": name, "total": float(money(total))}
            for name, total in sorted(by_category.items(), key=lambda kv: kv[0])
        ],
        "daily": list(daily.values()),
        "movements": movement_rows,
    }
