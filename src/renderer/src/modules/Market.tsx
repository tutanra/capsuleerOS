import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { ClearableInput } from '../components/ClearableInput'
import { Isk } from '../components/Isk'
import { Spinner } from '../components/Spinner'
import { TypeIcon } from '../components/TypeIcon'
import { formatEveDate, formatNum } from '../lib/format'
import { useSplitFraction } from '../lib/paneWidth'
import { useCharacter } from '../state/character'
import { useSettings } from '../state/settings'
import type { CharacterOrder, LocationSellBook } from '../types'

function characterIdOf(profileId: string): number | null {
  const id = profileId.startsWith('eve-') ? Number(profileId.slice(4)) : Number.NaN
  return Number.isInteger(id) && id > 0 ? id : null
}

function orderValue(order: CharacterOrder): number {
  return order.price * order.remain
}

function expiresIn(iso: string): string {
  const minutes = Math.round((new Date(iso).getTime() - Date.now()) / 60_000)
  if (!Number.isFinite(minutes)) return '—'
  if (minutes <= 0) return 'caducada'
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor((minutes % 1440) / 60)
  if (days > 0) return `${days} d ${hours} h`
  if (hours > 0) return `${hours} h`
  return `${minutes} min`
}

function daysLeft(iso: string): string {
  const ms = Date.parse(iso) - Date.now()
  if (!Number.isFinite(ms)) return '—'
  if (ms <= 0) return 'caducada'
  const days = Math.floor(ms / 86_400_000)
  if (days >= 1) return days === 1 ? '1 día' : `${formatNum(days)} días`
  const hours = Math.floor(ms / 3_600_000)
  if (hours >= 1) return hours === 1 ? '1 h' : `${hours} h`
  return `${Math.max(1, Math.round(ms / 60_000))} min`
}

function formatPace(value: number): string {
  return formatNum(value, Number.isInteger(value) ? 0 : 1)
}

function PaceFooter({ book }: { book: LocationSellBook }) {
  const [hover, setHover] = useState<number | null>(null)
  if (book.recentPace == null || book.avg30Pace == null || book.paceDays.length === 0) {
    return (
      <footer className="market-sell-pace">
        <span className="dim">Sin historial</span>
      </footer>
    )
  }
  const peak = Math.max(...book.paceDays, 1)
  return (
    <footer className="market-sell-pace">
      <div className="market-sell-spark">
        <span className="market-sell-spark-ref">{formatNum(peak)}</span>
        <b className="market-sell-spark-line" />
        <div className="market-sell-spark-bars" onMouseLeave={() => setHover(null)}>
          {book.paceDays.map((volume, index) => (
            <button
              key={index}
              type="button"
              className={[index >= book.paceDays.length - 3 ? 'recent' : '', hover === index ? 'hover' : ''].filter(Boolean).join(' ') || undefined}
              aria-label={`${formatNum(volume)} ud.`}
              onMouseEnter={() => setHover(index)}
              onFocus={() => setHover(index)}
              onBlur={() => setHover(null)}
            >
              <i style={{ height: `${volume > 0 ? Math.max(6, (volume / peak) * 100) : 0}%` }} />
              {hover === index && <em>{formatNum(volume)}</em>}
            </button>
          ))}
        </div>
      </div>
      <div className="market-sell-pace-stats">
        <div title={`Últimos 3 días: ${formatPace(book.recentPace)} ud./día`}>
          <strong>{formatPace(book.recentPace)}</strong>
          <span>3 días</span>
        </div>
        <div title={`Media 30 días: ${formatPace(book.avg30Pace)} ud./día`}>
          <strong>{formatPace(book.avg30Pace)}</strong>
          <span>30 días</span>
        </div>
      </div>
    </footer>
  )
}

function positionText(book: LocationSellBook): string {
  if (book.notice.startsWith('No se pudo') || book.notice.startsWith('Para ver')) {
    return 'No se pudo comparar tu orden con el resto del mercado.'
  }
  if (book.position == null) return 'No se pudo situar tu orden en este mercado.'
  const rank = `${formatNum(book.position)}.ª de ${formatNum(book.sellCount)}`
  if (book.position === 1) return `Tu orden es la ${rank}. Eres el más barato.`
  const ahead = book.volumeAhead === 1 ? '1 ud. más barata delante' : `${formatNum(book.volumeAhead)} ud. más baratas delante`
  return `Tu orden es la ${rank}. Hay ${ahead}.`
}

