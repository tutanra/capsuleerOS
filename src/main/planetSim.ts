import schematics from '../shared/planet-schematics.json'
import type { PlanetSiteKind } from '../renderer/src/types'

type Recipe = {
  cycle: number
  inputs: { id: number; qty: number }[]
  output: { id: number; qty: number } | null
}

const RECIPES = schematics as Record<string, Recipe>

/** CCP: el `qty_per_cycle` de ESI es la base, no lo que sale en cada ciclo. */
const DECAY_FACTOR = 0.012
const NOISE_FACTOR = 0.8

export function schematicMaterials(id: number): number[] {
  const recipe = RECIPES[String(id)]
  if (!recipe) return []
  return [...recipe.inputs.map((input) => input.id), ...(recipe.output ? [recipe.output.id] : [])]
}

export function schematicInputs(id: number): { typeId: number; qty: number }[] {
  const recipe = RECIPES[String(id)]
  if (!recipe?.output || recipe.inputs.length === 0) return []
  return recipe.inputs.map((input) => ({ typeId: input.id, qty: input.qty }))
}

export function schematicOutput(id: number): { typeId: number; qty: number } | null {
  const recipe = RECIPES[String(id)]
  if (!recipe?.output) return null
  return { typeId: recipe.output.id, qty: recipe.output.qty }
}

export function schematicCycle(id: number): number {
  const recipe = RECIPES[String(id)]
  return recipe?.cycle ?? 0
}

export type SimPin = {
  id: number
  kind: PlanetSiteKind
  contents: { typeId: number; amount: number }[]
  cycleTime: number
  qtyPerCycle: number
  productTypeId: number
  expiry: number | null
  install: number | null
  lastCycle: number | null
  schematicId: number | null
  routes: { to: number; typeId: number; quantity: number }[]
}

type Stock = Map<number, number>

type Node = {
  id: number
  kind: PlanetSiteKind
  stock: Stock
  capacity: number | null
  cycleTime: number
  qtyPerCycle: number
  productTypeId: number
  expiry: number
  programStart: number
  lastCycle: number | null
  schematic: Recipe | null
  busyUntil: number | null
  routes: { to: number; typeId: number; quantity: number }[]
}

type SimEvent = { time: number; pinId: number; kind: 'extract' | 'finish'; cycle: number }

function capacityOf(kind: PlanetSiteKind): number | null {
  if (kind === 'launchpad') return 10_000
  if (kind === 'storage') return 12_000
  if (kind === 'command') return 500
  return null
}

/** Unidades que deposita el extractor en el ciclo `index` (0 = el primero del programa). */
function extractorYield(base: number, index: number, cycleSec: number): number {
  if (base <= 0 || cycleSec <= 0 || index < 0) return 0
  const barWidth = cycleSec / 900
  const t = (index + 0.5) * barWidth
  const decayValue = base / (1 + t * DECAY_FACTOR)
  const phase = base ** 0.7
  const wave = Math.max(
    (Math.cos(phase + t / 12) + Math.cos(phase / 2 + t * 0.2) + Math.cos(t * 0.5)) / 3,
    0
  )
  return Math.trunc(barWidth * decayValue * (1 + NOISE_FACTOR * wave))
}

