export type ModuleId =
  | 'overview'
  | 'skills'
  | 'market'
  | 'inventory'
  | 'wallet'
  | 'industry'
  | 'planetary'
  | 'kills'
  | 'prices'
  | 'appraisal'
  | 'wiki'
  | 'settings'

export type ModuleMeta = {
  title: string
  blurb: string
}

export const MODULES: Record<ModuleId, ModuleMeta> = {
  overview: { title: 'Resumen', blurb: 'Identidad, entrenamiento y estado' },
  skills: { title: 'Habilidades', blurb: 'Niveles, SP y cola de entrenamiento' },
  inventory: { title: 'Inventario', blurb: 'Activos por ubicación' },
  market: { title: 'Mercado', blurb: 'Órdenes de compra y venta' },
  wallet: { title: 'Monedero', blurb: 'Saldo, diario y órdenes' },
  industry: { title: 'Industry', blurb: 'Planos, materiales y beneficio' },
  planetary: { title: 'Planetary', blurb: 'Colonias y extractores' },
  kills: { title: 'Killmails', blurb: 'Combate del personaje, la corporación y la alianza' },
  prices: { title: 'Market', blurb: 'Dónde está más barato un objeto' },
  appraisal: { title: 'Valoración', blurb: 'Precio de una lista de objetos' },
  wiki: { title: 'UniWiki', blurb: 'Anomalías y exploración' },
  settings: { title: 'Ajustes', blurb: 'Preferencias de la interfaz' }
}

export const NEOCOM: ModuleId[] = ['overview', 'skills', 'inventory', 'wallet', 'industry', 'planetary', 'kills']

export const UTILITIES: ModuleId[] = ['prices', 'appraisal', 'wiki', 'settings']

export const MARKET_REGIONS = [
  { id: 10000002, name: 'The Forge' },
  { id: 10000043, name: 'Domain' },
  { id: 10000032, name: 'Sinq Laison' },
  { id: 10000030, name: 'Heimatar' },
  { id: 10000042, name: 'Metropolis' },
  { id: 10000064, name: 'Essence' }
] as const

export type MarketTypeHit = {
  id: number
  name: string
}

export type MarketBookOrder = {
  price: number
  volume: number
  location: string
  range: string
  expires: string
  /** Saltos desde el sistema del personaje. Null si no hay ruta. */
  jumps: number | null
}

export type MarketDay = {
  date: string
  average: number
  highest: number
  lowest: number
  volume: number
  orders: number
}

export type MarketBook = {
  sells: MarketBookOrder[]
  buys: MarketBookOrder[]
  sellCount: number
  buyCount: number
  truncated: boolean
  structureNotice: string
}

export type LocationSellOrder = {
  orderId: string
  price: number
  volume: number
  expires: string
  own: boolean
}

export type LocationSellBook = {
  itemName: string
  location: string
  sells: LocationSellOrder[]
  sellCount: number
  /** Puesto de la orden, empezando en 1. Null si no se pudo situar. */
  position: number | null
  volumeAhead: number
  ownPrice: number
  ownVolume: number
  truncated: boolean
  notice: string
  /** Media diaria de unidades vendidas en la región, últimos 3 días. Null si no hay historial. */
  recentPace: number | null
  /** Media diaria de unidades vendidas en la región, últimos 30 días. Null si no hay historial. */
  avg30Pace: number | null
  /** Volumen diario de los últimos 30 días cerrados, del más antiguo al más reciente. */
  paceDays: number[]
}

export type Character = {
  name: string
  corp: string
  alliance: string
  corporationId?: number
  allianceId?: number
  system: string
  regionId: number
  region: string
  security: number
  station: string
  ship: string
  skillpoints: number
  wallet: number
  clone: string
}

export type Skill = {
  typeId?: number
  name: string
  rank: number | null
  level: number
  sp: number
  nextSp: number | null
  group?: string
  /** Hay que comprar el libro de habilidad */
  buy?: boolean
}

export type SkillGroup = {
  name: string
  skills: Skill[]
}

export type TrainingJob = {
  typeId?: number
  name: string
  from: number
  to: number
  progress: number
  remaining: string
  remainingSp: number
  finishAt: string | null
  /** Inicio del entrenamiento de este nivel, si está en curso. */
  startAt?: string | null
  levelStartSp?: number
  levelEndSp?: number
  trainingStartSp?: number
}

export type CharacterOrder = {
  id: string
  typeId: number
  name: string
  price: number
  remain: number
  total: number
  location: string
  locationId?: number
  range: string
  issued: string
  expires: string
  buy: boolean
  corporation: boolean
}

export type Asset = {
  id: string
  name: string
  qty: number
  volume: number
  value: number
  typeId: number
  ship: boolean
  copy?: boolean
  contents: Asset[]
}

export type AssetLocation = {
  id: string
  name: string
  detail: string
  assets: Asset[]
}

export type JournalRow = {
  when: string
  ref: string
  party: string
  amount: number
  balance: number
}

export type PlanetHold = {
  typeId: number
  name: string
  amount: number
  volume: number
  value: number
}

export type PlanetRoute = {
  to: number
  typeId: number
  name: string
  quantity: number
}

export type PlanetSiteKind = 'extractor' | 'basic' | 'advanced' | 'hightech' | 'storage' | 'launchpad' | 'command'

export type PlanetSite = {
  id: number
  typeId: number
  name: string
  kind: PlanetSiteKind
  capacity: number | null
  contents: PlanetHold[]
  routes: PlanetRoute[]
  productTypeId?: number
  product?: string
  qtyPerCycle?: number
  cycleTime?: number
  installed?: string | null
  expires?: string | null
  expired?: boolean
  schematic?: string
  /** Materiales por ciclo del esquema; si faltan, la fábrica no está fabricando. */
  schematicInputs?: { typeId: number; qty: number }[]
  /** Producto por ciclo del esquema. */
  schematicOutput?: { typeId: number; qty: number }
}

