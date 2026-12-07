import { memo, useEffect, useState, type ReactNode } from 'react'
import { Isk } from '../components/Isk'
import { IskIcon } from '../components/Icons'
import { Spinner } from '../components/Spinner'
import { TypeIcon } from '../components/TypeIcon'
import { formatCompactIsk, formatDotDateTime, formatIsk, formatNum } from '../lib/format'
import { useNow } from '../lib/training'
import { useCharacter } from '../state/character'
import { useSettings } from '../state/settings'
import type { PlanetColony, PlanetHold, PlanetSite, PlanetSiteKind } from '../types'

function characterIdOf(profileId: string): number | null {
  const id = profileId.startsWith('eve-') ? Number(profileId.slice(4)) : Number.NaN
  return Number.isInteger(id) && id > 0 ? id : null
}

function withSites(colonies: PlanetColony[] | undefined): PlanetColony[] {
  return (colonies ?? []).filter((colony) => Array.isArray(colony.sites))
}

function roleLabel(kind: PlanetSiteKind): string {
  if (kind === 'extractor') return 'Extractor'
  if (kind === 'basic') return 'Fábrica básica'
  if (kind === 'advanced') return 'Fábrica avanzada'
  if (kind === 'hightech') return 'Alta tecnología'
  if (kind === 'storage') return 'Almacén'
  if (kind === 'launchpad') return 'Launchpad'
  return 'Mando'
}

function headline(site: PlanetSite): string {
  if (site.kind === 'extractor') return site.product ?? 'Extractor'
  if (site.schematic) return site.schematic
  return roleLabel(site.kind)
}

function iconType(site: PlanetSite): number | undefined {
  if (site.kind === 'extractor') return site.productTypeId
  if (site.schematic) {
    const held = site.contents.find((item) => item.name === site.schematic)
    if (held) return held.typeId
    const routed = site.routes.find((route) => route.name === site.schematic)
    if (routed) return routed.typeId
  }
  return site.contents[0]?.typeId ?? site.productTypeId
}

function formatVolume(value: number): string {
  if (value <= 0) return '0 m³'
  const digits = value >= 100 ? 0 : value >= 10 ? 1 : 2
  return `${formatNum(value, digits)} m³`
}

function formatCycle(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '—'
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.round((seconds % 3600) / 60)
  if (hours > 0 && minutes > 0) return `${hours} h ${minutes} min`
  if (hours > 0) return `${hours} h`
  if (minutes > 0) return `${minutes} min`
  return `${seconds} s`
}

function extractorState(site: PlanetSite): { text: string; expired: boolean } | null {
  if (site.kind !== 'extractor') return null
  if (!site.expires) return { text: 'Sin programa', expired: false }
  const minutes = Math.round((Date.parse(site.expires) - Date.now()) / 60_000)
  if (!Number.isFinite(minutes) || minutes <= 0 || site.expired) return { text: 'Caducado', expired: true }
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor((minutes % 1440) / 60)
  const mins = minutes % 60
  const text = days > 0 ? `${days} d ${hours} h` : hours > 0 ? `${hours} h ${mins} min` : `${mins} min`
  return { text, expired: false }
}

function groups(sites: PlanetSite[]): PlanetSite[][] {
  const byId = new Map(sites.map((site) => [site.id, site]))
  const neighbors = new Map<number, number[]>()
  for (const site of sites) neighbors.set(site.id, [])
  for (const site of sites) {
    for (const route of site.routes) {
      if (!byId.has(route.to)) continue
      neighbors.get(site.id)?.push(route.to)
      neighbors.get(route.to)?.push(site.id)
    }
  }
  const seen = new Set<number>()
  const found: PlanetSite[][] = []
  for (const site of sites) {
    if (seen.has(site.id)) continue
    const stack = [site.id]
    const group: PlanetSite[] = []
    seen.add(site.id)
    while (stack.length > 0) {
      const id = stack.pop()!
      const current = byId.get(id)
      if (!current) continue
      group.push(current)
      for (const next of neighbors.get(id) ?? []) {
        if (!seen.has(next)) {
          seen.add(next)
          stack.push(next)
        }
      }
    }
    found.push(group)
  }
  return found.sort((a, b) => b.length - a.length)
}