/** Avanza la colonia desde la última vez que se abrió en el juego hasta ahora. */
export function projectContents(
  pins: SimPin[],
  updatedIso: string,
  volumes: Map<number, number>,
  now = Date.now()
): Map<number, { typeId: number; amount: number }[]> {
  const updated = Date.parse(updatedIso)
  const original = new Map(pins.map((pin) => [pin.id, pin.contents]))
  if (!Number.isFinite(updated) || now - updated < 60_000 || now < updated) return original

  const nodes = new Map<number, Node>()
  for (const pin of pins) {
    const stock: Stock = new Map()
    for (const item of pin.contents) {
      if (item.amount > 0) stock.set(item.typeId, (stock.get(item.typeId) ?? 0) + item.amount)
    }
    const recipe = pin.schematicId != null ? RECIPES[String(pin.schematicId)] : undefined
    nodes.set(pin.id, {
      id: pin.id,
      kind: pin.kind,
      stock,
      capacity: capacityOf(pin.kind),
      cycleTime: pin.cycleTime,
      qtyPerCycle: pin.qtyPerCycle,
      productTypeId: pin.productTypeId,
      expiry: pin.expiry ?? updated,
      programStart: pin.install != null && Number.isFinite(pin.install) ? pin.install : updated,
      lastCycle: pin.lastCycle != null && Number.isFinite(pin.lastCycle) ? pin.lastCycle : null,
      schematic: recipe?.output && recipe.inputs.length > 0 ? recipe : null,
      busyUntil: null,
      routes: pin.routes
    })
  }

  const volumeOf = (typeId: number) => volumes.get(typeId) ?? 0
  const used = (node: Node) => {
    let total = 0
    for (const [typeId, amount] of node.stock) total += amount * volumeOf(typeId)
    return total
  }
  const take = (node: Node, typeId: number, amount: number) => {
    const have = node.stock.get(typeId) ?? 0
    const moved = Math.min(have, Math.max(0, Math.floor(amount)))
    if (moved <= 0) return 0
    const left = have - moved
    if (left <= 0) node.stock.delete(typeId)
    else node.stock.set(typeId, left)
    return moved
  }
  const put = (node: Node, typeId: number, amount: number) => {
    let qty = Math.max(0, Math.floor(amount))
    const unit = volumeOf(typeId)
    if (node.capacity != null && unit > 0) {
      const room = Math.max(0, node.capacity - used(node))
      qty = Math.min(qty, Math.floor(room / unit))
    }
    if (qty <= 0) return 0
    node.stock.set(typeId, (node.stock.get(typeId) ?? 0) + qty)
    return qty
  }
  const move = (from: Node, to: Node, typeId: number, amount: number) => {
    const unit = volumeOf(typeId)
    let qty = amount
    if (to.capacity != null && unit > 0) {
      const room = Math.max(0, to.capacity - used(to))
      qty = Math.min(qty, Math.floor(room / unit))
    }
    const taken = take(from, typeId, qty)
    if (taken <= 0) return 0
    const stored = put(to, typeId, taken)
    if (stored < taken) put(from, typeId, taken - stored)
    return stored
  }

  const queue: SimEvent[] = []
  const schedule = (event: SimEvent) => {
    if (event.time <= updated || event.time > now) return
    queue.push(event)
  }

  const hasBatch = (node: Node) => {
    const recipe = node.schematic
    return !!recipe && recipe.inputs.every((input) => (node.stock.get(input.id) ?? 0) >= input.qty)
  }

  const pullInputs = (node: Node) => {
    const recipe = node.schematic
    if (!recipe) return
    for (const input of recipe.inputs) {
      let need = input.qty - (node.stock.get(input.id) ?? 0)
      if (need <= 0) continue
      for (const source of nodes.values()) {
        if (need <= 0) break
        for (const route of source.routes) {
          if (route.to !== node.id || route.typeId !== input.id || route.quantity <= 0) continue
          const chunk = Math.min(need, source.stock.get(input.id) ?? 0, route.quantity)
          if (chunk <= 0) continue
          need -= move(source, node, input.id, chunk)
        }
      }
    }
  }

  const startFactory = (node: Node, time: number) => {
    const recipe = node.schematic
    if (!recipe?.output || recipe.inputs.length === 0 || node.busyUntil != null || recipe.cycle <= 0) return
    pullInputs(node)
    if (!hasBatch(node)) return
    node.busyUntil = time + recipe.cycle * 1000
    schedule({ time: node.busyUntil, pinId: node.id, kind: 'finish', cycle: 0 })
  }

  const wakeDownstream = (source: Node, typeId: number, time: number) => {
    for (const route of source.routes) {
      if (route.typeId !== typeId || route.quantity <= 0) continue
      const dest = nodes.get(route.to)
      if (dest) startFactory(dest, time)
    }
  }

  const pushProduct = (node: Node, typeId: number, time: number) => {
    for (const route of node.routes) {
      if (route.typeId !== typeId || route.quantity <= 0) continue
      const dest = nodes.get(route.to)
      if (!dest) continue
      const have = node.stock.get(typeId) ?? 0
      if (have <= 0) break
      const moved = move(node, dest, typeId, Math.min(have, route.quantity))
      if (moved > 0) {
        startFactory(dest, time)
        wakeDownstream(dest, typeId, time)
      }
    }
    if (node.kind === 'extractor') node.stock.delete(typeId)
  }

  for (const node of nodes.values()) {
    if (node.kind === 'extractor' && node.qtyPerCycle > 0 && node.cycleTime > 0 && node.productTypeId > 0 && node.expiry > updated) {
      const cycleMs = node.cycleTime * 1000
      let index = Math.floor((updated - node.programStart) / cycleMs)
      if (index < 0) index = 0
      let completes = node.programStart + (index + 1) * cycleMs
      if (completes <= updated) {
        index += 1
        completes += cycleMs
      }
      if (completes <= node.expiry && completes <= now) {
        schedule({ time: completes, pinId: node.id, kind: 'extract', cycle: index })
      }
      if ((node.stock.get(node.productTypeId) ?? 0) > 0) pushProduct(node, node.productTypeId, updated)
    } else if (node.schematic) {
      const finish = node.lastCycle != null ? node.lastCycle + node.schematic.cycle * 1000 : 0
      if (node.lastCycle != null && hasBatch(node) && finish > updated) {
        node.busyUntil = finish
        schedule({ time: finish, pinId: node.id, kind: 'finish', cycle: 0 })
      } else startFactory(node, updated)
    }
  }

  let guard = 0
  while (queue.length > 0 && guard < 200_000) {
    guard += 1
    let best = 0
    for (let index = 1; index < queue.length; index += 1) {
      const candidate = queue[index]!
      const current = queue[best]!
      const sooner = candidate.time < current.time
      const sameTimeExtract = candidate.time === current.time && candidate.kind === 'extract' && current.kind !== 'extract'
      if (sooner || sameTimeExtract) best = index
    }
    const event = queue.splice(best, 1)[0]
    if (!event || event.time > now) break
    const node = nodes.get(event.pinId)
    if (!node) continue
    if (event.kind === 'extract') {
      if (event.time > node.expiry) continue
      const qty = extractorYield(node.qtyPerCycle, event.cycle, node.cycleTime)
      if (qty > 0) put(node, node.productTypeId, qty)
      pushProduct(node, node.productTypeId, event.time)
      const cycleMs = node.cycleTime * 1000
      const next = event.cycle + 1
      const following = node.programStart + (next + 1) * cycleMs
      if (following <= node.expiry && following <= now) {
        schedule({ time: following, pinId: node.id, kind: 'extract', cycle: next })
      }
    } else {
      node.busyUntil = null
      const recipe = node.schematic
      if (recipe?.output && hasBatch(node)) {
        for (const input of recipe.inputs) take(node, input.id, input.qty)
        put(node, recipe.output.id, recipe.output.qty)
        pushProduct(node, recipe.output.id, event.time)
      }
      startFactory(node, event.time)
    }
  }

  const projected = new Map<number, { typeId: number; amount: number }[]>()
  for (const node of nodes.values()) {
    projected.set(
      node.id,
      [...node.stock.entries()]
        .filter(([, amount]) => amount > 0)
        .map(([typeId, amount]) => ({ typeId, amount }))
    )
  }
  return projected
}

