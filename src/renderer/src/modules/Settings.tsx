import { useEffect, useState } from 'react'
import { STRUCTURE_MATERIAL_PRESETS, TRADE_HUBS, type StructureBonus } from '../../../shared/industry'
import { formatNum } from '../lib/format'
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
  const [system, setSystem] = useState('')
  const [name, setName] = useState('')
  const [preset, setPreset] = useState<string>('null-t2')
  const [custom, setCustom] = useState('5,99')
  const [guided, setGuided] = useState<string | null>(null)
  const chosen = STRUCTURE_MATERIAL_PRESETS.find((row) => row.id === preset)
  const material = preset === 'custom' ? parsePercent(custom) : (chosen?.material ?? null)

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
    setStructureGuide(null)
  }, [structureGuide, structureBonuses, setStructureGuide])

  useEffect(() => {
    if (!guided) return
    const node = document.querySelector<HTMLElement>(`[data-guide="${CSS.escape(guided)}"]`)
    node?.focus()
  }, [guided, structureBonuses, preset])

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
    <div className="settings-row settings-structures-row">
      <span className="settings-copy">
        <strong>Estructuras de fabricación</strong>
        <small>
          Bono de materiales del sitio donde está el plano, además del ME. En nullsec, un complejo con rig T2 es 5,99 %. Copia
          la estación si tiene otro rig, y en el plano elige cuál usar. Si el sistema no está aquí, solo cuenta el 1 % del casco.
        </small>
      </span>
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
        {structureBonuses.length > 0 && (
          <ul className="settings-structure-list">
            {structureBonuses.map((row) => {
              const rowPreset = STRUCTURE_MATERIAL_PRESETS.find((item) => Math.abs(item.material - row.material) < 1e-8)
              const value = rowPreset?.id ?? (row.material > 0 ? 'keep' : '')
              const key = structureKey(row.system, row.name)
              return (
                <li key={row.id} className={guided === key ? 'guided' : undefined}>
                  <span>
                    <strong>{row.system}</strong>
                    {row.name ? ` · ${row.name}` : ''}
                    {row.material > 0 ? ` · ${bonusPercent(row.material)}` : ' · sin bono'}
                  </span>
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
                </li>
              )
            })}
          </ul>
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

        <div className="settings-row">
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
