import { Isk } from './Isk'
import { Spinner } from './Spinner'
import { formatNum } from '../lib/format'
import type { IndustryDepth, IndustryDepthOrder } from '../types'

function DepthSide({
  title,
  tone,
  orders,
  count,
  volume
}: {
  title: string
  tone: 'sell' | 'buy'
  orders: IndustryDepthOrder[]
  count: number
  volume: number
}) {
  const max = orders.reduce((peak, order) => Math.max(peak, order.volume), 0)
  let running = 0
  return (
    <section className={`ind-depth-side ${tone}`}>
      <h4>
        {title}
        <small>{count === 0 ? 'sin órdenes' : `${formatNum(volume)} ud. · ${formatNum(count)}`}</small>
      </h4>
      {orders.length === 0 ? (
        <p>Sin órdenes.</p>
      ) : (
        <ol>
          {orders.map((order, index) => {
            running += order.volume
            return (
              <li key={`${order.price}-${index}`} title={`Acumulado ${formatNum(running)} ud.`}>
                <span className="ind-depth-bar" style={{ width: `${max > 0 ? (order.volume / max) * 100 : 0}%` }} />
                <span>{formatNum(order.volume)}</span>
                <Isk value={order.price} />
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}

export function OrderList({
  title,
  place,
  station,
  depth,
  loading,
  error,
  onClose
}: {
  title: string
  place: string
  station: boolean
  depth: IndustryDepth | null
  loading: boolean
  error: boolean
  onClose: () => void
}) {
  return (
    <>
      <header>
        <h3>
          {title} en {place}
        </h3>
        <button type="button" aria-label="Cerrar órdenes" onClick={onClose}>
          ×
        </button>
      </header>
      {!window.os?.hubDepth && <p className="ind-depth-foot">Vuelve a abrir la aplicación para leer las órdenes.</p>}
      {window.os?.hubDepth && loading && !depth && (
        <p className="loading-note">
          <Spinner /> Leyendo órdenes…
        </p>
      )}
      {error && !depth && <p className="ind-depth-foot">No se pudieron leer las órdenes.</p>}
      {depth && (
        <>
          <div className="ind-depth-grid">
            <DepthSide title="Venta" tone="sell" orders={depth.sells} count={depth.sellCount} volume={depth.sellVolume} />
            <DepthSide title="Compra" tone="buy" orders={depth.buys} count={depth.buyCount} volume={depth.buyVolume} />
          </div>
          <p className="ind-depth-foot">
            {depth.sells[0] && depth.buys[0] ? `Horquilla ${formatNum(depth.sells[0].price - depth.buys[0].price, 2)} ISK. ` : ''}
            {depth.sellCount > depth.sells.length || depth.buyCount > depth.buys.length ? 'Hasta cinco por lado. ' : ''}
            {depth.truncated ? 'El libro está recortado. ' : ''}
            {station ? 'Solo esta estación.' : 'Órdenes públicas y de estructuras de este sistema.'}
          </p>
        </>
      )}
    </>
  )
}
