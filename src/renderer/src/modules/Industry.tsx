import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { ClearableInput } from '../components/ClearableInput'
import { Isk } from '../components/Isk'
import { Spinner } from '../components/Spinner'
import { TypeIcon } from '../components/TypeIcon'
import { formatNum } from '../lib/format'
import { usePaneWidth } from '../lib/paneWidth'
import { useCharacter } from '../state/character'
import { useSettings } from '../state/settings'
import { materialNeed, tradeHub } from '../../../shared/industry'
import type { IndustryBlueprint, IndustryCatalog, IndustryDepth, IndustryDepthOrder, IndustryMaterial, IndustryQuote } from '../types'

function characterIdOf(profileId: string): number | null {
  const id = profileId.startsWith('eve-') ? Number(profileId.slice(4)) : Number.NaN
  return Number.isInteger(id) && id > 0 ? id : null
}

function lineCost(qty: number, price: number | null): number | null {
  if (qty <= 0) return 0
  if (price == null) return null
  return qty * price
}

function sumCosts(values: Array<number | null>): number | null {
  let total = 0
  for (const value of values) {
    if (value == null) return null
    total += value
  }
  return total
}

function margin(profit: number | null, sale: number | null): string | null {
  if (profit == null || sale == null || sale <= 0) return null
  return `${formatNum((profit / sale) * 100, 1)} %`
}

type JobRow = IndustryMaterial & {
  required: number
  missing: number
  elsewhereQty: number
  full: number | null
  local: number | null
  net: number | null
}

function buildJob(quote: IndustryQuote, runs: number) {
  const materials: JobRow[] = quote.materials.map((material) => {
    const required = materialNeed(material.base, quote.me ?? 0, runs)
    const missing = Math.max(0, required - material.ownedHere)
    const elsewhereQty = material.elsewhere.reduce((sum, place) => sum + place.qty, 0)
    return {
      ...material,
      required,
      missing,
      elsewhereQty,
      full: lineCost(required, material.referencePrice),
      local: lineCost(required, material.localPrice),
      net: lineCost(missing, material.referencePrice)
    }
  })
  const fullCost = sumCosts(materials.map((row) => row.full))
  const systemCost = sumCosts(materials.map((row) => row.local))
  const netCost = sumCosts(materials.map((row) => row.net))
  const output = quote.productQuantity * Math.max(1, runs)
  const localValue = quote.productLocalPrice == null ? null : quote.productLocalPrice * output
  const referenceValue = quote.productReferencePrice == null ? null : quote.productReferencePrice * output
  const profit = (sale: number | null, cost: number | null) => (sale == null || cost == null ? null : sale - cost)
  return {
    materials,
    fullCost,
    systemCost,
    netCost,
    saved: fullCost == null || netCost == null ? null : fullCost - netCost,
    output,
    localValue,
    referenceValue,
    localProfit: profit(localValue, fullCost),
    referenceProfit: profit(referenceValue, fullCost),
    localStockProfit: profit(localValue, netCost),
    referenceStockProfit: profit(referenceValue, netCost)
  }
}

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

const MIX_LIMIT = 3

function costMix(materials: JobRow[], field: 'full' | 'local'): Array<{ name: string; value: number }> {
  const priced = materials.flatMap((row) => {
    const value = row[field]
    return value != null && value > 0 ? [{ name: row.name, value }] : []
  })
  const ranked = [...priced].sort((a, b) => b.value - a.value)
  const lead = ranked.slice(0, MIX_LIMIT)
  const rest = ranked.slice(MIX_LIMIT).reduce((sum, row) => sum + row.value, 0)
  if (rest > 0) lead.push({ name: 'Resto', value: rest })
  return lead
}

function Bill({
  place,
  value,
  count,
  parts,
  here = false
}: {
  place: string
  value: number | null
  count: number
  parts: Array<{ name: string; value: number }>
  here?: boolean
}) {
  const lead = parts[0]
  return (
    <article
      className={here ? 'ind-card ind-bill here' : 'ind-card ind-bill'}
      title={value ? parts.map((part) => `${part.name} ${formatNum((part.value / value) * 100, 0)} %`).join(' · ') : undefined}
    >
      <span className="ind-kicker">Coste en {place}</span>
      <Money value={value} />
      <small>
        {formatNum(count)} {count === 1 ? 'material' : 'materiales'}
        {lead && value ? ` · ${lead.name} ${formatNum((lead.value / value) * 100, 0)} %` : ''}
      </small>
      {value != null && value > 0 && (
        <span className="ind-mix" aria-hidden="true">
          {parts.map((part) => (
            <span key={part.name} style={{ flexGrow: part.value }} />
          ))}
        </span>
      )}
    </article>
  )
}