function columns(sites: PlanetSite[]): PlanetSite[][] {
  const incomingIds = new Map<number, number[]>()
  for (const site of sites) {
    for (const route of site.routes) {
      const list = incomingIds.get(route.to) ?? []
      list.push(site.id)
      incomingIds.set(route.to, list)
    }
  }
  const depth = new Map<number, number>()
  const walk = (id: number, seen: Set<number>): number => {
    const known = depth.get(id)
    if (known != null) return known
    if (seen.has(id)) return 0
    seen.add(id)
    const sources = (incomingIds.get(id) ?? []).filter((source) => sites.some((site) => site.id === source))
    const next = sources.length === 0 ? 0 : Math.max(...sources.map((source) => walk(source, seen))) + 1
    depth.set(id, next)
    return next
  }
  for (const site of sites) walk(site.id, new Set())
  const width = Math.max(0, ...depth.values())
  const cols: PlanetSite[][] = Array.from({ length: width + 1 }, () => [])
  for (const site of sites) cols[depth.get(site.id) ?? 0]?.push(site)
  return cols.filter((col) => col.length > 0)
}

function SiteCard({ site }: { site: PlanetSite }) {
  const state = extractorState(site)
  const icon = iconType(site)
  const used = site.contents.reduce((sum, item) => sum + item.volume, 0)
  const title = headline(site)
  return (
    <article className={state?.expired ? `planet-card ${site.kind} expired` : `planet-card ${site.kind}`}>
      <p className="role">{roleLabel(site.kind)}</p>
      <h4>
        {icon != null && <TypeIcon typeId={icon} name={title} size={28} />}
        <span>{title}</span>
      </h4>
      {state && <p className={state.expired ? 'neg' : 'dim'}>{state.text}</p>}
      {site.kind === 'extractor' && site.qtyPerCycle != null && site.cycleTime != null && (
        <p className="dim">
          {formatNum(site.qtyPerCycle)} / {formatCycle(site.cycleTime)}
        </p>
      )}
      {site.contents.length === 0 ? (
        <p className="planet-empty">Vacío</p>
      ) : (
        <ul className="planet-holds">
          {site.contents.map((item) => (
            <li key={item.typeId}>
              <TypeIcon typeId={item.typeId} name={item.name} size={24} />
              <span>
                <strong>{item.name}</strong>
                <small>
                  {formatNum(item.amount)} · {formatVolume(item.volume)}
                  {item.value > 0 && (
                    <>
                      {' '}
                      · <Isk value={item.value} />
                    </>
                  )}
                </small>
              </span>
            </li>
          ))}
        </ul>
      )}
      {site.capacity != null && (
        <div className="planet-meter" title={`${formatVolume(used)} de ${formatVolume(site.capacity)}`}>
          <span className="planet-meter-bar">
            <i style={{ width: `${Math.min(100, (used / site.capacity) * 100)}%` }} />
          </span>
          <small>
            {formatVolume(used)} / {formatVolume(site.capacity)}
          </small>
        </div>
      )}
    </article>
  )
}

