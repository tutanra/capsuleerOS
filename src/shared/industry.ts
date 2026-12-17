export const TRADE_HUBS = [
  { id: 'jita', name: 'Jita 4-4', stationId: 60003760, systemId: 30000142, regionId: 10000002 },
  { id: 'amarr', name: 'Amarr', stationId: 60008494, systemId: 30002187, regionId: 10000043 },
  { id: 'dodixie', name: 'Dodixie', stationId: 60011866, systemId: 30002659, regionId: 10000032 },
  { id: 'rens', name: 'Rens', stationId: 60004588, systemId: 30002510, regionId: 10000030 },
  { id: 'hek', name: 'Hek', stationId: 60005686, systemId: 30002053, regionId: 10000042 }
] as const

export type TradeHubId = (typeof TRADE_HUBS)[number]['id']

export const DEFAULT_TRADE_HUB: TradeHubId = 'jita'

export function tradeHub(id: string) {
  return TRADE_HUBS.find((hub) => hub.id === id) ?? TRADE_HUBS[0]
}

/** Raitaru, Azbel y Sotiyo. El casco reduce un 1 % los materiales. Las estaciones y el resto de estructuras no. */
const ENGINEERING_COMPLEX = new Set([35825, 35826, 35827])

export const ENGINEERING_MATERIAL_BONUS = 0.01

export function facilityMaterialBonus(structureTypeId: number | null | undefined): number {
  return structureTypeId != null && ENGINEERING_COMPLEX.has(structureTypeId) ? ENGINEERING_MATERIAL_BONUS : 0
}

/** Bono conjunto de casco y rig en nullsec. El rig T1 parte de 2 % y el T2 de 2,4 %, y nullsec los multiplica por 2,1. */
function nullSecMaterial(rigBase: number): number {
  return 1 - (1 - ENGINEERING_MATERIAL_BONUS) * (1 - rigBase * 2.1)
}

export const STRUCTURE_MATERIAL_PRESETS = [
  { id: 'hull', label: 'Complejo, sin rig', detail: '1 %', material: ENGINEERING_MATERIAL_BONUS },
  { id: 'null-t1', label: 'Null, rig T1', detail: '5,16 %', material: nullSecMaterial(0.02) },
  { id: 'null-t2', label: 'Null, rig T2', detail: '5,99 %', material: nullSecMaterial(0.024) }
] as const

export type StructureBonus = {
  id: string
  system: string
  name: string
  material: number
}

export function matchingStructureBonuses(
  blueprint: { system: string; location: string },
  rules: StructureBonus[]
): StructureBonus[] {
  const system = blueprint.system.trim().toLocaleLowerCase('es')
  const place = blueprint.location.trim().toLocaleLowerCase('es')
  const inSystem = rules.filter((rule) => rule.system.trim().toLocaleLowerCase('es') === system && rule.material > 0)
  const named = inSystem.filter((rule) => {
    const name = rule.name.trim().toLocaleLowerCase('es')
    return name.length > 0 && place.includes(name)
  })
  if (named.length > 0) return named
  return inSystem.filter((rule) => rule.name.trim() === '')
}

export function structureMaterialBonus(
  blueprint: { system: string; location: string; facility?: number },
  rules: StructureBonus[],
  preferredId?: string | null
): number {
  const matches = matchingStructureBonuses(blueprint, rules)
  const chosen = matches.find((rule) => rule.id === preferredId) ?? matches[0]
  if (chosen) return chosen.material
  return blueprint.facility ?? 0
}

/** Cantidad de material de una fabricación. `facility` es el bono de la estructura, 0.01 en un complejo de ingeniería. */
export function materialNeed(base: number, me: number, runs: number, facility = 0): number {
  const level = Math.min(20, Math.max(0, Math.round(me)))
  const jobs = Math.max(1, Math.round(runs) || 1)
  const bonus = Math.min(0.2, Math.max(0, facility))
  const raw = Math.round(base * jobs * (1 - level / 100) * (1 - bonus) * 100) / 100
  return Math.max(jobs, Math.ceil(raw - 1e-9))
}