function extractorPerHour(pin: SimPin, now: number): number {
  if (pin.kind !== 'extractor' || pin.qtyPerCycle <= 0 || pin.cycleTime <= 0 || pin.productTypeId <= 0) return 0
  if (pin.expiry == null || pin.expiry <= now) return 0
  const start = pin.install != null && Number.isFinite(pin.install) ? pin.install : now
  const cycleMs = pin.cycleTime * 1000
  let index = Math.floor((Math.max(now, start) - start) / cycleMs)
  if (index < 0) index = 0
  const last = Math.floor((pin.expiry - start) / cycleMs) - 1
  if (last < index) return 0
  let total = 0
  let count = 0
  for (let cycle = index; cycle <= last && count < 20_000; cycle += 1) {
    total += extractorYield(pin.qtyPerCycle, cycle, pin.cycleTime)
    count += 1
  }
  const hours = (count * pin.cycleTime) / 3600
  return hours > 0 ? total / hours : 0
}

type IncomeJob = {
  outputId: number
  outPerHour: number
  inputs: { id: number; perHour: number }[]
}

function consumedTypeIds(jobs: { inputs: { id: number }[] }[]): Set<number> {
  const consumed = new Set<number>()
  for (const job of jobs) for (const input of job.inputs) consumed.add(input.id)
  return consumed
}