export type PlanetColony = {
  planetId: number
  name: string
  system: string
  planetType: string
  upgradeLevel: number
  pins: number
  updated: string
  sites: PlanetSite[]
  /** ISK por hora al ritmo actual. Null si el planeta no produce. */
  incomePerHour?: number | null
  /** ISK estimado al terminar de fabricar lo que hay y lo que está en curso. */
  estimatedFinal?: number | null
}

/** Acelerador cerebral activo (ESI no da inicio/fin). */
export type ActiveAccelerator = {
  name: string
  bonus: number
}

export type CharacterProfile = {
  id: string
  color: string
  source?: 'demo' | 'esi'
  notice?: string
  character: Character
  skillGroups: SkillGroup[]
  unownedSkills: Skill[]
  trainingQueue: TrainingJob[]
  queueSummary: string
  /** Acelerador cerebral activo, si se puede detectar. */
  accelerator?: ActiveAccelerator | null
  /** Varias colas activas en la app (multipilot aparente; ESI no da caducidad). */
  multipilot?: { activeQueues: number } | null
  locations: AssetLocation[]
  journal: JournalRow[]
  orders: CharacterOrder[]
  colonies?: PlanetColony[]
}

export type IndustryBlueprint = {
  id: string
  typeId: number
  name: string
  copy: boolean
  me: number | null
  te: number | null
  count: number
  runs: number | null
  location: string
  systemId: number
  system: string
  regionId: number
  facility: number
  structure: boolean
}

export type IndustryCatalog = {
  blueprints: IndustryBlueprint[]
  efficiencyKnown: boolean
  notice: string | null
}

export type IndustryStock = {
  system: string
  qty: number
}

export type IndustryMaterial = {
  typeId: number
  name: string
  base: number
  ownedHere: number
  elsewhere: IndustryStock[]
  referencePrice: number | null
  localPrice: number | null
}

export type IndustryQuote = {
  manufacturable: boolean
  notice: string | null
  productTypeId: number
  productName: string
  productQuantity: number
  me: number | null
  materials: IndustryMaterial[]
  productReferencePrice: number | null
  productLocalPrice: number | null
  productReferenceBuyPrice: number | null
  productLocalBuyPrice: number | null
  referenceName: string
}

export type IndustryDepthOrder = {
  price: number
  volume: number
}

export type IndustryDepth = {
  sells: IndustryDepthOrder[]
  buys: IndustryDepthOrder[]
  sellCount: number
  buyCount: number
  sellVolume: number
  buyVolume: number
  truncated: boolean
}

export type KillStatsPeriod = {
  shipsDestroyed: number
  shipsLost: number
  iskDestroyed: number
  iskLost: number
}

export type KillMonthPoint = {
  key: string
  label: string
  shipsDestroyed: number
  shipsLost: number
  iskDestroyed: number
  iskLost: number
}

export type KillGroupStat = {
  groupId: number
  name: string
  shipsDestroyed: number
  shipsLost: number
}

export type KillTopEntry = {
  id: number
  name: string
  kills: number
  isk: number
}

export type KillEntityStats = {
  id: number
  name: string
  allTime: KillStatsPeriod
  days30: KillStatsPeriod
  month: KillStatsPeriod
  year: KillStatsPeriod
  months: KillMonthPoint[]
  groups: KillGroupStat[]
  topCharacters: KillTopEntry[]
  topCorporations: KillTopEntry[]
  topShips: KillTopEntry[]
  topShipsUsed: KillTopEntry[]
}

export type KillmailBoard = {
  character: KillEntityStats | null
  corporation: KillEntityStats | null
  alliance: KillEntityStats | null
  monthLabel: string
  yearLabel: string
  notice: string | null
}

export type KillEntityKind = 'character' | 'corporation' | 'alliance'
export type KillSide = 'all' | 'kills' | 'losses'
export type KillViewMode = 'normal' | 'stats'
export type KillPeriod = 'allTime' | 'days30' | 'month' | 'year'
export type KillSpace = 'highsec' | 'lowsec' | 'nullsec' | 'w-space' | 'abyssal' | 'pochven'

export type KillmailRow = {
  id: number
  time: string
  shipTypeId: number
  shipName: string
  loss: boolean
  victimId: number | null
  victimName: string
  victimCorpId: number | null
  victimCorp: string
  systemId: number
  systemName: string
  security: number | null
  space: KillSpace | null
  value: number
  finalBlowId: number | null
  finalBlowCorpId: number | null
  finalBlowName: string
  attackers: number
  solo: boolean
}

export type KillmailFeed = {
  rows: KillmailRow[]
  notice: string | null
  topCharacters: KillTopEntry[]
  topCorporations: KillTopEntry[]
  topShips: KillTopEntry[]
  topShipsUsed: KillTopEntry[]
}

export type KillmailTops = {
  topCharacters: KillTopEntry[]
  topCorporations: KillTopEntry[]
  topShips: KillTopEntry[]
  topShipsUsed: KillTopEntry[]
}

export type AppraisalItem = {
  typeId: number
  name: string
  qty: number
}

export type AppraisalResolved = {
  items: AppraisalItem[]
  unknown: string[]
}

export type AppraisalLine = AppraisalItem & {
  volume: number
  referenceSell: number | null
  referenceBuy: number | null
  localSell: number | null
  localBuy: number | null
}

export type AppraisalQuote = {
  referenceName: string
  localName: string | null
  localSystemId: number | null
  localRegionId: number | null
  lines: AppraisalLine[]
  truncated: boolean
}
