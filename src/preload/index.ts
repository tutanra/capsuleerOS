import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type {
  AppraisalItem,
  AppraisalQuote,
  AppraisalResolved,
  CharacterProfile,
  IndustryCatalog,
  IndustryDepth,
  IndustryQuote,
  KillEntityKind,
  KillmailBoard,
  KillmailFeed,
  KillmailTops,
  KillPeriod,
  KillSide,
  LocationSellBook,
  MarketBook,
  MarketDay,
  MarketTypeHit,
  PlanetColony
} from '../renderer/src/types'
import type { ParsedAppraisalLine } from '../shared/appraisal'
import type { UpdateState } from '../shared/update'

const api = {
  minimize: () => ipcRenderer.send('window:minimize'),
  toggleMaximize: () => ipcRenderer.send('window:toggle-maximize'),
  close: () => ipcRenderer.send('window:close'),
  hasStoredCharacters: () => ipcRenderer.invoke('sso:has') as Promise<boolean>,
  cachedCharacters: () => ipcRenderer.invoke('sso:cached') as Promise<CharacterProfile[]>,
  listCharacters: () => ipcRenderer.invoke('sso:list') as Promise<CharacterProfile[]>,
  addCharacter: () => ipcRenderer.invoke('sso:add') as Promise<CharacterProfile>,
  cancelAddCharacter: () => ipcRenderer.invoke('sso:cancel') as Promise<void>,
  removeCharacter: (id: string) => ipcRenderer.invoke('sso:remove', id) as Promise<void>,
  reorderCharacters: (ids: string[]) => ipcRenderer.invoke('sso:reorder', ids) as Promise<void>,
  searchMarketTypes: (query: string) => ipcRenderer.invoke('market:search', query) as Promise<MarketTypeHit[]>,
  characterMarketRegion: (characterId: number) =>
    ipcRenderer.invoke('market:region', characterId) as Promise<MarketTypeHit | null>,
  itemMarket: (characterId: number, regionId: number, typeId: number) =>
    ipcRenderer.invoke('market:orders', characterId, regionId, typeId) as Promise<MarketBook>,
  locationSellBook: (characterId: number, orderId: string) =>
    ipcRenderer.invoke('market:location-sells', characterId, orderId) as Promise<LocationSellBook>,
  itemHistory: (regionId: number, typeId: number) =>
    ipcRenderer.invoke('market:history', regionId, typeId) as Promise<MarketDay[]>,
  loadColonies: (characterId: number) =>
    ipcRenderer.invoke('planets:colonies', characterId) as Promise<PlanetColony[] | null>,
  listIndustry: (characterId: number) => ipcRenderer.invoke('industry:list', characterId) as Promise<IndustryCatalog>,
  quoteIndustry: (characterId: number, typeId: number, systemId: number, me: number | null, hubId: string) =>
    ipcRenderer.invoke('industry:quote', characterId, typeId, systemId, me, hubId) as Promise<IndustryQuote>,
  hubDepth: (typeId: number, hubId: string, system?: { regionId: number; systemId: number }, characterId?: number) =>
    ipcRenderer.invoke('industry:depth', typeId, hubId, system, characterId) as Promise<IndustryDepth>,
  skillDescription: (typeId: number) =>
    ipcRenderer.invoke('skills:description', typeId) as Promise<{
      description: string
      requirements: Array<{ typeId: number; name: string; level: number }>
    }>,
  loadKillmails: (characterId: number) => ipcRenderer.invoke('kills:board', characterId) as Promise<KillmailBoard>,
  loadKillmailFeed: (
    characterId: number,
    kind: KillEntityKind,
    side: KillSide,
    period: KillPeriod
  ) => ipcRenderer.invoke('kills:feed', characterId, kind, side, period) as Promise<KillmailFeed>,
  loadKillmailTops: (
    characterId: number,
    kind: KillEntityKind,
    side: KillSide,
    period: KillPeriod,
    token: number
  ) => ipcRenderer.invoke('kills:tops', characterId, kind, side, period, token) as Promise<KillmailTops>,
  onKillmailTops: (listener: (tops: KillmailTops & { token: number }) => void) => {
    const channel = (_event: IpcRendererEvent, tops: KillmailTops & { token: number }) => listener(tops)
    ipcRenderer.on('kills:tops-progress', channel)
    return () => ipcRenderer.removeListener('kills:tops-progress', channel)
  },
  openZkillKill: (killId: number) => ipcRenderer.invoke('kills:open', killId) as Promise<void>,
  resolveAppraisal: (lines: ParsedAppraisalLine[]) => ipcRenderer.invoke('appraisal:resolve', lines) as Promise<AppraisalResolved>,
  quoteAppraisal: (characterId: number, hubId: string, items: AppraisalItem[]) =>
    ipcRenderer.invoke('appraisal:quote', characterId, hubId, items) as Promise<AppraisalQuote>,
  appVersion: () => ipcRenderer.invoke('update:version') as Promise<string>,
  updateState: () => ipcRenderer.invoke('update:state') as Promise<UpdateState>,
  checkUpdate: () => ipcRenderer.invoke('update:check') as Promise<void>,
  installUpdate: () => ipcRenderer.invoke('update:install') as Promise<void>,
  onUpdate: (listener: (state: UpdateState) => void) => {
    const channel = (_event: IpcRendererEvent, state: UpdateState) => listener(state)
    ipcRenderer.on('update:state', channel)
    return () => ipcRenderer.removeListener('update:state', channel)
  }
}

contextBridge.exposeInMainWorld('os', api)

export type CapsuleerOsApi = typeof api