/** ISK/h del producto final, al ritmo al que las fábricas lo están sacando. */
export function projectIncome(pins: SimPin[], prices: Map<number, number>, now = Date.now()): number {
  const supply = new Map<number, number>()
  const extracted = new Set<number>()
  const jobs: IncomeJob[] = []
  for (const pin of pins) {
    if (pin.kind === 'extractor') {
      if (pin.productTypeId > 0) extracted.add(pin.productTypeId)
      const perHour = extractorPerHour(pin, now)
      if (perHour > 0) supply.set(pin.productTypeId, (supply.get(pin.productTypeId) ?? 0) + perHour)
      continue
    }
    const recipe = pin.schematicId != null ? RECIPES[String(pin.schematicId)] : undefined
    if (!recipe?.output || recipe.cycle <= 0 || recipe.inputs.length === 0) continue
    const perCycle = recipe.cycle / 3600
    jobs.push({
      outputId: recipe.output.id,
      outPerHour: recipe.output.qty / perCycle,
      inputs: recipe.inputs.map((input) => ({ id: input.id, perHour: input.qty / perCycle }))
    })
  }

  const produced = new Set(jobs.map((job) => job.outputId))
  const local = new Set<number>([...extracted, ...produced])
  const depth = new Map<number, number>()
  const depthOf = (typeId: number, seen: Set<number>): number => {
    const known = depth.get(typeId)
    if (known != null) return known
    if (seen.has(typeId)) return 0
    seen.add(typeId)
    const makers = jobs.filter((job) => job.outputId === typeId)
    if (makers.length === 0) {
      depth.set(typeId, 0)
      return 0
    }
    let next = 1
    for (const maker of makers) {
      for (const input of maker.inputs) {
        if (local.has(input.id)) next = Math.max(next, depthOf(input.id, seen) + 1)
      }
    }
    depth.set(typeId, next)
    return next
  }
  for (const job of jobs) depthOf(job.outputId, new Set())

  const tiers = new Map<number, IncomeJob[]>()
  for (const job of jobs) {
    const level = depth.get(job.outputId) ?? 1
    const list = tiers.get(level) ?? []
    list.push(job)
    tiers.set(level, list)
  }

  const consumed = consumedTypeIds(jobs)
  const finalTypes = new Set<number>()
  for (const job of jobs) {
    if (!consumed.has(job.outputId)) finalTypes.add(job.outputId)
  }
  for (const typeId of extracted) {
    if (!consumed.has(typeId)) finalTypes.add(typeId)
  }

  for (const level of [...tiers.keys()].sort((a, b) => a - b)) {
    const tier = tiers.get(level) ?? []
    const scales = tier.map(() => 1)
    const demand = new Map<number, number>()
    tier.forEach((job, index) => {
      const scale = scales[index] ?? 0
      for (const input of job.inputs) {
        if (!local.has(input.id) || scale <= 0) continue
        demand.set(input.id, (demand.get(input.id) ?? 0) + input.perHour * scale)
      }
    })
    tier.forEach((job, index) => {
      let scale = scales[index] ?? 0
      for (const input of job.inputs) {
        if (!local.has(input.id) || input.perHour <= 0) continue
        const have = Math.max(0, supply.get(input.id) ?? 0)
        const asked = demand.get(input.id) ?? 0
        if (asked <= have || asked <= 0) continue
        scale = Math.min(scale, have / asked)
      }
      scales[index] = Math.max(0, scale)
    })
    tier.forEach((job, index) => {
      const scale = scales[index] ?? 0
      if (scale <= 0) return
      for (const input of job.inputs) {
        if (!local.has(input.id)) continue
        supply.set(input.id, (supply.get(input.id) ?? 0) - input.perHour * scale)
      }
      supply.set(job.outputId, (supply.get(job.outputId) ?? 0) + job.outPerHour * scale)
    })
  }

  let income = 0
  for (const [typeId, amount] of supply) {
    if (amount > 0.0001 && finalTypes.has(typeId)) income += amount * (prices.get(typeId) ?? 0)
  }
  return Math.abs(income) < 0.5 ? 0 : income
}