function SellBookModal({
  order,
  characterId,
  onClose
}: {
  order: CharacterOrder
  characterId: number | null
  onClose: () => void
}) {
  const [book, setBook] = useState<LocationSellBook | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const ownRow = useRef<HTMLTableRowElement | null>(null)

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  useEffect(() => {
    if (!characterId || !window.os?.locationSellBook) {
      setLoading(false)
      setError(window.os ? 'No se pudo identificar el personaje.' : 'Vuelve a abrir la aplicación para leer el mercado.')
      return
    }
    let active = true
    setLoading(true)
    setError('')
    setBook(null)
    void window.os
      .locationSellBook(characterId, order.id)
      .then((next) => {
        if (active) setBook(next)
      })
      .catch((reason: unknown) => {
        if (!active) return
        setBook(null)
        setError(reason instanceof Error ? reason.message : 'No se pudieron leer las ventas de este mercado.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [characterId, order.id])

  useEffect(() => {
    ownRow.current?.scrollIntoView({ block: 'nearest' })
  }, [book])

  return (
    <div
      className="modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="market-sell-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="modal-card market-sell-modal">
        <header>
          <h2 id="market-sell-title">{order.name}</h2>
          <button type="button" onClick={onClose} aria-label="Cerrar">
            ×
          </button>
        </header>
        <p className="market-sell-place">
          <TypeIcon typeId={order.typeId} name={order.name} size={24} />
          <span>{book?.location || order.location}</span>
        </p>
        {loading && (
          <p className="loading-note">
            <Spinner /> Leyendo ventas…
          </p>
        )}
        {error && <p className="form-error">{error}</p>}
        {book && (
          <>
            <p className="market-sell-rank">{positionText(book)}</p>
            <p className="dim market-sell-own">
              Tu precio <Isk value={book.ownPrice} /> · {formatNum(book.ownVolume)} ud.
              {book.sells[0] && book.position !== 1 ? (
                <>
                  {' '}
                  · más barata <Isk value={book.sells[0].price} />
                </>
              ) : null}
            </p>
            {(book.notice || book.truncated) && (
              <p className="dim market-sell-note">
                {[book.notice, book.truncated ? 'Hay más órdenes de las que se han leído.' : ''].filter(Boolean).join(' ')}
              </p>
            )}
            <div className="pane market-sell-list">
              <table className="order-table dense">
                <thead>
                  <tr>
                    <th className="num">Puesto</th>
                    <th className="num">Cantidad</th>
                    <th className="num">Precio</th>
                    <th>Expira en</th>
                  </tr>
                </thead>
                <tbody>
                  {book.sells.length === 0 && (
                    <tr>
                      <td colSpan={4}>Sin órdenes de venta en este mercado.</td>
                    </tr>
                  )}
                  {book.sells.map((row, index) => (
                    <tr
                      key={row.orderId}
                      ref={row.own ? ownRow : undefined}
                      className={row.own ? 'own-order' : undefined}
                      title={row.own ? 'Tu orden de venta' : undefined}
                    >
                      <td className="num">
                        {row.own && <span className="own-order-mark" aria-hidden="true" />}
                        {formatNum(index + 1)}
                      </td>
                      <td className="num">{formatNum(row.volume)}</td>
                      <td className="num">
                        <Isk value={row.price} />
                      </td>
                      <td>{expiresIn(row.expires)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <PaceFooter book={book} />
          </>
        )}
      </div>
    </div>
  )
}

function OrderTable({
  orders,
  empty,
  onOpen,
  showExpiryDate,
  onToggleExpiry
}: {
  orders: CharacterOrder[]
  empty: string
  onOpen?: (order: CharacterOrder) => void
  showExpiryDate: boolean
  onToggleExpiry: () => void
}) {
  return (
    <table className="order-table dense">
      <thead>
        <tr>
          <th>Objeto</th>
          <th className="num">Precio</th>
          <th className="num">UDS</th>
          <th>Ubicación</th>
          <th>Alcance</th>
          <th>
            <button
              type="button"
              className="order-expiry-toggle"
              aria-pressed={showExpiryDate}
              title={showExpiryDate ? 'Ver los días que faltan' : 'Ver el día de caducidad'}
              onClick={onToggleExpiry}
            >
              Caduca
            </button>
          </th>
          <th className="num">Valor</th>
        </tr>
      </thead>
      <tbody>
        {orders.length === 0 && (
          <tr>
            <td colSpan={7}>{empty}</td>
          </tr>
        )}
        {orders.map((order) => (
          <tr
            key={order.id}
            className={onOpen ? 'order-open' : undefined}
            tabIndex={onOpen ? 0 : undefined}
            onClick={onOpen ? () => onOpen(order) : undefined}
            onKeyDown={
              onOpen
                ? (event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      onOpen(order)
                    }
                  }
                : undefined
            }
          >
            <td>
              <div className="item-name">
                <TypeIcon typeId={order.typeId} name={order.name} size={28} />
                <span title={order.name}>{order.name}</span>
                {order.corporation && <em>Corp</em>}
              </div>
            </td>
            <td className="num">
              <Isk value={order.price} />
            </td>
            <td className="num" title={`De ${formatNum(order.total)}`}>
              {formatNum(order.remain)}
              {order.remain !== order.total && <span className="dim order-qty-total">/{formatNum(order.total)}</span>}
            </td>
            <td className="place" title={order.location}>
              {order.location}
            </td>
            <td>{order.range}</td>
            <td
              className="mono order-expiry"
              title={
                showExpiryDate
                  ? `Faltan ${daysLeft(order.expires)} · emitida ${formatEveDate(order.issued)}`
                  : `${formatEveDate(order.expires)} · emitida ${formatEveDate(order.issued)}`
              }
              onClick={(event) => {
                event.stopPropagation()
                onToggleExpiry()
              }}
            >
              {showExpiryDate ? formatEveDate(order.expires) : daysLeft(order.expires)}
            </td>
            <td className="num">
              <Isk value={orderValue(order)} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export const Market = memo(function Market() {
  const { profile, reauthorize } = useCharacter()
  useSettings().clockMode
  const [query, setQuery] = useState('')
  const [openSell, setOpenSell] = useState<CharacterOrder | null>(null)
  const [showExpiryDate, setShowExpiryDate] = useState(false)
  const orders = profile?.orders ?? []
  const needle = query.trim().toLowerCase()
  const visible = useMemo(
    () => (needle ? orders.filter((order) => order.name.toLowerCase().includes(needle)) : orders),
    [orders, needle]
  )
  const sells = visible
    .filter((order) => !order.buy)
    .sort((a, b) => a.name.localeCompare(b.name, 'es') || a.price - b.price)
  const buys = visible
    .filter((order) => order.buy)
    .sort((a, b) => a.name.localeCompare(b.name, 'es') || b.price - a.price)
  const sellValue = sells.reduce((sum, order) => sum + orderValue(order), 0)
  const buyValue = buys.reduce((sum, order) => sum + orderValue(order), 0)
  const split = useSplitFraction('capsuleeros.marketOrders', 0.5, 0.18, 0.82)
  if (!profile) return null
  const denied = profile.notice?.includes('mercado') ?? false
  const emptySell = denied ? 'El personaje aún no autorizó la lectura de órdenes.' : 'Sin órdenes de venta.'
  const emptyBuy = denied ? 'El personaje aún no autorizó la lectura de órdenes.' : 'Sin órdenes de compra.'
  const characterId = characterIdOf(profile.id)

  return (
    <div className="stack">
      <div className="toolbar">
        <ClearableInput
          value={query}
          onChange={setQuery}
          placeholder="Filtrar órdenes"
          aria-label="Filtrar órdenes"
        />
        {denied && (
          <button type="button" onClick={reauthorize}>
            Actualizar permisos
          </button>
        )}
      </div>
      <div ref={split.ref} className="orders-split" style={split.style}>
        <section className="order-block">
          <p className="section-label sell">Ventas · {formatNum(sells.length)}</p>
          <div className="pane">
            <OrderTable
              orders={sells}
              empty={emptySell}
              onOpen={setOpenSell}
              showExpiryDate={showExpiryDate}
              onToggleExpiry={() => setShowExpiryDate((current) => !current)}
            />
          </div>
        </section>
        <div
          className="pane-resize row"
          role="separator"
          aria-orientation="horizontal"
          aria-label="Altura de ventas y compras"
          aria-valuemin={Math.round(split.min * 100)}
          aria-valuemax={Math.round(split.max * 100)}
          aria-valuenow={split.percent}
          tabIndex={0}
          onPointerDown={split.onPointerDown}
          onPointerMove={split.onPointerMove}
          onKeyDown={split.onKeyDown}
        />
        <section className="order-block">
          <p className="section-label buy">Compras · {formatNum(buys.length)}</p>
          <div className="pane">
            <OrderTable
              orders={buys}
              empty={emptyBuy}
              showExpiryDate={showExpiryDate}
              onToggleExpiry={() => setShowExpiryDate((current) => !current)}
            />
          </div>
        </section>
      </div>
      <footer className="module-foot">
        <span>
          {formatNum(sells.length)} ventas · {formatNum(buys.length)} compras
        </span>
        <span className="mono isk-pair">
          <Isk value={sellValue} />
          <span aria-hidden="true"> · </span>
          <Isk value={buyValue} />
        </span>
      </footer>
      {openSell && <SellBookModal order={openSell} characterId={characterId} onClose={() => setOpenSell(null)} />}
    </div>
  )
})
