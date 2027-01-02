import { shell } from 'electron'
import { createHash, createPublicKey, createVerify, randomBytes } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type {
  ActiveAccelerator,
  CharacterOrder,
  CharacterProfile,
  JournalRow,
  MarketBook,
  LocationSellBook,
  PlanetColony,
  PlanetSite,
  MarketBookOrder,
  MarketDay,
  MarketTypeHit,
  IndustryBlueprint,
  IndustryCatalog,
  IndustryDepth,
  IndustryQuote,
  Skill,
  SkillGroup,
  TrainingJob,
  KillEntityKind,
  KillEntityStats,
  KillGroupStat,
  KillmailBoard,
  KillmailFeed,
  KillmailTops,
  KillmailRow,
  KillMonthPoint,
  KillPeriod,
  KillSide,
  KillSpace,
  KillStatsPeriod,
  KillTopEntry,
  AppraisalItem,
  AppraisalLine,
  AppraisalQuote,
  AppraisalResolved
} from '../renderer/src/types'
import marketTypes from '../shared/market-types.json'
import { EVE_CLIENT_ID, EVE_SCOPES, REDIRECT_PORT, REDIRECT_URI } from '../shared/eve'
import { facilityMaterialBonus, tradeHub } from '../shared/industry'
import type { ParsedAppraisalLine } from '../shared/appraisal'
import { projectContents, projectFinalValue, projectIncome, schematicCycle, schematicInputs, schematicMaterials, schematicOutput, type SimPin } from './planetSim'
import { readStore, writeStore, type StoredAccount } from './store'

const BASE_ATTRIBUTE = 17
const REMAP_POOL = 14
const DOGMA_CHARISMA = 175
const DOGMA_INTELLIGENCE = 176
const DOGMA_MEMORY = 177
const DOGMA_PERCEPTION = 178
const DOGMA_WILLPOWER = 179
const DOGMA_BOOSTER_SLOT = 1087
const CEREBRAL_SLOT = 10

type AttrKey = 'charisma' | 'intelligence' | 'memory' | 'perception' | 'willpower'
const ATTR_KEYS: AttrKey[] = ['charisma', 'intelligence', 'memory', 'perception', 'willpower']

type DogmaBag = {
  name: string
  mods: Record<AttrKey, number>
  boosterSlot: number | null
  attrBonus: number | null
}

const COLORS = ['#d7b56a', '#6ec8d6', '#e17b7b', '#8ed07a', '#c9a0e0', '#e39a45']
const ISSUERS = new Set(['https://login.eveonline.com', 'login.eveonline.com'])

type TokenResponse = {
  access_token: string
  refresh_token?: string
  expires_in: number
  token_type: string
}

type EveClaims = {
  sub: string
  name: string
  scp?: string | string[]
  exp: number
  iss: string
  aud?: string | string[]
}

type EsiSkill = {
  skill_id: number
  trained_skill_level: number
  skillpoints_in_skill: number
  active_skill_level: number
}

type EsiQueue = {
  skill_id: number
  finished_level: number
  queue_position: number
  start_date?: string
  finish_date?: string
  level_start_sp?: number
  level_end_sp?: number
  training_start_sp?: number
}

type EsiAsset = {
  item_id?: number
  type_id: number
  quantity: number
  location_id: number
  location_type: string
  is_blueprint_copy?: boolean
  is_singleton?: boolean
}

type EsiJournal = {
  id: number
  date: string
  description: string
  ref_type: string
  amount: number
  balance: number
}

class EsiStatusError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
  }
}

let activeLogin: { close: (error?: Error) => void } | null = null

function base64url(value: Buffer): string {
  return value.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function decodeBase64url(value: string): Buffer {
  const pad = value.length % 4 === 0 ? '' : '='.repeat(4 - (value.length % 4))
  return Buffer.from(value.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64')
}

function pkce(): { verifier: string; challenge: string } {
  const verifier = base64url(randomBytes(32))
  const challenge = base64url(createHash('sha256').update(verifier).digest())
  return { verifier, challenge }
}

async function tokenRequest(body: URLSearchParams): Promise<TokenResponse> {
  const headers: Record<string, string> = { 'Content-Type': 'application/x-www-form-urlencoded' }
  const response = await fetch('https://login.eveonline.com/v2/oauth/token', { method: 'POST', headers, body })
  if (!response.ok) {
    const detail = await response.text()
    throw new Error(`EVE rechazó el intercambio del código (${response.status}). ${detail.slice(0, 180)}`)
  }
  return (await response.json()) as TokenResponse
}

async function verifyAccessToken(token: string, clientId: string): Promise<EveClaims> {
  const [headerPart, payloadPart, signaturePart] = token.split('.')
  if (!headerPart || !payloadPart || !signaturePart) throw new Error('El token de EVE no tiene un formato válido.')
  const header = JSON.parse(decodeBase64url(headerPart).toString('utf8')) as { alg?: string; kid?: string }
  if (header.alg !== 'RS256' || !header.kid) throw new Error('El token de EVE usa un algoritmo no admitido.')

  const metadata = (await fetch('https://login.eveonline.com/.well-known/oauth-authorization-server').then((response) =>
    response.json()
  )) as { jwks_uri: string }
  const jwks = (await fetch(metadata.jwks_uri).then((response) => response.json())) as { keys: Array<JsonWebKey & { kid?: string }> }
  const jwk = jwks.keys.find((key) => key.kid === header.kid)
  if (!jwk) throw new Error('No se encontró la clave pública de EVE para este token.')

  const verifier = createVerify('RSA-SHA256')
  verifier.update(`${headerPart}.${payloadPart}`)
  const valid = verifier.verify(createPublicKey({ key: jwk, format: 'jwk' }), decodeBase64url(signaturePart))
  if (!valid) throw new Error('La firma del token de EVE no es válida.')

  const claims = JSON.parse(decodeBase64url(payloadPart).toString('utf8')) as EveClaims
  const issuer = claims.iss.replace(/\/$/, '')
  if (!ISSUERS.has(issuer)) throw new Error('El token no fue emitido por EVE.')
  const audience = Array.isArray(claims.aud) ? claims.aud : claims.aud ? [claims.aud] : []
  if (!audience.includes(clientId) || !audience.includes('EVE Online')) {
    throw new Error('El token no corresponde a la aplicación configurada.')
  }
  if (claims.exp * 1000 <= Date.now()) throw new Error('El token de acceso ha caducado.')
  return claims
}

function beginCallback(state: string): { result: Promise<string>; listening: Promise<void> } {
  let resolveCode: (code: string) => void
  let rejectCode: (error: Error) => void
  let resolveListen: () => void
  let rejectListen: (error: Error) => void
  const result = new Promise<string>((resolve, reject) => {
    resolveCode = resolve
    rejectCode = reject
  })
  const listening = new Promise<void>((resolve, reject) => {
    resolveListen = resolve
    rejectListen = reject
  })
  let server: Server | null = null
  let settled = false
  const finish = (error?: Error, code?: string) => {
    if (settled) return
    settled = true
    activeLogin = null
    server?.close()
    if (error || !code) rejectCode(error ?? new Error('No se recibió el código de EVE.'))
    else resolveCode(code)
  }
  activeLogin = { close: (error) => finish(error ?? new Error('Inicio de sesión cancelado.')) }
  server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', REDIRECT_URI)
    if (url.pathname !== '/callback') {
      response.writeHead(404)
      response.end()
      return
    }
    const error = url.searchParams.get('error_description') ?? url.searchParams.get('error')
    const code = url.searchParams.get('code')
    const returned = url.searchParams.get('state')
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    response.end(
      '<!doctype html><html lang="es"><body style="font-family:sans-serif;background:#10161c;color:#e0c27a;padding:32px"><p>Ya puedes volver a capsuleerOS.</p></body></html>'
    )
    if (error) finish(new Error(error))
    else if (returned !== state || !code) finish(new Error('La respuesta de EVE no coincide con esta sesión.'))
    else finish(undefined, code)
  })
  server.on('error', () => {
    const error = new Error(`El puerto ${REDIRECT_PORT} está ocupado. Ciérralo y vuelve a intentarlo.`)
    rejectListen(error)
    finish(error)
  })
  server.listen(REDIRECT_PORT, '127.0.0.1', () => resolveListen())
  setTimeout(() => finish(new Error('Se agotó el tiempo de espera del navegador.')), 180_000)
  return { result, listening }
}

export function cancelLogin(): void {
  activeLogin?.close(new Error('Inicio de sesión cancelado.'))
}

async function esi<T>(path: string, token?: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`https://esi.evetech.net/latest${path}`, {
    ...init,
    headers: {
      Accept: 'application/json',
      'User-Agent': 'capsuleerOS/0.1',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers ?? {})
    }
  })
  if (!response.ok) throw new EsiStatusError(response.status, `ESI ${path} respondió ${response.status}`)
  return (await response.json()) as T
}

async function optionalEsi<T>(path: string, token: string): Promise<T | null> {
  try {
    return await esi<T>(path, token)
  } catch (error) {
    if (error instanceof EsiStatusError && (error.status === 403 || error.status === 404)) return null
    return null
  }
}

async function mapPool<T, R>(items: T[], size: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length)
  let cursor = 0
  const workers = Array.from({ length: Math.min(size, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor
      cursor += 1
      results[index] = await run(items[index]!)
    }
  })
  await Promise.all(workers)
  return results
}

type SkillCatalogEntry = { id: number; name: string; groupId: number; group: string }

let skillCatalogTask: Promise<SkillCatalogEntry[]> | null = null

function skillCatalog(): Promise<SkillCatalogEntry[]> {
  skillCatalogTask ??= loadSkillCatalog().catch((error: unknown) => {
    skillCatalogTask = null
    throw error
  })
  return skillCatalogTask
}

async function loadSkillCatalog(): Promise<SkillCatalogEntry[]> {
  const category = await esi<{ groups: number[] }>('/universe/categories/16/')
  const groups = await mapPool(category.groups, 8, (id) =>
    esi<{ name: string; published: boolean; types: number[] }>(`/universe/groups/${id}/`)
      .then((group) => ({ id, name: group.name, published: group.published, types: group.types }))
      .catch(() => null)
  )
  const typed = groups.flatMap((group) =>
    group?.published ? group.types.map((typeId) => ({ id: typeId, groupId: group.id, group: group.name })) : []
  )
  const names = await namesOf(typed.map((item) => item.id))
  return typed
    .map((item) => ({
      id: item.id,
      name: names.get(item.id) ?? `Habilidad ${item.id}`,
      groupId: item.groupId,
      group: item.group
    }))
    .sort((a, b) => a.group.localeCompare(b.group, 'en') || a.name.localeCompare(b.name, 'en'))
}

function groupOwnedSkills(
  owned: EsiSkill[],
  catalogById: Map<number, SkillCatalogEntry>,
  skillNames: Map<number, string>
): SkillGroup[] {
  const byGroup = new Map<string, Skill[]>()
  for (const skill of owned) {
    const meta = catalogById.get(skill.skill_id)
    const groupName = meta?.group ?? 'Other'
    const row: Skill = {
      typeId: skill.skill_id,
      name: meta?.name ?? skillNames.get(skill.skill_id) ?? `Habilidad ${skill.skill_id}`,
      rank: null,
      level: skill.active_skill_level,
      sp: skill.skillpoints_in_skill,
      nextSp: null
    }
    const list = byGroup.get(groupName) ?? []
    list.push(row)
    byGroup.set(groupName, list)
  }
  return [...byGroup.entries()]
    .sort((a, b) => a[0].localeCompare(b[0], 'en'))
    .map(([name, skills]) => ({
      name,
      skills: skills.sort((a, b) => a.name.localeCompare(b.name, 'en'))
    }))
}

type EsiOrder = {
  order_id: number
  type_id: number
  location_id: number
  volume_total: number
  volume_remain: number
  price: number
  is_buy_order?: boolean
  is_corporation?: boolean
  duration: number
  issued: string
  range: string
}

async function characterOrders(characterId: number, token: string): Promise<EsiOrder[] | null> {
  const orders: EsiOrder[] = []
  let page = 1
  let pages = 1
  while (page <= pages && page <= 20) {
    const response = await fetch(
      `https://esi.evetech.net/latest/characters/${characterId}/orders/?page=${page}`,
      {
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
          'User-Agent': 'capsuleerOS/0.1'
        }
      }
    )
    if (response.status === 403 || response.status === 404) return null
    if (!response.ok) return orders.length > 0 ? orders : null
    pages = Number(response.headers.get('x-pages') ?? '1') || 1
    orders.push(...((await response.json()) as EsiOrder[]))
    page += 1
  }
  return orders
}

function orderRange(range: string): string {
  if (range === 'station') return 'Estación'
  if (range === 'solarsystem') return 'Sistema'
  if (range === 'region') return 'Región'
  const jumps = Number(range)
  if (!Number.isFinite(jumps)) return range
  return jumps === 1 ? '1 salto' : `${jumps} saltos`
}

function orderExpiry(issued: string, duration: number): string {
  const date = new Date(issued)
  if (Number.isNaN(date.getTime())) return issued
  date.setUTCDate(date.getUTCDate() + duration)
  return date.toISOString()
}

async function describeOrders(rows: EsiOrder[], token: string): Promise<CharacterOrder[]> {
  const structureIds = [...new Set(rows.map((row) => row.location_id).filter((id) => id >= 1_000_000_000))]
  const names = await namesOf([
    ...rows.map((row) => row.type_id),
    ...rows.map((row) => row.location_id).filter((id) => id < 1_000_000_000)
  ])
  const structures = new Map<number, string>()
  await mapPool(structureIds, 6, async (id) => {
    const row = await optionalEsi<{ name: string }>(`/universe/structures/${id}/`, token)
    if (row?.name) structures.set(id, row.name)
    return null
  })
  return rows.map((row) => ({
    id: String(row.order_id),
    typeId: row.type_id,
    name: names.get(row.type_id) ?? `Tipo ${row.type_id}`,
    price: row.price,
    remain: row.volume_remain,
    total: row.volume_total,
    location:
      row.location_id >= 1_000_000_000
        ? (structures.get(row.location_id) ?? 'Estructura')
        : (names.get(row.location_id) ?? 'Estación'),
    locationId: row.location_id,
    range: orderRange(row.range),
    issued: row.issued,
    expires: orderExpiry(row.issued, row.duration),
    buy: row.is_buy_order === true,
    corporation: row.is_corporation === true
  }))
}

async function characterAssets(characterId: number, token: string): Promise<EsiAsset[] | null> {
  const loadPage = async (page: number) => {
    const response = await fetch(`https://esi.evetech.net/latest/characters/${characterId}/assets/?page=${page}`, {
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
        'User-Agent': 'capsuleerOS/0.1'
      }
    })
    if (response.status === 403 || response.status === 404) return { denied: true, rows: [] as EsiAsset[], pages: 1 }
    if (!response.ok) return { denied: false, rows: [] as EsiAsset[], pages: 1 }
    return {
      denied: false,
      rows: (await response.json()) as EsiAsset[],
      pages: Number(response.headers.get('x-pages') ?? '1') || 1
    }
  }
  const first = await loadPage(1)
  if (first.denied) return null
  const pageCount = Math.min(first.pages, 40)
  if (pageCount <= 1) return first.rows
  const rest = await mapPool(
    Array.from({ length: pageCount - 1 }, (_, index) => index + 2),
    8,
    (page) => loadPage(page).catch(() => ({ denied: false, rows: [] as EsiAsset[], pages: 1 }))
  )
  return [first.rows, ...rest.map((page) => page.rows)].flat()
}

let shipTypesTask: Promise<Set<number>> | null = null

function shipTypes(): Promise<Set<number>> {
  shipTypesTask ??= loadShipTypes().catch((error: unknown) => {
    shipTypesTask = null
    throw error
  })
  return shipTypesTask
}

async function loadShipTypes(): Promise<Set<number>> {
  const category = await esi<{ groups: number[] }>('/universe/categories/6/')
  const groups = await mapPool(category.groups, 8, (id) =>
    esi<{ published: boolean; types: number[] }>(`/universe/groups/${id}/`).catch(() => null)
  )
  return new Set(groups.flatMap((group) => (group?.published ? group.types : [])))
}

let marketPricesTask: Promise<Map<number, number>> | null = null

function marketPrices(): Promise<Map<number, number>> {
  marketPricesTask ??= loadMarketPrices().catch((error: unknown) => {
    marketPricesTask = null
    throw error
  })
  return marketPricesTask
}

async function loadMarketPrices(): Promise<Map<number, number>> {
  const rows = await esi<{ type_id: number; average_price?: number; adjusted_price?: number }[]>('/markets/prices/')
  const prices = new Map<number, number>()
  for (const row of rows) {
    const price = row.average_price || row.adjusted_price || 0
    if (price > 0) prices.set(row.type_id, price)
  }
  return prices
}

const volumeCache = new Map<number, { volume: number; packaged: number }>()

async function typeVolumes(ids: number[]): Promise<Map<number, { volume: number; packaged: number }>> {
  const missing = [...new Set(ids.filter((id) => id > 0 && !volumeCache.has(id)))]
  await mapPool(missing, 8, async (id) => {
    try {
      const row = await esi<{ volume?: number; packaged_volume?: number }>(`/universe/types/${id}/`)
      volumeCache.set(id, { volume: row.volume ?? 0, packaged: row.packaged_volume ?? row.volume ?? 0 })
    } catch {
      return null
    }
    return null
  })
  const map = new Map<number, { volume: number; packaged: number }>()
  for (const id of new Set(ids)) {
    const row = volumeCache.get(id)
    if (row) map.set(id, row)
  }
  return map
}

function occupiedVolume(
  info: { volume: number; packaged: number } | undefined,
  qty: number,
  ship: boolean,
  singleton: boolean
): number {
  if (!info) return 0
  const unit = ship && singleton ? info.volume : info.packaged
  return unit * qty
}

const CONTAINER_GROUPS = [12, 340, 448, 649]
let containerTypesTask: Promise<Set<number>> | null = null

function containerTypes(): Promise<Set<number>> {
  containerTypesTask ??= loadContainerTypes().catch((error: unknown) => {
    containerTypesTask = null
    throw error
  })
  return containerTypesTask
}

async function loadContainerTypes(): Promise<Set<number>> {
  const groups = await mapPool(CONTAINER_GROUPS, 4, (id) =>
    esi<{ types: number[] }>(`/universe/groups/${id}/`).catch(() => null)
  )
  return new Set(groups.flatMap((group) => group?.types ?? []))
}

