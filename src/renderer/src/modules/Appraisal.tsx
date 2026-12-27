import { Fragment, memo, useEffect, useMemo, useState } from 'react'
import { parseAppraisalPaste } from '../../../shared/appraisal'
import { ClearableInput } from '../components/ClearableInput'
import { Isk } from '../components/Isk'
import { OrderList } from '../components/OrderDepth'
import { Spinner } from '../components/Spinner'
import { TypeIcon } from '../components/TypeIcon'
import { formatNum } from '../lib/format'
import { useCharacter } from '../state/character'
import { useSettings } from '../state/settings'
import type { AppraisalItem, AppraisalLine, AppraisalQuote, IndustryDepth, MarketTypeHit } from '../types'

type PriceMode = 'all' | 'sell' | 'buy' | 'none'

const PRICE_MODES: Array<{ id: PriceMode; label: string }> = [
  { id: 'all', label: 'Todos' },
  { id: 'sell', label: 'Venta' },
  { id: 'buy', label: 'Compra' },
  { id: 'none', label: 'Ninguno' }
]

function showsSell(mode: PriceMode): boolean {
  return mode === 'all' || mode === 'sell'
}

function showsBuy(mode: PriceMode): boolean {
  return mode === 'all' || mode === 'buy'
}

function PriceModeToggle({
  value,
  onChange,
  label
}: {
  value: PriceMode
  onChange: (mode: PriceMode) => void
  label: string
}) {
  return (
    <div className="settings-toggle kill-period" role="group" aria-label={label}>
      {PRICE_MODES.map((mode) => (
        <button
          key={mode.id}
          type="button"
          className={value === mode.id ? 'active' : ''}
          aria-pressed={value === mode.id}
          onClick={() => onChange(mode.id)}
        >
          {mode.label}
        </button>
      ))}
    </div>
  )
}

function characterIdOf(profileId: string): number | null {
  const id = profileId.startsWith('eve-') ? Number(profileId.slice(4)) : Number.NaN
  return Number.isInteger(id) && id > 0 ? id : null
}

function lineTotal(qty: number, price: number | null): number | null {
  if (price == null) return null
  return qty * price
}

function sumKnown(values: Array<number | null>): number | null {
  let total = 0
  for (const value of values) {
    if (value == null) return null
    total += value
  }
  return total
}

function PriceCell({ value }: { value: number | null }) {
  return <td className="num">{value == null ? '—' : <Isk value={value} />}</td>
}

function mergeItems(current: AppraisalItem[], extra: AppraisalItem[]): AppraisalItem[] {
  const map = new Map(current.map((item) => [item.typeId, { ...item }]))
  for (const item of extra) {
    const row = map.get(item.typeId)
    if (row) row.qty += item.qty
    else map.set(item.typeId, { ...item })
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'es'))
}

