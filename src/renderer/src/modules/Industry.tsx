import { Fragment, memo, useEffect, useMemo, useState } from 'react'
import { ClearableInput } from '../components/ClearableInput'
import { Isk } from '../components/Isk'
import { Spinner } from '../components/Spinner'
import { TypeIcon } from '../components/TypeIcon'
import { formatNum } from '../lib/format'
import { usePaneWidth } from '../lib/paneWidth'
import { useCharacter } from '../state/character'
import { useSettings } from '../state/settings'
import { matchingStructureBonuses, materialNeed, structureMaterialBonus, tradeHub, type StructureBonus } from '../../../shared/industry'
import type { IndustryBlueprint, IndustryCatalog, IndustryDepth, IndustryDepthOrder, IndustryMaterial, IndustryQuote, ModuleId } from '../types'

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

function rigChoiceKey(blueprint: { typeId: number; system: string; location: string }): string {
  return `${blueprint.typeId}|${blueprint.system}|${blueprint.location}`
}

function structureNeedsBonus(blueprint: IndustryBlueprint, rules: StructureBonus[]): boolean {
  const system = blueprint.system.trim().toLocaleLowerCase('es')
  const place = blueprint.location.trim().toLocaleLowerCase('es')
  return !rules.some((rule) => {
    if (rule.material <= 0 || rule.system.trim().toLocaleLowerCase('es') !== system) return false
    const name = rule.name.trim().toLocaleLowerCase('es')
    return name === '' || name === place || place.includes(name)
  })
}

function facilityNote(facility: number | undefined): string {
  if (!facility || facility <= 0) return ''
  const percent = facility * 100
  const digits = Math.abs(percent - Math.round(percent)) < 0.001 ? 0 : 2
  return ` · estructura ${formatNum(percent, digits)} %`
}