async function assetNames(characterId: number, token: string, ids: number[]): Promise<Map<number, string>> {
  const map = new Map<number, string>()
  const unique = [...new Set(ids.filter((id) => id > 0))]
  async function load(chunk: number[]): Promise<void> {
    if (chunk.length === 0) return
    const rows = await esi<{ item_id: number; name: string }[]>(`/characters/${characterId}/assets/names/`, token, {
      method: 'POST',
      body: JSON.stringify(chunk),
      headers: { 'Content-Type': 'application/json' }
    }).catch(() => null)
    if (rows) {
      for (const row of rows) {
        if (row.name.trim()) map.set(row.item_id, row.name.trim())
      }
      return
    }
    if (chunk.length === 1) return
    const mid = Math.ceil(chunk.length / 2)
    await load(chunk.slice(0, mid))
    await load(chunk.slice(mid))
  }
  for (let index = 0; index < unique.length; index += 1000) await load(unique.slice(index, index + 1000))
  return map
}

async function namesOf(ids: number[]): Promise<Map<number, string>> {
  const unique = [...new Set(ids.filter((id) => id > 0))]
  const map = new Map<number, string>()
  async function load(chunk: number[]): Promise<void> {
    if (chunk.length === 0) return
    const rows = await esi<{ id: number; name: string }[]>('/universe/names/', undefined, {
      method: 'POST',
      body: JSON.stringify(chunk),
      headers: { 'Content-Type': 'application/json' }
    }).catch(() => null)
    if (rows) {
      for (const row of rows) map.set(row.id, row.name)
      return
    }
    if (chunk.length === 1) return
    const mid = Math.ceil(chunk.length / 2)
    await load(chunk.slice(0, mid))
    await load(chunk.slice(mid))
  }
  for (let index = 0; index < unique.length; index += 500) await load(unique.slice(index, index + 500))
  return map
}

function remaining(iso?: string): string {
  if (!iso) return 'en pausa'
  const minutes = Math.round((new Date(iso).getTime() - Date.now()) / 60_000)
  if (minutes <= 0) return 'listo'
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor((minutes % 1440) / 60)
  const mins = minutes % 60
  if (days > 0) return `${days} d ${hours} h`
  if (hours > 0) return `${hours} h ${mins} min`
  return `${mins} min`
}

const dogmaCache = new Map<number, DogmaBag>()

async function dogmaOf(typeId: number): Promise<DogmaBag> {
  const cached = dogmaCache.get(typeId)
  if (cached) return cached
  const row = await esi<{
    name?: string
    dogma_attributes?: Array<{ attribute_id: number; value: number }>
  }>(`/universe/types/${typeId}/`).catch(() => null)
  const byId = new Map((row?.dogma_attributes ?? []).map((a) => [a.attribute_id, a.value]))
  const mods = {
    charisma: Math.round(byId.get(DOGMA_CHARISMA) ?? 0),
    intelligence: Math.round(byId.get(DOGMA_INTELLIGENCE) ?? 0),
    memory: Math.round(byId.get(DOGMA_MEMORY) ?? 0),
    perception: Math.round(byId.get(DOGMA_PERCEPTION) ?? 0),
    willpower: Math.round(byId.get(DOGMA_WILLPOWER) ?? 0)
  }
  const slotRaw = byId.get(DOGMA_BOOSTER_SLOT)
  const uniform = ATTR_KEYS.every((key) => mods[key] === mods.charisma) && mods.charisma > 0
  const info: DogmaBag = {
    name: row?.name ?? `Tipo ${typeId}`,
    mods,
    boosterSlot: slotRaw != null ? Math.round(slotRaw) : null,
    attrBonus: uniform ? mods.charisma : null
  }
  dogmaCache.set(typeId, info)
  return info
}

function acceleratorBonusFromAttributes(
  attrs: Record<AttrKey, number>,
  implantMods: Record<AttrKey, number>
): number {
  const excess = ATTR_KEYS.map((key) => attrs[key] - BASE_ATTRIBUTE - (implantMods[key] ?? 0))
  if (excess.some((value) => !Number.isFinite(value))) return 0
  const total = excess.reduce((sum, value) => sum + value, 0)
  const raw = (total - REMAP_POOL) / ATTR_KEYS.length
  if (!Number.isFinite(raw) || raw < 1) return 0
  const bonus = Math.round(raw)
  if (bonus < 1) return 0
  if (Math.min(...excess) < bonus) return 0
  if (Math.abs(raw - bonus) > 0.05) return 0
  return bonus
}

async function resolveAccelerator(
  characterId: number,
  token: string
): Promise<{ accelerator: ActiveAccelerator | null; implantsMissing: boolean }> {
  const [attrs, implantIds] = await Promise.all([
    optionalEsi<Record<AttrKey, number>>(`/characters/${characterId}/attributes/`, token),
    optionalEsi<number[]>(`/characters/${characterId}/implants/`, token)
  ])
  const implantsMissing = implantIds === null
  if (!attrs) return { accelerator: null, implantsMissing }

  const implantList = implantIds ?? []
  const dogmaRows = implantList.length > 0 ? await mapPool(implantList, 6, (id) => dogmaOf(id)) : []

  // Si el acelerador sale en /implants (slot 10), usarlo directamente.
  const cerebral = dogmaRows.find(
    (row) => row.boosterSlot === CEREBRAL_SLOT && (row.attrBonus ?? 0) > 0
  )
  if (cerebral?.attrBonus) {
    return {
      accelerator: { name: cerebral.name, bonus: cerebral.attrBonus },
      implantsMissing
    }
  }

  // Si no, inferir el bonus uniforme restando solo implantes neurales (no boosters).
  const implantMods: Record<AttrKey, number> = {
    charisma: 0,
    intelligence: 0,
    memory: 0,
    perception: 0,
    willpower: 0
  }
  for (const row of dogmaRows) {
    if (row.boosterSlot === CEREBRAL_SLOT) continue
    for (const key of ATTR_KEYS) implantMods[key] += row.mods[key]
  }

  const bonus = acceleratorBonusFromAttributes(attrs, implantMods)
  if (bonus < 1) return { accelerator: null, implantsMissing }
  return {
    accelerator: { name: `Acelerador cerebral +${bonus}`, bonus },
    implantsMissing
  }
}

const PLANET_TYPES: Record<string, string> = {
  temperate: 'Templado',
  barren: 'Árido',
  oceanic: 'Oceánico',
  ice: 'Helado',
  gas: 'Gas',
  lava: 'Lava',
  storm: 'Tormenta',
  plasma: 'Plasma'
}

type EsiPlanet = {
  last_update: string
  num_pins: number
  planet_id: number
  planet_type: string
  solar_system_id: number
  upgrade_level: number
}

type EsiPin = {
  pin_id: number
  type_id: number
  expiry_time?: string
  install_time?: string
  last_cycle_start?: string
  schematic_id?: number
  contents?: { amount: number; type_id: number }[]
  extractor_details?: {
    cycle_time: number
    product_type_id: number
    qty_per_cycle: number
  }
  factory_details?: { schematic_id: number }
}

type EsiRoute = {
  source_pin_id: number
  destination_pin_id: number
  content_type_id: number
  quantity: number
}

type EsiLayout = {
  pins?: EsiPin[]
  routes?: EsiRoute[]
}

function planetTypeLabel(type: string): string {
  return PLANET_TYPES[type] ?? type
}

function siteKind(name: string, pin: EsiPin): PlanetSite['kind'] {
  if (pin.extractor_details || name.includes('Extractor')) return 'extractor'
  if (name.includes('Launchpad')) return 'launchpad'
  if (name.includes('Storage')) return 'storage'
  if (name.includes('Command Center')) return 'command'
  if (name.includes('High-Tech')) return 'hightech'
  if (name.includes('Advanced Industry')) return 'advanced'
  return 'basic'
}

function siteCapacity(kind: PlanetSite['kind']): number | null {
  if (kind === 'launchpad') return 10_000
  if (kind === 'storage') return 12_000
  return null
}

const schematicCache = new Map<number, string>()

async function schematicNames(ids: number[]): Promise<Map<number, string>> {
  const missing = ids.filter((id) => !schematicCache.has(id))
  await mapPool(missing, 6, async (id) => {
    const row = await esi<{ schematic_name?: string }>(`/universe/schematics/${id}/`).catch(() => null)
    schematicCache.set(id, row?.schematic_name ?? '')
    return null
  })
  const map = new Map<number, string>()
  for (const id of ids) map.set(id, schematicCache.get(id) ?? '')
  return map
}

async function characterColonies(characterId: number, token: string): Promise<PlanetColony[] | null> {
  const list = await optionalEsi<EsiPlanet[]>(`/characters/${characterId}/planets/`, token)
  if (!list) return null
  if (list.length === 0) return []

  const [layouts, planetInfos] = await Promise.all([
    mapPool(list, 4, (planet) =>
      optionalEsi<EsiLayout>(`/characters/${characterId}/planets/${planet.planet_id}/`, token)
    ),
    mapPool(list, 4, (planet) =>
      esi<{ name: string }>(`/universe/planets/${planet.planet_id}/`).catch(() => null)
    )
  ])

  const typeIds: number[] = []
  const schematicIds: number[] = []
  for (const layout of layouts) {
    for (const pin of layout?.pins ?? []) {
      typeIds.push(pin.type_id)
      if (pin.extractor_details) typeIds.push(pin.extractor_details.product_type_id)
      for (const content of pin.contents ?? []) typeIds.push(content.type_id)
      const schematicId = pin.factory_details?.schematic_id ?? pin.schematic_id
      if (schematicId) {
        schematicIds.push(schematicId)
        typeIds.push(...schematicMaterials(schematicId))
      }
    }
    for (const route of layout?.routes ?? []) typeIds.push(route.content_type_id)
  }
  const [names, prices, volumes, schematics] = await Promise.all([
    namesOf([...typeIds, ...list.map((planet) => planet.solar_system_id)]),
    marketPrices().catch(() => new Map<number, number>()),
    typeVolumes(typeIds).catch(() => new Map<number, { volume: number; packaged: number }>()),
    schematicNames([...new Set(schematicIds)])
  ])

  return list
    .map((planet, index) => {
      const layout = layouts[index]
      const pins = layout?.pins ?? []
      const routes = layout?.routes ?? []
      const unitVolumes = new Map<number, number>()
      for (const [typeId, info] of volumes) unitVolumes.set(typeId, info.volume)
      const simPins: SimPin[] = pins.map((pin) => {
        const name = names.get(pin.type_id) ?? ''
        const schematicId = pin.factory_details?.schematic_id ?? pin.schematic_id ?? null
        return {
          id: pin.pin_id,
          kind: siteKind(name, pin),
          contents: (pin.contents ?? []).map((content) => ({
            typeId: content.type_id,
            amount: content.amount
          })),
          cycleTime: pin.extractor_details?.cycle_time ?? 0,
          qtyPerCycle: pin.extractor_details?.qty_per_cycle ?? 0,
          productTypeId: pin.extractor_details?.product_type_id ?? 0,
          expiry: pin.expiry_time ? Date.parse(pin.expiry_time) : null,
          install: pin.install_time ? Date.parse(pin.install_time) : null,
          lastCycle: pin.last_cycle_start ? Date.parse(pin.last_cycle_start) : null,
          schematicId,
          routes: routes
            .filter((route) => route.source_pin_id === pin.pin_id)
            .map((route) => ({
              to: route.destination_pin_id,
              typeId: route.content_type_id,
              quantity: route.quantity
            }))
        }
      })
      const projected = projectContents(simPins, planet.last_update, unitVolumes)
      const sites: PlanetSite[] = pins.flatMap((pin) => {
        const name = names.get(pin.type_id) ?? `Instalación ${pin.type_id}`
        const kind = siteKind(name, pin)
        const details = pin.extractor_details
        const expires = pin.expiry_time ?? null
        const schematicId = pin.factory_details?.schematic_id ?? pin.schematic_id
        const schematic = schematicId ? schematics.get(schematicId) || undefined : undefined
        const inputs = schematicId != null ? schematicInputs(schematicId) : []
        const output = schematicId != null ? schematicOutput(schematicId) : null
        const cycle = schematicId != null ? schematicCycle(schematicId) : 0
        const contents = (projected.get(pin.pin_id) ?? [])
          .map((content) => ({
            typeId: content.typeId,
            name: names.get(content.typeId) ?? `Tipo ${content.typeId}`,
            amount: content.amount,
            volume: (volumes.get(content.typeId)?.volume ?? 0) * content.amount,
            value: (prices.get(content.typeId) ?? 0) * content.amount
          }))
          .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name, 'es'))
        const site: PlanetSite = {
          id: pin.pin_id,
          typeId: pin.type_id,
          name,
          kind,
          capacity: siteCapacity(kind),
          contents,
          routes: routes
            .filter((route) => route.source_pin_id === pin.pin_id)
            .map((route) => ({
              to: route.destination_pin_id,
              typeId: route.content_type_id,
              name: names.get(route.content_type_id) ?? `Tipo ${route.content_type_id}`,
              quantity: route.quantity
            })),
          ...(details
            ? {
                productTypeId: details.product_type_id,
                product: names.get(details.product_type_id) ?? `Tipo ${details.product_type_id}`,
                qtyPerCycle: details.qty_per_cycle,
                cycleTime: details.cycle_time,
                installed: pin.install_time ?? null,
                expires,
                expired: expires != null && Date.parse(expires) <= Date.now()
              }
            : {}),
          ...(schematic ? { schematic } : {}),
          ...(inputs.length > 0 ? { schematicInputs: inputs } : {}),
          ...(output ? { schematicOutput: output } : {}),
          ...(cycle > 0 && kind !== 'extractor' ? { cycleTime: cycle } : {})
        }
        if (kind === 'command' && contents.length === 0 && site.routes.length === 0) return []
        return [site]
      })
      const soonest = sites
        .map((site) => site.expires)
        .filter((value): value is string => Boolean(value))
        .sort()[0] ?? ''
      return {
        soonest,
        colony: {
          planetId: planet.planet_id,
          name: planetInfos[index]?.name ?? `Planeta ${planet.planet_id}`,
          system: names.get(planet.solar_system_id) ?? 'Sistema',
          planetType: planetTypeLabel(planet.planet_type),
          upgradeLevel: planet.upgrade_level,
          pins: planet.num_pins,
          updated: planet.last_update,
          sites,
          incomePerHour: simPins.some((pin) => pin.kind === 'extractor' || pin.schematicId != null)
            ? projectIncome(simPins, prices)
            : null,
          estimatedFinal: projectFinalValue(simPins, projected, prices)
        }
      }
    })
    .sort((a, b) => {
      if (!a.soonest && !b.soonest) return a.colony.name.localeCompare(b.colony.name, 'es')
      if (!a.soonest) return 1
      if (!b.soonest) return -1
      return a.soonest.localeCompare(b.soonest)
    })
    .map((row) => row.colony)
}

function resolveMultipilot(): CharacterProfile['multipilot'] {
  const store = readStore()
  const now = Date.now()
  const activeQueues = store.accounts.filter((account) =>
    (account.profile.trainingQueue ?? []).some((job) => job.finishAt != null && Date.parse(job.finishAt) > now)
  ).length
  if (activeQueues < 2) return null
  return { activeQueues }
}

