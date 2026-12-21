import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { NavLink } from 'react-router-dom'
import {
  Package,
  CheckCircle2,
  Search,
  Trash2,
  X,
  RefreshCw,
  CreditCard,
  CircleDollarSign,
  ArrowUpRight,
  Plus,
  Minus,
  Banknote,
  ReceiptText,
  Printer,
  Candy,
  PencilRuler,
  IceCream2,
  Wallet,
} from 'lucide-react'

import {
  api,
  type Product,
  type Debt,
  type Sale,
  type SaleItemInput,
  type CashSummary,
  type Customer,
} from '../api'
import { useAuth } from '../auth'
import Shell from '../components/Shell'
import Kpi from '../components/Kpi'
import Panel from '../components/Panel'
import Empty from '../components/Empty'

const money = (n: number) => `S/ ${Number(n || 0).toFixed(2)}`

type CartItem = {
  product: Product
  quantity: number
}

function categoryStyle(name: string) {
  const n = name.toLowerCase()
  if (n.includes('impresion')) {
    return { color: '#1d4ed8', bg: '#eff6ff', bar: 'cat-bar-impresiones', icon: Printer }
  }
  if (n.includes('golosina')) {
    return { color: '#c2410c', bg: '#fff7ed', bar: 'cat-bar-golosinas', icon: Candy }
  }
  if (n.includes('util') || n.includes('útil')) {
    return { color: '#6d28d9', bg: '#f5f3ff', bar: 'cat-bar-utiles', icon: PencilRuler }
  }
  if (n.includes('chupete')) {
    return { color: '#047857', bg: '#ecfdf5', bar: 'cat-bar-chupetes', icon: IceCream2 }
  }
  return { color: '#475569', bg: '#f1f5f9', bar: 'cat-bar-default', icon: Package }
}

function methodLabel(method: string) {
  const m = (method || '').toLowerCase()
  if (m === 'efectivo') return 'Efectivo'
  if (m === 'yape') return 'Yape'
  if (m === 'plin') return 'Plin'
  if (m === 'tarjeta') return 'Tarjeta'
  if (m === 'transferencia') return 'Transferencia'
  if (m === 'credito') return 'Crédito'
  return method || '—'
}

