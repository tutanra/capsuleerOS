import { useEffect, useRef, useState } from 'react'
import { STRUCTURE_MATERIAL_PRESETS, TRADE_HUBS, type StructureBonus } from '../../../shared/industry'
import { buildAiExport, loadExportColonies, type AiExportColonyState } from '../lib/aiExport'
import { formatNum } from '../lib/format'
import { useCharacter } from '../state/character'
import {
  UI_SCALE_DEFAULT,
  UI_SCALE_MAX,
  UI_SCALE_MIN,
  UI_SCALE_STEP,
  useSettings
} from '../state/settings'
import { useUpdate } from '../state/update'
import type { UpdateState } from '../../../shared/update'

function updateCopy(state: UpdateState, version: string): string {
  switch (state.phase) {
    case 'checking':
      return 'Buscando una versión nueva…'
    case 'current':
      return version ? `La versión ${version} es la última publicada.` : 'Esta es la última versión publicada.'
    case 'available':
      return `Hay una versión nueva: ${state.version}. Empieza la descarga.`
    case 'downloading':
      return `Descargando ${state.version}… ${state.percent}%`
    case 'ready':
      return `La versión ${state.version} está descargada. Reinicia para instalarla.`
    case 'unsupported':
      return 'La búsqueda en GitHub solo ocurre en la aplicación instalada.'
    case 'error':
      return state.message
    default:
      return version ? `Versión instalada ${version}.` : 'Versión de desarrollo.'
  }
}
function bonusPercent(material: number): string {
  const percent = material * 100
  const digits = Math.abs(percent - Math.round(percent)) < 0.001 ? 0 : 2
  return `${formatNum(percent, digits)} %`
}

function parsePercent(raw: string): number | null {
  const value = Number(raw.trim().replace(',', '.'))
  if (!Number.isFinite(value) || value < 0 || value > 15) return null
  return value / 100
}

function structureKey(system: string, name: string): string {
  return `${system.trim().toLocaleLowerCase('es')}|${name.trim().toLocaleLowerCase('es')}`
}