async function buildProfile(accessToken: string, claims: EveClaims): Promise<CharacterProfile> {
  const characterId = Number(claims.sub.split(':')[2])
  if (!Number.isFinite(characterId)) throw new Error('EVE no indicó un personaje válido.')
  const missing: string[] = []
  const token = accessToken
  const catalogTask = skillCatalog()
  const assetsTask = characterAssets(characterId, token)
  const ordersTask = characterOrders(characterId, token)
  const coloniesTask = characterColonies(characterId, token)

  const [info, skillsDoc, queueDoc, location, ship, clones, wallet, journalDoc] = await Promise.all([
    esi<{ corporation_id: number; alliance_id?: number; security_status: number }>(`/characters/${characterId}/`),
    optionalEsi<{ total_sp: number; skills: EsiSkill[] }>(`/characters/${characterId}/skills/`, token),
    optionalEsi<EsiQueue[]>(`/characters/${characterId}/skillqueue/`, token),
    optionalEsi<{ solar_system_id: number; station_id?: number; structure_id?: number }>(`/characters/${characterId}/location/`, token),
    optionalEsi<{ ship_type_id: number }>(`/characters/${characterId}/ship/`, token),
    optionalEsi<{ home_location?: { location_id: number; location_type: string } }>(`/characters/${characterId}/clones/`, token),
    optionalEsi<number>(`/characters/${characterId}/wallet/`, token),
    optionalEsi<EsiJournal[]>(`/characters/${characterId}/wallet/journal/?page=1`, token)
  ])
  if (!skillsDoc) missing.push('habilidades')
  if (!queueDoc) missing.push('cola de habilidades')
  if (!location) missing.push('localización')
  if (!ship) missing.push('nave')
  if (wallet === null) missing.push('monedero')

  const accelFinal = await resolveAccelerator(characterId, token).catch(() => ({
    accelerator: null,
    implantsMissing: false
  }))
  if (accelFinal.implantsMissing) missing.push('implantes')
  const acceleratorResolved = accelFinal.accelerator

  const skillIds = [
    ...(skillsDoc?.skills.map((skill) => skill.skill_id) ?? []),
    ...(queueDoc?.map((job) => job.skill_id) ?? [])
  ]
  const placeIds = [location?.station_id, ship?.ship_type_id, clones?.home_location?.location_id].filter(
    (id): id is number => typeof id === 'number'
  )
  const [corporation, alliance, skillNames, placeNames, systemInfo, structure] = await Promise.all([
    esi<{ name: string }>(`/corporations/${info.corporation_id}/`),
    info.alliance_id ? optionalEsi<{ name: string }>(`/alliances/${info.alliance_id}/`, token) : Promise.resolve(null),
    skillIds.length > 0 ? namesOf(skillIds) : Promise.resolve(new Map<number, string>()),
    placeIds.length > 0 ? namesOf(placeIds) : Promise.resolve(new Map<number, string>()),
    location?.solar_system_id
      ? esi<{ name: string; security_status: number; constellation_id: number }>(`/universe/systems/${location.solar_system_id}/`).catch(() => null)
      : Promise.resolve(null),
    location?.structure_id ? optionalEsi<{ name: string }>(`/universe/structures/${location.structure_id}/`, token) : Promise.resolve(null)
  ])
  const owned = [...(skillsDoc?.skills ?? [])]
  const ownedIds = new Set(owned.map((skill) => skill.skill_id))
  let catalog: SkillCatalogEntry[] = []
  let unownedSkills: Skill[] = []
  try {
    const [catalogRows, assets] = await Promise.all([catalogTask, assetsTask])
    catalog = catalogRows
    const assetIds = assets ? new Set(assets.map((asset) => asset.type_id)) : null
    unownedSkills = catalog
      .filter((skill) => !ownedIds.has(skill.id) && !assetIds?.has(skill.id))
      .map((skill) => ({
        typeId: skill.id,
        name: skill.name,
        rank: null,
        level: 0,
        sp: 0,
        nextSp: null,
        group: skill.group,
        buy: true
      }))
  } catch {
    catalog = []
    unownedSkills = []
  }
  const catalogById = new Map(catalog.map((skill) => [skill.id, skill]))
  const skillGroups: SkillGroup[] =
    owned.length === 0
      ? []
      : catalogById.size > 0
        ? groupOwnedSkills(owned, catalogById, skillNames)
        : [
            {
              name: 'Habilidades',
              skills: owned
                .map((skill) => ({
                  typeId: skill.skill_id,
                  name: skillNames.get(skill.skill_id) ?? `Habilidad ${skill.skill_id}`,
                  rank: null,
                  level: skill.active_skill_level,
                  sp: skill.skillpoints_in_skill,
                  nextSp: null
                }))
                .sort((a, b) => a.name.localeCompare(b.name, 'en'))
            }
          ]

  const spById = new Map((skillsDoc?.skills ?? []).map((skill) => [skill.skill_id, skill.skillpoints_in_skill]))
  const trainingQueue: TrainingJob[] = (queueDoc ?? [])
    .filter((job) => job.finished_level > 0)
    .sort((a, b) => a.queue_position - b.queue_position)
    .map((job) => {
      const start = job.level_start_sp ?? 0
      const end = job.level_end_sp ?? start
      const trainingStartSp = job.training_start_sp ?? spById.get(job.skill_id) ?? start
      const current = spById.get(job.skill_id) ?? trainingStartSp
      const progress = end > start ? Math.min(1, Math.max(0, (current - start) / (end - start))) : 0
      const remainingSp = Math.max(0, end - Math.max(current, start))
      return {
        typeId: job.skill_id,
        name: skillNames.get(job.skill_id) ?? `Habilidad ${job.skill_id}`,
        from: Math.max(0, job.finished_level - 1),
        to: job.finished_level,
        progress,
        remaining: remaining(job.finish_date),
        remainingSp,
        finishAt: job.finish_date ?? null,
        startAt: job.start_date ?? null,
        levelStartSp: start,
        levelEndSp: end,
        trainingStartSp
      }
    })
  const lastFinish = [...(queueDoc ?? [])].sort((a, b) => b.queue_position - a.queue_position)[0]?.finish_date
  const queueSummary = trainingQueue.length === 0 ? 'vacía' : remaining(lastFinish)

  let system = 'Desconocido'
  let regionId = 0
  let regionName = ''
  let security = info.security_status
  if (systemInfo) {
    system = systemInfo.name
    security = systemInfo.security_status
    const place = await solarRegion(systemInfo.constellation_id)
    if (place) {
      regionId = place.id
      regionName = place.name
    }
  }
  let station = location?.station_id ? (placeNames.get(location.station_id) ?? 'Estación') : 'En el espacio'
  if (location?.structure_id) {
    station = structure?.name ?? 'Estructura'
    if (!structure) missing.push('estructuras')
  }
  const shipName = ship?.ship_type_id ? (placeNames.get(ship.ship_type_id) ?? 'Nave') : 'Desconocida'
  const cloneName = clones?.home_location?.location_id
    ? (placeNames.get(clones.home_location.location_id) ?? 'Clon médico')
    : 'Sin datos de clon'

  const journal: JournalRow[] = (journalDoc ?? [])
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 40)
    .map((row) => ({
      when: row.date,
      ref: row.ref_type.replaceAll('_', ' '),
      party: row.description || '—',
      amount: row.amount,
      balance: row.balance
    }))

  const assets = await assetsTask
  if (!assets) missing.push('inventario')
  const locations = await assetLocations(characterId, assets ?? [], token)
  const rawOrders = await ordersTask
  if (!rawOrders) missing.push('mercado')
  const orders = rawOrders ? await describeOrders(rawOrders, token) : []
  const colonies = await coloniesTask
  if (!colonies) missing.push('planetary')

  return {
    id: `eve-${characterId}`,
    color: COLORS[characterId % COLORS.length] ?? COLORS[0],
    source: 'esi',
    notice:
      missing.length > 0
        ? `Sin permiso de ESI para: ${[...new Set(missing)].join(', ')}. Actualiza los permisos del personaje y acepta el acceso nuevo.`
        : undefined,
    character: {
      name: claims.name,
      corp: corporation.name,
      alliance: alliance?.name ?? 'Sin alianza',
      corporationId: info.corporation_id,
      allianceId: info.alliance_id,
      system,
      regionId,
      region: regionName,
      security,
      station,
      ship: shipName,
      skillpoints: skillsDoc?.total_sp ?? 0,
      wallet: wallet ?? 0,
      clone: cloneName
    },
    skillGroups,
    unownedSkills,
    trainingQueue,
    queueSummary,
    accelerator: acceleratorResolved,
    multipilot: resolveMultipilot(),
    locations,
    journal,
    orders,
    colonies: colonies ?? []
  }
}

function itemLabel(typeId: number, itemId: number, types: Map<number, string>, named: Map<number, string>): string {
  const typeName = types.get(typeId) ?? `Tipo ${typeId}`
  const custom = named.get(itemId)
  if (!custom || custom.toLowerCase() === typeName.toLowerCase()) return typeName
  return `${custom} · ${typeName}`
}

function assetRoot(asset: EsiAsset, byItem: Map<number, EsiAsset>): { kind: string; id: number } {
  let current = asset
  const seen = new Set<number>()
  while (current.location_type === 'item') {
    if (seen.has(current.location_id)) break
    seen.add(current.location_id)
    const parent = byItem.get(current.location_id)
    if (!parent) return { kind: 'structure', id: current.location_id }
    current = parent
  }
  if (current.location_type === 'station') return { kind: 'station', id: current.location_id }
  if (current.location_type === 'solar_system') return { kind: 'system', id: current.location_id }
  return { kind: 'other', id: current.location_id }
}

async function assetLocations(characterId: number, assets: EsiAsset[], token: string): Promise<CharacterProfile['locations']> {
  if (assets.length === 0) {
    return [{ id: 'empty', name: 'Sin activos visibles', detail: 'El inventario está vacío o el permiso no está concedido', assets: [] }]
  }
  const byItem = new Map<number, EsiAsset>()
  for (const asset of assets) {
    if (typeof asset.item_id === 'number') byItem.set(asset.item_id, asset)
  }
  type ItemNode = {
    itemId: number
    typeId: number
    qty: number
    ship: boolean
    singleton: boolean
    blueprintCopy: boolean
    children: ItemNode[]
  }
  const nodes = new Map<number, ItemNode>()
  const ships = await shipTypes().catch(() => new Set<number>())
  for (const asset of assets) {
    if (typeof asset.item_id !== 'number') continue
    nodes.set(asset.item_id, {
      itemId: asset.item_id,
      typeId: asset.type_id,
      qty: asset.quantity,
      ship: ships.has(asset.type_id),
      singleton: asset.is_singleton === true,
      blueprintCopy: asset.is_blueprint_copy === true,
      children: []
    })
  }
  const nested = new Set<number>()
  for (const asset of assets) {
    if (typeof asset.item_id !== 'number' || asset.location_type !== 'item' || asset.location_id === asset.item_id) continue
    const parent = nodes.get(asset.location_id)
    const node = nodes.get(asset.item_id)
    if (!parent || !node) continue
    parent.children.push(node)
    nested.add(asset.item_id)
  }

  const placeIds = assets
    .filter((asset) => typeof asset.item_id === 'number' && !nested.has(asset.item_id))
    .map((asset) => assetRoot(asset, byItem))
  const names = await namesOf([
    ...assets.map((asset) => asset.type_id),
    ...placeIds.filter((place) => place.kind === 'station' || place.kind === 'system').map((place) => place.id)
  ])
  const prices = await marketPrices().catch(() => new Map<number, number>())
  const volumes = await typeVolumes(assets.map((asset) => asset.type_id)).catch(() => new Map<number, { volume: number; packaged: number }>())
  const containers = await containerTypes().catch(() => new Set<number>())
  const named = await assetNames(
    characterId,
    token,
    assets
      .filter((asset) => {
        if (typeof asset.item_id !== 'number') return false
        if (containers.has(asset.type_id)) return true
        return asset.is_singleton === true && ships.has(asset.type_id)
      })
      .map((asset) => asset.item_id ?? 0)
  )
  const structureIds = [...new Set(placeIds.filter((place) => place.kind === 'structure').map((place) => place.id))]
  const structureNames = new Map<number, string>()
  await mapPool(structureIds, 6, async (id) => {
    const row = await optionalEsi<{ name: string }>(`/universe/structures/${id}/`, token)
    if (row?.name) structureNames.set(id, row.name)
    return null
  })

  const toAsset = (node: ItemNode): CharacterProfile['locations'][number]['assets'][number] => ({
    id: String(node.itemId),
    name: itemLabel(node.typeId, node.itemId, names, named),
    qty: node.qty,
    volume: occupiedVolume(volumes.get(node.typeId), node.qty, node.ship, node.singleton),
    value: (node.blueprintCopy ? 0 : (prices.get(node.typeId) ?? 0)) * node.qty,
    typeId: node.typeId,
    ship: node.ship,
    copy: node.blueprintCopy,
    contents: node.children
      .map((child) => toAsset(child))
      .sort((a, b) => Number(b.contents.length > 0) - Number(a.contents.length > 0) || a.name.localeCompare(b.name, 'es'))
  })

  const grouped = new Map<string, { id: string; name: string; detail: string; assets: ItemNode[] }>()
  for (const asset of assets) {
    if (typeof asset.item_id !== 'number' || nested.has(asset.item_id)) continue
    const node = nodes.get(asset.item_id)
    if (!node) continue
    const root = assetRoot(asset, byItem)
    const key = `${root.kind}:${root.id}`
    let name = 'Otra ubicación'
    let detail = 'Hangar'
    if (root.kind === 'station') {
      name = names.get(root.id) ?? 'Estación'
      detail = 'Estación'
    } else if (root.kind === 'system') {
      name = names.get(root.id) ?? 'Sistema'
      detail = 'En el espacio'
    } else if (root.kind === 'structure') {
      name = structureNames.get(root.id) ?? 'Estructura'
      detail = 'Estructura'
    }
    const group = grouped.get(key) ?? { id: key, name, detail, assets: [] }
    group.assets.push(node)
    grouped.set(key, group)
  }

  return [...grouped.values()]
    .map((group) => ({
      id: group.id,
      name: group.name,
      detail: group.detail,
      assets: group.assets.map((node) => toAsset(node)).sort((a, b) => a.name.localeCompare(b.name, 'es'))
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'))
}

async function login(): Promise<CharacterProfile> {
  cancelLogin()
  const { verifier, challenge } = pkce()
  const state = base64url(randomBytes(16))
  const authorize = new URL('https://login.eveonline.com/v2/oauth/authorize')
  authorize.searchParams.set('response_type', 'code')
  authorize.searchParams.set('redirect_uri', REDIRECT_URI)
  authorize.searchParams.set('client_id', EVE_CLIENT_ID)
  authorize.searchParams.set('scope', EVE_SCOPES.join(' '))
  authorize.searchParams.set('code_challenge', challenge)
  authorize.searchParams.set('code_challenge_method', 'S256')
  authorize.searchParams.set('state', state)

  const pending = beginCallback(state)
  void pending.result.catch(() => undefined)
  await pending.listening
  await shell.openExternal(authorize.toString())
  const code = await pending.result
  const tokens = await tokenRequest(
    new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: EVE_CLIENT_ID,
      code_verifier: verifier,
      redirect_uri: REDIRECT_URI
    })
  )
  const claims = await verifyAccessToken(tokens.access_token, EVE_CLIENT_ID)
  const characterId = Number(claims.sub.split(':')[2])
  if (Number.isFinite(characterId)) {
    const until = Date.now() + Math.max(15_000, (tokens.expires_in || 1200) * 1000 - 30_000)
    accessTokenCache.set(characterId, { token: tokens.access_token, until })
    industrySnapshotCache.delete(characterId)
  }
  const profile = await buildProfile(tokens.access_token, claims)
  const store = readStore()
  const account: StoredAccount = {
    characterId,
    refreshToken: tokens.refresh_token ?? '',
    profile
  }
  store.accounts = [account, ...store.accounts.filter((item) => item.characterId !== characterId)]
  writeStore(store)
  return profile
}

async function refreshAccount(account: StoredAccount): Promise<CharacterProfile> {
  if (!account.refreshToken) return account.profile
  try {
    const tokens = await tokenRequest(
      new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: account.refreshToken,
        client_id: EVE_CLIENT_ID
      })
    )
    const claims = await verifyAccessToken(tokens.access_token, EVE_CLIENT_ID)
    const profile = await buildProfile(tokens.access_token, claims)
    account.refreshToken = tokens.refresh_token ?? account.refreshToken
    account.profile = profile
    const until = Date.now() + Math.max(15_000, (tokens.expires_in || 1200) * 1000 - 30_000)
    accessTokenCache.set(account.characterId, { token: tokens.access_token, until })
    return profile
  } catch {
    return account.profile
  }
}

const accessTokenCache = new Map<number, { token: string; until: number }>()

async function accessToken(characterId: number): Promise<string> {
  const cached = accessTokenCache.get(characterId)
  if (cached && cached.until > Date.now()) return cached.token
  const store = readStore()
  const account = store.accounts.find((item) => item.characterId === characterId)
  if (!account?.refreshToken) throw new Error('No hay un personaje conectado.')
  const tokens = await tokenRequest(
    new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: account.refreshToken,
      client_id: EVE_CLIENT_ID
    })
  )
  if (tokens.refresh_token) {
    account.refreshToken = tokens.refresh_token
    writeStore(store)
  }
  const until = Date.now() + Math.max(15_000, (tokens.expires_in || 1200) * 1000 - 30_000)
  accessTokenCache.set(characterId, { token: tokens.access_token, until })
  return tokens.access_token
}

export async function loadColonies(characterId: number): Promise<PlanetColony[] | null> {
  const token = await accessToken(characterId)
  return characterColonies(characterId, token)
}

function placeLabel(place: string, system: string): string {
  if (!system || place.toLowerCase().includes(system.toLowerCase())) return place
  return `${place} · ${system}`
}

function matchesMarketType(name: string, text: string): boolean {
  const lower = name.toLowerCase()
  if (lower === text || lower.startsWith(text)) return true
  const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:[^a-z0-9]|$)`, 'i').test(name)
}

export function searchMarketTypes(query: string): MarketTypeHit[] {
  const text = query.trim().toLowerCase()
  if (text.length < 3) return []
  return marketTypes
    .filter((type) => matchesMarketType(type.name, text))
    .sort((a, b) => {
      const rank = (name: string) => {
        const lower = name.toLowerCase()
        if (lower === text) return 0
        if (lower.startsWith(text)) return 1
        return 2
      }
      return rank(a.name) - rank(b.name) || a.name.localeCompare(b.name, 'es')
    })
    .slice(0, 12)
}

async function solarRegion(constellationId: number): Promise<{ id: number; name: string } | null> {
  try {
    const constellation = await esi<{ region_id: number }>(`/universe/constellations/${constellationId}/`)
    const region = await esi<{ name: string }>(`/universe/regions/${constellation.region_id}/`)
    return { id: constellation.region_id, name: region.name }
  } catch {
    return null
  }
}

export async function characterMarketRegion(characterId: number): Promise<MarketTypeHit | null> {
  try {
    const token = await accessToken(characterId)
    const location = await optionalEsi<{ solar_system_id: number }>(`/characters/${characterId}/location/`, token)
    if (!location?.solar_system_id) return null
    const system = await esi<{ constellation_id: number }>(`/universe/systems/${location.solar_system_id}/`)
    const region = await solarRegion(system.constellation_id)
    return region ? { id: region.id, name: region.name } : null
  } catch {
    return null
  }
}

let kSpaceRegionsTask: Promise<number[]> | null = null

function kSpaceRegions(): Promise<number[]> {
  kSpaceRegionsTask ??= esi<number[]>('/universe/regions/')
    .then((ids) => ids.filter((id) => id < 11000000))
    .catch((error: unknown) => {
      kSpaceRegionsTask = null
      throw error
    })
  return kSpaceRegionsTask
}

const PLEX_TYPE_ID = 44992
const PLEX_REGION_ID = 19000001

type RawMarketOrder = {
  order_id: number
  price: number
  volume_remain: number
  location_id: number
  system_id: number
  range: string
  issued: string
  duration: number
  is_buy_order?: boolean
}

function cacheUntil(expiresHeader: string | null, fallbackMs = 45_000): number {
  const parsed = expiresHeader ? Date.parse(expiresHeader) : Number.NaN
  const target = Number.isFinite(parsed) ? parsed : Date.now() + fallbackMs
  return Math.min(Date.now() + 5 * 60_000, Math.max(Date.now() + 20_000, target))
}

async function regionOrderPage(regionId: number, typeId: number, page: number): Promise<{ rows: RawMarketOrder[]; pages: number; expires: string | null } | null> {
  const response = await fetch(
    `https://esi.evetech.net/latest/markets/${regionId}/orders/?order_type=all&type_id=${typeId}&page=${page}`,
    { headers: { Accept: 'application/json', 'User-Agent': 'capsuleerOS/0.1' } }
  )
  if (!response.ok) return null
  return {
    rows: (await response.json()) as RawMarketOrder[],
    pages: Number(response.headers.get('x-pages') ?? '1') || 1,
    expires: response.headers.get('expires')
  }
}

type RegionOrderBook = { rows: RawMarketOrder[]; truncated: boolean; until: number }

const regionOrderCache = new Map<string, RegionOrderBook>()
const regionOrderInflight = new Map<string, Promise<RegionOrderBook>>()

