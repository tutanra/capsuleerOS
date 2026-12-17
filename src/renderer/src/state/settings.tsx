import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { setClockMode, type ClockMode } from '../lib/format'
import { DEFAULT_TRADE_HUB, tradeHub, type StructureBonus, type TradeHubId } from '../../../shared/industry'

const SCALE_KEY = 'capsuleeros.uiScale'
const SCALE_BASE_KEY = 'capsuleeros.uiScaleBase'
const CLOCK_KEY = 'capsuleeros.clockMode'
const HUB_KEY = 'capsuleeros.referenceHub'
const STRUCTURES_KEY = 'capsuleeros.structureBonuses'
const RIG_CHOICE_KEY = 'capsuleeros.structureRigChoice'
export const UI_SCALE_MIN = 0.75
export const UI_SCALE_MAX = 1.5
export const UI_SCALE_STEP = 0.05
export const UI_SCALE_DEFAULT = 1
/** El 100 % actual equivale al 110 % anterior. */
const UI_SCALE_BASE = 1.1
export const CLOCK_MODE_DEFAULT: ClockMode = 'eve'

type SettingsContextValue = {
  uiScale: number
  setUiScale: (scale: number) => void
  clockMode: ClockMode
  setClockModePref: (mode: ClockMode) => void
  referenceHub: TradeHubId
  setReferenceHub: (id: string) => void
  structureBonuses: StructureBonus[]
  setStructureBonuses: (rows: StructureBonus[]) => void
  structureGuide: { system: string; name: string } | null
  setStructureGuide: (guide: { system: string; name: string } | null) => void
  rigChoices: Record<string, string>
  setRigChoice: (key: string, id: string) => void
}

const SettingsContext = createContext<SettingsContextValue | null>(null)

function clampScale(value: number): number {
  const stepped = Math.round(value / UI_SCALE_STEP) * UI_SCALE_STEP
  return Math.min(UI_SCALE_MAX, Math.max(UI_SCALE_MIN, Number(stepped.toFixed(2))))
}

function migrateStoredScale(): void {
  try {
    if (localStorage.getItem(SCALE_BASE_KEY) === String(UI_SCALE_BASE)) return
    const raw = localStorage.getItem(SCALE_KEY)
    if (raw != null) {
      const parsed = Number(raw)
      if (Number.isFinite(parsed)) localStorage.setItem(SCALE_KEY, String(clampScale(parsed / UI_SCALE_BASE)))
    }
    localStorage.setItem(SCALE_BASE_KEY, String(UI_SCALE_BASE))
  } catch {
    // ignore
  }
}

function readStoredScale(): number {
  migrateStoredScale()
  try {
    const raw = localStorage.getItem(SCALE_KEY)
    if (raw == null) return UI_SCALE_DEFAULT
    const parsed = Number(raw)
    if (!Number.isFinite(parsed)) return UI_SCALE_DEFAULT
    return clampScale(parsed)
  } catch {
    return UI_SCALE_DEFAULT
  }
}

function readStoredHub(): TradeHubId {
  try {
    return tradeHub(localStorage.getItem(HUB_KEY) ?? DEFAULT_TRADE_HUB).id
  } catch {
    return DEFAULT_TRADE_HUB
  }
}