export default function Dashboard() {
  const { user } = useAuth()
  const [sales, setSales] = useState<Sale[]>([])
  const [debts, setDebts] = useState<Debt[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [customers, setCustomers] = useState<Customer[]>([])
  const [cashSummary, setCashSummary] = useState<CashSummary | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [loading, setLoading] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [searchProduct, setSearchProduct] = useState('')
  const [cart, setCart] = useState<CartItem[]>([])
  const [paymentMethod, setPaymentMethod] = useState('Efectivo')
  const [notes, setNotes] = useState('')

  async function load() {
    setRefreshing(true)
    try {
      const [salesData, debtsData, productsData, customersData, summaryData] =
        await Promise.all([
          api.sales(),
          api.debts(),
          api.products(),
          api.customers(),
          api.cashSummary(),
        ])

      setSales(salesData)
      setDebts(debtsData)
      setProducts(productsData)
      setCustomers(customersData)
      setCashSummary(summaryData)
      setError('')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setRefreshing(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  const availableProducts = useMemo(() => {
    const term = searchProduct.trim().toLowerCase()
    if (!term) return []

    return products
      .filter((p) => p.active)
      .filter(
        (p) =>
          p.name.toLowerCase().includes(term) ||
          p.sku.toLowerCase().includes(term) ||
          (p.category_name || '').toLowerCase().includes(term),
      )
      .slice(0, 8)
  }, [products, searchProduct])

  function addToCart(product: Product) {
    setError('')
    setSuccess('')

    const existing = cart.find((item) => item.product.id === product.id)

    if (existing) {
      setCart((current) =>
        current.map((item) =>
          item.product.id === product.id
            ? { ...item, quantity: item.quantity + 1 }
            : item,
        ),
      )
    } else {
      setCart((current) => [...current, { product, quantity: 1 }])
    }

    setSearchProduct('')
  }

  function toggleNewSaleForm() {
    setShowForm((current) => {
      const next = !current
      if (next) {
        void load()
      }
      return next
    })
    setError('')
    setSuccess('')
  }

  function changeQuantity(productId: number, quantity: number) {
    const product = products.find((p) => p.id === productId)
    if (!product) return

    if (quantity < 1) {
      removeFromCart(productId)
      return
    }

    setError('')
    setCart((current) =>
      current.map((item) =>
        item.product.id === productId ? { ...item, quantity } : item,
      ),
    )
  }

  function removeFromCart(productId: number) {
    setCart((current) => current.filter((item) => item.product.id !== productId))
  }

  const cartTotal = cart.reduce(
    (sum, item) => sum + Number(item.product.sale_price) * item.quantity,
    0,
  )

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError('')
    setSuccess('')

    if (cart.length === 0) {
      setError('Busca y agrega al menos un producto a la venta.')
      return
    }

    const items: SaleItemInput[] = cart.map((item) => ({
      product_id: item.product.id,
      quantity: item.quantity,
      unit_price: Number(item.product.sale_price),
      discount: 0,
    }))

    setLoading(true)

    try {
      await api.addSale({
        customer_id: null,
        items,
        discount: 0,
        tax: 0,
        payment_method: paymentMethod,
        status: 'Completada',
        notes: notes.trim() || null,
      })

      setCart([])
      setSearchProduct('')
      setPaymentMethod('Efectivo')
      setNotes('')
      setShowForm(false)
      setSuccess('Venta registrada correctamente en la base de datos.')
      await load()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }

  const pendingDebts = useMemo(
    () => debts.filter((d) => Number(d.balance || 0) > 0),
    [debts],
  )

  const totalPending = useMemo(
    () => pendingDebts.reduce((sum, d) => sum + Number(d.balance || 0), 0),
    [pendingDebts],
  )

  const activeProducts = useMemo(
    () => products.filter((p) => p.active).length,
    [products],
  )

  const salesToday = Number(cashSummary?.sales_total || 0)
  const collectedToday = Number(cashSummary?.collected_total || 0)
  const salesCountToday = Number(cashSummary?.sales_count || 0)

  const maxCategoryTotal = useMemo(() => {
    const totals = cashSummary?.categories.map((c) => c.total) || []
    return Math.max(...totals, 1)
  }, [cashSummary])

  const totalCategoriesSum = useMemo(
    () => (cashSummary?.categories || []).reduce((sum, c) => sum + c.total, 0),
    [cashSummary],
  )

  function productName(productId: number) {
    return products.find((p) => p.id === productId)?.name ?? `Producto #${productId}`
  }

  function customerName(customerId: number) {
    return customers.find((c) => c.id === customerId)?.name ?? `Cliente #${customerId}`
  }

  const firstName = (user?.full_name || 'Administrador').split(' ')[0]

  return (
    <Shell
      title="Panel general"
      subtitle="Resumen ejecutivo de ventas, ingresos por categoría y cuentas por cobrar."
    >
      {/* Banner ejecutivo */}
      <section className="exec-banner">
        <div className="exec-banner-info">
          <span className="exec-badge">RESUMEN OPERATIVO</span>
          <h2>Buen día, {firstName}</h2>
          <p>
            Supervisa en tiempo real las ventas por categoría, el flujo de caja y
            el estado de las cuentas pendientes de Internet Hegoras.
          </p>
        </div>

        <div className="exec-banner-actions">
          <button
            type="button"
            className="btn btn-light exec-btn-ghost"
            onClick={() => void load()}
            disabled={refreshing}
          >
            <RefreshCw size={15} className={refreshing ? 'spin' : ''} />
            Actualizar
          </button>

          <NavLink to="/mantenimientos/caja" className="btn btn-light exec-btn-ghost">
            <Banknote size={15} />
            Ir a caja
          </NavLink>

          <button
            type="button"
            className="btn exec-btn-primary"
            onClick={toggleNewSaleForm}
          >
            {showForm ? <X size={15} /> : <Plus size={15} />}
            {showForm ? 'Cerrar formulario' : 'Nueva venta'}
          </button>
        </div>
      </section>

      {error && (
        <div className="error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} aria-label="Cerrar error">
            <X size={16} />
          </button>
        </div>
      )}

      {success && (
        <div className="success" role="status">
          <span>{success}</span>
          <button type="button" onClick={() => setSuccess('')} aria-label="Cerrar mensaje">
            <X size={16} />
          </button>
        </div>
      )}

      {/* 4 KPIs ejecutivos */}
      <div className="kpi-grid four-kpi">
        <Kpi
          label="Ventas de hoy"
          value={money(salesToday)}
          icon={CircleDollarSign}
          tone="blue"
          note={`${salesCountToday} operación(es) registrada(s)`}
        />
        <Kpi
          label="Cobrado en caja"
          value={money(collectedToday)}
          icon={Wallet}
          tone="green"
          note="Efectivo, digital y abonos"
        />
        <Kpi
          label="Saldo por cobrar"
          value={money(totalPending)}
          icon={CreditCard}
          tone="orange"
          note={`${pendingDebts.length} cuenta(s) pendiente(s)`}
        />
        <Kpi
          label="Productos activos"
          value={String(activeProducts)}
          icon={Package}
          tone="violet"
          note={`${products.length} registrado(s) en catálogo`}
        />
      </div>

      <div className="dashboard-grid">
        {/* Columna principal */}
        <div className="stack">
          <Panel
            title="Registro de ventas"
            subtitle="Últimas transacciones realizadas y registro rápido"
            action={
              <button
                type="button"
                className="btn btn-primary"
                onClick={toggleNewSaleForm}
              >
                {showForm ? <X size={15} /> : <Plus size={15} />}
                {showForm ? 'Cancelar' : 'Nueva venta'}
              </button>
            }
          >
            {showForm && (
              <form className="dash-sale-form" onSubmit={submit}>
                <div className="dash-sale-search">
                  <label htmlFor="product-search">
                    Buscar producto por nombre, SKU o categoría
                  </label>
                  <div className="dash-search-box">
                    <Search size={17} />
                    <input
                      id="product-search"
                      type="text"
                      autoComplete="off"
                      placeholder="Escribe el nombre del producto (ej.: Inka Cola, Fanta, Sporade...)"
                      value={searchProduct}
                      onChange={(e) => setSearchProduct(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && searchProduct.trim()) {
                          e.preventDefault()
                          if (availableProducts.length > 0) {
                            addToCart(availableProducts[0])
                          }
                        }
                      }}
                    />
                    {searchProduct && (
                      <button
                        type="button"
                        className="dash-search-clear"
                        onClick={() => setSearchProduct('')}
                        aria-label="Limpiar búsqueda"
                      >
                        <X size={15} />
                      </button>
                    )}
                  </div>

                  {searchProduct.trim() !== '' && (
                    <div className="dash-suggestions" role="listbox">
                      {availableProducts.map((product) => {
                        const catLabel = product.category_name || 'Sin categoría'
                        const meta = categoryStyle(catLabel)
                        const CatIcon = meta.icon
                        return (
                          <button
                            type="button"
                            key={product.id}
                            className="dash-suggestion-item"
                            onClick={() => addToCart(product)}
                          >
                            <span
                              className="dash-suggestion-icon"
                              style={{ color: meta.color, background: meta.bg }}
                            >
                              <CatIcon size={16} />
                            </span>

                            <span className="dash-suggestion-meta">
                              <strong>{product.name}</strong>
                              <small>
                                <span>SKU: {product.sku}</span>
                                <span
                                  className="dash-suggestion-cat"
                                  style={{ color: meta.color, background: meta.bg }}
                                >
                                  {catLabel}
                                </span>
                              </small>
                            </span>

                            <span className="dash-suggestion-price">
                              <strong className="num-val">
                                {money(Number(product.sale_price))}
                              </strong>
                              <span className="dash-add-pill">
                                <Plus size={12} /> Agregar
                              </span>
                            </span>
                          </button>
                        )
                      })}

                      {availableProducts.length === 0 && (
                        <div className="dash-no-results">
                          No se encontraron productos activos que coincidan con “{searchProduct.trim()}”.
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="dash-cart-box">
                  <div className="dash-cart-head">
                    <h3>Productos seleccionados</h3>
                    <span>
                      {cart.length} {cart.length === 1 ? 'producto' : 'productos'}
                    </span>
                  </div>

                  {cart.length === 0 ? (
                    <div className="dash-cart-empty">
                      Escribe arriba para filtrar y seleccionar los productos de la venta.
                    </div>
                  ) : (
                    <div className="table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th>Producto</th>
                            <th className="num-col">Precio</th>
                            <th>Cantidad</th>
                            <th className="num-col">Importe</th>
                            <th></th>
                          </tr>
                        </thead>
                        <tbody>
                          {cart.map((item) => (
                            <tr key={item.product.id}>
                              <td>
                                <b>{item.product.name}</b>
                                <small className="cart-sku">
                                  {item.product.sku} · {item.product.category_name || 'Sin categoría'}
                                </small>
                              </td>
                              <td className="num-col num-val">
                                {money(Number(item.product.sale_price))}
                              </td>
                              <td>
                                <div className="sale-quantity-control">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      changeQuantity(item.product.id, item.quantity - 1)
                                    }
                                    aria-label={`Reducir cantidad de ${item.product.name}`}
                                  >
                                    <Minus size={13} />
                                  </button>
                                  <input
                                    type="number"
                                    min="1"
                                    value={item.quantity}
                                    aria-label={`Cantidad de ${item.product.name}`}
                                    onChange={(e) =>
                                      changeQuantity(item.product.id, Number(e.target.value))
                                    }
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      changeQuantity(item.product.id, item.quantity + 1)
                                    }
                                    aria-label={`Aumentar cantidad de ${item.product.name}`}
                                  >
                                    <Plus size={13} />
                                  </button>
                                </div>
                              </td>
                              <td className="num-col num-val">
                                <b>{money(Number(item.product.sale_price) * item.quantity)}</b>
                              </td>
                              <td>
                                <button
                                  type="button"
                                  className="btn-icon-danger"
                                  title="Quitar producto"
                                  onClick={() => removeFromCart(item.product.id)}
                                >
                                  <Trash2 size={15} />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="dash-sale-fields">
                  <label>
                    Método de pago
                    <select
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value)}
                    >
                      <option value="Efectivo">Efectivo</option>
                      <option value="Yape">Yape</option>
                      <option value="Plin">Plin</option>
                      <option value="Tarjeta">Tarjeta</option>
                      <option value="Transferencia">Transferencia</option>
                      <option value="Crédito">Crédito / Fiado</option>
                    </select>
                  </label>

                  <label>
                    Observación (opcional)
                    <input
                      type="text"
                      maxLength={500}
                      placeholder="Referencia o detalle de la venta"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                    />
                  </label>
                </div>

                {error && (
                  <div className="error" role="alert" style={{ marginBottom: 0 }}>
                    <span>{error}</span>
                    <button type="button" onClick={() => setError('')} aria-label="Cerrar error">
                      <X size={16} />
                    </button>
                  </div>
                )}

                <div className="dash-sale-footer">
                  <div className="dash-sale-total">
                    <span>
                      Unidades: <b>{cart.reduce((sum, item) => sum + item.quantity, 0)}</b>
                    </span>
                    <strong className="num-val">Total: {money(cartTotal)}</strong>
                  </div>

                  <div className="dash-sale-actions">
                    <button
                      className="btn btn-light"
                      type="button"
                      onClick={() => {
                        setCart([])
                        setSearchProduct('')
                        setNotes('')
                        setPaymentMethod('Efectivo')
                        setError('')
                      }}
                    >
                      <Trash2 size={15} /> Limpiar
                    </button>

                    <button
                      className="btn btn-primary"
                      type="submit"
                      disabled={loading || cart.length === 0}
                    >
                      {loading ? (
                        <RefreshCw className="spin" size={15} />
                      ) : (
                        <CheckCircle2 size={15} />
                      )}
                      {loading ? 'Registrando...' : 'Confirmar venta'}
                    </button>
                  </div>
                </div>
              </form>
            )}

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Comprobante</th>
                    <th>Detalle</th>
                    <th>Fecha</th>
                    <th>Pago</th>
                    <th className="num-col">Total</th>
                    <th>Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {sales.slice(0, 10).map((item) => (
                    <tr key={item.id}>
                      <td>
                        <span className="sku">{item.sale_number}</span>
                      </td>
                      <td>
                        {item.items?.length
                          ? item.items
                              .map(
                                (detail) =>
                                  `${detail.product_name || productName(detail.product_id)} × ${detail.quantity}`,
                              )
                              .join(', ')
                          : 'Sin detalle'}
                      </td>
                      <td className="muted-cell">
                        {item.sale_date
                          ? new Date(item.sale_date).toLocaleString('es-PE', {
                              day: '2-digit',
                              month: '2-digit',
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : '—'}
                      </td>
                      <td>
                        <span className="method-pill">{methodLabel(item.payment_method)}</span>
                      </td>
                      <td className="num-col num-val">
                        <b>{money(Number(item.total))}</b>
                      </td>
                      <td>
                        <span
                          className={`status ${
                            item.status.toLowerCase() === 'anulada' ? 'pending' : 'paid'
                          }`}
                        >
                          {item.status.charAt(0).toUpperCase() + item.status.slice(1)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {!sales.length && (
                <Empty text="No hay ventas registradas todavía. Usa Nueva venta para comenzar." />
              )}
            </div>
          </Panel>
        </div>

        {/* Columna lateral ejecutiva */}
        <div className="stack">
          <Panel
            title="Cuentas por cobrar"
            subtitle="Saldos pendientes más recientes"
            action={
              <NavLink className="text-link" to="/mantenimientos/pagos">
                Ver todas <ArrowUpRight size={14} />
              </NavLink>
            }
          >
            <div className="debt-list">
              {pendingDebts.slice(0, 4).map((d) => {
                const name = customerName(d.customer_id)
                return (
                  <div className="debt-item" key={d.id}>
                    <div className="debt-avatar">{name.slice(0, 1).toUpperCase()}</div>
                    <div className="debt-name">
                      <b>{name}</b>
                      <small>{d.description || 'Cuenta por cobrar'}</small>
                    </div>
                    <div className="debt-amount">
                      <b className="num-val">{money(Number(d.balance || 0))}</b>
                      <span className="status pending">
                        {Number(d.paid_amount || 0) > 0 ? 'Parcial' : 'Pendiente'}
                      </span>
                    </div>
                  </div>
                )
              })}

              {!pendingDebts.length && (
                <Empty text="No hay cuentas con saldo pendiente." />
              )}
            </div>
          </Panel>

          <Panel
            title="Resumen de caja hoy"
            subtitle="Distribución por método de cobro"
            action={
              <NavLink className="text-link" to="/mantenimientos/caja">
                Arqueo <ArrowUpRight size={14} />
              </NavLink>
            }
          >
            <div className="cash-summary">
              <div>
                <span>
                  <i className="dot green-dot" />
                  Efectivo
                </span>
                <b className="num-val">{money(cashSummary?.payment_methods.cash || 0)}</b>
              </div>
              <div>
                <span>
                  <i className="dot purple-dot" />
                  Yape / Plin
                </span>
                <b className="num-val">{money(cashSummary?.payment_methods.digital || 0)}</b>
              </div>
              <div>
                <span>
                  <i className="dot blue-dot" />
                  Tarjeta / Transferencia
                </span>
                <b className="num-val">
                  {money(
                    (cashSummary?.payment_methods.card || 0) +
                      (cashSummary?.payment_methods.transfer || 0),
                  )}
                </b>
              </div>
              <div>
                <span>
                  <i className="dot orange-dot" />
                  Abonos recibidos hoy
                </span>
                <b className="num-val">{money(cashSummary?.payment_methods.paid_today || 0)}</b>
              </div>
              <div className="cash-total">
                <span>Total cobrado</span>
                <b className="num-val">{money(collectedToday)}</b>
              </div>
            </div>

            <div className="cash-hint">
              <ReceiptText size={15} />
              <span>
                Para descontar el monto que se queda en caja y guardar el cierre,
                accede al módulo <b>Caja y arqueo</b>.
              </span>
            </div>
          </Panel>

          <Panel
            title="Ventas por categoría"
            subtitle="Participación de hoy en caja"
            action={
              <NavLink className="text-link" to="/mantenimientos/caja">
                Ver detalle <ArrowUpRight size={14} />
              </NavLink>
            }
          >
            <div className="exec-cat-list">
              {(cashSummary?.categories || []).map((cat) => {
                const meta = categoryStyle(cat.name)
                const Icon = meta.icon
                const pct =
                  totalCategoriesSum > 0
                    ? Math.round((cat.total / totalCategoriesSum) * 100)
                    : 0
                const barWidth =
                  cat.total > 0 ? Math.max(6, (cat.total / maxCategoryTotal) * 100) : 0

                return (
                  <div className="exec-cat-row" key={cat.name}>
                    <div className="exec-cat-head">
                      <span className="exec-cat-label">
                        <span
                          className="exec-cat-icon"
                          style={{ color: meta.color, background: meta.bg }}
                        >
                          <Icon size={15} />
                        </span>
                        <span>
                          <b>{cat.name}</b>
                          <small>{cat.quantity} und.</small>
                        </span>
                      </span>

                      <span className="exec-cat-amount">
                        <b className="num-val">{money(cat.total)}</b>
                        <small>{pct}%</small>
                      </span>
                    </div>

                    <div className="exec-cat-track">
                      <div
                        className={`exec-cat-fill ${meta.bar}`}
                        style={{ width: `${barWidth}%` }}
                      />
                    </div>
                  </div>
                )
              })}

              {!cashSummary?.categories.length && (
                <Empty text="Sin datos de categorías disponibles." />
              )}
            </div>
          </Panel>
        </div>
      </div>
    </Shell>
  )
}