async function regionOrders(regionId: number, typeId: number): Promise<RegionOrderBook> {
  const key = `${regionId}:${typeId}`
  const cached = regionOrderCache.get(key)
  if (cached && cached.until > Date.now()) return cached
  const pending = regionOrderInflight.get(key)
  if (pending) return pending
  const task = (async () => {
    const first = await regionOrderPage(regionId, typeId, 1)
    if (!first) return { rows: [] as RawMarketOrder[], truncated: false, until: Date.now() + 15_000 }
    const pageCount = Math.min(first.pages, 20)
    const rest =
      pageCount > 1
        ? await mapPool(
            Array.from({ length: pageCount - 1 }, (_, index) => index + 2),
            6,
            (page) => regionOrderPage(regionId, typeId, page)
          )
        : []
    const book = {
      rows: [first.rows, ...rest.filter((page) => page != null).map((page) => page.rows)].flat(),
      truncated: first.pages > 20,
      until: cacheUntil(first.expires)
    }
    regionOrderCache.set(key, book)
    return book
  })().finally(() => regionOrderInflight.delete(key))
  regionOrderInflight.set(key, task)
  return task
}

function utcDay(offset: number): string {
  const date = new Date()
  date.setUTCHours(0, 0, 0, 0)
  date.setUTCDate(date.getUTCDate() - offset)
  return date.toISOString().slice(0, 10)
}

/** Media diaria de volumen en los últimos `window` días cerrados (ESI no incluye el día en curso). */
function dailyPace(days: MarketDay[], window: number): number | null {
  if (days.length === 0) return null
  const byDate = new Map(days.map((day) => [day.date, day.volume]))
  let total = 0
  for (let i = 1; i <= window; i += 1) total += byDate.get(utcDay(i)) ?? 0
  return total / window
}

function paceDays(days: MarketDay[], window: number): number[] {
  if (days.length === 0) return []
  const byDate = new Map(days.map((day) => [day.date, day.volume]))
  const volumes: number[] = []
  for (let i = window; i >= 1; i -= 1) volumes.push(byDate.get(utcDay(i)) ?? 0)
  return volumes
}

async function regionHistory(regionId: number, typeId: number): Promise<MarketDay[]> {
  const rows = await esi<{ average: number; date: string; highest: number; lowest: number; volume: number; order_count: number }[]>(
    `/markets/${regionId}/history/?type_id=${typeId}`
  ).catch(() => [])
  return rows.map((row) => ({
    date: row.date,
    average: row.average,
    highest: row.highest,
    lowest: row.lowest,
    volume: row.volume,
    orders: row.order_count
  }))
}

function mergeHistory(days: MarketDay[]): MarketDay[] {
  const byDate = new Map<string, { volume: number; orders: number; low: number; high: number; weight: number; weighted: number }>()
  for (const day of days) {
    const weight = day.volume > 0 ? day.volume : 1
    const current = byDate.get(day.date)
    if (!current) {
      byDate.set(day.date, {
        volume: day.volume,
        orders: day.orders,
        low: day.lowest,
        high: day.highest,
        weight,
        weighted: day.average * weight
      })
      continue
    }
    current.volume += day.volume
    current.orders += day.orders
    current.low = Math.min(current.low, day.lowest)
    current.high = Math.max(current.high, day.highest)
    current.weight += weight
    current.weighted += day.average * weight
  }
  return [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, row]) => ({
      date,
      average: row.weight > 0 ? row.weighted / row.weight : row.low,
      highest: row.high,
      lowest: row.low,
      volume: row.volume,
      orders: row.orders
    }))
}

type StructureInfo = { name: string; systemId: number; regionId: number }

const structureInfoCache = new Map<number, StructureInfo | null>()
const systemRegionCache = new Map<number, number>()
const characterStructureCache = new Map<number, { at: number; ids: number[] }>()

async function regionOfSystem(systemId: number): Promise<number | null> {
  const cached = systemRegionCache.get(systemId)
  if (cached) return cached
  try {
    const system = await esi<{ constellation_id: number }>(`/universe/systems/${systemId}/`)
    const constellation = await esi<{ region_id: number }>(`/universe/constellations/${system.constellation_id}/`)
    systemRegionCache.set(systemId, constellation.region_id)
    return constellation.region_id
  } catch {
    return null
  }
}

async function describeStructure(id: number, token: string): Promise<StructureInfo | null> {
  if (structureInfoCache.has(id)) return structureInfoCache.get(id) ?? null
  const row = await optionalEsi<{ name?: string; solar_system_id?: number }>(`/universe/structures/${id}/`, token)
  if (!row?.solar_system_id) {
    structureInfoCache.set(id, null)
    return null
  }
  const regionId = await regionOfSystem(row.solar_system_id)
  if (!regionId) {
    structureInfoCache.set(id, null)
    return null
  }
  const info = { name: row.name?.trim() || 'Estructura', systemId: row.solar_system_id, regionId }
  structureInfoCache.set(id, info)
  return info
}

async function characterStructureIds(characterId: number, token: string): Promise<number[]> {
  const cached = characterStructureCache.get(characterId)
  if (cached && Date.now() - cached.at < 5 * 60_000) return cached.ids
  const ids = new Set<number>()
  const location = await optionalEsi<{ structure_id?: number }>(`/characters/${characterId}/location/`, token)
  if (location?.structure_id) ids.add(location.structure_id)
  const clones = await optionalEsi<{
    home_location?: { location_id: number; location_type: string }
    jump_clones?: { location_id: number; location_type: string }[]
  }>(`/characters/${characterId}/clones/`, token)
  if (clones?.home_location?.location_type === 'structure') ids.add(clones.home_location.location_id)
  for (const clone of clones?.jump_clones ?? []) {
    if (clone.location_type === 'structure') ids.add(clone.location_id)
  }
  const assets = await characterAssets(characterId, token)
  for (const asset of assets ?? []) {
    if (asset.location_id >= 1_000_000_000) ids.add(asset.location_id)
  }
  const list = [...ids]
  characterStructureCache.set(characterId, { at: Date.now(), ids: list })
  return list
}

type StructureBook = {
  until: number
  orders: Array<RawMarketOrder & { type_id: number }>
  truncated: boolean
  denied: boolean
  failed: boolean
}

const STRUCTURE_BOOK_PAGES = 100
const structureBookCache = new Map<number, StructureBook>()
const structureBookInflight = new Map<number, Promise<StructureBook>>()

async function structureBook(structureId: number, systemId: number, token: string): Promise<StructureBook> {
  const cached = structureBookCache.get(structureId)
  if (cached && cached.until > Date.now()) return cached
  const pending = structureBookInflight.get(structureId)
  if (pending) return pending
  const task = (async (): Promise<StructureBook> => {
    const loadPage = async (page: number) => {
      const response = await fetch(`https://esi.evetech.net/latest/markets/structures/${structureId}/?page=${page}`, {
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
          'User-Agent': 'capsuleerOS/0.1'
        }
      })
      if (response.status === 401 || response.status === 403) {
        return { ok: false, denied: true, rows: [], pages: 1, expires: null as string | null }
      }
      if (!response.ok) return { ok: false, denied: false, rows: [], pages: 1, expires: null as string | null }
      return {
        ok: true,
        denied: false,
        rows: (await response.json()) as {
          order_id: number
          type_id: number
          price: number
          volume_remain: number
          location_id: number
          range: string
          issued: string
          duration: number
          is_buy_order?: boolean
        }[],
        pages: Number(response.headers.get('x-pages') ?? '1') || 1,
        expires: response.headers.get('expires')
      }
    }
    const first = await loadPage(1)
    if (first.denied) return { until: Date.now() + 20_000, orders: [], truncated: false, denied: true, failed: false }
    if (!first.ok) return { until: Date.now() + 15_000, orders: [], truncated: false, denied: false, failed: true }
    const pageCount = Math.min(first.pages, STRUCTURE_BOOK_PAGES)
    const rest =
      pageCount > 1
        ? await mapPool(
            Array.from({ length: pageCount - 1 }, (_, index) => index + 2),
            6,
            (page) =>
              loadPage(page).catch(() => ({
                ok: false,
                denied: false,
                rows: [] as {
                  order_id: number
                  type_id: number
                  price: number
                  volume_remain: number
                  location_id: number
                  range: string
                  issued: string
                  duration: number
                  is_buy_order?: boolean
                }[],
                pages: 1,
                expires: null as string | null
              }))
          )
        : []
    const failed = rest.some((page) => !page.ok)
    const orders = [first, ...rest].flatMap((page) => page.rows).map((row) => ({
      order_id: row.order_id,
      type_id: row.type_id,
      price: row.price,
      volume_remain: row.volume_remain,
      location_id: row.location_id || structureId,
      system_id: systemId,
      range: row.range,
      issued: row.issued,
      duration: row.duration,
      is_buy_order: row.is_buy_order
    }))
    return {
      until: failed ? Date.now() + 15_000 : cacheUntil(first.expires, 3 * 60_000),
      orders,
      truncated: first.pages > STRUCTURE_BOOK_PAGES || failed,
      denied: false,
      failed
    }
  })().then((book) => {
    structureBookCache.set(structureId, book)
    return book
  }).finally(() => structureBookInflight.delete(structureId))
  structureBookInflight.set(structureId, task)
  return task
}

async function accessibleStructureOrders(
  characterId: number,
  regionId: number,
  typeId: number,
  token: string
): Promise<{ rows: RawMarketOrder[]; names: Map<number, string>; truncated: boolean; notice: string }> {
  const ids = await characterStructureIds(characterId, token)
  const located = (
    await mapPool(ids, 6, async (id) => {
      const info = await describeStructure(id, token)
      return info ? { id, info } : null
    })
  ).filter((row): row is { id: number; info: StructureInfo } => row != null)
  const matched = located.filter((row) => (regionId === 0 ? row.info.regionId < 11_000_000 : row.info.regionId === regionId))
  const chosen = matched.slice(0, 12)
  const names = new Map(chosen.map((row) => [row.id, row.info.name]))
  const books = await mapPool(chosen, 4, (row) =>
    structureBook(row.id, row.info.systemId, token).catch(() => ({
      until: 0,
      orders: [] as StructureBook['orders'],
      truncated: false,
      denied: false,
      failed: true
    }))
  )
  return {
    rows: books.flatMap((book) => book.orders.filter((order) => order.type_id === typeId)),
    names,
    truncated: matched.length > chosen.length || books.some((book) => book.truncated),
    notice: books.some((book) => book.denied)
      ? 'Para ver citadelas, actualiza los permisos del personaje y acepta el acceso de mercados de estructuras.'
      : ''
  }
}

const routeJumpCache = new Map<string, number | null>()
const routeJumpInflight = new Map<string, Promise<number | null>>()

function emptyStructureOrders(): { rows: RawMarketOrder[]; names: Map<number, string>; truncated: boolean; notice: string } {
  return { rows: [], names: new Map(), truncated: false, notice: '' }
}

async function characterSolarSystem(characterId: number, token: string): Promise<number | null> {
  const location = await optionalEsi<{ solar_system_id: number }>(`/characters/${characterId}/location/`, token)
  return location?.solar_system_id ?? null
}

async function jumpsBetween(origin: number, destination: number): Promise<number | null> {
  if (origin === destination) return 0
  const key = `${origin}:${destination}`
  if (routeJumpCache.has(key)) return routeJumpCache.get(key) ?? null
  const pending = routeJumpInflight.get(key)
  if (pending) return pending
  const task = (async () => {
    try {
      const systems = await esi<number[]>(`/route/${origin}/${destination}/`)
      const jumps = systems.length > 0 ? systems.length - 1 : null
      routeJumpCache.set(key, jumps)
      return jumps
    } catch (error) {
      if (error instanceof EsiStatusError && error.status === 404) routeJumpCache.set(key, null)
      return null
    }
  })().finally(() => routeJumpInflight.delete(key))
  routeJumpInflight.set(key, task)
  return task
}

async function routeJumps(origin: number | null, destinations: number[]): Promise<Map<number, number | null>> {
  const jumps = new Map<number, number | null>()
  if (origin == null) return jumps
  const targets = [...new Set(destinations)].filter((id) => id !== origin)
  for (const id of destinations) {
    if (id === origin) jumps.set(id, 0)
  }
  await mapPool(targets, 6, async (destination) => {
    jumps.set(destination, await jumpsBetween(origin, destination))
    return null
  })
  return jumps
}

export async function itemMarket(characterId: number, regionId: number, typeId: number): Promise<MarketBook> {
  const regionTask = (async () => {
    const targets = typeId === PLEX_TYPE_ID ? [PLEX_REGION_ID] : regionId === 0 ? await kSpaceRegions() : [regionId]
    return mapPool(targets, 24, (id) => regionOrders(id, typeId).catch(() => ({ rows: [], truncated: false, until: 0 })))
  })()
  const characterTask = (async () => {
    if (!Number.isInteger(characterId) || characterId <= 0) return { systemId: null as number | null, structures: emptyStructureOrders() }
    try {
      const token = await accessToken(characterId)
      const [systemId, structures] = await Promise.all([
        characterSolarSystem(characterId, token),
        typeId === PLEX_TYPE_ID ? Promise.resolve(emptyStructureOrders()) : accessibleStructureOrders(characterId, regionId, typeId, token)
      ])
      return { systemId, structures }
    } catch {
      return { systemId: null as number | null, structures: emptyStructureOrders() }
    }
  })()
  const [batches, character] = await Promise.all([regionTask, characterTask])
  const structureResult = character.structures
  const structureRows = structureResult.rows
  const structureNames = structureResult.names
  const structureTruncated = structureResult.truncated
  const structureNotice = structureResult.notice
  const rows = [...batches.flatMap((batch) => batch.rows), ...structureRows]
  const truncated = structureTruncated || batches.some((batch) => batch.truncated)
  const ranked = (buy: boolean) =>
    rows
      .filter((row) => (row.is_buy_order === true) === buy)
      .sort((a, b) => (buy ? b.price - a.price : a.price - b.price) || b.volume_remain - a.volume_remain)
  const sells = ranked(false)
  const buys = ranked(true)
  const shownSells = sells.slice(0, 80)
  const shownBuys = buys.slice(0, 80)
  const shown = [...shownSells, ...shownBuys]
  const stationIds = shown.map((row) => row.location_id).filter((id) => id < 1_000_000_000)
  const structureIds = [...new Set(shown.map((row) => row.location_id).filter((id) => id >= 1_000_000_000))]
  const [names, jumpsBySystem] = await Promise.all([
    namesOf([...stationIds, ...shown.map((row) => row.system_id)]),
    routeJumps(character.systemId, shown.map((row) => row.system_id))
  ])
  const structures = new Map<number, string>(structureNames)
  const token = structureIds.some((id) => !structures.has(id)) ? await accessToken(characterId).catch(() => '') : ''
  await mapPool(
    structureIds.filter((id) => !structures.has(id)),
    6,
    async (id) => {
      const row = token ? await optionalEsi<{ name: string }>(`/universe/structures/${id}/`, token) : null
      if (row?.name) structures.set(id, row.name)
      return null
    }
  )
  const toOrder = (row: RawMarketOrder): MarketBookOrder => {
    const system = names.get(row.system_id) ?? ''
    const place =
      row.location_id >= 1_000_000_000
        ? (structures.get(row.location_id) ?? 'Estructura')
        : (names.get(row.location_id) ?? 'Estación')
    return {
      price: row.price,
      volume: row.volume_remain,
      location: placeLabel(place, system),
      range: orderRange(row.range),
      expires: orderExpiry(row.issued, row.duration),
      jumps: jumpsBySystem.get(row.system_id) ?? null
    }
  }
  return {
    sells: shownSells.map(toOrder),
    buys: shownBuys.map(toOrder),
    sellCount: sells.length,
    buyCount: buys.length,
    truncated,
    structureNotice
  }
}

function sellRank(a: RawMarketOrder, b: RawMarketOrder): number {
  return a.price - b.price || a.issued.localeCompare(b.issued) || a.order_id - b.order_id
}

export async function locationSellBook(characterId: number, orderId: string): Promise<LocationSellBook> {
  const wanted = Number(orderId)
  if (!Number.isInteger(characterId) || characterId <= 0 || !Number.isInteger(wanted) || wanted <= 0) {
    throw new Error('Esa orden no es válida.')
  }
  const token = await accessToken(characterId)
  const orders = await characterOrders(characterId, token)
  if (!orders) throw new Error('No se pudieron leer las órdenes del personaje.')
  const own = orders.find((row) => row.order_id === wanted)
  if (!own) throw new Error('Esa orden ya no está abierta.')
  if (own.is_buy_order) throw new Error('Solo se pueden ver las ventas.')

  const names = await namesOf([own.type_id])
  const itemName = names.get(own.type_id) ?? `Tipo ${own.type_id}`
  const structure = own.location_id >= 1_000_000_000
  let location = structure ? 'Estructura' : 'Estación'
  let rows: RawMarketOrder[] = []
  let truncated = false
  let notice = ''
  let regionId = 0

  if (own.type_id === PLEX_TYPE_ID) {
    const book = await regionOrders(PLEX_REGION_ID, own.type_id)
    rows = book.rows
    truncated = book.truncated
    location = 'Mercado global de PLEX'
    regionId = PLEX_REGION_ID
  } else if (structure) {
    const info = await describeStructure(own.location_id, token)
    if (info?.name) location = info.name
    regionId = info?.regionId ?? 0
    const book = await structureBook(own.location_id, info?.systemId ?? 0, token)
    if (book.denied) {
      notice = 'Para ver el mercado de esta citadela, actualiza los permisos del personaje.'
    } else if (book.failed && book.orders.length === 0) {
      notice = 'No se pudo leer el mercado de esta citadela.'
    }
    rows = book.orders.filter((row) => row.type_id === own.type_id)
    truncated = book.truncated
  } else {
    const place = await rawPlace({ kind: 'station', id: own.location_id }, token)
    if (!place) throw new Error('No se pudo localizar la estación de la orden.')
    location = place.placeName
    regionId = place.regionId
    const book = await regionOrders(place.regionId, own.type_id)
    rows = book.rows.filter((row) => row.location_id === own.location_id)
    truncated = book.truncated
  }

  const sells = rows
    .filter((row) => row.is_buy_order !== true && row.volume_remain > 0)
    .sort(sellRank)
  const listed = sells.some((row) => row.order_id === own.order_id)
  if (!listed && !notice) {
    sells.push({
      order_id: own.order_id,
      price: own.price,
      volume_remain: own.volume_remain,
      location_id: own.location_id,
      system_id: 0,
      range: own.range,
      issued: own.issued,
      duration: own.duration,
      is_buy_order: false
    })
    sells.sort(sellRank)
    notice = 'Tu orden no aparece todavía en el libro público; la posición usa tu precio actual.'
  }

  const index = sells.findIndex((row) => row.order_id === own.order_id)
  const position = index >= 0 ? index + 1 : null
  const volumeAhead = index > 0 ? sells.slice(0, index).reduce((sum, row) => sum + row.volume_remain, 0) : 0
  const history = regionId > 0 ? await regionHistory(regionId, own.type_id) : []
  return {
    itemName,
    location,
    sells: sells.map((row) => ({
      orderId: String(row.order_id),
      price: row.price,
      volume: row.volume_remain,
      expires: orderExpiry(row.issued, row.duration),
      own: row.order_id === own.order_id
    })),
    sellCount: sells.length,
    position,
    volumeAhead,
    ownPrice: own.price,
    ownVolume: own.volume_remain,
    truncated,
    notice,
    recentPace: dailyPace(history, 3),
    avg30Pace: dailyPace(history, 30),
    paceDays: paceDays(history, 30)
  }
}

