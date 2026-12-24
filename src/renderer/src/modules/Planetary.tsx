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


function cardClass(site: PlanetSite, expired: boolean): string {
  if (expired) return `planet-card ${site.kind} expired`
  if (isFactory(site.kind)) return `planet-card ${site.kind} ${factoryReady(site) ? 'running' : 'stopped'}`
  return `planet-card ${site.kind}`
}

function SiteCard({ site }: { site: PlanetSite }) {
  const state = extractorState(site)
  const icon = iconType(site)
  const used = site.contents.reduce((sum, item) => sum + item.volume, 0)
  const title = headline(site)
  return (
    <article className={cardClass(site, state?.expired ?? false)}>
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
  const cols = flowOf(sites).columns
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

function isBuffer(kind: PlanetSiteKind): boolean {
  return kind === 'storage' || kind === 'launchpad'
}

function outputOf(site: PlanetSite): { typeId: number; name: string } | null {
  if (!isFactory(site.kind)) return null
  const inputs = new Set(site.schematicInputs?.map((input) => input.typeId) ?? [])
  if (site.schematic) {
    const named = site.routes.find((route) => route.name === site.schematic)
    if (named) return { typeId: named.typeId, name: named.name }
  }
  const produced = site.routes.find((route) => !inputs.has(route.typeId))
  return produced ? { typeId: produced.typeId, name: produced.name } : null
}

function sortSites(sites: PlanetSite[]): PlanetSite[] {
  const order: Record<PlanetSiteKind, number> = {
    extractor: 0,
    basic: 1,
    advanced: 2,
    hightech: 3,
    storage: 4,
    launchpad: 5,
    command: 6
  }
  return [...sites].sort(
    (a, b) =>
      order[a.kind] - order[b.kind] ||
      (a.schematic ?? a.product ?? '').localeCompare(b.schematic ?? b.product ?? '', 'es') ||
      a.id - b.id
  )
}

/** Rango 0: no consume nada fabricado en la cadena. Si no, uno más que sus proveedoras. */
function factoryRanks(sites: PlanetSite[]): Map<number, number> {
  const factories = sites.filter((site) => isFactory(site.kind))
  const producers = new Map<number, number[]>()
  for (const factory of factories) {
    const output = outputOf(factory)
    if (!output) continue
    const list = producers.get(output.typeId) ?? []
    list.push(factory.id)
    producers.set(output.typeId, list)
  }
  const rank = new Map<number, number>()
  const walk = (id: number, seen: Set<number>): number => {
    const known = rank.get(id)
    if (known != null) return known
    if (seen.has(id)) return 0
    seen.add(id)
    const site = factories.find((factory) => factory.id === id)
    const upstream = (site?.schematicInputs ?? []).flatMap((input) => producers.get(input.typeId) ?? [])
    const value = upstream.length === 0 ? 0 : 1 + Math.max(...upstream.map((source) => walk(source, seen)))
    rank.set(id, value)
    return value
  }
  for (const factory of factories) walk(factory.id, new Set())
  return rank
}

/** Producto que ninguna otra fábrica de la cadena consume. Sin fábricas, lo que extrae. */
function finalProducts(sites: PlanetSite[]): Map<number, string> {
  const factories = sites.filter((site) => isFactory(site.kind))
  const consumed = new Set(factories.flatMap((site) => site.schematicInputs?.map((input) => input.typeId) ?? []))
  const products = new Map<number, string>()
  for (const factory of factories) {
    const output = outputOf(factory)
    if (!output || consumed.has(output.typeId)) continue
    products.set(output.typeId, output.name)
  }
  if (products.size === 0) {
    for (const site of sites) {
      if (site.kind !== 'extractor' || site.productTypeId == null || !site.product) continue
      products.set(site.productTypeId, site.product)
    }
  }
  return products
}

type ChainFlow = {
  columns: PlanetSite[][]
  terminals: PlanetSite[]
  products: Map<number, string>
  finalFactories: PlanetSite[]
}

/**
 * Orden de fabricación. El launchpad que reparte materia prima y recibe el producto
 * queda al cierre: esas rutas de importación no retrasan a las fábricas.
 */
function flowOf(sites: PlanetSite[]): ChainFlow {
  const body = sites.filter((site) => site.kind !== 'command')
  const ranks = factoryRanks(body)
  const maxRank = ranks.size === 0 ? -1 : Math.max(...ranks.values())
  const products = finalProducts(body)
  const factories = body.filter((site) => isFactory(site.kind))
  const extractors = body.filter((site) => site.kind === 'extractor')
  const buffers = body.filter((site) => isBuffer(site.kind))
  const finalFactories = factories.filter((site) => {
    const output = outputOf(site)
    return output != null && products.has(output.typeId)
  })

  const receivesFromRank = (buffer: PlanetSite, rank: number) =>
    factories.some((site) => (ranks.get(site.id) ?? -1) === rank && site.routes.some((route) => route.to === buffer.id))

  const receivesFactory = (buffer: PlanetSite) => factories.some((site) => site.routes.some((route) => route.to === buffer.id))

  const receivesFinal = (buffer: PlanetSite) =>
    products.size > 0 && body.some((site) => site.routes.some((route) => route.to === buffer.id && products.has(route.typeId)))

  const closing = buffers.filter(receivesFinal)
  const closingIds = new Set(closing.map((site) => site.id))
  const used = new Set<number>(closingIds)
  const cols: PlanetSite[][] = []

  if (extractors.length > 0) cols.push(sortSites(extractors))

  const head = buffers.filter(
    (buffer) => !closingIds.has(buffer.id) && !receivesFactory(buffer) && buffer.routes.some((route) => ranks.has(route.to))
  )
  if (head.length > 0) {
    cols.push(sortSites(head))
    head.forEach((buffer) => used.add(buffer.id))
  }

  for (let rank = 0; rank <= maxRank; rank++) {
    const column = sortSites(factories.filter((site) => (ranks.get(site.id) ?? -1) === rank))
    if (column.length > 0) cols.push(column)
    const between = buffers.filter((buffer) => {
      if (used.has(buffer.id)) return false
      if (!receivesFromRank(buffer, rank)) return false
      return buffer.routes.some((route) => (ranks.get(route.to) ?? -1) >= rank)
    })
    if (between.length > 0) {
      cols.push(sortSites(between))
      between.forEach((buffer) => used.add(buffer.id))
    }
  }

  const tail =
    closing.length > 0
      ? closing
      : buffers.filter((buffer) => !used.has(buffer.id) && maxRank >= 0 && receivesFromRank(buffer, maxRank))
  tail.forEach((buffer) => used.add(buffer.id))
  const rest = buffers.filter((buffer) => !used.has(buffer.id))
  if (rest.length > 0) cols.push(sortSites(rest))
  if (tail.length > 0) cols.push(sortSites(tail))

  return {
    columns: cols.filter((col) => col.length > 0),
    terminals: tail.length > 0 ? sortSites(tail) : sortSites(rest),
    products,
    finalFactories
  }
}

function extractorLive(site: PlanetSite, now: number): boolean {
  if (site.kind !== 'extractor' || site.expired || !site.expires) return false
  const end = Date.parse(site.expires)
  return Number.isFinite(end) && end > now
}

/** La ruta llega al destino directo o a través de un almacén o launchpad. */
function routedToward(source: PlanetSite, typeId: number, targetId: number, sites: PlanetSite[]): boolean {
  for (const route of source.routes) {
    if (route.typeId !== typeId) continue
    if (route.to === targetId) return true
    const mid = sites.find((site) => site.id === route.to)
    if (mid && isBuffer(mid.kind) && mid.routes.some((hop) => hop.to === targetId && hop.typeId === typeId)) return true
  }
  return false
}

/** Puede completar otro lote: ya lo tiene, o le llega por ruta desde un buffer o una fábrica aguas arriba. */
function batchPossible(factory: PlanetSite, sites: PlanetSite[], seen: Set<number>, now: number): boolean {
  if (factoryReady(factory)) return true
  if (seen.has(factory.id)) return false
  const inputs = factory.schematicInputs
  if (!inputs || inputs.length === 0) return false
  seen.add(factory.id)
  const covered = inputs.every((input) => {
    let available = factory.contents.find((item) => item.typeId === input.typeId)?.amount ?? 0
    if (available >= input.qty) return true
    for (const site of sites) {
      if (site.id === factory.id || !routedToward(site, input.typeId, factory.id, sites)) continue
      available += site.contents.find((item) => item.typeId === input.typeId)?.amount ?? 0
      if (available >= input.qty) return true
    }
    return sites.some((site) => {
      if (site.id === factory.id) return false
      if (isFactory(site.kind)) {
        const output = outputOf(site)
        if (output?.typeId !== input.typeId || !routedToward(site, input.typeId, factory.id, sites)) return false
        return batchPossible(site, sites, seen, now)
      }
      return site.kind === 'extractor' && site.productTypeId === input.typeId && extractorLive(site, now) && routedToward(site, input.typeId, factory.id, sites)
    })
  })
  seen.delete(factory.id)
  return covered
}

function factoryStageName(sites: PlanetSite[]): string {
  const kinds = new Set(sites.map((site) => site.kind))
  if (kinds.size !== 1) return 'Fábricas'
  const kind = sites[0]?.kind
  if (kind === 'basic') return 'Básica'
  if (kind === 'advanced') return 'Avanzada'
  if (kind === 'hightech') return 'Alta tecnología'
  return 'Fábricas'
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

type StageTone = 'run' | 'work' | 'done' | 'hold' | 'hot' | 'arrive' | 'complete' | 'idle' | 'stop'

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

function contentLabel(sites: PlanetSite[]): string {
  const names = new Set(sites.flatMap((site) => site.contents.map((item) => item.name)))
  if (names.size === 0) return 'Vacío'
  if (names.size === 1) return [...names][0]!
  return 'Mezcla'
}

function countLabel(count: number, one: string, many: string): string {
  return `${formatNum(count)} ${count === 1 ? one : many}`
}

function productHolds(sites: PlanetSite[], products: Map<number, string>): PlanetHold[] {
  return mergeHolds(
    sites.map((site) => ({
      ...site,
      contents: products.size === 0 ? site.contents : site.contents.filter((item) => products.has(item.typeId))
    }))
  )
}

type ChainRecipe = {
  key: string
  rank: number
  cycle: number
  inputs: { typeId: number; qty: number }[]
  output: { typeId: number; qty: number }
}

function recipeKey(site: PlanetSite): string | null {
  const output = site.schematicOutput
  const inputs = site.schematicInputs
  if (!output || !inputs || inputs.length === 0) return null
  return `${output.typeId}:${output.qty}:${inputs.map((input) => `${input.typeId}x${input.qty}`).join(',')}`
}

function factoryCycle(site: PlanetSite): number {
  if (site.cycleTime != null && site.cycleTime > 0) return site.cycleTime
  return site.kind === 'basic' ? 1800 : 3600
}

function chainRecipes(sites: PlanetSite[]): ChainRecipe[] {
  const ranks = factoryRanks(sites)
  const seen = new Set<string>()
  const recipes: ChainRecipe[] = []
  for (const site of sites) {
    if (!isFactory(site.kind)) continue
    const key = recipeKey(site)
    const output = site.schematicOutput
    const inputs = site.schematicInputs
    if (!key || !output || !inputs) continue
    if (seen.has(key)) continue
    seen.add(key)
    recipes.push({ key, rank: ranks.get(site.id) ?? 0, cycle: factoryCycle(site), inputs, output })
  }
  return recipes.sort((a, b) => a.rank - b.rank)
}

function colonyStock(sites: PlanetSite[]): Map<number, number> {
  const stock = new Map<number, number>()
  for (const site of sites) {
    for (const item of site.contents) {
      stock.set(item.typeId, (stock.get(item.typeId) ?? 0) + item.amount)
    }
  }
  return stock
}

function convertStock(
  stock: Map<number, number>,
  recipes: ChainRecipe[]
): { stock: Map<number, number>; batches: Map<string, number> } {
  const next = new Map(stock)
  const batches = new Map<string, number>()
  for (const recipe of recipes) {
    let count = Infinity
    for (const input of recipe.inputs) {
      count = Math.min(count, Math.floor((next.get(input.typeId) ?? 0) / input.qty))
    }
    if (!Number.isFinite(count) || count <= 0) continue
    for (const input of recipe.inputs) {
      next.set(input.typeId, (next.get(input.typeId) ?? 0) - count * input.qty)
    }
    next.set(recipe.output.typeId, (next.get(recipe.output.typeId) ?? 0) + count * recipe.output.qty)
    batches.set(recipe.key, count)
  }
  return { stock: next, batches }
}

/** Producto final ya en el destino frente a lo que darían todos los materiales actuales. */
function materialShare(sites: PlanetSite[], terminals: PlanetSite[], products: Map<number, string>): { arrived: number; potential: number } {
  const arrived = productHolds(terminals, products).reduce((sum, item) => sum + item.amount, 0)
  const converted = convertStock(colonyStock(sites), chainRecipes(sites)).stock
  let potential = 0
  if (products.size === 0) potential = arrived
  else for (const typeId of products.keys()) potential += converted.get(typeId) ?? 0
  return { arrived, potential }
}

/** Tiempo hasta fabricar lo que aún pueden dar los materiales actuales, al ritmo de las fábricas. */
function drainEtaMs(sites: PlanetSite[]): number | null {
  const recipes = chainRecipes(sites)
  if (recipes.length === 0) return null
  const counts = new Map<string, number>()
  for (const site of sites) {
    if (!isFactory(site.kind)) continue
    const key = recipeKey(site)
    if (!key) continue
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const { batches } = convertStock(colonyStock(sites), recipes)
  let ms = 0
  for (const recipe of recipes) {
    const work = batches.get(recipe.key) ?? 0
    const parallel = counts.get(recipe.key) ?? 0
    if (work <= 0 || parallel <= 0 || recipe.cycle <= 0) continue
    ms = Math.max(ms, (work / parallel) * recipe.cycle * 1000)
  }
  return ms > 0 ? ms : null
}

function formatRemain(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / 60_000))
  if (minutes < 1) return '<1 min'
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor((minutes % 1440) / 60)
  const mins = minutes % 60
  if (days > 0) return hours > 0 ? `${days} d ${hours} h` : `${days} d`
  if (hours > 0) return mins > 0 ? `${hours} h ${mins} min` : `${hours} h`
  return `${mins} min`
}

function SimpleLine({ sites, now }: { sites: PlanetSite[]; now: number }) {
  const body = sites.filter((site) => site.kind !== 'command')
  const flow = flowOf(body)
  const terminalIds = new Set(flow.terminals.map((site) => site.id))
  const stages: ReactNode[] = []

  for (const col of flow.columns) {
    const extractors = col.filter((site) => site.kind === 'extractor')
    const factories = col.filter((site) => isFactory(site.kind))
    const buffers = col.filter((site) => isBuffer(site.kind) && !terminalIds.has(site.id))

    if (extractors.length > 0) {
      const extractionDone = extractors.every((site) => site.expired || (site.expires != null && Date.parse(site.expires) <= now))
      const programs = extractors.map((site) => programPct(site, now)).filter((value): value is number => value != null)
      const extractionPct = extractionDone ? 100 : programs.length > 0 ? Math.min(...programs) : null
      const nextExtractor = extractors
        .filter((site) => site.expires && !(site.expired || Date.parse(site.expires) <= now))
        .sort((a, b) => Date.parse(a.expires!) - Date.parse(b.expires!))[0]
      stages.push(
        <Stage
          key={`extract-${extractors.map((site) => site.id).join('-')}`}
          tone={extractionDone ? 'done' : 'run'}
          pct={extractionPct ?? 0}
          center={extractionPct == null ? '…' : pctLabel(extractionPct)}
          name="Extracción"
          state={extractionDone ? 'Terminada' : 'En curso'}
          detail={
            extractionDone ? countLabel(extractors.length, 'extractor', 'extractores') : nextExtractor ? extractorState(nextExtractor)?.text : undefined
          }
        />
      )
    }

    if (factories.length > 0) {
      const running = factories.filter(factoryReady)
      const all = running.length === factories.length
      stages.push(
        <Stage
          key={`factory-${factories.map((site) => site.id).join('-')}`}
          tone={running.length > 0 ? 'work' : 'stop'}
          pct={(running.length / factories.length) * 100}
          center={all ? formatNum(factories.length) : `${formatNum(running.length)}/${formatNum(factories.length)}`}
          name={factoryStageName(factories)}
          state={running.length > 0 ? 'Funcionando' : 'En espera...'}
          detail={all || running.length === 0 ? countLabel(factories.length, 'fábrica', 'fábricas') : `${formatNum(running.length)} de ${formatNum(factories.length)}`}
        />
      )
    }

    if (buffers.length > 0) {
      const cap = buffers.reduce((sum, site) => sum + (site.capacity ?? 0), 0)
      const used = heldVolume(buffers)
      const pct = cap > 0 ? (used / cap) * 100 : 0
      stages.push(
        <Stage
          key={`buffer-${buffers.map((site) => site.id).join('-')}`}
          tone={pct >= 85 ? 'hot' : 'hold'}
          pct={pct}
          center={pctLabel(pct)}
          name={buffers.some((site) => site.kind === 'storage') ? 'Almacén' : 'Reserva'}
          state={contentLabel(buffers)}
          detail={cap > 0 ? `${formatVolume(used)} / ${formatVolume(cap)}` : formatVolume(used)}
        />
      )
    }
  }

  const goods = productHolds(flow.terminals, flow.products)
  const destCap = flow.terminals.reduce((sum, site) => sum + (site.capacity ?? 0), 0)
  const destUsed = heldVolume(flow.terminals)
  const share = materialShare(body, flow.terminals, flow.products)
  const producers = flow.finalFactories.length > 0 ? flow.finalFactories : body.filter((site) => isFactory(site.kind))
  const flowing =
    producers.length > 0
      ? producers.some((factory) => batchPossible(factory, body, new Set(), now))
      : body.some((site) => extractorLive(site, now))
  const destPct = !flowing
    ? share.arrived > 0
      ? 100
      : 0
    : share.potential > 0
      ? (share.arrived / share.potential) * 100
      : 0
  const objectiveState = !flowing ? 'Detenido' : goods.length === 1 ? goods[0]!.name : goods.length > 1 ? 'Llegado' : 'En curso'
  const objectiveTone: StageTone = !flowing ? 'stop' : 'run'
  const objectiveName =
    flow.terminals.length > 0 && flow.terminals.every((site) => site.kind === 'launchpad')
      ? 'Launchpad'
      : flow.terminals.length > 0 && flow.terminals.every((site) => site.kind === 'storage')
        ? 'Almacén'
        : 'Destino'
  const etaMs = flowing ? drainEtaMs(body) : null
  const etaAt = etaMs != null ? now + etaMs : null

  stages.push(
    <Stage
      key="dest"
      wide
      tone={objectiveTone}
      pct={destPct}
      center={pctLabel(destPct)}
      name={objectiveName}
      state={objectiveState}
    >
      {etaMs != null && etaAt != null && (
        <small className="planet-eta-at" title="Estimado al ritmo actual de las fábricas">
          {formatRemain(etaMs)} · {formatDotDateTime(etaAt)}
        </small>
      )}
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
      const flow = flowOf(line)
      for (const site of flow.terminals) {
        for (const item of site.contents) {
          if (flow.products.size > 0 && !flow.products.has(item.typeId)) continue
          total += item.value
        }
      }
    }
  }
  return total
}

function colonyArrived(colony: PlanetColony): number {
  return arrivedIsk([colony])
}

/** Misma regla que el launchpad: aún puede salir otro lote o sigue extrayendo. */
function lineManufacturing(sites: PlanetSite[], now: number): boolean {
  const body = sites.filter((site) => site.kind !== 'command')
  const flow = flowOf(body)
  const producers = flow.finalFactories.length > 0 ? flow.finalFactories : body.filter((site) => isFactory(site.kind))
  if (producers.length > 0) return producers.some((factory) => batchPossible(factory, body, new Set(), now))
  return body.some((site) => extractorLive(site, now))
}

function colonyManufacturing(colony: PlanetColony, now: number): boolean {
  return groups(colony.sites).some((line) => lineManufacturing(line, now))
}

function colonyRemainMs(colony: PlanetColony): number {
  let ms = 0
  for (const line of groups(colony.sites)) {
    const eta = drainEtaMs(line.filter((site) => site.kind !== 'command'))
    if (eta != null) ms = Math.max(ms, eta)
  }
  return ms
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

function colonyEstimate(colony: PlanetColony): number {
  if (colony.estimatedFinal != null) return colony.estimatedFinal
  const recipes = chainRecipes(colony.sites)
  const stock = colonyStock(colony.sites)
  let progressed = true
  let guard = 0
  while (progressed && guard < 32) {
    progressed = false
    guard += 1
    const pass = convertStock(stock, recipes)
    for (const [typeId, amount] of pass.stock) stock.set(typeId, amount)
    if ([...pass.batches.values()].some((count) => count > 0)) progressed = true
  }
  const prices = new Map<number, number>()
  for (const site of colony.sites) {
    for (const item of site.contents) {
      if (item.amount > 0 && item.value > 0) prices.set(item.typeId, item.value / item.amount)
    }
  }
  const consumed = new Set(recipes.flatMap((recipe) => recipe.inputs.map((input) => input.typeId)))
  const finals = new Set(recipes.map((recipe) => recipe.output.typeId).filter((typeId) => !consumed.has(typeId)))
  let value = 0
  let missing = false
  for (const [typeId, amount] of stock) {
    if (amount <= 0) continue
    if (finals.size > 0 && !finals.has(typeId)) continue
    const price = prices.get(typeId)
    if (price == null) {
      missing = true
      continue
    }
    value += amount * price
  }
  if (!missing) return value
  return 0
}

function colonyIncomePerHour(colony: PlanetColony, now: number): number {
  if (!colonyManufacturing(colony, now)) return 0
  const reported = colony.incomePerHour ?? 0
  if (Math.abs(reported) >= 0.5) return reported
  const remainMs = colonyRemainMs(colony)
  const remainValue = colonyEstimate(colony) - colonyArrived(colony)
  if (remainMs <= 0 || remainValue < 0.5) return 0
  return remainValue / (remainMs / 3_600_000)
}

function IncomeRate({ perHour, estimatedFinal }: { perHour: number; estimatedFinal: number }) {
  const perDay = perHour * 24
  const showIncome = Math.abs(perHour) >= 0.5
  const showFinal = estimatedFinal > 0
  return (
    <div className="planet-income" title={showIncome ? `Ingreso proyectado al ritmo actual. ${formatIsk(perHour)} ISK/h · ${formatIsk(perDay)} ISK/día` : `Estimado final: ${formatIsk(estimatedFinal)} ISK. Lo que hay y lo que se está fabricando.`}>
      {showIncome && (
        <>
          <em>Ingreso</em>
          <span className="isk-amount" title={`${formatIsk(perHour)} ISK/h`}>
            <span className="isk-amount-num">{formatCompactIsk(perHour)}/h</span>
            <IskIcon />
          </span>
          <span className="isk-amount" title={`${formatIsk(perDay)} ISK/día`}>
            <span className="isk-amount-num">{formatCompactIsk(perDay)}/día</span>
            <IskIcon />
          </span>
        </>
      )}
      {showFinal && (
        <>
          <em>Estimado</em>
          <span className="isk-amount" title={`Estimado final: ${formatIsk(estimatedFinal)} ISK. Lo que hay y lo que se está fabricando.`}>
            <span className="isk-amount-num">{formatCompactIsk(estimatedFinal)}</span>
            <IskIcon />
          </span>
        </>
      )}
    </div>
  )
}

function Colony({ colony, now }: { colony: PlanetColony; now: number }) {
  const [mode, setMode] = useState<'simple' | 'detail'>('simple')
  const lines = groups(colony.sites)
  return (
    <section className="planet">
      <header className="planet-head">
        <div className="planet-title">
          <strong>{colony.name}</strong>
          <span className="mono planet-when">{colonyWhen(colony.updated, now)}</span>
        </div>
        <div className="planet-facts">
          <span>{colony.planetType}</span>
        </div>
        <div className="view-toggle planet-mode" role="group" aria-label={`Vista de ${colony.name}`}>
          <button type="button" aria-pressed={mode === 'simple'} className={mode === 'simple' ? 'active' : ''} onClick={() => setMode('simple')}>
            Simple
          </button>
          <button type="button" aria-pressed={mode === 'detail'} className={mode === 'detail' ? 'active' : ''} onClick={() => setMode('detail')}>
            Detalle
          </button>
        </div>
        {colonyManufacturing(colony, now) && (Math.abs(colonyIncomePerHour(colony, now)) >= 0.5 || colonyEstimate(colony) > 0) && (
          <IncomeRate perHour={colonyIncomePerHour(colony, now)} estimatedFinal={colonyEstimate(colony)} />
        )}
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
              <SimpleLine sites={sites} now={now} />
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

export const Planetary = memo(function Planetary() {
  const { profile, reauthorize } = useCharacter()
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

  return (
    <div className="stack">
      <header className="stage-title">
        <span>Planetary</span>
        <div className="stage-title-side">
          {denied && (
            <button type="button" className="title-action" onClick={reauthorize}>
              Actualizar permisos
            </button>
          )}
        {landed != null && (
          <div className="inv-summary" aria-label="Valor actual de las colonias">
            <span className="inv-stat">
              <em>Valor actual</em>
              <Isk value={landed} />
            </span>
          </div>
        )}
        </div>
      </header>
      {denied && (
        <div className="toolbar">
          <span>Sin permiso para leer las colonias</span>
        </div>
      )}
      <div className="pane grow">
        {colonies == null && (
          <p className="empty">
            <Spinner /> Leyendo colonias…
          </p>
        )}
        {stale && (
            <p className="empty">No se pudo leer el detalle de las colonias.</p>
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
