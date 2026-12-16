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

/** Cantidad de material de una fabricación, con la eficiencia del plano. */
export function materialNeed(base: number, me: number, runs: number): number {
  const level = Math.min(20, Math.max(0, Math.round(me)))
  const jobs = Math.max(1, Math.round(runs) || 1)
  const raw = Math.round(base * jobs * (1 - level / 100) * 100) / 100
  return Math.max(jobs, Math.ceil(raw - 1e-9))
}