export async function itemHistory(regionId: number, typeId: number): Promise<MarketDay[]> {
  if (typeId === PLEX_TYPE_ID) {
    const days = await regionHistory(PLEX_REGION_ID, typeId)
    return days.sort((a, b) => a.date.localeCompare(b.date))
  }
  if (regionId !== 0) {
    const days = await regionHistory(regionId, typeId)
    return days.sort((a, b) => a.date.localeCompare(b.date))
  }
  const ids = await kSpaceRegions()
  const books = await mapPool(ids, 24, (id) => regionHistory(id, typeId))
  return mergeHistory(books.flat())
}

export async function addCharacter(): Promise<CharacterProfile> {
  return login()
}

export function hasStoredCharacters(): boolean {
  return readStore().accounts.length > 0
}

export function cachedCharacters(): CharacterProfile[] {
  return readStore().accounts.map((account) => account.profile)
}

export async function listCharacters(): Promise<CharacterProfile[]> {
  const store = readStore()
  if (store.accounts.length === 0) return []
  const profiles = await mapPool(store.accounts, 3, (account) => refreshAccount(account))
  writeStore(store)
  return profiles
}

export function removeCharacter(id: string): void {
  const store = readStore()
  store.accounts = store.accounts.filter((account) => account.profile.id !== id)
  writeStore(store)
}

export function reorderCharacters(ids: string[]): void {
  const store = readStore()
  const rank = new Map(ids.map((id, index) => [id, index]))
  store.accounts.sort((a, b) => (rank.get(a.profile.id) ?? ids.length) - (rank.get(b.profile.id) ?? ids.length))
  writeStore(store)
}

export type SkillRequirement = { typeId: number; name: string; level: number }
export type SkillDescriptionInfo = { description: string; requirements: SkillRequirement[] }

const skillDescriptionCache = new Map<number, SkillDescriptionInfo>()

/** Pares dogma: skill type id + nivel mínimo (hasta 6 requisitos). */
const SKILL_REQ_ATTRS: Array<{ skill: number; level: number }> = [
  { skill: 182, level: 277 },
  { skill: 183, level: 278 },
  { skill: 184, level: 279 },
  { skill: 1285, level: 1286 },
  { skill: 1289, level: 1287 },
  { skill: 1290, level: 1288 }
]

function cleanSkillDescription(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function parseSkillRequirements(
  attrs: Array<{ attribute_id: number; value: number }> | undefined
): Array<{ typeId: number; level: number }> {
  if (!attrs?.length) return []
  const byId = new Map(attrs.map((row) => [row.attribute_id, row.value]))
  const out: Array<{ typeId: number; level: number }> = []
  for (const pair of SKILL_REQ_ATTRS) {
    const typeId = Math.round(byId.get(pair.skill) ?? 0)
    const level = Math.round(byId.get(pair.level) ?? 0)
    if (typeId > 0 && level > 0) out.push({ typeId, level: Math.min(5, Math.max(1, level)) })
  }
  return out
}

export async function skillDescription(typeId: number): Promise<SkillDescriptionInfo> {
  const empty: SkillDescriptionInfo = { description: '', requirements: [] }
  if (!Number.isInteger(typeId) || typeId <= 0) return empty
  const cached = skillDescriptionCache.get(typeId)
  if (cached != null) return cached
  try {
    const row = await esi<{
      description?: string
      dogma_attributes?: Array<{ attribute_id: number; value: number }>
    }>(`/universe/types/${typeId}/?language=es`)
    const description = cleanSkillDescription(row.description ?? '')
    const rawReqs = parseSkillRequirements(row.dogma_attributes)
    const names = rawReqs.length > 0 ? await namesOf(rawReqs.map((r) => r.typeId)) : new Map<number, string>()
    const requirements: SkillRequirement[] = rawReqs.map((req) => ({
      typeId: req.typeId,
      name: names.get(req.typeId) ?? `Habilidad ${req.typeId}`,
      level: req.level
    }))
    const info = { description, requirements }
    skillDescriptionCache.set(typeId, info)
    return info
  } catch {
    skillDescriptionCache.set(typeId, empty)
    return empty
  }
}

type EsiBlueprint = {
  item_id: number
  type_id: number
  material_efficiency: number
  time_efficiency: number
  runs: number
}

type RawPlace = { systemId: number; regionId: number; placeName: string; structureTypeId: number | null; structure: boolean }

type StockBook = Map<number, Map<number, { qty: number; system: string }>>

type Bill = {
  productTypeId: number
  productName: string
  productQuantity: number
  materials: { typeId: number; name: string; quantity: number }[]
}

const systemNameCache = new Map<number, string>()
const rawPlaceCache = new Map<string, { at: number; place: RawPlace | null }>()
const billCache = new Map<number, { until: number; bill: Bill | null }>()
const industrySnapshotCache = new Map<number, { at: number; stock: StockBook; blueprints: IndustryBlueprint[]; efficiencyKnown: boolean; notice: string | null }>()

function blueprintTitle(name: string): string {
  return name.replace(/ blueprint$/i, '')
}

async function structureOrdersInSystem(
  characterId: number,
  systemId: number
): Promise<{ orders: Array<RawMarketOrder & { type_id: number }>; truncated: boolean }> {
  let token = ''
  try {
    token = await accessToken(characterId)
  } catch {
    return { orders: [], truncated: false }
  }
  const ids = await characterStructureIds(characterId, token)
  const located = (
    await mapPool(ids, 6, async (id) => {
      const info = await describeStructure(id, token)
      return info?.systemId === systemId ? { id, info } : null
    })
  ).filter((row): row is { id: number; info: StructureInfo } => row != null)
  const books = await mapPool(located, 4, (row) =>
    structureBook(row.id, row.info.systemId, token).catch(() => ({
      until: 0,
      orders: [] as StructureBook['orders'],
      truncated: false,
      denied: false,
      failed: true
    }))
  )
  return { orders: books.flatMap((book) => book.orders), truncated: books.some((book) => book.truncated) }
}

function lowestSell(rows: RawMarketOrder[], match: (row: RawMarketOrder) => boolean): number | null {
  let best: number | null = null
  for (const row of rows) {
    if (row.is_buy_order || row.volume_remain <= 0 || !match(row)) continue
    if (best == null || row.price < best) best = row.price
  }
  return best
}

function highestBuy(rows: RawMarketOrder[], match: (row: RawMarketOrder) => boolean): number | null {
  let best: number | null = null
  for (const row of rows) {
    if (row.is_buy_order !== true || row.volume_remain <= 0 || !match(row)) continue
    if (best == null || row.price > best) best = row.price
  }
  return best
}

async function rememberSystemNames(ids: number[]): Promise<void> {
  const missing = [...new Set(ids.filter((id) => id > 0 && !systemNameCache.has(id)))]
  if (missing.length === 0) return
  const names = await namesOf(missing)
  for (const id of missing) systemNameCache.set(id, names.get(id) ?? 'Sistema')
}

async function rawPlace(root: { kind: string; id: number }, token: string): Promise<RawPlace | null> {
  const key = `${root.kind}:${root.id}`
  const cached = rawPlaceCache.get(key)
  if (cached && (cached.place || Date.now() - cached.at < 5 * 60_000)) return cached.place
  let place: RawPlace | null = null
  try {
    if (root.kind === 'station') {
      const station = await esi<{ name: string; system_id: number }>(`/universe/stations/${root.id}/`)
      const regionId = await regionOfSystem(station.system_id)
      if (regionId) place = { systemId: station.system_id, regionId, placeName: station.name, structureTypeId: null, structure: false }
    } else if (root.kind === 'system') {
      const regionId = await regionOfSystem(root.id)
      if (regionId) place = { systemId: root.id, regionId, placeName: '', structureTypeId: null, structure: false }
    } else if (root.kind === 'structure') {
      const row = await optionalEsi<{ name?: string; solar_system_id?: number; type_id?: number }>(`/universe/structures/${root.id}/`, token)
      if (row?.solar_system_id) {
        const regionId = await regionOfSystem(row.solar_system_id)
        if (regionId) {
          place = {
            systemId: row.solar_system_id,
            regionId,
            placeName: row.name?.trim() || 'Estructura',
            structureTypeId: typeof row.type_id === 'number' ? row.type_id : null,
            structure: true
          }
        }
      }
    }
  } catch {
    place = null
  }
  rawPlaceCache.set(key, { at: Date.now(), place })
  return place
}

async function characterBlueprintIndex(characterId: number, token: string): Promise<Map<number, EsiBlueprint> | null> {
  const loadPage = async (page: number) => {
    const response = await fetch(`https://esi.evetech.net/latest/characters/${characterId}/blueprints/?page=${page}`, {
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
        'User-Agent': 'capsuleerOS/0.1'
      }
    })
    if (!response.ok) return { denied: true, rows: [] as EsiBlueprint[], pages: 1 }
    const body = (await response.json()) as EsiBlueprint[]
    return {
      denied: false,
      rows: Array.isArray(body) ? body : [],
      pages: Number(response.headers.get('x-pages') ?? '1') || 1
    }
  }
  const first = await loadPage(1)
  if (first.denied) return null
  const pageCount = Math.min(Math.max(first.pages, 1), 100)
  const rest =
    pageCount > 1
      ? await mapPool(
          Array.from({ length: pageCount - 1 }, (_, index) => index + 2),
          4,
          (page) => loadPage(page).catch(() => ({ denied: false, rows: [] as EsiBlueprint[], pages: 1 }))
        )
      : []
  const index = new Map<number, EsiBlueprint>()
  for (const row of [first.rows, ...rest.map((page) => page.rows)].flat()) {
    if (typeof row.item_id === 'number') index.set(row.item_id, row)
  }
  return index
}

async function manufacturingBill(typeId: number): Promise<Bill | null> {
  const cached = billCache.get(typeId)
  const now = Date.now()
  if (cached && cached.until > now) return cached.bill
  try {
    const response = await fetch(`https://www.fuzzwork.co.uk/blueprint/api/blueprint.php?typeid=${typeId}`, {
      headers: { Accept: 'application/json', 'User-Agent': 'capsuleerOS/0.1' }
    })
    if (!response.ok) throw new Error('bill')
    const data = (await response.json()) as {
      blueprintDetails?: { productTypeID?: number; productTypeName?: string; productQuantity?: number }
      activityMaterials?: Record<string, { typeid: number; name: string; quantity: number }[]>
    }
    const rows = data.activityMaterials?.['1']
    const productTypeId = data.blueprintDetails?.productTypeID
    if (!rows?.length || !productTypeId) {
      billCache.set(typeId, { until: now + 60_000, bill: null })
      return null
    }
    const bill: Bill = {
      productTypeId,
      productName: data.blueprintDetails?.productTypeName || `Tipo ${productTypeId}`,
      productQuantity:
        data.blueprintDetails?.productQuantity && data.blueprintDetails.productQuantity > 0
          ? data.blueprintDetails.productQuantity
          : 1,
      materials: rows
        .filter((row) => row.quantity > 0 && row.typeid > 0)
        .map((row) => ({ typeId: row.typeid, name: row.name, quantity: row.quantity }))
    }
    billCache.set(typeId, { until: now + 6 * 60 * 60 * 1000, bill })
    return bill
  } catch {
    billCache.set(typeId, { until: now + 60_000, bill: null })
    return null
  }
}

async function industrySnapshot(characterId: number) {
  const cached = industrySnapshotCache.get(characterId)
  if (cached && Date.now() - cached.at < 60_000) return cached
  const token = await accessToken(characterId)
  const [assets, bpIndex] = await Promise.all([
    characterAssets(characterId, token),
    characterBlueprintIndex(characterId, token)
  ])
  if (!assets) {
    return {
      at: 0,
      stock: new Map() as StockBook,
      blueprints: [] as IndustryBlueprint[],
      efficiencyKnown: false,
      notice: 'Sin permiso para leer los assets.'
    }
  }
  const names = await namesOf(assets.map((asset) => asset.type_id))
  const byItem = new Map<number, EsiAsset>()
  for (const asset of assets) {
    if (typeof asset.item_id === 'number') byItem.set(asset.item_id, asset)
  }
  const roots = new Map<string, { kind: string; id: number }>()
  for (const asset of assets) {
    const root = assetRoot(asset, byItem)
    roots.set(`${root.kind}:${root.id}`, root)
  }
  const resolved = new Map<string, RawPlace>()
  await mapPool([...roots.values()], 6, async (root) => {
    const place = await rawPlace(root, token)
    if (place) resolved.set(`${root.kind}:${root.id}`, place)
    return null
  })
  await rememberSystemNames([...resolved.values()].map((place) => place.systemId))
  for (const place of resolved.values()) {
    if (!place.placeName) place.placeName = systemNameCache.get(place.systemId) ?? 'Sistema'
  }

  const stock: StockBook = new Map()
  const blueprints: IndustryBlueprint[] = []

  for (const asset of assets) {
    const root = assetRoot(asset, byItem)
    const place = resolved.get(`${root.kind}:${root.id}`)
    if (!place) continue
    const system = systemNameCache.get(place.systemId) ?? 'Sistema'
    const typeName = names.get(asset.type_id) ?? ''
    const blueprint = typeName.endsWith(' Blueprint') || asset.is_blueprint_copy === true
    const qty = asset.quantity > 0 ? asset.quantity : 1
    if (!blueprint) {
      let bySystem = stock.get(asset.type_id)
      if (!bySystem) {
        bySystem = new Map()
        stock.set(asset.type_id, bySystem)
      }
      const current = bySystem.get(place.systemId)
      if (current) current.qty += qty
      else bySystem.set(place.systemId, { qty, system })
      continue
    }
    const record = typeof asset.item_id === 'number' ? bpIndex?.get(asset.item_id) : undefined
    const copy = record ? record.runs !== -1 : asset.is_blueprint_copy === true
    const meValue = record?.material_efficiency
    const teValue = record?.time_efficiency
    const me = typeof meValue === 'number' ? meValue : null
    const te = typeof teValue === 'number' ? teValue : null
    const runs = record && record.runs >= 0 ? record.runs : null
    const facility = facilityMaterialBonus(place.structureTypeId)
    const itemId = typeof asset.item_id === 'number' ? asset.item_id : blueprints.length
    blueprints.push({
      id: `${itemId}:${place.systemId}:${place.placeName}`,
      typeId: asset.type_id,
      name: blueprintTitle(typeName || `Tipo ${asset.type_id}`),
      copy,
      me,
      te,
      count: qty,
      runs,
      location: place.placeName,
      systemId: place.systemId,
      system,
      regionId: place.regionId,
      facility,
      structure: place.structure
    })
  }

  blueprints.sort(
    (a, b) =>
      a.system.localeCompare(b.system, 'es') ||
      a.location.localeCompare(b.location, 'es') ||
      a.name.localeCompare(b.name, 'es') ||
      Number(a.copy) - Number(b.copy) ||
      (a.me ?? -1) - (b.me ?? -1) ||
      (a.te ?? -1) - (b.te ?? -1)
  )

  const snapshot = {
    at: Date.now(),
    stock,
    blueprints,
    efficiencyKnown: bpIndex != null,
    notice: bpIndex == null ? 'Actualiza los permisos del personaje para leer el ME. Mientras tanto el coste usa ME 0.' : null
  }
  industrySnapshotCache.set(characterId, snapshot)
  return snapshot
}

export async function listIndustry(characterId: number): Promise<IndustryCatalog> {
  if (!Number.isInteger(characterId) || characterId <= 0) {
    return { blueprints: [], efficiencyKnown: false, notice: 'Personaje no válido.' }
  }
  try {
    const snapshot = await industrySnapshot(characterId)
    return {
      blueprints: snapshot.blueprints,
      efficiencyKnown: snapshot.efficiencyKnown,
      notice: snapshot.notice
    }
  } catch {
    return { blueprints: [], efficiencyKnown: false, notice: 'No se pudo leer el inventario.' }
  }
}

export async function quoteIndustry(
  characterId: number,
  typeId: number,
  systemId: number,
  me: number | null,
  hubId: string
): Promise<IndustryQuote> {
  const hub = tradeHub(hubId)
  const empty: IndustryQuote = {
    manufacturable: false,
    notice: 'No se ha podido leer la lista de materiales.',
    productTypeId: 0,
    productName: '',
    productQuantity: 1,
    me: null,
    materials: [],
    productReferencePrice: null,
    productLocalPrice: null,
    productReferenceBuyPrice: null,
    productLocalBuyPrice: null,
    referenceName: hub.name
  }
  if (!Number.isInteger(characterId) || characterId <= 0 || !Number.isInteger(typeId) || typeId <= 0) return empty
  const level = me != null && Number.isFinite(me) ? Math.min(20, Math.max(0, Math.round(me))) : null
  const bill = await manufacturingBill(typeId)
  if (!bill) {
    return { ...empty, me: level, notice: 'Este plano no tiene una fabricación.' }
  }
  let stock: StockBook = new Map()
  try {
    stock = (await industrySnapshot(characterId)).stock
  } catch {
    stock = new Map()
  }
  const localRegion = systemId > 0 ? await regionOfSystem(systemId) : null
  const referenceRegion = (await regionOfSystem(hub.systemId)) ?? hub.regionId
  const structures =
    systemId > 0
      ? await structureOrdersInSystem(characterId, systemId).catch(() => ({ orders: [], truncated: false }))
      : { orders: [], truncated: false }
  const structureRows = structures.orders
  const typeIds = [bill.productTypeId, ...bill.materials.map((row) => row.typeId)]
  const prices = new Map<number, { reference: number | null; local: number | null; referenceBuy: number | null; localBuy: number | null }>()
  await mapPool(typeIds, 6, async (id) => {
    const referenceBook = await regionOrders(referenceRegion, id).catch(() => ({ rows: [] as RawMarketOrder[] }))
    const localBook =
      localRegion && localRegion !== referenceRegion
        ? await regionOrders(localRegion, id).catch(() => ({ rows: [] as RawMarketOrder[] }))
        : localRegion
          ? referenceBook
          : null
    const localRows = [
      ...(localBook?.rows ?? []),
      ...structureRows.filter((row) => row.type_id === id)
    ]
    prices.set(id, {
      reference: lowestSell(referenceBook.rows, (row) => row.location_id === hub.stationId),
      local: systemId > 0 ? lowestSell(localRows, (row) => row.system_id === systemId) : null,
      referenceBuy: highestBuy(referenceBook.rows, (row) => row.location_id === hub.stationId),
      localBuy: systemId > 0 ? highestBuy(localRows, (row) => row.system_id === systemId) : null
    })
    return null
  })
  const product = prices.get(bill.productTypeId)
  return {
    manufacturable: true,
    notice: null,
    productTypeId: bill.productTypeId,
    productName: bill.productName,
    productQuantity: bill.productQuantity,
    me: level,
    referenceName: hub.name,
    productReferencePrice: product?.reference ?? null,
    productLocalPrice: product?.local ?? null,
    productReferenceBuyPrice: product?.referenceBuy ?? null,
    productLocalBuyPrice: product?.localBuy ?? null,
    materials: bill.materials.map((row) => {
      const bySystem = stock.get(row.typeId)
      const ownedHere = bySystem?.get(systemId)?.qty ?? 0
      const elsewhere = [...(bySystem?.entries() ?? [])]
        .filter(([id, entry]) => id !== systemId && entry.qty > 0)
        .map(([, entry]) => entry)
        .sort((a, b) => b.qty - a.qty || a.system.localeCompare(b.system, 'es'))
        .slice(0, 8)
      const price = prices.get(row.typeId)
      return {
        typeId: row.typeId,
        name: row.name,
        base: row.quantity,
        ownedHere,
        elsewhere,
        referencePrice: price?.reference ?? null,
        localPrice: price?.local ?? null
      }
    })
  }
}