function Chain({ sites }: { sites: PlanetSite[] }) {
  const cols = columns(sites)
  return (
    <div className="planet-chain">
      {cols.map((col, index) => {
        const next = cols[index + 1]
        return (
          <div className="planet-step" key={col.map((site) => site.id).join('-')}>
            <div className="planet-col">
              {col.map((site) => (
                <SiteCard key={site.id} site={site} />
              ))}
            </div>
            {next && (
              <div className="planet-join" aria-hidden="true">
                <span>→</span>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

function isFactory(kind: PlanetSiteKind): boolean {
  return kind === 'basic' || kind === 'advanced' || kind === 'hightech'
}

/** Tiene un lote completo de todos los inputs del esquema (no solo algo de material). */
function factoryReady(site: PlanetSite): boolean {
  const inputs = site.schematicInputs
  if (!inputs || inputs.length === 0) return false
  return inputs.every((input) => {
    const held = site.contents.find((item) => item.typeId === input.typeId)?.amount ?? 0
    return held >= input.qty
  })
}

function chainEnds(sites: PlanetSite[]): { buffers: PlanetSite[]; terminals: PlanetSite[]; fillGauge: boolean } {
  const body = sites.filter((site) => site.kind !== 'command')
  const buffers = body.filter(
    (site) => (site.kind === 'storage' || site.kind === 'launchpad') && site.routes.length > 0
  )
  const sinks = body.filter(
    (site) => (site.kind === 'launchpad' || site.kind === 'storage') && site.routes.length === 0
  )
  const hasStorage = body.some((site) => site.kind === 'storage')
  const routedPads = buffers.filter((site) => site.kind === 'launchpad')
  if (!hasStorage && sinks.length === 0 && routedPads.length > 0) {
    return { buffers: [], terminals: routedPads, fillGauge: true }
  }
  return { buffers, terminals: sinks, fillGauge: false }
}

function heldVolume(sites: PlanetSite[]): number {
  return sites.reduce((sum, site) => sum + site.contents.reduce((inner, item) => inner + item.volume, 0), 0)
}

function mergeHolds(sites: PlanetSite[]): PlanetHold[] {
  const map = new Map<number, PlanetHold>()
  for (const site of sites) {
    for (const item of site.contents) {
      const prev = map.get(item.typeId)
      if (!prev) map.set(item.typeId, { ...item })
      else {
        prev.amount += item.amount
        prev.volume += item.volume
        prev.value += item.value
      }
    }
  }
  return [...map.values()].sort((a, b) => b.value - a.value || b.amount - a.amount)
}

function programPct(site: PlanetSite, now: number): number | null {
  if (!site.expires) return null
  const end = Date.parse(site.expires)
  if (!Number.isFinite(end)) return null
  if (site.expired || end <= now) return 100
  if (!site.installed) return null
  const start = Date.parse(site.installed)
  if (!Number.isFinite(start) || end <= start) return null
  return Math.min(100, Math.max(0, ((now - start) / (end - start)) * 100))
}

function pctLabel(value: number): string {
  const clamped = Math.max(0, Math.min(100, value))
  if (clamped > 0 && clamped < 0.5) return '<1%'
  const digits = clamped >= 10 || clamped === 0 ? 0 : 1
  return `${formatNum(clamped, digits)}%`
}

function lineTitle(sites: PlanetSite[]): string {
  const names = new Set(
    sites.map((site) => site.product ?? site.schematic).filter((name): name is string => Boolean(name))
  )
  if (names.size === 1) return [...names][0]!
  return 'Cadena'
}

type StageTone = 'run' | 'done' | 'hold' | 'hot' | 'arrive' | 'complete' | 'idle' | 'stop'

function Gauge({ pct, center, full }: { pct: number; center: string; full: boolean }) {
  const radius = 34
  const turn = 2 * Math.PI * radius
  const clamped = Math.max(0, Math.min(100, pct))
  const dash = (clamped / 100) * turn
  return (
    <svg className={full ? 'planet-gauge full' : 'planet-gauge'} viewBox="0 0 88 88" role="img" aria-label={center}>
      <circle className="track" cx="44" cy="44" r={radius} />
      <circle className="value" cx="44" cy="44" r={radius} strokeDasharray={`${dash} ${turn - dash}`} />
      <text x="44" y="49" textAnchor="middle">
        {center}
      </text>
    </svg>
  )
}

function Stage({
  tone,
  wide,
  pct,
  center,
  name,
  state,
  detail,
  children
}: {
  tone: StageTone
  wide?: boolean
  pct: number
  center: string
  name: string
  state: string
  detail?: string
  children?: ReactNode
}) {
  return (
    <div className={wide ? `planet-stage ${tone} dest` : `planet-stage ${tone}`}>
      <Gauge pct={pct} center={center} full={pct >= 99.5} />
      <span className="planet-stage-name">{name}</span>
      <em className="planet-stage-state">{state}</em>
      {detail && <small>{detail}</small>}
      {children}
    </div>
  )
}

function SimpleLine({ sites }: { sites: PlanetSite[] }) {
  const now = Date.now()
  const body = sites.filter((site) => site.kind !== 'command')
  const extractors = body.filter((site) => site.kind === 'extractor')
  const { buffers: storages, terminals: destinations, fillGauge } = chainEnds(body)
  const factories = body.filter((site) => isFactory(site.kind))
  const running = factories.filter(factoryReady)
  const storageCap = storages.reduce((sum, site) => sum + (site.capacity ?? 0), 0)
  const storageUsed = heldVolume(storages)
  const storagePct = storageCap > 0 ? (storageUsed / storageCap) * 100 : 0
  const destCap = destinations.reduce((sum, site) => sum + (site.capacity ?? 0), 0)
  const destUsed = heldVolume(destinations)
  const totalVolume = heldVolume(body.filter((site) => site.kind !== 'extractor'))
  const arrivedPct = totalVolume > 0 ? (destUsed / totalVolume) * 100 : destinations.length > 0 ? 100 : 0
  const goods = mergeHolds(destinations)
  const onlyLaunchpads = destinations.length > 0 && destinations.every((site) => site.kind === 'launchpad')
  const extractionDone =
    extractors.length === 0 ||
    extractors.every((site) => site.expired || (site.expires != null && Date.parse(site.expires) <= now))
  const programs = extractors.map((site) => programPct(site, now)).filter((value): value is number => value != null)
  const extractionPct = extractionDone ? 100 : programs.length > 0 ? Math.min(...programs) : null
  const nextExtractor = extractors
    .filter((site) => site.expires && !(site.expired || Date.parse(site.expires) <= now))
    .sort((a, b) => Date.parse(a.expires!) - Date.parse(b.expires!))[0]
  const extractionDetail = extractionDone
    ? extractors.length > 0
      ? `${formatNum(extractors.length)} ${extractors.length === 1 ? 'extractor' : 'extractores'}`
      : undefined
    : (nextExtractor ? extractorState(nextExtractor)?.text : undefined)
  const fillPct = destCap > 0 ? (destUsed / destCap) * 100 : 0
  const destPct = fillGauge ? fillPct : arrivedPct
  const arrived = arrivedPct >= 99.5
  const factoryTone: StageTone = running.length === 0 ? (arrived ? 'idle' : 'stop') : 'run'
  const factoryCenter = factories.length === 0 ? '—' : running.length === factories.length ? formatNum(factories.length) : `${formatNum(running.length)}/${formatNum(factories.length)}`
  const factoryState = running.length > 0 ? 'Funcionando' : 'En espera...'
  const factoryDetail =
    factories.length === 0
      ? undefined
      : running.length === factories.length
        ? `${formatNum(factories.length)} ${factories.length === 1 ? 'fábrica' : 'fábricas'}`
        : running.length === 0
          ? `${formatNum(factories.length)} ${factories.length === 1 ? 'fábrica' : 'fábricas'}`
          : `${formatNum(running.length)} de ${formatNum(factories.length)}`
  const storageName = (() => {
    const names = new Set(storages.flatMap((site) => site.contents.map((item) => item.name)))
    if (names.size === 0) return 'Vacío'
    if (names.size === 1) return [...names][0]
    return 'Mezcla'
  })()

  const stages: ReactNode[] = []
  if (extractors.length > 0) {
    stages.push(
      <Stage
        key="extract"
        tone={extractionDone ? 'done' : 'run'}
        pct={extractionPct ?? 0}
        center={extractionPct == null ? '…' : pctLabel(extractionPct)}
        name="Extracción"
        state={extractionDone ? 'Terminada' : 'En curso'}
        detail={extractionDetail}
      />
    )
  }
  if (storages.length > 0) {
    stages.push(
      <Stage
        key="storage"
        tone={storagePct >= 85 ? 'hot' : 'hold'}
        pct={storagePct}
        center={pctLabel(storagePct)}
        name={storages.some((site) => site.kind === 'storage') ? 'Almacén' : 'Reserva'}
        state={storageName ?? 'Vacío'}
        detail={formatVolume(storageUsed)}
      />
    )
  }
  if (factories.length > 0) {
    stages.push(
      <Stage
        key="factory"
        tone={factoryTone}
        pct={factories.length === 0 ? 0 : (running.length / factories.length) * 100}
        center={factoryCenter}
        name="Fábricas"
        state={factoryState}
        detail={factoryDetail}
      />
    )
  }
  stages.push(
    <Stage
      key="dest"
      wide
      tone={fillGauge ? (fillPct >= 85 ? 'hot' : 'hold') : arrived && goods.length > 0 ? 'complete' : goods.length > 0 ? 'arrive' : 'idle'}
      pct={destPct}
      center={pctLabel(destPct)}
      name={onlyLaunchpads ? 'Launchpad' : 'Destino'}
      state={goods.length > 0 ? 'Llegado' : 'Vacío'}
      detail={goods.length === 0 ? 'Nada al final de la cadena' : undefined}
    >
      {goods.length > 0 && (
        <ul className="planet-goods">
          {goods.map((item) => (
            <li key={item.typeId}>
              <TypeIcon typeId={item.typeId} name={item.name} size={28} />
              <span>
                <strong>{item.name}</strong>
                <small>
                  {formatNum(item.amount)} · {formatVolume(item.volume)}
                  {item.value > 0 && (
                    <>
                      {' '}
                      · <Isk value={item.value} />
                    </>
                  )}
                </small>
              </span>
            </li>
          ))}
        </ul>
      )}
      {destCap > 0 && (
        <div className="planet-cap">
          <div className="planet-meter">
            <span className="planet-meter-bar">
              <i style={{ width: `${Math.min(100, (destUsed / destCap) * 100)}%` }} />
            </span>
            <small>
              {formatVolume(destUsed)} / {formatVolume(destCap)}
            </small>
          </div>
        </div>
      )}
    </Stage>
  )

  return (
    <div className="planet-simple-line">
      <div className="planet-pipeline">
        {stages.map((stage, index) => (
          <div className="planet-stage-wrap" key={index}>
            {index > 0 && <span className="planet-link" aria-hidden="true" />}
            {stage}
          </div>
        ))}
      </div>
    </div>
  )
}

function arrivedIsk(colonies: PlanetColony[]): number {
  let total = 0
  for (const colony of colonies) {
    for (const line of groups(colony.sites)) {
      for (const site of chainEnds(line).terminals) {
        for (const item of site.contents) total += item.value
      }
    }
  }
  return total
}

function agoLabel(elapsedMs: number): string {
  const minutes = Math.max(0, Math.floor(elapsedMs / 60_000))
  if (minutes < 1) return 'ahora'
  if (minutes < 60) return `hace ${minutes} min`
  const hours = Math.floor(minutes / 60)
  const rem = minutes % 60
  if (hours < 48) {
    if (rem === 0) return hours === 1 ? 'hace 1 hora' : `hace ${hours} horas`
    return `hace ${hours} h ${rem} min`
  }
  const days = Math.floor(hours / 24)
  const rest = hours % 24
  const dayText = days === 1 ? '1 día' : `${days} días`
  if (rest === 0) return `hace ${dayText}`
  return `hace ${dayText} ${rest} h`
}

function colonyWhen(iso: string, now: number): string {
  const then = Date.parse(iso)
  if (!Number.isFinite(then)) return ''
  const seen = formatDotDateTime(iso)
  const ago = agoLabel(now - then)
  if (now - then < 20 * 60_000) return `${seen} · ${ago}`
  return `visto el ${seen} · ${ago}`
}

function IncomeRate({ perHour }: { perHour: number }) {
  const perDay = perHour * 24
  const exact = `${formatIsk(perHour)} ISK/h · ${formatIsk(perDay)} ISK/día`
  return (
    <div className="planet-income" title={`Ingreso proyectado al ritmo actual. ${exact}`}>
      <em>Ingreso</em>
      <span className="isk-amount" title={`${formatIsk(perHour)} ISK/h`}>
        <span className="isk-amount-num">{formatCompactIsk(perHour)}/h</span>
        <IskIcon />
      </span>
      <span className="isk-amount" title={`${formatIsk(perDay)} ISK/día`}>
        <span className="isk-amount-num">{formatCompactIsk(perDay)}/día</span>
        <IskIcon />
      </span>
    </div>
  )
}

function Colony({ colony, now }: { colony: PlanetColony; now: number }) {
  const [mode, setMode] = useState<'simple' | 'detail'>('simple')
  const lines = groups(colony.sites)
  return (
    <section className="planet">
      <header className="planet-head">
        <strong>{colony.name}</strong>
        <div className="planet-facts">
          <span>{colony.planetType}</span>
          <span className="mono">{colonyWhen(colony.updated, now)}</span>
          {colony.incomePerHour != null && <IncomeRate perHour={colony.incomePerHour} />}
        </div>
        <div className="view-toggle planet-mode" role="group" aria-label={`Vista de ${colony.name}`}>
          <button type="button" aria-pressed={mode === 'simple'} className={mode === 'simple' ? 'active' : ''} onClick={() => setMode('simple')}>
            Simple
          </button>
          <button type="button" aria-pressed={mode === 'detail'} className={mode === 'detail' ? 'active' : ''} onClick={() => setMode('detail')}>
            Detalle
          </button>
        </div>
      </header>
      {lines.length === 0 ? (
        <p className="empty">Sin instalaciones.</p>
      ) : mode === 'detail' ? (
        <div className="planet-flow">
          {lines.map((sites) => (
            <Chain key={sites.map((site) => site.id).join('-')} sites={sites} />
          ))}
        </div>
      ) : (
        <div className="planet-simple">
          {lines.map((sites) => (
            <div key={sites.map((site) => site.id).join('-')}>
              {lines.length > 1 && <p className="planet-stage-name">{lineTitle(sites)}</p>}
              <SimpleLine sites={sites} />
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

export const Planetary = memo(function Planetary() {
  const { profile, setAdding } = useCharacter()
  useSettings().clockMode
  const now = useNow(60_000)
  const [colonies, setColonies] = useState<PlanetColony[] | null>(null)
  const [denied, setDenied] = useState(false)
  const [stale, setStale] = useState(false)

  useEffect(() => {
    if (!profile) return
    const cached = withSites(profile.colonies)
    const hadColonies = (profile.colonies ?? []).length > 0
    setColonies(cached.length > 0 ? cached : null)
    setDenied(profile.notice?.includes('planetary') ?? false)
    setStale(false)
    const id = characterIdOf(profile.id)
    if (!id || !window.os?.loadColonies) {
      setColonies(cached)
      setStale(hadColonies && cached.length === 0)
      return
    }
    let active = true
    void window.os
      .loadColonies(id)
      .then((rows) => {
        if (!active) return
        if (rows == null) {
          setDenied(true)
          setColonies([])
          return
        }
        setDenied(false)
        setColonies(rows)
      })
      .catch(() => {
        if (!active) return
        setColonies(cached)
        setStale(hadColonies && cached.length === 0)
      })
    return () => {
      active = false
    }
  }, [profile])

  if (!profile) return null

  const landed = colonies == null ? null : arrivedIsk(colonies)
  const incomePerHour =
    colonies == null || !colonies.some((colony) => colony.incomePerHour != null)
      ? null
      : colonies.reduce((sum, colony) => sum + (colony.incomePerHour ?? 0), 0)

  return (
    <div className="stack">
      <header className="stage-title">
        <span>Planetary</span>
        {(incomePerHour != null || landed != null) && (
          <div className="inv-summary" aria-label="Ingreso proyectado y valor actual de las colonias">
            {incomePerHour != null && (
              <span className="inv-stat" title={`${formatIsk(incomePerHour)} ISK/h · ${formatIsk(incomePerHour * 24)} ISK/día`}>
                <em>Ingreso</em>
                <span className="isk-amount">
                  <span className="isk-amount-num">{formatCompactIsk(incomePerHour)}/h</span>
                  <IskIcon />
                </span>
                <span className="isk-amount">
                  <span className="isk-amount-num">{formatCompactIsk(incomePerHour * 24)}/día</span>
                  <IskIcon />
                </span>
              </span>
            )}
            {landed != null && (
              <span className="inv-stat">
                <em>Valor actual</em>
                <Isk value={landed} />
              </span>
            )}
          </div>
        )}
      </header>
      {denied && (
        <div className="toolbar">
          <span>Sin permiso</span>
          <button type="button" onClick={() => setAdding(true)}>
            Conectar de nuevo
          </button>
        </div>
      )}
      <div className="pane grow">
        {colonies == null && (
          <p className="empty">
            <Spinner /> Leyendo colonias…
          </p>
        )}
        {stale && (
          <p className="empty">Reinicia capsuleerOS para leer lo que hay en cada instalación.</p>
        )}
        {colonies != null && colonies.length === 0 && !stale && (
          <p className="empty">
            {denied ? 'El personaje aún no autorizó la lectura de colonias.' : 'Sin colonias.'}
          </p>
        )}
        {colonies?.map((colony) => (
          <Colony key={colony.planetId} colony={colony} now={now} />
        ))}
      </div>
    </div>
  )
})