function Money({ value, signed = false }: { value: number | null; signed?: boolean }) {
  if (value == null) return <strong>Sin precio</strong>
  return (
    <strong>
      <Isk value={value} signed={signed} />
    </strong>
  )
}

export const Industry = memo(function Industry() {
  const profile = useCharacter().profile
  const { referenceHub } = useSettings()
  const hubName = tradeHub(referenceHub).name
  const [catalog, setCatalog] = useState<IndustryCatalog | null>(null)
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [runs, setRuns] = useState(1)
  const [quote, setQuote] = useState<IndustryQuote | null>(null)
  const [quoteKey, setQuoteKey] = useState<string | null>(null)
  const [quoteLoading, setQuoteLoading] = useState(false)
  const [bookOpen, setBookOpen] = useState(false)
  const [depth, setDepth] = useState<IndustryDepth | null>(null)
  const [depthKey, setDepthKey] = useState<string | null>(null)
  const [depthLoading, setDepthLoading] = useState(false)
  const [depthError, setDepthError] = useState(false)
  const profitRef = useRef<HTMLButtonElement>(null)
  const depthRef = useRef<HTMLDivElement>(null)
  const nav = usePaneWidth('capsuleeros.industryNav', 300, 220, 480)
  const characterId = profile ? characterIdOf(profile.id) : null

  useEffect(() => {
    if (!characterId || !window.os?.listIndustry) {
      setCatalog({ blueprints: [], efficiencyKnown: false, notice: 'Industry necesita un personaje de ESI.' })
      setLoading(false)
      return
    }
    let cancel = false
    setLoading(true)
    void window.os
      .listIndustry(characterId)
      .then((result) => {
        if (!cancel) setCatalog(result)
      })
      .catch(() => {
        if (!cancel) setCatalog({ blueprints: [], efficiencyKnown: false, notice: 'No se pudo leer la industria.' })
      })
      .finally(() => {
        if (!cancel) setLoading(false)
      })
    return () => {
      cancel = true
    }
  }, [characterId])

  const visible = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase('es')
    const rows = catalog?.blueprints ?? []
    if (!needle) return rows
    return rows.filter((blueprint) =>
      [blueprint.name, blueprint.system, blueprint.location].some((value) => value.toLocaleLowerCase('es').includes(needle))
    )
  }, [catalog, query])

  const selected = visible.find((blueprint) => blueprint.id === selectedId) ?? visible[0] ?? null
  const groups = useMemo(() => {
    const map = new Map<string, IndustryBlueprint[]>()
    for (const blueprint of visible) {
      const list = map.get(blueprint.system) ?? []
      list.push(blueprint)
      map.set(blueprint.system, list)
    }
    return [...map.entries()]
  }, [visible])

  useEffect(() => {
    setRuns(1)
  }, [selected?.id])

  useEffect(() => {
    if (!selected || !characterId || !window.os?.quoteIndustry) {
      setQuote(null)
      setQuoteKey(null)
      return
    }
    const key = `${selected.id}:${referenceHub}`
    let cancel = false
    setQuoteLoading(true)
    void window.os
      .quoteIndustry(characterId, selected.typeId, selected.systemId, selected.me, referenceHub)
      .then((result) => {
        if (cancel) return
        setQuote(result)
        setQuoteKey(key)
      })
      .catch(() => {
        if (cancel) return
        setQuote(null)
        setQuoteKey(key)
      })
      .finally(() => {
        if (!cancel) setQuoteLoading(false)
      })
    return () => {
      cancel = true
    }
  }, [characterId, referenceHub, selected])

  const shown = quote && quoteKey === `${selected?.id}:${referenceHub}` ? quote : null
  const job = shown?.manufacturable ? buildJob(shown, runs) : null
  const hubMix = job ? costMix(job.materials, 'full') : []
  const localMix = job ? costMix(job.materials, 'local') : []
  const sameSystem = selected != null && selected.systemId === tradeHub(referenceHub).systemId
  const away = job?.materials.some((row) => row.missing > 0 && row.elsewhereQty > 0) ?? false
  const depthId = shown?.manufacturable ? `${shown.productTypeId}:${referenceHub}` : null
  const depthShown = depth && depthKey === depthId ? depth : null

  useEffect(() => {
    setBookOpen(false)
  }, [selected?.id, referenceHub])

  useEffect(() => {
    if (!bookOpen || !shown?.manufacturable || !window.os?.hubDepth) return
    const key = `${shown.productTypeId}:${referenceHub}`
    let cancel = false
    setDepthLoading(true)
    setDepthError(false)
    void window.os
      .hubDepth(shown.productTypeId, referenceHub)
      .then((result) => {
        if (cancel) return
        setDepth(result)
        setDepthKey(key)
      })
      .catch(() => {
        if (cancel) return
        setDepth(null)
        setDepthKey(key)
        setDepthError(true)
      })
      .finally(() => {
        if (!cancel) setDepthLoading(false)
      })
    return () => {
      cancel = true
    }
  }, [bookOpen, referenceHub, shown])

  useEffect(() => {
    if (!bookOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setBookOpen(false)
    }
    const onPointer = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Node)) return
      if (profitRef.current?.contains(target) || depthRef.current?.contains(target)) return
      setBookOpen(false)
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onPointer)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onPointer)
    }
  }, [bookOpen])

  return (
    <div className="stack">
      <div ref={nav.ref} className="stack-main split skills-split" style={nav.style}>
        <div className="pane nav-list ind-nav">
          <form className="skill-filter" onSubmit={(event) => event.preventDefault()}>
            <ClearableInput
              fieldClassName="skill-filter-field"
              value={query}
              onChange={setQuery}
              placeholder="Filtrar plano"
              aria-label="Filtrar plano"
            />
          </form>
          <div className="ind-nav-scroll">
            {loading && (
              <p className="loading-note">
                <Spinner /> Leyendo planos…
              </p>
            )}
            {!loading && catalog?.notice && <p className="ind-warn">{catalog.notice}</p>}
            {!loading && catalog && !catalog.notice && visible.length === 0 && (
              <p className="empty">{query.trim() ? 'Ningún plano coincide.' : 'No hay blueprints en los assets.'}</p>
            )}
            {groups.map(([system, blueprints]) => (
              <section key={system}>
                <div className="ind-system">{system}</div>
                {blueprints.map((blueprint) => (
                  <button
                    key={blueprint.id}
                    type="button"
                    className={blueprint.id === selected?.id ? 'nav-item ind-nav-item selected' : 'nav-item ind-nav-item'}
                    onClick={() => setSelectedId(blueprint.id)}
                  >
                    <span className="ind-nav-copy">
                      <TypeIcon typeId={blueprint.typeId} name={`${blueprint.name} Blueprint`} copy={blueprint.copy} size={32} />
                      <span>
                        <strong>{blueprint.name}</strong>
                        <small>
                          {blueprint.copy ? 'Copia' : 'Original'}
                          {blueprint.me == null ? ' · ME ?' : ` · ME ${blueprint.me}`}
                          {blueprint.runs != null ? ` · ${formatNum(blueprint.runs)} tandas` : ''}
                          {` · ${blueprint.location}`}
                        </small>
                      </span>
                    </span>
                    {blueprint.count > 1 && <span className="nav-meta">×{formatNum(blueprint.count)}</span>}
                  </button>
                ))}
              </section>
            ))}
          </div>
        </div>
        <div
          className="pane-resize"
          role="separator"
          aria-orientation="vertical"
          aria-label="Ancho de la lista de planos"
          aria-valuemin={nav.min}
          aria-valuemax={nav.max}
          aria-valuenow={nav.width}
          tabIndex={0}
          onPointerDown={nav.onPointerDown}
          onPointerMove={nav.onPointerMove}
          onKeyDown={nav.onKeyDown}
        />
        <div className="pane ind-pane">
          {!selected && !loading && <p className="empty">Elige un blueprint para ver el beneficio.</p>}
          {selected && (
            <>
              <header className="ind-head">
                <TypeIcon
                  typeId={shown?.manufacturable ? shown.productTypeId : selected.typeId}
                  name={shown?.manufacturable ? shown.productName : `${selected.name} Blueprint`}
                  copy={!shown?.manufacturable && selected.copy}
                  size={32}
                />
                <div className="ind-title">
                  <h2>{shown?.manufacturable ? shown.productName : selected.name}</h2>
                  <p>
                    <span className={selected.copy ? 'ind-pill copy' : 'ind-pill'}>{selected.copy ? 'Copia' : 'Original'}</span>
                    {selected.me == null ? 'ME ?' : `ME ${selected.me}`}
                    {selected.te != null ? ` · TE ${selected.te}` : ''}
                    {` · ${selected.system}`}
                    {selected.count > 1 ? ` · ×${formatNum(selected.count)}` : ''}
                  </p>
                </div>
                <label className="ind-runs">
                  Tandas
                  <input
                    type="number"
                    min={1}
                    max={10000}
                    value={runs}
                    aria-label="Tandas a fabricar"
                    onChange={(event) => {
                      const next = Math.round(Number(event.target.value))
                      setRuns(Number.isFinite(next) ? Math.min(10000, Math.max(1, next)) : 1)
                    }}
                  />
                </label>
              </header>
              {selected.me == null && !catalog?.notice && (
                <p className="ind-warn">Este plano no tiene eficiencia en ESI. El coste usa ME 0.</p>
              )}
              {quoteLoading && !shown && (
                <p className="loading-note">
                  <Spinner /> Calculando materiales y precios…
                </p>
              )}
              {shown && !shown.manufacturable && <p className="empty">{shown.notice}</p>}
              {shown?.manufacturable && job && (
                <>
                  <div className="ind-hero">
                    <div className="ind-costs">
                      <Bill place={hubName} value={job.fullCost} count={job.materials.length} parts={hubMix} />
                      {!sameSystem && (
                        <Bill place={selected.system} value={job.systemCost} count={job.materials.length} parts={localMix} here />
                      )}
                    </div>
                    <div className="ind-gains">
                    <article className={job.localProfit == null ? 'ind-card' : job.localProfit >= 0 ? 'ind-card pos' : 'ind-card neg'}>
                      <span className="ind-kicker">Beneficio en {selected.system}</span>
                      <Money value={job.localProfit} signed />
                      <small>
                        {job.localValue == null ? 'Sin órdenes de venta' : <>Valor <Isk value={job.localValue} /></>}
                        {margin(job.localProfit, job.localValue) ? ` · ${margin(job.localProfit, job.localValue)}` : ''}
                      </small>
                    </article>
                    <div className="ind-profit">
                    <button
                      ref={profitRef}
                      type="button"
                      className={
                        job.referenceProfit == null
                          ? bookOpen
                            ? 'ind-card open'
                            : 'ind-card'
                          : `ind-card${job.referenceProfit >= 0 ? ' pos' : ' neg'}${bookOpen ? ' open' : ''}`
                      }
                      aria-expanded={bookOpen}
                      aria-haspopup="dialog"
                      title={`Ver órdenes de compra y venta en ${hubName}`}
                      onClick={() => setBookOpen((open) => !open)}
                    >
                      <span className="ind-kicker">Beneficio en {hubName}</span>
                      <Money value={job.referenceProfit} signed />
                      <small>
                        {job.referenceValue == null ? 'Sin órdenes de venta' : <>Valor <Isk value={job.referenceValue} /></>}
                        {margin(job.referenceProfit, job.referenceValue) ? ` · ${margin(job.referenceProfit, job.referenceValue)}` : ''}
                      </small>
                    </button>
                  {bookOpen && (
                    <div ref={depthRef} className="ind-depth" role="dialog" aria-label={`Órdenes en ${hubName}`}>
                      <header>
                        <h3>
                          {shown.productName} en {hubName}
                        </h3>
                        <button type="button" aria-label="Cerrar órdenes" onClick={() => setBookOpen(false)}>
                          ×
                        </button>
                      </header>
                      {!window.os?.hubDepth && <p className="ind-depth-foot">Vuelve a abrir la aplicación para leer las órdenes.</p>}
                      {window.os?.hubDepth && depthLoading && !depthShown && (
                        <p className="loading-note">
                          <Spinner /> Leyendo órdenes…
                        </p>
                      )}
                      {depthError && !depthShown && <p className="ind-depth-foot">No se pudieron leer las órdenes.</p>}
                      {depthShown && (
                        <>
                          <div className="ind-depth-grid">
                            <DepthSide
                              title="Venta"
                              tone="sell"
                              orders={depthShown.sells}
                              count={depthShown.sellCount}
                              volume={depthShown.sellVolume}
                            />
                            <DepthSide
                              title="Compra"
                              tone="buy"
                              orders={depthShown.buys}
                              count={depthShown.buyCount}
                              volume={depthShown.buyVolume}
                            />
                          </div>
                          <p className="ind-depth-foot">
                            {depthShown.sells[0] && depthShown.buys[0]
                              ? `Horquilla ${formatNum(depthShown.sells[0].price - depthShown.buys[0].price, 2)} ISK. `
                              : ''}
                            {depthShown.sellCount > depthShown.sells.length || depthShown.buyCount > depthShown.buys.length
                              ? 'Hasta cinco por lado. '
                              : ''}
                            {depthShown.truncated ? 'El libro de la región está recortado.' : 'Solo esta estación.'}
                          </p>
                        </>
                      )}
                    </div>
                  )}
                    </div>
                    </div>
                  </div>
                  <p className="ind-stock">
                    Con lo que hay en {selected.system}
                    {job.referenceStockProfit == null ? (
                      ': sin precio de venta'
                    ) : (
                      <>
                        : <Isk value={job.referenceStockProfit} signed /> en {hubName}
                        {job.localStockProfit != null && (
                          <>
                            {' '}
                            · <Isk value={job.localStockProfit} signed /> aquí
                          </>
                        )}
                        {job.netCost != null && (
                          <>
                            {' '}
                            · coste <Isk value={job.netCost} />
                          </>
                        )}
                      </>
                    )}
                    {away ? ' · lo de otros sistemas no cuenta' : ''}
                    {' · '}
                    {formatNum(job.output)} {job.output === 1 ? 'unidad' : 'unidades'}
                    {shown.productQuantity > 1 ? `, ${formatNum(shown.productQuantity)} por tanda` : ''}
                    . Antes de impuestos y comisiones.
                  </p>
                  <div className="ind-scroll">
                    <table className="skills-table dense">
                      <thead>
                        <tr>
                          <th>Material</th>
                          <th className="num">Ud.</th>
                          <th>Aquí</th>
                          <th>Otros sistemas</th>
                          <th className="num">Precio {hubName}</th>
                          <th className="num">Coste</th>
                        </tr>
                      </thead>
                      <tbody>
                        {job.materials.map((row) => {
                          const covered = row.required > 0 ? Math.min(100, (row.ownedHere / row.required) * 100) : 100
                          const useful = row.missing > 0 && row.elsewhereQty > 0
                          return (
                            <tr key={row.typeId} className={row.missing === 0 ? 'ind-covered' : useful ? 'ind-gap' : undefined}>
                              <td>
                                <span className="item-name ind-mat">
                                  <TypeIcon typeId={row.typeId} name={row.name} size={22} />
                                  <span>{row.name}</span>
                                </span>
                              </td>
                              <td className="num">{formatNum(row.required)}</td>
                              <td className="ind-here" title={`${formatNum(row.ownedHere)} de ${formatNum(row.required)} en ${selected.system}`}>
                                <span className="ind-meter" aria-hidden="true">
                                  <span style={{ width: `${covered}%` }} />
                                </span>
                                {formatNum(row.ownedHere)}
                              </td>
                              <td
                                className={row.elsewhereQty > 0 ? (useful ? 'ind-away hot' : 'ind-away') : undefined}
                                title={
                                  row.elsewhere.length === 0
                                    ? undefined
                                    : row.elsewhere.map((place) => `${formatNum(place.qty)} en ${place.system}`).join(', ')
                                }
                              >
                                {row.elsewhereQty === 0 ? '—' : formatNum(row.elsewhereQty)}
                              </td>
                              <td
                                className="num"
                                title={row.localPrice == null ? undefined : `En ${selected.system}: ${formatNum(row.localPrice, 2)} ISK`}
                              >
                                {row.referencePrice == null ? '—' : <Isk value={row.referencePrice} />}
                              </td>
                              <td
                                className="num"
                                title={
                                  row.net != null && row.full != null && row.missing !== row.required
                                    ? `Con lo del sistema: ${formatNum(row.net, 2)} ISK`
                                    : undefined
                                }
                              >
                                {row.full == null ? '—' : <Isk value={row.full} />}
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
})