const HUB_DEPTH_ROWS = 5

function depthBook(rows: RawMarketOrder[], truncated: boolean): IndustryDepth {
  const live = rows.filter((row) => row.volume_remain > 0)
  const sells = live
    .filter((row) => row.is_buy_order !== true)
    .sort((a, b) => a.price - b.price || b.volume_remain - a.volume_remain)
  const buys = live
    .filter((row) => row.is_buy_order === true)
    .sort((a, b) => b.price - a.price || b.volume_remain - a.volume_remain)
  const pack = (side: RawMarketOrder[]) => side.slice(0, HUB_DEPTH_ROWS).map((row) => ({ price: row.price, volume: row.volume_remain }))
  return {
    sells: pack(sells),
    buys: pack(buys),
    sellCount: sells.length,
    buyCount: buys.length,
    sellVolume: sells.reduce((sum, row) => sum + row.volume_remain, 0),
    buyVolume: buys.reduce((sum, row) => sum + row.volume_remain, 0),
    truncated
  }
}

export async function hubDepth(typeId: number, hubId: string): Promise<IndustryDepth> {
  const hub = tradeHub(hubId)
  const book = await regionOrders(hub.regionId, typeId).catch(() => ({
    rows: [] as RawMarketOrder[],
    truncated: false,
    until: 0
  }))
  return depthBook(
    book.rows.filter((row) => row.location_id === hub.stationId),
    book.truncated
  )
}

export async function systemDepth(characterId: number, typeId: number, systemId: number, regionHint = 0): Promise<IndustryDepth> {
  const regionId = (systemId > 0 ? await regionOfSystem(systemId) : null) ?? (regionHint > 0 ? regionHint : null)
  const [book, structures] = await Promise.all([
    regionId
      ? regionOrders(regionId, typeId).catch(() => ({ rows: [] as RawMarketOrder[], truncated: false, until: 0 }))
      : Promise.resolve({ rows: [] as RawMarketOrder[], truncated: false, until: 0 }),
    characterId > 0 && systemId > 0
      ? structureOrdersInSystem(characterId, systemId).catch(() => ({ orders: [], truncated: false }))
      : Promise.resolve({ orders: [], truncated: false })
  ])
  return depthBook(
    [...book.rows.filter((row) => row.system_id === systemId), ...structures.orders.filter((row) => row.type_id === typeId)],
    book.truncated || structures.truncated
  )
}

const USER_AGENT = 'capsuleerOS/0.3.0 (https://github.com/tutanra/capsuleerOS)'
const ZKILL_CACHE_MS = 10 * 60_000
const ZKILL_GAP_MS = 150
const ZKILL_PAGE_CAP = 20_000

type ZkillMonth = {
  year?: number
  month?: number
  shipsDestroyed?: number
  shipsLost?: number
  iskDestroyed?: number
  iskLost?: number
}

type ZkillGroup = {
  groupID?: number
  shipsDestroyed?: number
  shipsLost?: number
}

type ZkillTopRow = {
  kills?: number
  isk?: number
  characterID?: number
  corporationID?: number
  shipTypeID?: number
}

type ZkillTopList = {
  type?: string
  data?: ZkillTopRow[]
}

type ZkillStats = {
  shipsDestroyed?: number
  shipsLost?: number
  iskDestroyed?: number
  iskLost?: number
  months?: Record<string, ZkillMonth>
  groups?: Record<string, ZkillGroup>
  topAllTime?: ZkillTopList[]
  info?: { id?: number; name?: string }
  error?: string
}

type ZkillMail = {
  killmail_id?: number
  killmail_time?: string
  solar_system_id?: number
  victim?: { character_id?: number; corporation_id?: number; alliance_id?: number; ship_type_id?: number }
  attackers?: Array<{
    character_id?: number
    corporation_id?: number
    alliance_id?: number
    ship_type_id?: number
    final_blow?: boolean
  }>
  zkb?: { totalValue?: number; solo?: boolean; labels?: string[] }
}

const zkillCache = new Map<string, { until: number; data: ZkillStats }>()
const zkillFeedCache = new Map<string, { until: number; data: ZkillMail[] }>()
const completeMailCache = new Map<string, { until: number; mails: ZkillMail[] }>()
let zkillNextAt = 0
let zkillBlockedUntil = 0
let zkillPumping = false
let killFetchEpoch = 0
const zkillWaiters: Array<{ patient: boolean; resolve: (allowed: boolean) => void }> = []

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function zkillRetryMs(response: Response, attempt: number): number {
  const retryAfter = Number(response.headers.get('retry-after'))
  if (Number.isFinite(retryAfter) && retryAfter > 0) return retryAfter * 1000
  return 1200 * (attempt + 1)
}

function markZkillBlocked(waitMs: number): void {
  zkillBlockedUntil = Math.max(zkillBlockedUntil, Date.now() + Math.max(waitMs, 1000))
}

function zkillBlocked(): boolean {
  return zkillBlockedUntil > Date.now()
}

function beginKillFetch(): number {
  killFetchEpoch += 1
  return killFetchEpoch
}

function killFetchCurrent(epoch: number): boolean {
  return epoch === killFetchEpoch
}

async function pumpZkillQueue(): Promise<void> {
  if (zkillPumping) return
  zkillPumping = true
  while (zkillWaiters.length > 0) {
    const impatient = zkillWaiters.findIndex((waiter) => !waiter.patient)
    if (impatient < 0 && zkillBlocked()) {
      await sleep(Math.min(250, Math.max(50, zkillBlockedUntil - Date.now())))
      continue
    }
    const waiter = zkillWaiters.splice(impatient >= 0 ? impatient : 0, 1)[0]!
    let allowed = true
    if (!waiter.patient && zkillBlocked()) {
      allowed = false
    } else {
      const wait = Math.max(0, zkillNextAt - Date.now())
      if (wait > 0) await sleep(wait)
      if (!waiter.patient && zkillBlocked()) allowed = false
      else zkillNextAt = Date.now() + ZKILL_GAP_MS
    }
    waiter.resolve(allowed)
  }
  zkillPumping = false
}

function waitForZkillSlot(patient: boolean): Promise<boolean> {
  return new Promise((resolve) => {
    zkillWaiters.push({ patient, resolve })
    void pumpZkillQueue()
  })
}
const systemInfoCache = new Map<number, { name: string; security: number } | null>()
const groupInfoCache = new Map<number, { name: string; categoryId: number } | null>()
const marketTypeByName = new Map(marketTypes.map((type) => [type.name.toLocaleLowerCase('en'), type]))
const marketTypeById = new Map(marketTypes.map((type) => [type.id, type.name]))

function emptyKillPeriod(): KillStatsPeriod {
  return { shipsDestroyed: 0, shipsLost: 0, iskDestroyed: 0, iskLost: 0 }
}

function killPeriod(row: {
  shipsDestroyed?: number
  shipsLost?: number
  iskDestroyed?: number
  iskLost?: number
} | null | undefined): KillStatsPeriod {
  return {
    shipsDestroyed: row?.shipsDestroyed ?? 0,
    shipsLost: row?.shipsLost ?? 0,
    iskDestroyed: row?.iskDestroyed ?? 0,
    iskLost: row?.iskLost ?? 0
  }
}

function currentMonthKey(): { key: string; label: string; year: number; month: number; yearLabel: string } {
  const now = new Date()
  const year = now.getUTCFullYear()
  const month = now.getUTCMonth() + 1
  const label = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(now)
  return { key: `${year}${String(month).padStart(2, '0')}`, label, year, month, yearLabel: String(year) }
}

function addKillPeriod(left: KillStatsPeriod, right: KillStatsPeriod): KillStatsPeriod {
  return {
    shipsDestroyed: left.shipsDestroyed + right.shipsDestroyed,
    shipsLost: left.shipsLost + right.shipsLost,
    iskDestroyed: left.iskDestroyed + right.iskDestroyed,
    iskLost: left.iskLost + right.iskLost
  }
}

function scaleKillPeriod(period: KillStatsPeriod, factor: number): KillStatsPeriod {
  return {
    shipsDestroyed: Math.round(period.shipsDestroyed * factor),
    shipsLost: Math.round(period.shipsLost * factor),
    iskDestroyed: period.iskDestroyed * factor,
    iskLost: period.iskLost * factor
  }
}

function yearPeriod(stats: ZkillStats | null, year: number): KillStatsPeriod {
  if (!stats?.months) return emptyKillPeriod()
  const prefix = String(year)
  return Object.entries(stats.months).reduce((total, [key, row]) => {
    if (!key.startsWith(prefix)) return total
    return addKillPeriod(total, killPeriod(row))
  }, emptyKillPeriod())
}

function days30FromMonths(stats: ZkillStats | null): KillStatsPeriod {
  if (!stats?.months) return emptyKillPeriod()
  const now = Date.now()
  const start = now - 30 * 24 * 60 * 60 * 1000
  let total = emptyKillPeriod()
  for (const [key, row] of Object.entries(stats.months)) {
    const year = Number(key.slice(0, 4))
    const month = Number(key.slice(4))
    if (!year || !month) continue
    const monthStart = Date.UTC(year, month - 1, 1)
    const monthEnd = Date.UTC(year, month, 1)
    const overlapStart = Math.max(start, monthStart)
    const overlapEnd = Math.min(now, monthEnd)
    if (overlapEnd <= overlapStart) continue
    const factor = (overlapEnd - overlapStart) / (monthEnd - monthStart)
    total = addKillPeriod(total, factor >= 0.999 ? killPeriod(row) : scaleKillPeriod(killPeriod(row), factor))
  }
  return total
}

function mailTime(mail: ZkillMail): number {
  const time = Date.parse(mail.killmail_time ?? '')
  return Number.isFinite(time) ? time : 0
}

function mailIsLoss(mail: ZkillMail, kind: KillEntityKind, entityId: number): boolean {
  if (kind === 'character') return mail.victim?.character_id === entityId
  if (kind === 'corporation') return mail.victim?.corporation_id === entityId
  return mail.victim?.alliance_id === entityId
}

function statsFromMails(mails: ZkillMail[], kind: KillEntityKind, entityId: number): KillStatsPeriod {
  const total = emptyKillPeriod()
  for (const mail of mails) {
    const value = mail.zkb?.totalValue ?? 0
    if (mailIsLoss(mail, kind, entityId)) {
      total.shipsLost += 1
      total.iskLost += value
    } else {
      total.shipsDestroyed += 1
      total.iskDestroyed += value
    }
  }
  return total
}

function monthFeedPath(
  sidePath: string,
  kind: KillEntityKind,
  entityId: number,
  year: number,
  month: number,
  page = 1
): string {
  const pagePath = page > 1 ? `page/${page}/` : ''
  return `${sidePath}${entityPath(kind)}/${entityId}/year/${year}/month/${month}/${pagePath}`
}

function mergeMails(chunks: Array<ZkillMail[] | null | undefined>): ZkillMail[] {
  const seen = new Set<number>()
  const mails: ZkillMail[] = []
  for (const chunk of chunks) {
    if (!chunk) continue
    for (const mail of chunk) {
      const id = mail.killmail_id ?? 0
      if (id > 0 && seen.has(id)) continue
      if (id > 0) seen.add(id)
      mails.push(mail)
    }
  }
  return mails
}

function monthsCoveringDays30(): Array<{ year: number; month: number }> {
  const now = new Date()
  const start = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)
  const months: Array<{ year: number; month: number }> = []
  const cursor = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1))
  const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)
  while (cursor.getTime() <= end) {
    months.push({ year: cursor.getUTCFullYear(), month: cursor.getUTCMonth() + 1 })
    cursor.setUTCMonth(cursor.getUTCMonth() + 1)
  }
  return months
}

function monthMailEstimate(
  stats: ZkillStats | null,
  year: number,
  month: number,
  sidePath: string
): number | undefined {
  if (sidePath !== '' && sidePath !== 'kills/' && sidePath !== 'losses/') return undefined
  const row = stats?.months?.[`${year}${String(month).padStart(2, '0')}`]
  if (!row) return undefined
  const destroyed = row.shipsDestroyed ?? 0
  const lost = row.shipsLost ?? 0
  if (sidePath === 'kills/') return destroyed
  if (sidePath === 'losses/') return lost
  return destroyed + lost
}

function slicePrefixes(sidePath: string): string[] {
  if (sidePath === '') return ['kills/', 'losses/']
  if (sidePath === 'kills/' || sidePath === 'losses/') {
    return ['highsec/', 'lowsec/', 'nullsec/', 'w-space/', 'abyssal/', 'label/loc:pochven/'].map((space) => `${sidePath}${space}`)
  }
  if (sidePath.includes('/npc/')) return []
  return [`${sidePath}npc/0/`, `${sidePath}npc/1/`]
}

async function loadMonthPages(
  sidePath: string,
  kind: KillEntityKind,
  entityId: number,
  year: number,
  month: number,
  maxPages: number,
  patient = false,
  epoch = 0
): Promise<{ mails: ZkillMail[]; complete: boolean } | null> {
  const mails: ZkillMail[] = []
  const pageLimit = Math.min(maxPages, 100)
  for (let page = 1; page <= pageLimit; page += 1) {
    if (epoch && !killFetchCurrent(epoch)) return { mails, complete: false }
    const chunk = await zkillMails(monthFeedPath(sidePath, kind, entityId, year, month, page), patient)
    if (!chunk) return page === 1 ? null : { mails, complete: false }
    mails.push(...chunk)
    if (chunk.length < 200) return { mails, complete: true }
  }
  return { mails, complete: false }
}

async function loadMonthSlice(
  sidePath: string,
  kind: KillEntityKind,
  entityId: number,
  year: number,
  month: number,
  patient = false,
  estimate?: number,
  stats: ZkillStats | null = null,
  epoch = 0
): Promise<{ mails: ZkillMail[]; complete: boolean } | null> {
  if (epoch && !killFetchCurrent(epoch)) return { mails: [], complete: false }
  const prefixes = slicePrefixes(sidePath)
  if (estimate != null && estimate > ZKILL_PAGE_CAP && prefixes.length > 0) {
    const parts = await mapPool(prefixes, 1, (prefix) =>
      loadMonthSlice(prefix, kind, entityId, year, month, patient, monthMailEstimate(stats, year, month, prefix), stats, epoch)
    )
    if (parts.every((part) => !part)) return null
    return {
      mails: mergeMails(parts.map((part) => part?.mails)),
      complete: parts.every((part) => part?.complete)
    }
  }
  const loaded = await loadMonthPages(sidePath, kind, entityId, year, month, 100, patient, epoch)
  if (!loaded || loaded.complete) return loaded
  if (prefixes.length === 0) return loaded
  const parts = await mapPool(prefixes, 1, (prefix) =>
    loadMonthSlice(prefix, kind, entityId, year, month, patient, monthMailEstimate(stats, year, month, prefix), stats, epoch)
  )
  if (parts.every((part) => !part)) return loaded
  return {
    mails: mergeMails([loaded.mails, ...parts.map((part) => part?.mails)]),
    complete: parts.every((part) => part?.complete)
  }
}

async function loadMonthMails(
  sidePath: string,
  kind: KillEntityKind,
  entityId: number,
  year: number,
  month: number,
  maxPages: number,
  patient = false,
  estimate?: number,
  stats: ZkillStats | null = null,
  epoch = 0
): Promise<{ mails: ZkillMail[]; complete: boolean } | null> {
  if (epoch && !killFetchCurrent(epoch)) return { mails: [], complete: false }
  if (maxPages >= 100 && estimate != null && estimate > ZKILL_PAGE_CAP) {
    return loadMonthSlice(sidePath, kind, entityId, year, month, patient, estimate, stats, epoch)
  }
  const loaded = await loadMonthPages(sidePath, kind, entityId, year, month, maxPages, patient, epoch)
  if (!loaded || loaded.complete || maxPages < 100) return loaded
  return loadMonthSlice(sidePath, kind, entityId, year, month, patient, estimate, stats, epoch)
}

async function days30Stats(
  kind: KillEntityKind,
  entityId: number,
  stats: ZkillStats | null
): Promise<KillStatsPeriod> {
  const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000
  const collected: ZkillMail[] = []
  let complete = true
  for (const slot of monthsCoveringDays30().reverse()) {
    const loaded = await loadMonthMails('', kind, entityId, slot.year, slot.month, 8)
    if (!loaded) return days30FromMonths(stats)
    collected.push(...loaded.mails)
    const oldest = loaded.mails.reduce((min, mail) => Math.min(min, mailTime(mail) || min), Number.POSITIVE_INFINITY)
    if (loaded.complete || (loaded.mails.length > 0 && oldest < cutoff)) continue
    complete = false
    break
  }
  if (!complete) return days30FromMonths(stats)
  return statsFromMails(
    collected.filter((mail) => mailTime(mail) >= cutoff),
    kind,
    entityId
  )
}