function buildJob(quote: IndustryQuote, runs: number, facility = 0) {
  const materials: JobRow[] = quote.materials.map((material) => {
    const required = materialNeed(material.base, quote.me ?? 0, runs, facility)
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
  const localBuyValue = quote.productLocalBuyPrice == null ? null : quote.productLocalBuyPrice * output
  const referenceBuyValue = quote.productReferenceBuyPrice == null ? null : quote.productReferenceBuyPrice * output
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
    localBuyProfit: profit(localBuyValue, fullCost),
    referenceBuyProfit: profit(referenceBuyValue, fullCost),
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

function costMix(materials: JobRow[], field: 'full' | 'local'): Array<{ name: string; value: number; typeId: number | null }> {
  const priced = materials.flatMap((row) => {
    const value = row[field]
    return value != null && value > 0 ? [{ name: row.name, value, typeId: row.typeId }] : []
  })
  const ranked = [...priced].sort((a, b) => b.value - a.value)
  const lead: Array<{ name: string; value: number; typeId: number | null }> = ranked.slice(0, MIX_LIMIT)
  const rest = ranked.slice(MIX_LIMIT).reduce((sum, row) => sum + row.value, 0)
  if (rest > 0) lead.push({ name: 'Resto', value: rest, typeId: null })
  return lead
}

function Bill({
  place,
  value,
  count,
  parts,
  here = false,
  open = false,
  onOpen
}: {
  place: string
  value: number | null
  count: number
  parts: Array<{ name: string; value: number; typeId: number | null }>
  here?: boolean
  open?: boolean
  onOpen?: () => void
}) {
  const lead = parts[0]
  const className = `${here ? 'ind-card ind-bill here' : 'ind-card ind-bill'}${open ? ' open' : ''}`
  const title = value ? parts.map((part) => `${part.name} ${formatNum((part.value / value) * 100, 0)} %`).join(' · ') : undefined
  const body = (
    <>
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
    </>
  )
  if (!onOpen) {
    return (
      <article className={className} title={title}>
        {body}
      </article>
    )
  }
  return (
    <button type="button" data-order-book="" className={className} title={title ?? `Ver el precio de venta de cada material en ${place}`} aria-expanded={open} onClick={onOpen}>
      {body}
    </button>
  )
}

type OrderBookTarget = {
  key: string
  typeId: number
  title: string
  place: string
  station: boolean
  system?: { regionId: number; systemId: number }
}

function OrderList({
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

function CostDetail({
  place,
  rows,
  field,
  total,
  onClose
}: {
  place: string
  rows: JobRow[]
  field: 'full' | 'local'
  total: number | null
  onClose: () => void
}) {
  const ranked = [...rows].sort((a, b) => (b[field] ?? -1) - (a[field] ?? -1) || a.name.localeCompare(b.name, 'es'))
  return (
    <>
      <header>
        <h3>Coste en {place}</h3>
        <button type="button" aria-label="Cerrar coste" onClick={onClose}>
          ×
        </button>
      </header>
      <table className="ind-cost-table">
        <thead>
          <tr>
            <th>Material</th>
            <th className="num">Ud.</th>
            <th className="num">Precio</th>
            <th className="num">Coste</th>
          </tr>
        </thead>
        <tbody>
          {ranked.map((row) => {
            const price = field === 'full' ? row.referencePrice : row.localPrice
            return (
              <tr key={row.typeId}>
                <td>{row.name}</td>
                <td className="num">{formatNum(row.required)}</td>
                <td className="num">{price == null ? '—' : <Isk value={price} />}</td>
                <td className="num">{row[field] == null ? '—' : <Isk value={row[field]} />}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="ind-depth-foot">
        Precio al que se vende cada material.
        {total == null ? '' : <> Total <Isk value={total} />.</>}
      </p>
    </>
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

function BuyProfit({ value }: { value: number | null }) {
  if (value == null) return null
  return (
    <span className={`ind-buy-profit${value >= 0 ? ' pos' : ' neg'}`} title="Beneficio vendiendo al mejor precio de compra">
      <em>compra</em>
      <Isk value={value} signed />
    </span>
  )
}

export const Industry = memo(function Industry({ onOpen }: { onOpen: (module: ModuleId) => void }) {
  const { profile, authGeneration, reauthorize } = useCharacter()
  const { referenceHub, structureBonuses, setStructureGuide, rigChoices, setRigChoice } = useSettings()
  const hubName = tradeHub(referenceHub).name
  const [catalog, setCatalog] = useState<IndustryCatalog | null>(null)
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set())
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [runs, setRuns] = useState(1)
  const [quote, setQuote] = useState<IndustryQuote | null>(null)
  const [quoteKey, setQuoteKey] = useState<string | null>(null)
  const [quoteLoading, setQuoteLoading] = useState(false)
  const [book, setBook] = useState<OrderBookTarget | null>(null)
  const [costOpen, setCostOpen] = useState<'hub' | 'local' | null>(null)
  const [depth, setDepth] = useState<IndustryDepth | null>(null)
  const [depthKey, setDepthKey] = useState<string | null>(null)
  const [depthLoading, setDepthLoading] = useState(false)
  const [depthError, setDepthError] = useState(false)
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
  }, [characterId, authGeneration])

  const visible = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase('es')
    const rows = catalog?.blueprints ?? []
    if (!needle) return rows
    return rows.filter((blueprint) =>
      [blueprint.name, blueprint.system, blueprint.location].some((value) => value.toLocaleLowerCase('es').includes(needle))
    )
  }, [catalog, query])

  const selected = visible.find((blueprint) => blueprint.id === selectedId) ?? visible[0] ?? null
  const forceOpen = query.trim().length > 0
  const groups = useMemo(() => {
    const bySystem = new Map<string, Map<string, IndustryBlueprint[]>>()
    for (const blueprint of visible) {
      let byPlace = bySystem.get(blueprint.system)
      if (!byPlace) {
        byPlace = new Map()
        bySystem.set(blueprint.system, byPlace)
      }
      const list = byPlace.get(blueprint.location) ?? []
      list.push(blueprint)
      byPlace.set(blueprint.location, list)
    }
    return [...bySystem.entries()].map(([system, places]) => ({
      system,
      places: [...places.entries()].sort(([a], [b]) => a.localeCompare(b, 'es'))
    }))
  }, [visible])

  function toggleCollapsed(key: string) {
    setCollapsed((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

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
  const rigs = selected ? matchingStructureBonuses(selected, structureBonuses) : []
  const rigKey = selected ? rigChoiceKey(selected) : ''
  const facility = selected ? structureMaterialBonus(selected, structureBonuses, rigChoices[rigKey]) : 0
  const job = shown?.manufacturable ? buildJob(shown, runs, facility) : null
  const hubMix = job ? costMix(job.materials, 'full') : []
  const localMix = job ? costMix(job.materials, 'local') : []
  const sameSystem = selected != null && selected.systemId === tradeHub(referenceHub).systemId
  const depthShown = book && depthKey === book.key ? depth : null

  function toggleBook(next: OrderBookTarget) {
    setBook((current) => (current?.key === next.key ? null : next))
    if (!next.key.startsWith('mat:')) setCostOpen(null)
  }

  function toggleCost(place: 'hub' | 'local') {
    setCostOpen((current) => (current === place ? null : place))
    setBook((current) => (current && !current.key.startsWith('mat:') ? null : current))
  }

  useEffect(() => {
    setBook(null)
    setCostOpen(null)
  }, [selected?.id, referenceHub])

  useEffect(() => {
    if (!book || !window.os?.hubDepth) return
    const key = book.key
    let cancel = false
    setDepthLoading(true)
    setDepthError(false)
    void window.os
      .hubDepth(book.typeId, referenceHub, book.system, characterId ?? undefined)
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
  }, [book, referenceHub, characterId])

  useEffect(() => {
    if (!book && !costOpen) return
    const close = () => {
      setBook(null)
      setCostOpen(null)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    const onPointer = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Element)) return
      if (target.closest('[data-order-book]')) return
      close()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onPointer)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onPointer)
    }
  }, [book, costOpen])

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
            {!loading && catalog?.notice && (
              <div className="ind-warn">
                <p>{catalog.notice}</p>
                {/permiso|conect/i.test(catalog.notice) && (
                  <button type="button" onClick={reauthorize}>
                    Actualizar permisos
                  </button>
                )}
              </div>
            )}
            {!loading && catalog && !catalog.notice && visible.length === 0 && (
              <p className="empty">{query.trim() ? 'Ningún plano coincide.' : 'No hay blueprints en los assets.'}</p>
            )}
            {groups.map(({ system, places }) => {
              const systemKey = `s:${system}`
              const systemCount = places.reduce((sum, [, rows]) => sum + rows.length, 0)
              const systemOpen = forceOpen || !collapsed.has(systemKey)
              return (
                <section key={system}>
                  <button
                    type="button"
                    className="ind-system"
                    aria-expanded={systemOpen}
                    onClick={() => toggleCollapsed(systemKey)}
                  >
                    <span className="twist" aria-hidden="true">
                      {systemOpen ? '▾' : '▸'}
                    </span>
                    <span>{system}</span>
                    <span className="nav-meta">{formatNum(systemCount)}</span>
                  </button>
                  {systemOpen &&
                    places.map(([place, blueprints]) => {
                      const placeKey = `p:${system}:${place}`
                      const placeOpen = forceOpen || !collapsed.has(placeKey)
                      return (
                        <Fragment key={placeKey}>
                          <button
                            type="button"
                            className="ind-place"
                            aria-expanded={placeOpen}
                            onClick={() => toggleCollapsed(placeKey)}
                          >
                            <span className="twist" aria-hidden="true">
                              {placeOpen ? '▾' : '▸'}
                            </span>
                            <span>{place}</span>
                            <span className="nav-meta">{formatNum(blueprints.length)}</span>
                          </button>
                          {placeOpen &&
                            blueprints.map((blueprint) => (
                              <button
                                key={blueprint.id}
                                type="button"
                                className={
                                  blueprint.id === selected?.id
                                    ? 'nav-item ind-nav-item selected'
                                    : 'nav-item ind-nav-item'
                                }
                                onClick={() => setSelectedId(blueprint.id)}
                              >
                                <span className="ind-nav-copy">
                                  <TypeIcon
                                    typeId={blueprint.typeId}
                                    name={`${blueprint.name} Blueprint`}
                                    copy={blueprint.copy}
                                    size={32}
                                  />
                                  <span>
                                    <strong>{blueprint.name}</strong>
                                    <small>
                                      {blueprint.copy ? 'Copia' : 'Original'}
                                      {blueprint.copy && blueprint.runs != null
                                        ? ` · ${formatNum(blueprint.runs)}`
                                        : ''}
                                      {blueprint.count > 1 ? ` · ×${formatNum(blueprint.count)}` : ''}
                                      {blueprint.me == null ? ' · ME ?' : ` · ME ${blueprint.me}`}
                                      {blueprint.te == null ? ' · TE ?' : ` · TE ${blueprint.te}`}
                                    </small>
                                  </span>
                                </span>
                              </button>
                            ))}
                        </Fragment>
                      )
                    })}
                </section>
              )
            })}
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
                    {selected.copy && selected.runs != null ? `${formatNum(selected.runs)} · ` : ''}
                    {selected.me == null ? 'ME ?' : `ME ${selected.me}`}
                    {facilityNote(facility)}
                    {selected.te != null ? ` · TE ${selected.te}` : ''}
                    {` · ${selected.system}`}
                    {selected.structure && !structureNeedsBonus(selected, structureBonuses) ? ` · ${selected.location}` : ''}
                    {rigs.length > 1 && (
                      <select
                        className="ind-rig"
                        aria-label="Rig de la estructura"
                        value={rigs.some((rig) => rig.id === rigChoices[rigKey]) ? rigChoices[rigKey] : rigs[0].id}
                        onChange={(event) => setRigChoice(rigKey, event.target.value)}
                      >
                        {rigs.map((rig, index) => (
                          <option key={rig.id} value={rig.id}>
                            Rig {index + 1} · {formatNum(rig.material * 100, Math.abs(rig.material * 100 - Math.round(rig.material * 100)) < 0.001 ? 0 : 2)} %
                          </option>
                        ))}
                      </select>
                    )}
                    {selected.count > 1 ? ` · ×${formatNum(selected.count)}` : ''}
                  </p>
                </div>
                <div className="ind-head-side">
                {selected.structure && !selected.location.includes(' +') && structureNeedsBonus(selected, structureBonuses) && (
                  <button
                    type="button"
                    className="ind-structure-guide"
                    title="Definir el bono de esta estructura en preferencias"
                    onClick={() => {
                      setStructureGuide({ system: selected.system, name: selected.location })
                      onOpen('settings')
                    }}
                  >
                    <strong>{selected.location}</strong>
                    <small>Bono en preferencias</small>
                  </button>
                )}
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
                </div>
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
                      <Bill
                        place={hubName}
                        value={job.fullCost}
                        count={job.materials.length}
                        parts={hubMix}
                        open={costOpen === 'hub'}
                        onOpen={() => toggleCost('hub')}
                      />
                      {!sameSystem && (
                        <Bill
                          place={selected.system}
                          value={job.systemCost}
                          count={job.materials.length}
                          parts={localMix}
                          here
                          open={costOpen === 'local'}
                          onOpen={() => toggleCost('local')}
                        />
                      )}
                    </div>
                    <div className="ind-gains">
                    <div className="ind-profit">
                    <button
                      type="button"
                      data-order-book=""
                      className={
                        job.localProfit == null
                          ? book?.key === `local:${shown.productTypeId}`
                            ? 'ind-card open'
                            : 'ind-card'
                          : `ind-card${job.localProfit >= 0 ? ' pos' : ' neg'}${book?.key === `local:${shown.productTypeId}` ? ' open' : ''}`
                      }
                      aria-expanded={book?.key === `local:${shown.productTypeId}`}
                      title={`Ver órdenes de compra y venta en ${selected.system}`}
                      onClick={() =>
                        toggleBook({
                          key: `local:${shown.productTypeId}`,
                          typeId: shown.productTypeId,
                          title: shown.productName,
                          place: selected.system,
                          station: false,
                          system: { regionId: selected.regionId, systemId: selected.systemId }
                        })
                      }
                    >
                      <span className="ind-kicker">Beneficio en {selected.system}</span>
                      <span className="ind-figures">
                        <Money value={job.localProfit} signed />
                        <BuyProfit value={job.localBuyProfit} />
                      </span>
                      <small>
                        {job.localValue == null ? 'Sin órdenes de venta' : <>Valor <Isk value={job.localValue} /></>}
                        {margin(job.localProfit, job.localValue) ? ` · ${margin(job.localProfit, job.localValue)}` : ''}
                      </small>
                    </button>
                    </div>
                    <div className="ind-profit">
                    <button
                      type="button"
                      data-order-book=""
                      className={
                        job.referenceProfit == null
                          ? book?.key === `hub:${shown.productTypeId}`
                            ? 'ind-card open'
                            : 'ind-card'
                          : `ind-card${job.referenceProfit >= 0 ? ' pos' : ' neg'}${book?.key === `hub:${shown.productTypeId}` ? ' open' : ''}`
                      }
                      aria-expanded={book?.key === `hub:${shown.productTypeId}`}
                      aria-haspopup="dialog"
                      title={`Ver órdenes de compra y venta en ${hubName}`}
                      onClick={() =>
                        toggleBook({
                          key: `hub:${shown.productTypeId}`,
                          typeId: shown.productTypeId,
                          title: shown.productName,
                          place: hubName,
                          station: true
                        })
                      }
                    >
                      <span className="ind-kicker">Beneficio en {hubName}</span>
                      <span className="ind-figures">
                        <Money value={job.referenceProfit} signed />
                        <BuyProfit value={job.referenceBuyProfit} />
                      </span>
                      <small>
                        {job.referenceValue == null ? 'Sin órdenes de venta' : <>Valor <Isk value={job.referenceValue} /></>}
                        {margin(job.referenceProfit, job.referenceValue) ? ` · ${margin(job.referenceProfit, job.referenceValue)}` : ''}
                      </small>
                    </button>
                    </div>
                    </div>
                    {costOpen && job && (
                      <div className="ind-depth docked" data-order-book="" role="dialog" aria-label={`Coste en ${costOpen === 'hub' ? hubName : selected.system}`}>
                        <CostDetail
                          place={costOpen === 'hub' ? hubName : selected.system}
                          rows={job.materials}
                          field={costOpen === 'hub' ? 'full' : 'local'}
                          total={costOpen === 'hub' ? job.fullCost : job.systemCost}
                          onClose={() => setCostOpen(null)}
                        />
                      </div>
                    )}
                    {!costOpen && book && !book.key.startsWith('mat:') && (
                      <div className="ind-depth docked" data-order-book="" role="dialog" aria-label={`Órdenes en ${book.place}`}>
                        <OrderList
                          title={book.title}
                          place={book.place}
                          station={book.station}
                          depth={depthShown}
                          loading={depthLoading}
                          error={depthError}
                          onClose={() => setBook(null)}
                        />
                      </div>
                    )}
                  </div>
                  <div className="ind-scroll">
                    <table className="skills-table dense">
                      <thead>
                        <tr>
                          <th>Material</th>
                          <th className="num">Ud.</th>
                          <th>Aquí</th>
                          <th>Otros sistemas</th>
                        </tr>
                      </thead>
                      <tbody>
                        {job.materials.map((row) => {
                          const covered = row.required > 0 ? Math.min(100, (row.ownedHere / row.required) * 100) : 100
                          const useful = row.missing > 0 && row.elsewhereQty > 0
                          const materialKey = `mat:${row.typeId}`
                          const materialOpen = book?.key === materialKey
                          return (
                            <Fragment key={row.typeId}>
                            <tr
                              data-order-book=""
                              className={`${row.missing === 0 ? 'ind-covered' : useful ? 'ind-gap' : ''} ${materialOpen ? 'ind-row-open' : ''}`.trim()}
                              title={`Ver órdenes de compra y venta de ${row.name} en ${hubName}`}
                              onClick={() =>
                                toggleBook({
                                  key: materialKey,
                                  typeId: row.typeId,
                                  title: row.name,
                                  place: hubName,
                                  station: true
                                })
                              }
                            >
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
                            </tr>
                            {materialOpen && (
                              <tr className="ind-book-row" data-order-book="">
                                <td colSpan={4}>
                                  <div className="ind-depth inline" role="dialog" aria-label={`Órdenes de ${row.name} en ${hubName}`}>
                                    <OrderList
                                      title={row.name}
                                      place={hubName}
                                      station
                                      depth={depthShown}
                                      loading={depthLoading}
                                      error={depthError}
                                      onClose={() => setBook(null)}
                                    />
                                  </div>
                                </td>
                              </tr>
                            )}
                            </Fragment>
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