function colonyRecipes(pins: SimPin[]): Recipe[] {
  const seen = new Set<number>()
  const recipes: Recipe[] = []
  for (const pin of pins) {
    if (pin.schematicId == null || seen.has(pin.schematicId)) continue
    const recipe = RECIPES[String(pin.schematicId)]
    if (!recipe?.output || recipe.inputs.length === 0) continue
    seen.add(pin.schematicId)
    recipes.push(recipe)
  }
  return recipes
}

function convertColonyStock(stock: Map<number, number>, recipes: Recipe[]): Map<number, number> {
  const next = new Map(stock)
  let progressed = true
  let guard = 0
  while (progressed && guard < 10_000) {
    progressed = false
    guard += 1
    for (const recipe of recipes) {
      const output = recipe.output
      if (!output) continue
      let count = Infinity
      for (const input of recipe.inputs) {
        count = Math.min(count, Math.floor((next.get(input.id) ?? 0) / input.qty))
      }
      if (!Number.isFinite(count) || count <= 0) continue
      for (const input of recipe.inputs) {
        next.set(input.id, (next.get(input.id) ?? 0) - count * input.qty)
      }
      next.set(output.id, (next.get(output.id) ?? 0) + count * output.qty)
      progressed = true
    }
  }
  return next
}

function finalRecipeTypes(recipes: Recipe[]): Set<number> {
  const consumed = new Set<number>()
  for (const recipe of recipes) for (const input of recipe.inputs) consumed.add(input.id)
  const finals = new Set<number>()
  for (const recipe of recipes) {
    if (recipe.output && !consumed.has(recipe.output.id)) finals.add(recipe.output.id)
  }
  return finals
}

/**
 * Valor del producto final si se termina de fabricar lo que hay y lo que ya está en las fábricas.
 * Lo que no llega a un lote no entra: no se va a fabricar.
 */
export function projectFinalValue(
  pins: SimPin[],
  contents: Map<number, { typeId: number; amount: number }[]>,
  prices: Map<number, number>
): number {
  const stock = new Map<number, number>()
  for (const items of contents.values()) {
    for (const item of items) {
      if (item.amount > 0) stock.set(item.typeId, (stock.get(item.typeId) ?? 0) + item.amount)
    }
  }
  const recipes = colonyRecipes(pins)
  const converted = convertColonyStock(stock, recipes)
  const finals = finalRecipeTypes(recipes)
  let value = 0
  for (const [typeId, amount] of converted) {
    if (amount <= 0) continue
    if (finals.size > 0 && !finals.has(typeId)) continue
    value += amount * (prices.get(typeId) ?? 0)
  }
  return Math.abs(value) < 0.5 ? 0 : value
}