async function loadPeriodMails(
  kind: KillEntityKind,
  entityId: number,
  side: KillSide,
  period: KillPeriod
): Promise<ZkillMail[] | null> {
  const month = currentMonthKey()
  const sidePath = side === 'all' ? '' : `${side}/`
  if (period === 'month') {
    return zkillMails(monthFeedPath(sidePath, kind, entityId, month.year, month.month))
  }
  if (period === 'allTime') {
    return zkillMails(`${sidePath}${entityPath(kind)}/${entityId}/`)
  }
  if (period === 'year') {
    const collected: ZkillMail[] = []
    for (let slot = month.month; slot >= 1; slot -= 1) {
      const chunk = await zkillMails(monthFeedPath(sidePath, kind, entityId, month.year, slot))
      if (!chunk) return collected.length > 0 ? collected : null
      collected.push(...chunk)
      if (collected.length >= 80) break
    }
    return collected
  }
  const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000
  const collected: ZkillMail[] = []
  for (const slot of monthsCoveringDays30().reverse()) {
    const chunk = await zkillMails(monthFeedPath(sidePath, kind, entityId, slot.year, slot.month))
    if (!chunk) return collected.length > 0 ? collected : null
    collected.push(...chunk.filter((mail) => mailTime(mail) >= cutoff))
    if (collected.length >= 80) break
    const oldest = chunk.reduce((min, mail) => Math.min(min, mailTime(mail) || min), Number.POSITIVE_INFINITY)
    if (chunk.length < 200 || oldest < cutoff) continue
    break
  }
  return collected.sort((a, b) => mailTime(b) - mailTime(a))
}

function emptyTops(): {
  topCharacters: KillTopEntry[]
  topCorporations: KillTopEntry[]
  topShips: KillTopEntry[]
  topShipsUsed: KillTopEntry[]
} {
  return { topCharacters: [], topCorporations: [], topShips: [], topShipsUsed: [] }
}

function addTop(map: Map<number, { kills: number; isk: number }>, id: number | undefined, isk: number): void {
  if (!id || id <= 0) return
  const current = map.get(id)
  if (current) {
    current.kills += 1
    current.isk += isk
  } else {
    map.set(id, { kills: 1, isk })
  }
}

function rankedTops(map: Map<number, { kills: number; isk: number }>, limit = 100): Array<{ id: number; kills: number; isk: number }> {
  return [...map.entries()]
    .map(([id, row]) => ({ id, kills: row.kills, isk: row.isk }))
    .sort((a, b) => b.kills - a.kills || b.isk - a.isk)
    .slice(0, limit)
}

const UNKNOWN_SHIP_TYPE_ID = 0

function addUsedShip(map: Map<number, { kills: number; isk: number }>, shipTypeId: number | undefined, isk: number): void {
  const id = shipTypeId && shipTypeId > 0 ? shipTypeId : UNKNOWN_SHIP_TYPE_ID
  const current = map.get(id)
  if (current) {
    current.kills += 1
    current.isk += isk
  } else {
    map.set(id, { kills: 1, isk })
  }
}

async function namedTopEntries(
  rows: Array<{ id: number; kills: number; isk: number }>,
  fallback: string
): Promise<KillTopEntry[]> {
  const names = await namesOf(rows.map((row) => row.id).filter((id) => id > 0))
  return rows.map((row) => ({
    ...row,
    name:
      row.id === UNKNOWN_SHIP_TYPE_ID
        ? 'Nave desconocida'
        : (marketTypeById.get(row.id) ?? names.get(row.id) ?? `${fallback} ${row.id}`)
  }))
}

function periodMonthSlots(period: KillPeriod): Array<{ year: number; month: number }> {
  const current = currentMonthKey()
  if (period === 'month') return [{ year: current.year, month: current.month }]
  if (period === 'year') {
    return Array.from({ length: current.month }, (_, index) => ({ year: current.year, month: index + 1 }))
  }
  if (period === 'days30') return monthsCoveringDays30()
  return []
}

function monthSlotsFromStats(stats: ZkillStats | null): Array<{ year: number; month: number }> {
  return Object.keys(stats?.months ?? {})
    .map((key) => ({ year: Number(key.slice(0, 4)), month: Number(key.slice(4)) }))
    .filter((slot) => slot.year > 0 && slot.month >= 1 && slot.month <= 12)
    .sort((a, b) => a.year - b.year || a.month - b.month)
}

async function loadCompletePeriodMails(
  kind: KillEntityKind,
  entityId: number,
  side: KillSide,
  period: KillPeriod,
  epoch: number,
  onMails?: (mails: ZkillMail[]) => Promise<void>
): Promise<ZkillMail[]> {
  const cacheKey = `${kind}:${entityId}:${side}:${period}`
  const cached = completeMailCache.get(cacheKey)
  if (cached && cached.until > Date.now()) {
    if (onMails) await onMails(cached.mails)
    return cached.mails
  }
  const sidePath = side === 'all' ? '' : `${side}/`
  const cutoff = period === 'days30' ? Date.now() - 30 * 24 * 60 * 60 * 1000 : 0
  const stats = await zkillStats(entityPath(kind), entityId, true)
  let slots = period === 'allTime' ? monthSlotsFromStats(stats) : periodMonthSlots(period)
  if (period === 'allTime' && kind === 'alliance' && slots.length > 24) slots = slots.slice(-24)
  const chunks: Array<{ mails: ZkillMail[]; complete: boolean } | null> = []
  const seen = new Set<number>()
  const mails: ZkillMail[] = []
  for (const slot of slots) {
    if (!killFetchCurrent(epoch)) return mails
    const chunk = await loadMonthMails(
      sidePath,
      kind,
      entityId,
      slot.year,
      slot.month,
      100,
      true,
      monthMailEstimate(stats, slot.year, slot.month, sidePath),
      stats,
      epoch
    )
    chunks.push(chunk)
    if (!chunk) continue
    for (const mail of chunk.mails) {
      const id = mail.killmail_id ?? 0
      if (id > 0 && seen.has(id)) continue
      if (cutoff && mailTime(mail) < cutoff) continue
      if (id > 0) seen.add(id)
      mails.push(mail)
    }
    if (onMails && killFetchCurrent(epoch)) await onMails(mails)
  }
  if (chunks.length > 0 && chunks.every((chunk) => chunk?.complete)) {
    completeMailCache.set(cacheKey, { until: Date.now() + ZKILL_CACHE_MS, mails })
  }
  return mails
}

function memberCharacterTops(
  mails: ZkillMail[],
  kind: KillEntityKind,
  entityId: number,
  side: KillSide
): Array<{ id: number; kills: number; isk: number }> {
  const map = new Map<number, { kills: number; isk: number }>()
  for (const mail of mails) {
    const value = mail.zkb?.totalValue ?? 0
    const loss = mailIsLoss(mail, kind, entityId)
    if (side === 'losses') {
      if (!loss) continue
      addTop(map, mail.victim?.character_id, value)
      continue
    }
    if (loss) continue
    const seen = new Set<number>()
    for (const attacker of mail.attackers ?? []) {
      const member =
        kind === 'corporation'
          ? attacker.corporation_id === entityId
          : kind === 'alliance'
            ? attacker.alliance_id === entityId
            : attacker.character_id === entityId
      const id = attacker.character_id
      if (!member || !id || seen.has(id)) continue
      seen.add(id)
      addTop(map, id, value)
    }
  }
  return rankedTops(map, Number.POSITIVE_INFINITY)
}

function characterPeriodScore(
  stats: ZkillStats | null,
  period: KillPeriod,
  side: KillSide
): { kills: number; isk: number } {
  const month = currentMonthKey()
  const row =
    period === 'month'
      ? killPeriod(stats?.months?.[month.key])
      : period === 'year'
        ? yearPeriod(stats, month.year)
        : period === 'days30'
          ? days30FromMonths(stats)
          : killPeriod(stats)
  if (side === 'losses') return { kills: row.shipsLost, isk: row.iskLost }
  return { kills: row.shipsDestroyed, isk: row.iskDestroyed }
}

async function alliancePeriodCharacterTops(
  allianceId: number,
  characterId: number,
  side: KillSide,
  period: KillPeriod
): Promise<Array<{ id: number; kills: number; isk: number }>> {
  const stats = await zkillStats('allianceID', allianceId)
  const ids = [
    ...new Set([
      characterId,
      ...topRows(stats, 'character', (row) => row.characterID, 100).map((row) => row.id)
    ])
  ].filter((id) => id > 0)
  const rows = await mapPool(ids, 1, async (id) => {
    const score = characterPeriodScore(await zkillStats('characterID', id, true), period, side)
    return { id, ...score }
  })
  return rows.filter((row) => row.kills > 0).sort((a, b) => b.kills - a.kills || b.isk - a.isk).slice(0, 100)
}

async function periodTopCharacters(
  kind: KillEntityKind,
  entityId: number,
  characterId: number,
  side: KillSide,
  period: KillPeriod,
  mails: ZkillMail[]
): Promise<KillTopEntry[]> {
  if (kind === 'character') return []
  if (kind === 'alliance' && period !== 'allTime') {
    return namedTopEntries(await alliancePeriodCharacterTops(entityId, characterId, side, period), 'Piloto')
  }
  return namedTopEntries(memberCharacterTops(mails, kind, entityId, side), 'Piloto')
}

function entityKillShip(mail: ZkillMail, kind: KillEntityKind, entityId: number): number | undefined {
  if (kind === 'character') {
    return mail.attackers?.find((row) => row.character_id === entityId)?.ship_type_id
  }
  const members = (mail.attackers ?? []).filter((row) =>
    kind === 'corporation' ? row.corporation_id === entityId : row.alliance_id === entityId
  )
  return (
    members.find((row) => row.final_blow && row.ship_type_id)?.ship_type_id ??
    members.find((row) => row.ship_type_id)?.ship_type_id ??
    members[0]?.ship_type_id
  )
}

function characterCorporationTops(
  mails: ZkillMail[],
  characterId: number,
  side: KillSide
): Array<{ id: number; kills: number; isk: number }> {
  const map = new Map<number, { kills: number; isk: number }>()
  for (const mail of mails) {
    const value = mail.zkb?.totalValue ?? 0
    const loss = mail.victim?.character_id === characterId
    if (side === 'losses') {
      if (!loss) continue
      addTop(map, mail.victim?.corporation_id, value)
      continue
    }
    if (loss) continue
    const attacker = mail.attackers?.find((row) => row.character_id === characterId)
    addTop(map, attacker?.corporation_id, value)
  }
  return rankedTops(map)
}

function allianceCorporationTops(
  mails: ZkillMail[],
  allianceId: number,
  side: KillSide
): Array<{ id: number; kills: number; isk: number }> {
  const map = new Map<number, { kills: number; isk: number }>()
  for (const mail of mails) {
    const value = mail.zkb?.totalValue ?? 0
    const loss = mail.victim?.alliance_id === allianceId
    if (side === 'losses') {
      if (!loss) continue
      const blow = mail.attackers?.find((row) => row.final_blow)
      addTop(map, blow?.corporation_id, value)
      continue
    }
    if (loss) continue
    addTop(map, mail.victim?.corporation_id, value)
  }
  return rankedTops(map, Number.POSITIVE_INFINITY)
}

async function periodTopCorporations(
  kind: KillEntityKind,
  entityId: number,
  characterId: number,
  side: KillSide,
  period: KillPeriod,
  mails: ZkillMail[]
): Promise<KillTopEntry[]> {
  if (kind === 'character') {
    if (period === 'allTime') return []
    return namedTopEntries(characterCorporationTops(mails, characterId, side), 'Corporación')
  }
  if (kind !== 'alliance') return []
  return namedTopEntries(allianceCorporationTops(mails, entityId, side), 'Corporación')
}

function entityDestroyedShipTops(
  mails: ZkillMail[],
  kind: KillEntityKind,
  entityId: number,
  side: KillSide
): Array<{ id: number; kills: number; isk: number }> {
  const map = new Map<number, { kills: number; isk: number }>()
  for (const mail of mails) {
    const loss = mailIsLoss(mail, kind, entityId)
    if (side === 'losses') {
      if (!loss) continue
    } else if (loss) {
      continue
    }
    addTop(map, mail.victim?.ship_type_id, mail.zkb?.totalValue ?? 0)
  }
  return rankedTops(map, Number.POSITIVE_INFINITY)
}

function entityUsedShipTops(
  mails: ZkillMail[],
  kind: KillEntityKind,
  entityId: number,
  side: KillSide
): Array<{ id: number; kills: number; isk: number }> {
  const map = new Map<number, { kills: number; isk: number }>()
  for (const mail of mails) {
    const value = mail.zkb?.totalValue ?? 0
    const loss = mailIsLoss(mail, kind, entityId)
    if (side === 'losses') {
      if (!loss) continue
      addUsedShip(map, mail.victim?.ship_type_id, value)
      continue
    }
    if (loss) continue
    addUsedShip(map, entityKillShip(mail, kind, entityId), value)
  }
  return rankedTops(map, Number.POSITIVE_INFINITY)
}

async function periodShipTops(
  kind: KillEntityKind,
  entityId: number,
  side: KillSide,
  mails: ZkillMail[]
): Promise<{ topShips: KillTopEntry[]; topShipsUsed: KillTopEntry[] }> {
  const [topShips, topShipsUsed] = await Promise.all([
    namedTopEntries(entityDestroyedShipTops(mails, kind, entityId, side), 'Nave'),
    namedTopEntries(entityUsedShipTops(mails, kind, entityId, side), 'Nave')
  ])
  return { topShips, topShipsUsed }
}

function emptyFeedNotice(period: KillPeriod): string {
  if (period === 'month') return 'No hay killmails este mes.'
  if (period === 'year') return 'No hay killmails este año.'
  if (period === 'days30') return 'No hay killmails en los últimos 30 días.'
  return 'No hay killmails recientes.'
}

function isKillPeriod(value: string): value is KillPeriod {
  return value === 'allTime' || value === 'days30' || value === 'month' || value === 'year'
}

async function zkillStats(
  entityType: 'characterID' | 'corporationID' | 'allianceID',
  entityId: number,
  patient = false
): Promise<ZkillStats | null> {
  const key = `${entityType}:${entityId}`
  const cached = zkillCache.get(key)
  if (cached && cached.until > Date.now()) return cached.data
  const attempts = patient ? 4 : 2
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const allowed = await waitForZkillSlot(patient)
    if (!allowed) return cached?.data ?? null
    try {
      const response = await fetch(`https://zkillboard.com/api/stats/${entityType}/${entityId}/`, {
        headers: { Accept: 'application/json', 'Accept-Encoding': 'gzip', 'User-Agent': USER_AGENT }
      })
      if (response.status === 429) {
        markZkillBlocked(zkillRetryMs(response, attempt))
        if (!patient) return cached?.data ?? null
        continue
      }
      if (!response.ok) return cached?.data ?? null
      const data = (await response.json()) as ZkillStats
      if (data.error) return cached?.data ?? null
      zkillCache.set(key, { until: Date.now() + ZKILL_CACHE_MS, data })
      return data
    } catch {
      if (attempt + 1 < attempts) await sleep(1200 * (attempt + 1))
    }
  }
  return cached?.data ?? null
}

function monthSeries(stats: ZkillStats | null): KillMonthPoint[] {
  const now = new Date()
  const points: KillMonthPoint[] = []
  for (let offset = 11; offset >= 0; offset -= 1) {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 1))
    const year = date.getUTCFullYear()
    const month = date.getUTCMonth() + 1
    const key = `${year}${String(month).padStart(2, '0')}`
    const row = stats?.months?.[key]
    points.push({
      key,
      label: new Intl.DateTimeFormat('es-ES', { month: 'short', timeZone: 'UTC' }).format(date).replace('.', ''),
      shipsDestroyed: row?.shipsDestroyed ?? 0,
      shipsLost: row?.shipsLost ?? 0,
      iskDestroyed: row?.iskDestroyed ?? 0,
      iskLost: row?.iskLost ?? 0
    })
  }
  return points
}

async function groupInfo(groupId: number): Promise<{ name: string; categoryId: number } | null> {
  if (groupInfoCache.has(groupId)) return groupInfoCache.get(groupId) ?? null
  try {
    const row = await esi<{ name: string; category_id: number }>(`/universe/groups/${groupId}/?language=en`)
    const info = { name: row.name, categoryId: row.category_id }
    groupInfoCache.set(groupId, info)
    return info
  } catch {
    groupInfoCache.set(groupId, null)
    return null
  }
}

async function groupSeries(stats: ZkillStats | null): Promise<KillGroupStat[]> {
  if (!stats?.groups) return []
  const candidates = Object.values(stats.groups)
    .map((row) => ({
      groupId: row.groupID ?? 0,
      shipsDestroyed: row.shipsDestroyed ?? 0,
      shipsLost: row.shipsLost ?? 0
    }))
    .filter((row) => row.groupId > 0 && row.shipsDestroyed + row.shipsLost > 0)
    .sort((a, b) => b.shipsDestroyed + b.shipsLost - (a.shipsDestroyed + a.shipsLost))
    .slice(0, 16)
  const infos = await mapPool(candidates, 6, (row) => groupInfo(row.groupId))
  return candidates
    .map((row, index) => {
      const info = infos[index]
      if (!info || info.categoryId !== 6) return null
      return { ...row, name: info.name }
    })
    .filter((row): row is KillGroupStat => row != null)
    .slice(0, 8)
}

function topRows(
  stats: ZkillStats | null,
  type: string,
  idOf: (row: ZkillTopRow) => number | undefined,
  limit = 10
): Array<{ id: number; kills: number; isk: number }> {
  const list = stats?.topAllTime?.find((entry) => entry.type === type)?.data ?? []
  return list
    .map((row) => ({ id: idOf(row) ?? 0, kills: row.kills ?? 0, isk: row.isk ?? 0 }))
    .filter((row) => row.id > 0)
    .slice(0, limit)
}

