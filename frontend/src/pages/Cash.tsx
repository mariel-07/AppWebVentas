import { useEffect, useState } from 'react'
import {
  Banknote,
  CircleDollarSign,
  CheckCircle2,
  AlertTriangle,
  ReceiptText,
  RefreshCw,
  Save,
  Printer,
  Candy,
  PencilRuler,
  IceCream2,
  Package,
  CalendarDays,
  History,
  MinusCircle,
} from 'lucide-react'

import { api, type CashClosing, type CashSummary } from '../api'
import Shell from '../components/Shell'
import Kpi from '../components/Kpi'
import Panel from '../components/Panel'
import Empty from '../components/Empty'

const money = (n: number) => `S/ ${Number(n || 0).toFixed(2)}`

function todayLocal() {
  return new Date().toLocaleDateString('en-CA')
}

function formatDateTime(value?: string | null) {
  if (!value) return '—'
  return new Date(value).toLocaleString('es-PE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function categoryMeta(name: string) {
  const n = name.toLowerCase()
  if (n.includes('impresion')) {
    return { icon: Printer, cls: 'cat-card-impresiones' }
  }
  if (n.includes('golosina')) {
    return { icon: Candy, cls: 'cat-card-golosinas' }
  }
  if (n.includes('util') || n.includes('útil')) {
    return { icon: PencilRuler, cls: 'cat-card-utiles' }
  }
  if (n.includes('chupete')) {
    return { icon: IceCream2, cls: 'cat-card-chupetes' }
  }
  return { icon: Package, cls: 'cat-card-default' }
}

type CashValues = {
  cashFund: number
  bills: number
  coins: number
  yape: number
  other: number
}

const emptySummary = (dateStr: string): CashSummary => ({
  date: dateStr,
  sales_count: 0,
  sales_total: 0,
  collected_total: 0,
  payment_methods: {
    cash: 0,
    yape: 0,
    plin: 0,
    digital: 0,
    card: 0,
    transfer: 0,
    credit: 0,
    other: 0,
    paid_today: 0,
  },
  categories: [],
  latest_closing: null,
})

export default function Cash() {
  const [selectedDate, setSelectedDate] = useState(todayLocal())
  const [summary, setSummary] = useState<CashSummary>(
    emptySummary(todayLocal()),
  )
  const [closings, setClosings] = useState<CashClosing[]>([])
  const [values, setValues] = useState<CashValues>({
    cashFund: 0,
    bills: 0,
    coins: 0,
    yape: 0,
    other: 0,
  })
  const [notes, setNotes] = useState('')

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  async function load(targetDate = selectedDate, applyLatestClosing = true) {
    setLoading(true)
    setError('')

    try {
      const [summaryData, closingsData] = await Promise.all([
        api.cashSummary(targetDate),
        api.cashClosings(15),
      ])

      setSummary(summaryData)
      setClosings(closingsData)

      if (applyLatestClosing && summaryData.latest_closing) {
        const lc = summaryData.latest_closing
        setValues({
          cashFund: Number(lc.opening_amount || 0),
          bills: Number(lc.bills_amount || 0),
          coins: Number(lc.coins_amount || 0),
          yape: Number(lc.digital_amount || 0),
          other: Number(lc.other_counted_amount || 0),
        })
        setNotes(lc.notes || '')
      }
    } catch (e) {
      setError(
        (e as Error).message ||
          'No se pudieron cargar los datos de caja.',
      )
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load(selectedDate, true)
  }, [selectedDate])

  const pm = summary.payment_methods
  const expectedSales = Number(summary.collected_total || 0)
  const cashFund = Number(values.cashFund || 0)

  // Ventas / ingresos del día menos el monto que se queda en caja
  const salesMinusFund = Number((expectedSales - cashFund).toFixed(2))

  // Total físico + digital contado
  const counted = Number(
    (
      Number(values.bills || 0) +
      Number(values.coins || 0) +
      Number(values.yape || 0) +
      Number(values.other || 0)
    ).toFixed(2),
  )

  // Conteo neto luego de restar el monto que se queda en caja
  const netCounted = Number((counted - cashFund).toFixed(2))

  // Diferencia de arqueo:
  // (total contado - caja que se queda) - ingresos esperados del día
  // === total contado - (ingresos esperados + caja que se queda)
  const difference = Number((netCounted - expectedSales).toFixed(2))

  function updateValue(key: keyof CashValues, value: number) {
    setValues((current) => ({
      ...current,
      [key]: Math.max(0, Number.isFinite(value) ? value : 0),
    }))
    setSuccess('')
  }

  function resetCount() {
    setValues({
      cashFund: 0,
      bills: 0,
      coins: 0,
      yape: 0,
      other: 0,
    })
    setNotes('')
    setSuccess('')
  }

  async function saveClosing() {
    setError('')
    setSuccess('')
    setSaving(true)

    try {
      const saved = await api.saveCashClosing({
        business_date: selectedDate,
        opening_amount: Number(values.cashFund || 0),
        bills_amount: Number(values.bills || 0),
        coins_amount: Number(values.coins || 0),
        digital_amount: Number(values.yape || 0),
        other_counted_amount: Number(values.other || 0),
        expenses: 0,
        notes: notes.trim() || null,
      })

      const diff = Number(saved.difference || 0)
      setSuccess(
        diff === 0
          ? 'Arqueo guardado en la base de datos. ¡La caja está cuadrada!'
          : diff > 0
            ? `Arqueo guardado en la base de datos. Sobrante: ${money(diff)}.`
            : `Arqueo guardado en la base de datos. Faltante: ${money(diff)}.`,
      )
      await load(selectedDate, false)
    } catch (e) {
      setError(
        (e as Error).message || 'No se pudo guardar el arqueo en la BD.',
      )
    } finally {
      setSaving(false)
    }
  }

  const fields: {
    key: keyof CashValues
    label: string
    hint: string
    highlight?: boolean
  }[] = [
    {
      key: 'cashFund',
      label: 'Caja (monto que se queda en caja)',
      hint: 'Se resta a las ventas del día y al dinero contado',
      highlight: true,
    },
    {
      key: 'bills',
      label: 'Billetes',
      hint: 'Total de billetes contados',
    },
    {
      key: 'coins',
      label: 'Monedas',
      hint: 'Total de monedas contadas',
    },
    {
      key: 'yape',
      label: 'Yape / pagos digitales',
      hint: 'Importe digital contado (Yape / Plin)',
    },
    {
      key: 'other',
      label: 'Otros ingresos contados',
      hint: 'Otros importes recibidos (tarjetas, transferencias, etc.)',
    },
  ]

  return (
    <Shell
      title="Caja / Arqueo"
      subtitle="Consulta las ventas por categoría, descuenta el monto que se queda en caja y guarda el arqueo en tu base de datos."
    >
      {error && (
        <div className="error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')}>
            ×
          </button>
        </div>
      )}

      {success && (
        <div className="success" role="status">
          <span>{success}</span>
          <button type="button" onClick={() => setSuccess('')}>
            ×
          </button>
        </div>
      )}

      <div className="cash-toolbar">
        <label className="cash-date-picker">
          <CalendarDays size={16} />
          <span>Fecha de caja:</span>
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => {
              setSelectedDate(e.target.value)
              setSuccess('')
            }}
          />
        </label>

        <button
          type="button"
          className="btn btn-light"
          onClick={() => void load(selectedDate, false)}
          disabled={loading}
        >
          <RefreshCw size={15} className={loading ? 'spin' : ''} />
          Actualizar datos
        </button>
      </div>

      {/* KPIs principales */}
      <div className="kpi-grid four-kpi">
        <Kpi
          label="Ventas cobradas del día"
          value={money(expectedSales)}
          icon={Banknote}
          tone="blue"
          note={`${summary.sales_count} venta(s) + abonos`}
        />

        <Kpi
          label="Caja (se queda)"
          value={money(cashFund)}
          icon={MinusCircle}
          tone="violet"
          note="Monto descontado del día"
        />

        <Kpi
          label="Ventas menos caja"
          value={money(salesMinusFund)}
          icon={CircleDollarSign}
          tone="green"
          note="Ingresos del día − caja"
        />

        <Kpi
          label="Diferencia de arqueo"
          value={money(difference)}
          icon={difference === 0 ? CheckCircle2 : AlertTriangle}
          tone={difference === 0 ? 'green' : 'orange'}
          note={
            difference === 0
              ? 'Caja cuadrada'
              : difference > 0
                ? 'Sobrante por revisar'
                : 'Faltante por revisar'
          }
        />
      </div>

      {/* Desglose por categoría */}
      <Panel
        title="Ventas del día por categoría"
        subtitle="Cada producto vendido suma automáticamente a su categoría en caja."
      >
        <div className="cash-categories-grid">
          {summary.categories.map((cat) => {
            const { icon: Icon, cls } = categoryMeta(cat.name)
            return (
              <div className={`cash-cat-card ${cls}`} key={cat.name}>
                <div className="cash-cat-top">
                  <span className="cash-cat-icon">
                    <Icon size={20} />
                  </span>
                  <span className="cash-cat-qty">
                    {cat.quantity} und.
                  </span>
                </div>
                <small className="cash-cat-name">{cat.name}</small>
                <strong className="cash-cat-total">
                  {money(cat.total)}
                </strong>
                <div className="cash-cat-breakdown">
                  <span>Efectivo: {money(cat.cash_total)}</span>
                  <span>Digital: {money(cat.digital_total)}</span>
                </div>
                {cat.credit_total > 0 && (
                  <small className="cash-cat-credit">
                    Crédito: {money(cat.credit_total)}
                  </small>
                )}
              </div>
            )
          })}

          {!summary.categories.length && !loading && (
            <Empty text="No hay categorías configuradas en la base de datos." />
          )}
        </div>
      </Panel>

      <div className="cash-grid" style={{ marginTop: 22 }}>
        <Panel
          title="Resumen de ingresos"
          subtitle={`Movimientos registrados el ${selectedDate}`}
        >
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Concepto</th>
                  <th>Importe</th>
                </tr>
              </thead>

              <tbody>
                <tr>
                  <td>Ventas en efectivo</td>
                  <td>{money(pm.cash)}</td>
                </tr>
                <tr>
                  <td>Yape / Plin (digital)</td>
                  <td>{money(pm.digital)}</td>
                </tr>
                <tr>
                  <td>Tarjetas</td>
                  <td>{money(pm.card)}</td>
                </tr>
                <tr>
                  <td>Transferencias</td>
                  <td>{money(pm.transfer)}</td>
                </tr>
                <tr>
                  <td>Otros métodos de pago</td>
                  <td>{money(pm.other)}</td>
                </tr>
                <tr>
                  <td>Abonos de cuentas por cobrar</td>
                  <td>{money(pm.paid_today)}</td>
                </tr>
                <tr>
                  <td>Ventas al crédito (no cobradas)</td>
                  <td>{money(pm.credit)}</td>
                </tr>
                <tr className="total-row">
                  <td>Ingresos esperados del día</td>
                  <td>{money(expectedSales)}</td>
                </tr>
                <tr>
                  <td>Menos: Monto que se queda en caja</td>
                  <td className="cash-minus">− {money(cashFund)}</td>
                </tr>
                <tr className="total-row cash-net-highlight">
                  <td>Ventas del día menos caja</td>
                  <td>{money(salesMinusFund)}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="cash-note">
            <ReceiptText size={18} />
            <span>
              Los importes provienen directamente de las ventas por categoría
              y abonos en tu base de datos PostgreSQL. El monto ingresado en{' '}
              <b>Caja</b> se resta de las ventas del día y del conteo total
              para obtener el saldo real.
            </span>
          </div>
        </Panel>

        <Panel
          title="Conteo físico y digital"
          subtitle="Ingresa el monto que se queda en caja y el dinero contado"
        >
          <div className="count-form">
            {fields.map((field) => (
              <label
                className={`count-row ${field.highlight ? 'count-row-fund' : ''}`}
                key={field.key}
              >
                <span>
                  <b>{field.label}</b>
                  <small>{field.hint}</small>
                </span>

                <div className="money-input">
                  <span>S/</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={values[field.key]}
                    onChange={(e) =>
                      updateValue(field.key, Number(e.target.value))
                    }
                  />
                </div>
              </label>
            ))}

            <label className="cash-notes-field">
              <span>Notas u observación (opcional)</span>
              <input
                type="text"
                maxLength={500}
                placeholder="Ej. Se dejan S/ 50.00 en sencillo para mañana"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </label>
          </div>

          <div className="count-summary-box">
            <div className="count-summary-line">
              <span>Total contado (físico + digital)</span>
              <b>{money(counted)}</b>
            </div>
            <div className="count-summary-line minus">
              <span>Menos: Caja que se queda</span>
              <b>− {money(cashFund)}</b>
            </div>
            <div className="count-summary-line net">
              <span>Conteo neto (sin caja)</span>
              <b>{money(netCounted)}</b>
            </div>
            <div className="count-summary-line expected">
              <span>Esperado en ventas del día</span>
              <b>{money(expectedSales)}</b>
            </div>
          </div>

          <div
            className={`difference-box ${
              difference === 0
                ? 'difference-good'
                : 'difference-bad'
            }`}
          >
            <div>
              <small>DIFERENCIA DE CAJA</small>
              <strong>{money(difference)}</strong>
              <span>
                {difference === 0
                  ? 'El arqueo está cuadrado'
                  : difference > 0
                    ? 'Hay un sobrante por revisar'
                    : 'Hay un faltante por revisar'}
              </span>
            </div>

            {difference === 0 ? (
              <CheckCircle2 size={27} />
            ) : (
              <AlertTriangle size={27} />
            )}
          </div>

          <div className="cash-actions">
            <button
              type="button"
              className="btn btn-light"
              onClick={resetCount}
              disabled={saving}
            >
              Limpiar conteo
            </button>

            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void saveClosing()}
              disabled={loading || saving}
            >
              {saving ? (
                <RefreshCw size={16} className="spin" />
              ) : (
                <Save size={16} />
              )}
              {saving ? 'Guardando...' : 'Guardar arqueo en BD'}
            </button>
          </div>
        </Panel>
      </div>

      {/* Historial de arqueos en BD */}
      <div style={{ marginTop: 22 }}>
        <Panel
          title="Historial de arqueos guardados"
          subtitle="Últimos cierres registrados en la base de datos"
          action={
            <span className="soft-badge">
              <History size={14} /> {closings.length} registros
            </span>
          }
        >
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Fecha caja</th>
                  <th>Guardado</th>
                  <th>Responsable</th>
                  <th>Ventas</th>
                  <th>Caja (se queda)</th>
                  <th>Contado total</th>
                  <th>Contado neto</th>
                  <th>Diferencia</th>
                  <th>Notas</th>
                </tr>
              </thead>
              <tbody>
                {closings.map((c) => {
                  const salesTotal =
                    Number(c.cash_sales || 0) +
                    Number(c.digital_wallet_sales || 0) +
                    Number(c.card_sales || 0) +
                    Number(c.transfer_sales || 0) +
                    Number(c.other_income || 0)
                  const net =
                    Number(c.counted_amount || 0) -
                    Number(c.opening_amount || 0)
                  const diff = Number(c.difference || 0)

                  return (
                    <tr key={c.id}>
                      <td>
                        <b>{c.business_date || '—'}</b>
                      </td>
                      <td>{formatDateTime(c.closing_date)}</td>
                      <td>{c.created_by_name || '—'}</td>
                      <td>{money(salesTotal)}</td>
                      <td>{money(c.opening_amount)}</td>
                      <td>{money(c.counted_amount)}</td>
                      <td>
                        <b>{money(net)}</b>
                      </td>
                      <td>
                        <span
                          className={`status ${
                            diff === 0 ? 'paid' : 'pending'
                          }`}
                        >
                          {money(diff)}
                        </span>
                      </td>
                      <td>{c.notes || '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>

            {!closings.length && (
              <Empty text="Aún no hay arqueos guardados. Ingresa el conteo y haz clic en Guardar arqueo en BD." />
            )}
          </div>
        </Panel>
      </div>
    </Shell>
  )
}