function readStructureBonuses(): StructureBonus[] {
  try {
    const raw = localStorage.getItem(STRUCTURES_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.flatMap((row) => {
      if (!row || typeof row !== 'object') return []
      const item = row as Partial<StructureBonus>
      const system = typeof item.system === 'string' ? item.system.trim() : ''
      const name = typeof item.name === 'string' ? item.name.trim() : ''
      const material = typeof item.material === 'number' ? item.material : Number.NaN
      const id = typeof item.id === 'string' ? item.id : ''
      if (!system || !id || !Number.isFinite(material)) return []
      return [{ id, system, name, material: Math.min(0.15, Math.max(0, material)) }]
    })
  } catch {
    return []
  }
}

function readRigChoices(): Record<string, string> {
  try {
    const raw = localStorage.getItem(RIG_CHOICE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    return Object.fromEntries(
      Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[0] === 'string' && typeof entry[1] === 'string')
    )
  } catch {
    return {}
  }
}

function readStoredClockMode(): ClockMode {
  try {
    const raw = localStorage.getItem(CLOCK_KEY)
    return raw === 'local' || raw === 'eve' ? raw : CLOCK_MODE_DEFAULT
  } catch {
    return CLOCK_MODE_DEFAULT
  }
}

function applyScale(scale: number): void {
  const zoom = Number((scale * UI_SCALE_BASE).toFixed(3))
  document.documentElement.style.setProperty('--ui-scale', String(scale))
  document.documentElement.style.setProperty('--ui-zoom', String(zoom))
  document.documentElement.style.zoom = String(zoom)
}

const initialScale = typeof document === 'undefined' ? UI_SCALE_DEFAULT : readStoredScale()
const initialClock = typeof document === 'undefined' ? CLOCK_MODE_DEFAULT : readStoredClockMode()
const initialHub = typeof document === 'undefined' ? DEFAULT_TRADE_HUB : readStoredHub()
const initialStructures = typeof document === 'undefined' ? [] : readStructureBonuses()
const initialRigChoices = typeof document === 'undefined' ? {} : readRigChoices()
if (typeof document !== 'undefined') {
  applyScale(initialScale)
  setClockMode(initialClock)
}

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [uiScale, setUiScaleState] = useState(initialScale)
  const [clockMode, setClockModeState] = useState<ClockMode>(initialClock)
  const [referenceHub, setReferenceHubState] = useState<TradeHubId>(initialHub)
  const [structureBonuses, setStructureBonusesState] = useState<StructureBonus[]>(initialStructures)
  const [structureGuide, setStructureGuide] = useState<{ system: string; name: string } | null>(null)
  const [rigChoices, setRigChoices] = useState<Record<string, string>>(initialRigChoices)

  useEffect(() => {
    applyScale(uiScale)
  }, [uiScale])

  useEffect(() => {
    setClockMode(clockMode)
  }, [clockMode])

  const setUiScale = (scale: number) => {
    const next = clampScale(scale)
    setUiScaleState(next)
    applyScale(next)
    try {
      localStorage.setItem(SCALE_KEY, String(next))
    } catch {
      // ignore
    }
  }

  const setClockModePref = (mode: ClockMode) => {
    setClockModeState(mode)
    setClockMode(mode)
    try {
      localStorage.setItem(CLOCK_KEY, mode)
    } catch {
      // ignore
    }
  }

  const setReferenceHub = (id: string) => {
    const next = tradeHub(id).id
    setReferenceHubState(next)
    try {
      localStorage.setItem(HUB_KEY, next)
    } catch {
      // ignore
    }
  }

  const setStructureBonuses = (rows: StructureBonus[]) => {
    setStructureBonusesState(rows)
    try {
      localStorage.setItem(STRUCTURES_KEY, JSON.stringify(rows))
    } catch {
      // ignore
    }
  }

  const setRigChoice = (key: string, id: string) => {
    setRigChoices((current) => {
      const next = { ...current, [key]: id }
      try {
        localStorage.setItem(RIG_CHOICE_KEY, JSON.stringify(next))
      } catch {
        // ignore
      }
      return next
    })
  }

  const value = useMemo(
    () => ({
      uiScale,
      setUiScale,
      clockMode,
      setClockModePref,
      referenceHub,
      setReferenceHub,
      structureBonuses,
      setStructureBonuses,
      structureGuide,
      setStructureGuide,
      rigChoices,
      setRigChoice
    }),
    [uiScale, clockMode, referenceHub, structureBonuses, structureGuide, rigChoices]
  )

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>
}

export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext)
  if (!ctx) throw new Error('useSettings must be used within SettingsProvider')
  return ctx
}