async function topLists(stats: ZkillStats | null): Promise<{
  topCharacters: KillTopEntry[]
  topCorporations: KillTopEntry[]
  topShips: KillTopEntry[]
  topShipsUsed: KillTopEntry[]
}> {
  const characters = topRows(stats, 'character', (row) => row.characterID, 100)
  const corporations = topRows(stats, 'corporation', (row) => row.corporationID, 100)
  const ships = topRows(stats, 'ship', (row) => row.shipTypeID, 100)
  const names = await namesOf([...characters, ...corporations, ...ships].map((row) => row.id))
  const named = (rows: Array<{ id: number; kills: number; isk: number }>, fallback: string): KillTopEntry[] =>
    rows.map((row) => ({
      ...row,
      name: marketTypeById.get(row.id) ?? names.get(row.id) ?? `${fallback} ${row.id}`
    }))
  const used = named(ships, 'Nave')
  return {
    topCharacters: named(characters, 'Piloto'),
    topCorporations: named(corporations, 'Corporación'),
    topShips: [],
    topShipsUsed: used
  }
}

async function entityFromStats(
  id: number,
  fallback: string,
  stats: ZkillStats | null,
  monthKey: string,
  year: number,
  kind: KillEntityKind
): Promise<KillEntityStats> {
  const tops = await topLists(stats)
  return {
    id,
    name: stats?.info?.name?.trim() || fallback,
    allTime: stats ? killPeriod(stats) : emptyKillPeriod(),
    days30: await days30Stats(kind, id, stats),
    month: stats ? killPeriod(stats.months?.[monthKey]) : emptyKillPeriod(),
    year: yearPeriod(stats, year),
    months: monthSeries(stats),
    groups: await groupSeries(stats),
    ...tops
  }
}

function spaceOf(labels: string[] | undefined): KillSpace | null {
  if (!labels) return null
  if (labels.includes('loc:highsec')) return 'highsec'
  if (labels.includes('loc:lowsec')) return 'lowsec'
  if (labels.includes('loc:nullsec')) return 'nullsec'
  if (labels.includes('loc:w-space')) return 'w-space'
  if (labels.includes('loc:abyssal')) return 'abyssal'
  if (labels.includes('loc:pochven')) return 'pochven'
  return null
}

async function systemInfo(systemId: number): Promise<{ name: string; security: number } | null> {
  if (systemInfoCache.has(systemId)) return systemInfoCache.get(systemId) ?? null
  try {
    const row = await esi<{ name: string; security_status: number }>(`/universe/systems/${systemId}/`)
    const info = { name: row.name, security: row.security_status }
    systemInfoCache.set(systemId, info)
    return info
  } catch {
    systemInfoCache.set(systemId, null)
    return null
  }
}

async function zkillMails(path: string, patient = false): Promise<ZkillMail[] | null> {
  const cached = zkillFeedCache.get(path)
  if (cached && cached.until > Date.now()) return cached.data
  const attempts = patient ? 4 : 2
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const allowed = await waitForZkillSlot(patient)
    if (!allowed) return cached?.data ?? null
    try {
      const response = await fetch(`https://zkillboard.com/api/${path}`, {
        headers: { Accept: 'application/json', 'Accept-Encoding': 'gzip', 'User-Agent': USER_AGENT }
      })
      if (response.status === 429) {
        markZkillBlocked(zkillRetryMs(response, attempt))
        if (!patient) return cached?.data ?? null
        continue
      }
      if (!response.ok) {
        if (response.status >= 500 && attempt + 1 < attempts) {
          await sleep(1200 * (attempt + 1))
          continue
        }
        return cached?.data ?? null
      }
      const text = await response.text()
      if (/slow down/i.test(text)) {
        markZkillBlocked(zkillRetryMs(response, attempt))
        if (!patient) return cached?.data ?? null
        continue
      }
      const data = JSON.parse(text) as ZkillMail[] | { error?: string }
      if (!Array.isArray(data)) return cached?.data ?? null
      zkillFeedCache.set(path, { until: Date.now() + ZKILL_CACHE_MS, data })
      return data
    } catch {
      if (attempt + 1 < attempts) await sleep(1200 * (attempt + 1))
    }
  }
  return cached?.data ?? null
}

function entityPath(kind: KillEntityKind): 'characterID' | 'corporationID' | 'allianceID' {
  if (kind === 'corporation') return 'corporationID'
  if (kind === 'alliance') return 'allianceID'
  return 'characterID'
}

export async function loadKillmails(characterId: number): Promise<KillmailBoard> {
  const month = currentMonthKey()
  const empty: KillmailBoard = {
    character: null,
    corporation: null,
    alliance: null,
    monthLabel: month.label,
    yearLabel: month.yearLabel,
    notice: 'No se han podido leer las estadísticas de killmail.'
  }
  if (!Number.isInteger(characterId) || characterId <= 0) return empty
  beginKillFetch()
  try {
    const info = await esi<{ corporation_id: number; alliance_id?: number }>(`/characters/${characterId}/`)
    const [characterStats, corpStats, allianceStats, names] = await Promise.all([
      zkillStats('characterID', characterId),
      zkillStats('corporationID', info.corporation_id),
      info.alliance_id ? zkillStats('allianceID', info.alliance_id) : Promise.resolve(null),
      namesOf([characterId, info.corporation_id, info.alliance_id ?? 0])
    ])
    const notice =
      !characterStats && !corpStats && !(info.alliance_id && allianceStats)
        ? zkillBlocked()
          ? 'zKillboard está limitando las consultas. Vuelve a intentarlo en un momento.'
          : 'zKillboard no ha respondido. Vuelve a intentarlo en un momento.'
        : null
    const [character, corporation, alliance] = await Promise.all([
      entityFromStats(characterId, names.get(characterId) ?? 'Personaje', characterStats, month.key, month.year, 'character'),
      entityFromStats(info.corporation_id, names.get(info.corporation_id) ?? 'Corporación', corpStats, month.key, month.year, 'corporation'),
      info.alliance_id
        ? entityFromStats(info.alliance_id, names.get(info.alliance_id) ?? 'Alianza', allianceStats, month.key, month.year, 'alliance')
        : Promise.resolve(null)
    ])
    return {
      character,
      corporation,
      alliance,
      monthLabel: month.label,
      yearLabel: month.yearLabel,
      notice
    }
  } catch {
    return empty
  }
}

async function resolveKillEntityId(characterId: number, kind: KillEntityKind): Promise<number | null> {
  if (kind === 'character') return characterId
  const info = await esi<{ corporation_id: number; alliance_id?: number }>(`/characters/${characterId}/`)
  if (!info) return null
  if (kind === 'corporation') return info.corporation_id
  return info.alliance_id ?? null
}

function killFeedNotice(): string {
  return zkillBlocked()
    ? 'zKillboard está limitando las consultas. Vuelve a intentarlo en un momento.'
    : 'No se ha podido leer el listado de killmails.'
}

export async function loadKillmailTops(
  characterId: number,
  kind: KillEntityKind,
  side: KillSide,
  period: KillPeriod,
  onProgress?: (tops: KillmailTops) => void
): Promise<KillmailTops> {
  if (!Number.isInteger(characterId) || characterId <= 0) return emptyTops()
  if (kind !== 'character' && kind !== 'corporation' && kind !== 'alliance') return emptyTops()
  if (side !== 'all' && side !== 'kills' && side !== 'losses') return emptyTops()
  if (!isKillPeriod(period)) return emptyTops()
  const epoch = beginKillFetch()
  let published = emptyTops()
  const publish = (next: KillmailTops): void => {
    published = next
    onProgress?.(next)
  }
  try {
    const entityId = await resolveKillEntityId(characterId, kind)
    if (!entityId) return emptyTops()
    const alliancePeriodCharacters = kind === 'alliance' && period !== 'allTime'
    if (alliancePeriodCharacters) {
      const topCharacters = await periodTopCharacters(kind, entityId, characterId, side, period, [])
      if (!killFetchCurrent(epoch)) return published
      publish({ ...published, topCharacters })
    }
    const publishMails = async (mails: ZkillMail[]): Promise<void> => {
      if (!killFetchCurrent(epoch) || mails.length === 0) return
      const [topCharacters, topCorporations, shipTops] = await Promise.all([
        alliancePeriodCharacters
          ? Promise.resolve(published.topCharacters)
          : periodTopCharacters(kind, entityId, characterId, side, period, mails),
        periodTopCorporations(kind, entityId, characterId, side, period, mails),
        periodShipTops(kind, entityId, side, mails)
      ])
      if (!killFetchCurrent(epoch)) return
      publish({
        topCharacters,
        topCorporations,
        topShips: shipTops.topShips,
        topShipsUsed: shipTops.topShipsUsed
      })
    }
    const periodMails = await loadCompletePeriodMails(kind, entityId, side, period, epoch, publishMails)
    if (!killFetchCurrent(epoch)) return published
    if (periodMails.length === 0) return published
    await publishMails(periodMails)
    return published
  } catch {
    return published
  }
}

export async function loadKillmailFeed(
  characterId: number,
  kind: KillEntityKind,
  side: KillSide,
  period: KillPeriod
): Promise<KillmailFeed> {
  const empty: KillmailFeed = { rows: [], notice: killFeedNotice(), ...emptyTops() }
  if (!Number.isInteger(characterId) || characterId <= 0) return empty
  if (kind !== 'character' && kind !== 'corporation' && kind !== 'alliance') return empty
  if (side !== 'all' && side !== 'kills' && side !== 'losses') return empty
  if (!isKillPeriod(period)) return empty
  try {
    const entityId = await resolveKillEntityId(characterId, kind)
    if (!entityId) return { rows: [], notice: 'Este personaje no tiene alianza.', ...emptyTops() }
    const mails = await loadPeriodMails(kind, entityId, side, period)
    if (!mails) return { ...empty, notice: killFeedNotice() }
    const sliced = mails.slice(0, 80)
    const nameIds: number[] = []
    const systemIds: number[] = []
    for (const mail of sliced) {
      if (mail.victim?.character_id) nameIds.push(mail.victim.character_id)
      if (mail.victim?.corporation_id) nameIds.push(mail.victim.corporation_id)
      if (mail.victim?.alliance_id) nameIds.push(mail.victim.alliance_id)
      if (mail.victim?.ship_type_id) nameIds.push(mail.victim.ship_type_id)
      if (mail.solar_system_id) {
        nameIds.push(mail.solar_system_id)
        systemIds.push(mail.solar_system_id)
      }
      const blow = mail.attackers?.find((attacker) => attacker.final_blow)
      if (blow?.character_id) nameIds.push(blow.character_id)
      if (blow?.corporation_id) nameIds.push(blow.corporation_id)
    }
    const [names, systems] = await Promise.all([
      namesOf(nameIds),
      mapPool([...new Set(systemIds)], 8, (id) => systemInfo(id))
    ])
    const systemById = new Map<number, { name: string; security: number }>()
    for (const [index, id] of [...new Set(systemIds)].entries()) {
      const row = systems[index]
      if (row) systemById.set(id, row)
    }
    const rows: KillmailRow[] = []
    for (const mail of sliced) {
      const id = mail.killmail_id
      const shipTypeId = mail.victim?.ship_type_id
      if (!id || !shipTypeId) continue
      const victimId = mail.victim?.character_id ?? null
      const victimCorpId = mail.victim?.corporation_id ?? null
      const blow = mail.attackers?.find((attacker) => attacker.final_blow)
      const finalBlowId = blow?.character_id ?? null
      const finalBlowCorpId = blow?.corporation_id ?? null
      const systemId = mail.solar_system_id ?? 0
      const system = systemById.get(systemId)
      const loss =
        side === 'losses' ||
        (kind === 'character' && victimId === entityId) ||
        (kind === 'corporation' && victimCorpId === entityId) ||
        (kind === 'alliance' && mail.victim?.alliance_id === entityId)
      rows.push({
        id,
        time: mail.killmail_time ?? '',
        shipTypeId,
        shipName: marketTypeById.get(shipTypeId) ?? names.get(shipTypeId) ?? `Tipo ${shipTypeId}`,
        loss,
        victimId,
        victimName: victimId
          ? names.get(victimId) ?? `Piloto ${victimId}`
          : victimCorpId
            ? names.get(victimCorpId) ?? 'NPC'
            : 'Desconocido',
        victimCorpId,
        victimCorp: victimCorpId ? names.get(victimCorpId) ?? '' : '',
        systemId,
        systemName: system?.name ?? names.get(systemId) ?? (systemId ? `Sistema ${systemId}` : '—'),
        security: system?.security ?? null,
        space: spaceOf(mail.zkb?.labels),
        value: mail.zkb?.totalValue ?? 0,
        finalBlowId,
        finalBlowCorpId,
        finalBlowName: finalBlowId
          ? names.get(finalBlowId) ?? `Piloto ${finalBlowId}`
          : finalBlowCorpId
            ? names.get(finalBlowCorpId) ?? 'NPC'
            : 'NPC',
        attackers: mail.attackers?.length ?? 0,
        solo: Boolean(mail.zkb?.solo)
      })
    }
    return {
      rows,
      notice: rows.length === 0 ? emptyFeedNotice(period) : null,
      ...emptyTops()
    }
  } catch {
    return empty
  }
}

export async function openZkillKill(killId: number): Promise<void> {
  if (!Number.isInteger(killId) || killId <= 0) return
  await shell.openExternal(`https://zkillboard.com/kill/${killId}/`)
}

async function universeIds(names: string[], language: 'en' | 'es'): Promise<Map<string, { id: number; name: string }>> {
  const found = new Map<string, { id: number; name: string }>()
  const unique = [...new Set(names.map((name) => name.trim()).filter(Boolean))]
  for (let index = 0; index < unique.length; index += 100) {
    const chunk = unique.slice(index, index + 100)
    try {
      const response = await fetch(`https://esi.evetech.net/latest/universe/ids/?language=${language}`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'User-Agent': USER_AGENT
        },
        body: JSON.stringify(chunk)
      })
      if (!response.ok) continue
      const body = (await response.json()) as { inventory_types?: Array<{ id: number; name: string }> }
      for (const row of body.inventory_types ?? []) {
        found.set(row.name.toLocaleLowerCase(language === 'es' ? 'es' : 'en'), { id: row.id, name: row.name })
      }
    } catch {
      // Siguiente idioma o siguiente bloque.
    }
  }
  return found
}

export async function resolveAppraisalLines(lines: ParsedAppraisalLine[]): Promise<AppraisalResolved> {
  const items: AppraisalItem[] = []
  const unknown: string[] = []
  const pending: ParsedAppraisalLine[] = []
  const merged = new Map<number, AppraisalItem>()

  function add(typeId: number, name: string, qty: number) {
    const current = merged.get(typeId)
    if (current) current.qty += qty
    else merged.set(typeId, { typeId, name, qty })
  }

  for (const line of lines) {
    const hit = marketTypeByName.get(line.name.toLocaleLowerCase('en'))
    if (hit) add(hit.id, hit.name, line.qty)
    else pending.push(line)
  }

  if (pending.length > 0) {
    const english = await universeIds(
      pending.map((line) => line.name),
      'en'
    )
    const still: ParsedAppraisalLine[] = []
    for (const line of pending) {
      const hit = english.get(line.name.toLocaleLowerCase('en'))
      if (hit) add(hit.id, marketTypeByName.get(hit.name.toLocaleLowerCase('en'))?.name ?? hit.name, line.qty)
      else still.push(line)
    }
    if (still.length > 0) {
      const spanish = await universeIds(
        still.map((line) => line.name),
        'es'
      )
      const spanishIds = [...spanish.values()].map((row) => row.id)
      const englishNames = spanishIds.length > 0 ? await namesOf(spanishIds) : new Map<number, string>()
      for (const line of still) {
        const hit = spanish.get(line.name.toLocaleLowerCase('es'))
        if (!hit) {
          unknown.push(line.name)
          continue
        }
        add(hit.id, englishNames.get(hit.id) ?? marketTypeByName.get(hit.name.toLocaleLowerCase('en'))?.name ?? hit.name, line.qty)
      }
    }
  }

  items.push(...merged.values())
  items.sort((a, b) => a.name.localeCompare(b.name, 'es'))
  return { items, unknown }
}

export async function quoteAppraisal(characterId: number, hubId: string, items: AppraisalItem[]): Promise<AppraisalQuote> {
  const hub = tradeHub(hubId)
  const clean = items.filter((item) => Number.isInteger(item.typeId) && item.typeId > 0 && item.qty > 0)
  let localName: string | null = null
  let systemId = 0
  if (Number.isInteger(characterId) && characterId > 0) {
    try {
      const token = await accessToken(characterId)
      systemId = (await characterSolarSystem(characterId, token)) ?? 0
      if (systemId > 0) {
        const names = await namesOf([systemId])
        localName = names.get(systemId) ?? 'Sistema actual'
      }
    } catch {
      systemId = 0
    }
  }
  const localRegion = systemId > 0 ? await regionOfSystem(systemId) : null
  const referenceRegion = (await regionOfSystem(hub.systemId)) ?? hub.regionId
  const structures =
    characterId > 0 && systemId > 0
      ? await structureOrdersInSystem(characterId, systemId).catch(() => ({ orders: [], truncated: false }))
      : { orders: [], truncated: false }
  const volumes = await typeVolumes(clean.map((item) => item.typeId))
  let truncated = structures.truncated
  const lines: AppraisalLine[] = []
  await mapPool(clean, 6, async (item) => {
    const referenceBook = await regionOrders(referenceRegion, item.typeId).catch(() => ({
      rows: [] as RawMarketOrder[],
      truncated: false,
      until: 0
    }))
    const localBook =
      localRegion && localRegion !== referenceRegion
        ? await regionOrders(localRegion, item.typeId).catch(() => ({ rows: [] as RawMarketOrder[], truncated: false, until: 0 }))
        : localRegion
          ? referenceBook
          : null
    truncated = truncated || referenceBook.truncated || Boolean(localBook?.truncated)
    const localRows = [...(localBook?.rows ?? []), ...structures.orders.filter((row) => row.type_id === item.typeId)]
    const volumeInfo = volumes.get(item.typeId)
    lines.push({
      typeId: item.typeId,
      name: item.name,
      qty: item.qty,
      volume: (volumeInfo?.packaged ?? volumeInfo?.volume ?? 0) * item.qty,
      referenceSell: lowestSell(referenceBook.rows, (row) => row.location_id === hub.stationId),
      referenceBuy: highestBuy(referenceBook.rows, (row) => row.location_id === hub.stationId),
      localSell: systemId > 0 ? lowestSell(localRows, (row) => row.system_id === systemId) : null,
      localBuy: systemId > 0 ? highestBuy(localRows, (row) => row.system_id === systemId) : null
    })
    return null
  })
  lines.sort((a, b) => a.name.localeCompare(b.name, 'es'))
  return {
    referenceName: hub.name,
    localName,
    localSystemId: systemId > 0 ? systemId : null,
    localRegionId: localRegion,
    lines,
    truncated
  }
}