function StructureBonuses() {
  const { structureBonuses, setStructureBonuses, structureGuide, setStructureGuide } = useSettings()
  const [open, setOpen] = useState(false)
  const [system, setSystem] = useState('')
  const [name, setName] = useState('')
  const [preset, setPreset] = useState<string>('null-t2')
  const [custom, setCustom] = useState('5,99')
  const [guided, setGuided] = useState<string | null>(null)
  const chosen = STRUCTURE_MATERIAL_PRESETS.find((row) => row.id === preset)
  const material = preset === 'custom' ? parsePercent(custom) : (chosen?.material ?? null)
  const summary =
    structureBonuses.length === 0 ? 'Ninguna' : structureBonuses.length === 1 ? '1 estructura' : `${structureBonuses.length} estructuras`

  function close() {
    setOpen(false)
    setGuided(null)
  }

  useEffect(() => {
    if (!structureGuide) return
    const key = structureKey(structureGuide.system, structureGuide.name)
    const existing = structureBonuses.some((row) => structureKey(row.system, row.name) === key)
    if (!existing) {
      setSystem(structureGuide.system)
      setName(structureGuide.name)
      setPreset('')
    }
    setGuided(key)
    setOpen(true)
    setStructureGuide(null)
  }, [structureGuide, structureBonuses, setStructureGuide])

  useEffect(() => {
    if (!open) return
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false)
        setGuided(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  useEffect(() => {
    if (!open) return
    if (guided) {
      const node = document.querySelector<HTMLElement>(`[data-guide="${CSS.escape(guided)}"]`)
      node?.focus()
      return
    }
    document.querySelector<HTMLInputElement>('.settings-structure-form input')?.focus()
  }, [guided, open])

  function add() {
    const place = system.trim()
    if (!place || material == null) return
    const nextName = name.trim()
    const key = structureKey(place, nextName)
    const without = structureBonuses.filter((row) => structureKey(row.system, row.name) !== key)
    const next: StructureBonus = { id: crypto.randomUUID(), system: place, name: nextName, material }
    setStructureBonuses([...without, next])
    setSystem('')
    setName('')
    setPreset('null-t2')
    setGuided(null)
  }

  return (
    <>
      <div className="settings-row">
        <span className="settings-copy">
          <strong>Estructuras de fabricación</strong>
          <small>
            Bono de materiales del sitio donde está el plano, además del ME. En nullsec, un complejo con rig T2 es 5,99 %. Copia
            la estación si tiene otro rig, y en el plano elige cuál usar. Si el sistema no está aquí, solo cuenta el 1 % del casco.
          </small>
        </span>
        <span className="settings-control">
          <span className="settings-structure-summary">{summary}</span>
          <button type="button" className="settings-reset" onClick={() => setOpen(true)}>
            {structureBonuses.length > 0 ? 'Editar' : 'Añadir'}
          </button>
        </span>
      </div>
      {open && (
        <div
          className="modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="structure-bonuses-title"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) close()
          }}
        >
          <div className="modal-card settings-structure-modal">
            <header>
              <h2 id="structure-bonuses-title">Estructuras de fabricación</h2>
              <button type="button" onClick={close} aria-label="Cerrar">
                ×
              </button>
            </header>
            <p className="dim">
              Define el bono de materiales de cada sitio. Si una estación tiene otro rig, cópiala y en el plano elige cuál usar.
            </p>
            <div className="settings-structures">
              <form
                className={guided && structureKey(system, name) === guided ? 'settings-structure-form guided' : 'settings-structure-form'}
                onSubmit={(event) => {
                  event.preventDefault()
                  add()
                }}
              >
                <input
                  value={system}
                  onChange={(event) => setSystem(event.target.value)}
                  placeholder="Sistema"
                  aria-label="Sistema de la estructura"
                  maxLength={40}
                />
                <input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Estructura, si hay varias"
                  aria-label="Nombre de la estructura"
                  maxLength={80}
                />
                <select
                  className="settings-select"
                  aria-label="Bono de materiales"
                  data-guide={guided && !structureBonuses.some((row) => structureKey(row.system, row.name) === guided) ? guided : undefined}
                  value={preset}
                  onChange={(event) => setPreset(event.target.value)}
                >
                  {preset === '' && <option value="">Elige bono</option>}
                  {STRUCTURE_MATERIAL_PRESETS.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.label} · {row.detail}
                    </option>
                  ))}
                  <option value="custom">Otro</option>
                </select>
                {preset === 'custom' && (
                  <input
                    value={custom}
                    onChange={(event) => setCustom(event.target.value)}
                    inputMode="decimal"
                    aria-label="Bono personalizado en porcentaje"
                    placeholder="%"
                  />
                )}
                <button type="submit" className="settings-reset" disabled={!system.trim() || material == null}>
                  Añadir
                </button>
              </form>
              {structureBonuses.length > 0 ? (
                <ul className="settings-structure-list">
                  {structureBonuses.map((row) => {
                    const rowPreset = STRUCTURE_MATERIAL_PRESETS.find((item) => Math.abs(item.material - row.material) < 1e-8)
                    const value = rowPreset?.id ?? (row.material > 0 ? 'keep' : '')
                    const key = structureKey(row.system, row.name)
                    return (
                      <li key={row.id} className={guided === key ? 'guided' : undefined}>
                        <span
                          className="settings-structure-name"
                          title={`${row.system}${row.name ? ` · ${row.name}` : ''}${row.material > 0 ? ` · ${bonusPercent(row.material)}` : ' · sin bono'}`}
                        >
                          <strong>{row.system}</strong>
                          {row.name ? ` · ${row.name}` : ''}
                          {row.material > 0 ? ` · ${bonusPercent(row.material)}` : ' · sin bono'}
                        </span>
                        <span className="settings-structure-actions">
                          <select
                            className="settings-select"
                            aria-label={`Bono de ${row.system}`}
                            data-guide={guided === key ? key : undefined}
                            value={value}
                            onChange={(event) => {
                              const next = STRUCTURE_MATERIAL_PRESETS.find((item) => item.id === event.target.value)
                              if (!next) return
                              setStructureBonuses(structureBonuses.map((item) => (item.id === row.id ? { ...item, material: next.material } : item)))
                            }}
                          >
                            {row.material <= 0 && <option value="">Elige bono</option>}
                            {value === 'keep' && <option value="keep">{bonusPercent(row.material)}</option>}
                            {STRUCTURE_MATERIAL_PRESETS.map((item) => (
                              <option key={item.id} value={item.id}>
                                {item.label} · {item.detail}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className="settings-reset"
                            onClick={() => {
                              const next = [...structureBonuses]
                              const index = next.findIndex((item) => item.id === row.id)
                              next.splice(index + 1, 0, { ...row, id: crypto.randomUUID() })
                              setStructureBonuses(next)
                            }}
                          >
                            Copiar
                          </button>
                          <button
                            type="button"
                            className="settings-reset"
                            onClick={() => setStructureBonuses(structureBonuses.filter((item) => item.id !== row.id))}
                          >
                            Quitar
                          </button>
                        </span>
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <small className="settings-structure-empty">No hay estructuras definidas.</small>
              )}
            </div>
            <div className="modal-actions">
              <button type="button" onClick={close}>
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

function AiExport() {
  const { profiles, profile } = useCharacter()
  useSettings().clockMode
  const initialized = useRef(false)
  const [picked, setPicked] = useState<string[]>([])
  const [skills, setSkills] = useState(true)
  const [inventory, setInventory] = useState(true)
  const [wallet, setWallet] = useState(true)
  const [planetary, setPlanetary] = useState(true)
  const [copying, setCopying] = useState(false)
  const [status, setStatus] = useState<string | null>(null)

  useEffect(() => {
    if (profiles.length === 0) {
      setPicked([])
      return
    }
    if (!initialized.current) {
      initialized.current = true
      setPicked(profile ? [profile.id] : [profiles[0]!.id])
      return
    }
    setPicked((current) => current.filter((id) => profiles.some((item) => item.id === id)))
  }, [profiles, profile])

  useEffect(() => {
    if (!status) return
    const timer = window.setTimeout(() => setStatus(null), 2400)
    return () => window.clearTimeout(timer)
  }, [status])

  const allPicked = profiles.length > 0 && picked.length === profiles.length
  const anyPart = skills || inventory || wallet || planetary
  const canCopy = picked.length > 0 && anyPart && !copying

  function toggleCharacter(id: string) {
    setPicked((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]))
  }

  async function copy() {
    if (!canCopy) return
    setCopying(true)
    setStatus(null)
    try {
      const selected = profiles.filter((item) => picked.includes(item.id))
      const coloniesByProfile = new Map<string, AiExportColonyState>()
      if (planetary) {
        await Promise.all(
          selected.map(async (item) => {
            coloniesByProfile.set(item.id, await loadExportColonies(item))
          })
        )
      }
      const text = buildAiExport(selected, { skills, inventory, wallet, planetary }, coloniesByProfile)
      await navigator.clipboard.writeText(text)
      setStatus('Copiado')
    } catch {
      setStatus('No se pudo copiar')
    } finally {
      setCopying(false)
    }
  }

  return (
    <div className="settings-row settings-export-row">
      <span className="settings-copy">
        <strong>Información para IA</strong>
        <small>
          Copia al portapapeles el estado actual de los personajes elegidos. El texto lleva solo los datos; el prompt se escribe
          fuera de la aplicación.
        </small>
      </span>
      <div className="settings-export">
        {profiles.length === 0 ? (
          <small className="settings-export-empty">No hay ningún personaje conectado.</small>
        ) : (
          <>
            <span className="settings-toggle kill-period settings-export-chars" role="group" aria-label="Personajes a exportar">
              <button type="button" className={allPicked ? 'active' : ''} aria-pressed={allPicked} onClick={() => setPicked(profiles.map((item) => item.id))}>
                Todos
              </button>
              {profiles.map((item) => {
                const active = picked.includes(item.id)
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={active ? 'active' : ''}
                    aria-pressed={active}
                    onClick={() => toggleCharacter(item.id)}
                  >
                    {item.character.name}
                  </button>
                )
              })}
            </span>
            <span className="settings-toggle kill-period" role="group" aria-label="Datos a exportar">
              <button type="button" className={skills ? 'active' : ''} aria-pressed={skills} onClick={() => setSkills((value) => !value)}>
                Habilidades
              </button>
              <button type="button" className={inventory ? 'active' : ''} aria-pressed={inventory} onClick={() => setInventory((value) => !value)}>
                Inventario
              </button>
              <button type="button" className={wallet ? 'active' : ''} aria-pressed={wallet} onClick={() => setWallet((value) => !value)}>
                Monedero
              </button>
              <button type="button" className={planetary ? 'active' : ''} aria-pressed={planetary} onClick={() => setPlanetary((value) => !value)}>
                Planetary
              </button>
            </span>
            <span className="settings-export-actions">
              <button type="button" className="settings-reset" disabled={!canCopy} onClick={() => void copy()}>
                {copying ? 'Copiando…' : 'Copiar'}
              </button>
              {status && <small className="settings-export-status">{status}</small>}
            </span>
          </>
        )}
      </div>
    </div>
  )
}

export function Settings() {
  const {
    uiScale,
    setUiScale,
    clockMode,
    setClockModePref,
    referenceHub,
    setReferenceHub,
    killboardView,
    setKillboardView,
    killboardPeriod,
    setKillboardPeriod,
    killboardEntity,
    setKillboardEntity
  } = useSettings()
  const update = useUpdate()
  const percent = Math.round(uiScale * 100)
  const busy = update.state.phase === 'checking' || update.state.phase === 'downloading' || update.state.phase === 'available'
  const canCheck = update.state.phase !== 'unsupported' && update.state.phase !== 'ready' && !busy

  useEffect(() => {
    if (killboardEntity !== 'character' && killboardPeriod === 'allTime') setKillboardPeriod('days30')
  }, [killboardEntity, killboardPeriod, setKillboardPeriod])

  return (
    <div className="stack settings-pane">
      <div className="settings-list">
        <div className="settings-row">
          <span className="settings-copy">
            <strong>Actualización</strong>
            <small>{updateCopy(update.state, update.version)}</small>
          </span>
          <span className="settings-control">
            {update.state.phase === 'ready' ? (
              <button type="button" className="settings-reset" onClick={update.install}>
                Reiniciar y actualizar
              </button>
            ) : (
              <button type="button" className="settings-reset" disabled={!canCheck} onClick={update.check}>
                Buscar
              </button>
            )}
          </span>
        </div>

        <label className="settings-row">
          <span className="settings-copy">
            <strong>Escala de la interfaz</strong>
            <small>Ajusta el tamaño del entorno. El control permanece fijo para que no se mueva al arrastrar.</small>
          </span>
          <span className="settings-control settings-scale-lock" aria-label="Control de escala (tamaño fijo)">
            <button
              type="button"
              className="settings-step"
              aria-label="Reducir escala"
              disabled={uiScale <= UI_SCALE_MIN}
              onClick={() => setUiScale(uiScale - UI_SCALE_STEP)}
            >
              −
            </button>
            <input
              type="range"
              min={UI_SCALE_MIN}
              max={UI_SCALE_MAX}
              step={UI_SCALE_STEP}
              value={uiScale}
              aria-valuetext={`${percent}%`}
              onChange={(event) => setUiScale(Number(event.target.value))}
            />
            <button
              type="button"
              className="settings-step"
              aria-label="Aumentar escala"
              disabled={uiScale >= UI_SCALE_MAX}
              onClick={() => setUiScale(uiScale + UI_SCALE_STEP)}
            >
              +
            </button>
            <span className="num settings-value">{percent}%</span>
            <button
              type="button"
              className="settings-reset"
              disabled={uiScale === UI_SCALE_DEFAULT}
              onClick={() => setUiScale(UI_SCALE_DEFAULT)}
            >
              Restablecer
            </button>
          </span>
        </label>

        <label className="settings-row">
          <span className="settings-copy">
            <strong>Mercado de referencia</strong>
            <small>Precios de materiales y del producto fabricado. Industry compara el beneficio con este mercado.</small>
          </span>
          <span className="settings-control">
            <select
              className="settings-select"
              aria-label="Mercado de referencia"
              value={referenceHub}
              onChange={(event) => setReferenceHub(event.target.value)}
            >
              {TRADE_HUBS.map((hub) => (
                <option key={hub.id} value={hub.id}>
                  {hub.name}
                </option>
              ))}
            </select>
          </span>
        </label>

        <StructureBonuses />

        <div className="settings-row settings-kill-row">
          <span className="settings-copy">
            <strong>Killboard</strong>
            <small>Vista, periodo y entidad con los que se abre Killmails. Normal muestra el listado; Estadísticas, los gráficos.</small>
          </span>
          <span className="settings-control kill-defaults">
            <span className="settings-toggle kill-period" role="group" aria-label="Vista por defecto del killboard">
              <button type="button" className={killboardView === 'normal' ? 'active' : ''} aria-pressed={killboardView === 'normal'} onClick={() => setKillboardView('normal')}>
                Normal
              </button>
              <button type="button" className={killboardView === 'stats' ? 'active' : ''} aria-pressed={killboardView === 'stats'} onClick={() => setKillboardView('stats')}>
                Estadísticas
              </button>
            </span>
            <span className="settings-toggle kill-period" role="group" aria-label="Periodo por defecto del killboard">
              <button
                type="button"
                className={killboardPeriod === 'allTime' ? 'active' : ''}
                aria-pressed={killboardPeriod === 'allTime'}
                disabled={killboardEntity !== 'character'}
                onClick={() => setKillboardPeriod('allTime')}
              >
                Todos
              </button>
              <button type="button" className={killboardPeriod === 'days30' ? 'active' : ''} aria-pressed={killboardPeriod === 'days30'} onClick={() => setKillboardPeriod('days30')}>
                30 días
              </button>
              <button type="button" className={killboardPeriod === 'month' ? 'active' : ''} aria-pressed={killboardPeriod === 'month'} onClick={() => setKillboardPeriod('month')}>
                Este mes
              </button>
              <button type="button" className={killboardPeriod === 'year' ? 'active' : ''} aria-pressed={killboardPeriod === 'year'} onClick={() => setKillboardPeriod('year')}>
                Este año
              </button>
            </span>
            <span className="settings-toggle kill-period" role="group" aria-label="Entidad por defecto del killboard">
              <button type="button" className={killboardEntity === 'character' ? 'active' : ''} aria-pressed={killboardEntity === 'character'} onClick={() => setKillboardEntity('character')}>
                Personaje
              </button>
              <button type="button" className={killboardEntity === 'corporation' ? 'active' : ''} aria-pressed={killboardEntity === 'corporation'} onClick={() => setKillboardEntity('corporation')}>
                Corporación
              </button>
              <button type="button" className={killboardEntity === 'alliance' ? 'active' : ''} aria-pressed={killboardEntity === 'alliance'} onClick={() => setKillboardEntity('alliance')}>
                Alianza
              </button>
            </span>
          </span>
        </div>

        <AiExport />

        <div className="settings-row">
          <span className="settings-copy">
            <strong>Zona horaria</strong>
            <small>Fechas de cola, mercado y monedero. El reloj de la barra sigue en EVE.</small>
          </span>
          <span className="settings-control" role="group" aria-label="Zona horaria">
            <span className="view-toggle settings-toggle">
              <button
                type="button"
                className={clockMode === 'eve' ? 'active' : ''}
                aria-pressed={clockMode === 'eve'}
                onClick={() => setClockModePref('eve')}
              >
                EVE
              </button>
              <button
                type="button"
                className={clockMode === 'local' ? 'active' : ''}
                aria-pressed={clockMode === 'local'}
                onClick={() => setClockModePref('local')}
              >
                Local
              </button>
            </span>
          </span>
        </div>
      </div>
    </div>
  )
}