export const Appraisal = memo(function Appraisal() {
  const profile = useCharacter().profile
  const { referenceHub } = useSettings()
  const characterId = profile ? (characterIdOf(profile.id) ?? 0) : 0
  const [paste, setPaste] = useState('')
  const [query, setQuery] = useState('')
  const [qty, setQty] = useState('1')
  const [hits, setHits] = useState<MarketTypeHit[]>([])
  const [picked, setPicked] = useState<MarketTypeHit | null>(null)
  const [items, setItems] = useState<AppraisalItem[]>([])
  const [unknown, setUnknown] = useState<string[]>([])
  const [quote, setQuote] = useState<AppraisalQuote | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [refMode, setRefMode] = useState<PriceMode>('sell')
  const [localMode, setLocalMode] = useState<PriceMode>('sell')
  const [openTypeId, setOpenTypeId] = useState<number | null>(null)
  const [hubBook, setHubBook] = useState<IndustryDepth | null>(null)
  const [localBook, setLocalBook] = useState<IndustryDepth | null>(null)
  const [hubLoading, setHubLoading] = useState(false)
  const [localLoading, setLocalLoading] = useState(false)
  const [hubError, setHubError] = useState(false)
  const [localError, setLocalError] = useState(false)

  useEffect(() => {
    if (query.trim().length < 3 || query === picked?.name || !window.os?.searchMarketTypes) {
      setHits([])
      return
    }
    let active = true
    const timer = window.setTimeout(() => {
      void window.os?.searchMarketTypes(query).then((rows) => {
        if (active) setHits(rows)
      })
    }, 250)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [picked, query])

  useEffect(() => {
    if (items.length === 0 || !window.os?.quoteAppraisal) {
      setQuote(null)
      return
    }
    let active = true
    setBusy(true)
    setError('')
    void window.os
      .quoteAppraisal(characterId, referenceHub, items)
      .then((next) => {
        if (active) setQuote(next)
      })
      .catch((reason: unknown) => {
        if (!active) return
        setQuote(null)
        setError(reason instanceof Error ? reason.message : 'No se han podido leer los precios.')
      })
      .finally(() => {
        if (active) setBusy(false)
      })
    return () => {
      active = false
    }
  }, [characterId, items, referenceHub])

  useEffect(() => {
    setOpenTypeId(null)
  }, [characterId, items, referenceHub])

  const lines = quote?.lines ?? []
  const volume = lines.reduce((sum, line) => sum + line.volume, 0)
  const openLine = (lines.length > 0 ? lines : items).find((line) => line.typeId === openTypeId) ?? null
  const showLocal = Boolean(quote?.localName && quote.localSystemId && quote.localRegionId)
  const showRefSell = showsSell(refMode)
  const showRefBuy = showsBuy(refMode)
  const showLocSell = showLocal && showsSell(localMode)
  const showLocBuy = showLocal && showsBuy(localMode)
  const priceCols = Number(showRefSell) + Number(showRefBuy) + Number(showLocSell) + Number(showLocBuy)
  const totals = useMemo(() => {
    return {
      refSell: sumKnown(lines.map((line) => lineTotal(line.qty, line.referenceSell))),
      refBuy: sumKnown(lines.map((line) => lineTotal(line.qty, line.referenceBuy))),
      locSell: sumKnown(lines.map((line) => lineTotal(line.qty, line.localSell))),
      locBuy: sumKnown(lines.map((line) => lineTotal(line.qty, line.localBuy)))
    }
  }, [lines])

  useEffect(() => {
    if (openTypeId == null || !window.os?.hubDepth) {
      setHubBook(null)
      setLocalBook(null)
      setHubLoading(false)
      setLocalLoading(false)
      setHubError(false)
      setLocalError(false)
      return
    }
    let cancel = false
    setHubBook(null)
    setLocalBook(null)
    setHubError(false)
    setLocalError(false)
    setHubLoading(true)
    void window.os
      .hubDepth(openTypeId, referenceHub)
      .then((result) => {
        if (!cancel) setHubBook(result)
      })
      .catch(() => {
        if (cancel) return
        setHubBook(null)
        setHubError(true)
      })
      .finally(() => {
        if (!cancel) setHubLoading(false)
      })
    if (showLocal && quote?.localSystemId && quote.localRegionId) {
      setLocalLoading(true)
      void window.os
        .hubDepth(openTypeId, referenceHub, { regionId: quote.localRegionId, systemId: quote.localSystemId }, characterId || undefined)
        .then((result) => {
          if (!cancel) setLocalBook(result)
        })
        .catch(() => {
          if (cancel) return
          setLocalBook(null)
          setLocalError(true)
        })
        .finally(() => {
          if (!cancel) setLocalLoading(false)
        })
    } else {
      setLocalLoading(false)
    }
    return () => {
      cancel = true
    }
  }, [characterId, openTypeId, quote?.localRegionId, quote?.localSystemId, referenceHub, showLocal])

  useEffect(() => {
    if (openTypeId == null) return
    const close = () => setOpenTypeId(null)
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
  }, [openTypeId])

  async function applyPaste() {
    const parsed = parseAppraisalPaste(paste)
    if (parsed.length === 0) {
      setError('No hay objetos en el texto pegado.')
      return
    }
    if (!window.os?.resolveAppraisal) return
    setBusy(true)
    setError('')
    try {
      const resolved = await window.os.resolveAppraisal(parsed)
      setItems((current) => mergeItems(current, resolved.items))
      setUnknown(resolved.unknown)
      setPaste('')
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : 'No se ha podido leer la lista.')
    } finally {
      setBusy(false)
    }
  }

  function addPicked() {
    const amount = Number(qty.replace(',', '.'))
    if (!picked || !Number.isFinite(amount) || amount <= 0) return
    setItems((current) => mergeItems(current, [{ typeId: picked.id, name: picked.name, qty: Math.round(amount) }]))
    setQuery('')
    setPicked(null)
    setHits([])
    setQty('1')
  }

  function priceOrDash(line: AppraisalLine, key: 'referenceBuy' | 'referenceSell' | 'localBuy' | 'localSell') {
    return lineTotal(line.qty, line[key])
  }

  const tableLines =
    lines.length > 0
      ? lines
      : items.map((item) => ({ ...item, volume: 0, referenceSell: null, referenceBuy: null, localSell: null, localBuy: null }))

  return (
    <div className="stack appraisal-pane">
      <div className="appraisal-input">
        <label className="appraisal-paste">
          <span>Pegar contrato o inventario</span>
          <textarea
            value={paste}
            onChange={(event) => setPaste(event.target.value)}
            placeholder="Tritanium 1000"
            rows={5}
          />
        </label>
        <div className="appraisal-actions">
          <button type="button" className="settings-reset" disabled={!paste.trim() || busy} onClick={() => void applyPaste()}>
            Valorar lista
          </button>
          <button
            type="button"
            className="settings-reset"
            disabled={items.length === 0}
            onClick={() => {
              setItems([])
              setUnknown([])
              setQuote(null)
              setError('')
            }}
          >
            Vaciar
          </button>
        </div>
        <form
          className="appraisal-add"
          onSubmit={(event) => {
            event.preventDefault()
            addPicked()
          }}
        >
          <div className="market-search">
            <ClearableInput
              fieldClassName="market-field"
              value={query}
              onChange={(value) => {
                setQuery(value)
                setPicked(null)
              }}
              onClear={() => {
                setQuery('')
                setHits([])
                setPicked(null)
              }}
              placeholder="Añadir objeto"
              aria-label="Añadir objeto"
            />
            {hits.length > 0 && query.trim().length >= 3 && (
              <div className="market-hits" role="listbox">
                {hits.map((hit) => (
                  <button
                    key={hit.id}
                    type="button"
                    role="option"
                    onClick={() => {
                      setPicked(hit)
                      setQuery(hit.name)
                      setHits([])
                    }}
                  >
                    <TypeIcon typeId={hit.id} name={hit.name} size={24} />
                    {hit.name}
                  </button>
                ))}
              </div>
            )}
          </div>
          <input
            className="appraisal-qty"
            value={qty}
            onChange={(event) => setQty(event.target.value)}
            inputMode="numeric"
            aria-label="Cantidad"
          />
          <button type="submit" className="settings-reset" disabled={!picked}>
            Añadir
          </button>
        </form>
      </div>
      <div className="toolbar">
        <div className="toolbar-start">
          <div className="appraisal-market-filter">
            <span>{quote?.referenceName ?? 'Mercado de referencia'}</span>
            <PriceModeToggle value={refMode} onChange={setRefMode} label="Precios del mercado de referencia" />
          </div>
          {showLocal && quote?.localName ? (
            <div className="appraisal-market-filter">
              <span>{quote.localName}</span>
              <PriceModeToggle value={localMode} onChange={setLocalMode} label="Precios del sistema" />
            </div>
          ) : profile ? null : (
            <span>conecta un personaje para el sistema actual</span>
          )}
        </div>
        <span className="dim">
          {error
            ? error
            : busy
              ? (
                  <span className="loading-note">
                    <Spinner /> Calculando precios…
                  </span>
                )
              : items.length === 0
                ? 'Pega una lista o añade un objeto.'
                : `${formatNum(items.length)} objetos`}
        </span>
      </div>
      {unknown.length > 0 && <p className="ind-note">Sin reconocer: {unknown.join(', ')}</p>}
      {quote?.truncated && <p className="ind-note">Hay más órdenes de las que se han leído. El precio puede no ser el mejor.</p>}
      {items.length === 0 ? (
        <p className="empty">Copia los objetos de un contrato o escribe un material y su cantidad.</p>
      ) : (
        <>
          <div className="appraisal-totals">
            {showRefSell ? (
              <div>
                <span>Referencia venta</span>
                <strong>{totals.refSell == null ? '—' : <Isk value={totals.refSell} />}</strong>
              </div>
            ) : null}
            {showRefBuy ? (
              <div>
                <span>Referencia compra</span>
                <strong>{totals.refBuy == null ? '—' : <Isk value={totals.refBuy} />}</strong>
              </div>
            ) : null}
            {showLocSell ? (
              <div>
                <span>Sistema venta</span>
                <strong>{totals.locSell == null ? '—' : <Isk value={totals.locSell} />}</strong>
              </div>
            ) : null}
            {showLocBuy ? (
              <div>
                <span>Sistema compra</span>
                <strong>{totals.locBuy == null ? '—' : <Isk value={totals.locBuy} />}</strong>
              </div>
            ) : null}
            <div>
              <span>Volumen</span>
              <strong className="num">{formatNum(volume, 2)} m³</strong>
            </div>
          </div>
          <div className="pane">
            <table className="order-table dense appraisal-table">
              <thead>
                <tr>
                  <th>Objeto</th>
                  <th className="num">UD</th>
                  <th className="num">Volumen</th>
                  {showRefSell ? <th className="num">Venta ref.</th> : null}
                  {showRefBuy ? <th className="num">Compra ref.</th> : null}
                  {showLocSell ? <th className="num">Venta sist.</th> : null}
                  {showLocBuy ? <th className="num">Compra sist.</th> : null}
                </tr>
              </thead>
              <tbody>
                {tableLines.map((line) => {
                  const open = openTypeId === line.typeId
                  return (
                    <Fragment key={line.typeId}>
                      <tr
                        data-order-book=""
                        className={open ? 'ind-row-open' : undefined}
                        title={`Ver órdenes de compra y venta de ${line.name}`}
                        aria-expanded={open}
                        onClick={() => setOpenTypeId((current) => (current === line.typeId ? null : line.typeId))}
                      >
                        <td>
                          <div className="item-name">
                            <TypeIcon typeId={line.typeId} name={line.name} size={28} />
                            <span title={line.name}>{line.name}</span>
                          </div>
                        </td>
                        <td className="num">{formatNum(line.qty)}</td>
                        <td className="num">{line.volume > 0 ? `${formatNum(line.volume, 2)} m³` : '—'}</td>
                        {showRefSell ? <PriceCell value={priceOrDash(line, 'referenceSell')} /> : null}
                        {showRefBuy ? <PriceCell value={priceOrDash(line, 'referenceBuy')} /> : null}
                        {showLocSell ? <PriceCell value={priceOrDash(line, 'localSell')} /> : null}
                        {showLocBuy ? <PriceCell value={priceOrDash(line, 'localBuy')} /> : null}
                      </tr>
                      {open && openLine && (
                        <tr className="ind-book-row" data-order-book="">
                          <td colSpan={3 + priceCols}>
                            <div className="appraisal-books">
                              <div className="ind-depth inline" role="dialog" aria-label={`Órdenes de ${line.name} en ${quote?.referenceName ?? 'el mercado de referencia'}`}>
                                <OrderList
                                  title={line.name}
                                  place={quote?.referenceName ?? 'Mercado de referencia'}
                                  station
                                  depth={hubBook}
                                  loading={hubLoading}
                                  error={hubError}
                                  onClose={() => setOpenTypeId(null)}
                                />
                              </div>
                              {showLocal && quote?.localName ? (
                                <div className="ind-depth inline" role="dialog" aria-label={`Órdenes de ${line.name} en ${quote.localName}`}>
                                  <OrderList
                                    title={line.name}
                                    place={quote.localName}
                                    station={false}
                                    depth={localBook}
                                    loading={localLoading}
                                    error={localError}
                                    onClose={() => setOpenTypeId(null)}
                                  />
                                </div>
                              ) : null}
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
    </div>
  )
})
