import { memo, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Isk } from '../components/Isk'
import { KillGroupChart, KillMonthChart } from '../components/KillChart'
import { Portrait } from '../components/Portrait'
import { TypeIcon } from '../components/TypeIcon'
import { Spinner } from '../components/Spinner'
import { formatCompactIsk, formatDotDate, formatDotDateTime, formatDotTime, formatNum, formatSecurity, securityColor } from '../lib/format'
import { useCharacter } from '../state/character'
import { useSettings } from '../state/settings'
import type {
  KillEntityKind,
  KillEntityStats,
  KillmailBoard,
  KillmailFeed,
  KillmailTops,
  KillmailRow,
  KillPeriod,
  KillSide,
  KillStatsPeriod,
  KillTopEntry,
  KillViewMode
} from '../types'

function characterIdOf(profileId: string): number | null {
  const id = profileId.startsWith('eve-') ? Number(profileId.slice(4)) : Number.NaN
  return Number.isInteger(id) && id > 0 ? id : null
}

function efficiencyValue(period: KillStatsPeriod): number | null {
  const total = period.iskDestroyed + period.iskLost
  if (total <= 0) return null
  return (period.iskDestroyed / total) * 100
}

function efficiency(period: KillStatsPeriod): string {
  const value = efficiencyValue(period)
  return value == null ? '—' : `${formatNum(value, 1)} %`
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="kill-stat">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  )
}

function EntityCard({
  title,
  kind,
  entity,
  period,
  empty,
  selected,
  onSelect
}: {
  title: string
  kind: KillEntityKind
  entity: KillEntityStats | null
  period: KillPeriod
  empty: string
  selected: boolean
  onSelect: (kind: KillEntityKind) => void
}) {
  const stats = entity?.[period]
  const iskTotal = stats ? stats.iskDestroyed + stats.iskLost : 0
  const destroyedShare = iskTotal > 0 && stats ? (stats.iskDestroyed / iskTotal) * 100 : 0
  return (
    <article
      className={selected ? 'card kill-card selected' : 'card kill-card'}
      aria-pressed={selected}
      onClick={() => {
        if (entity) onSelect(kind)
      }}
    >
      <header>
        <span>{title}</span>
      </header>
      {!entity || !stats ? (
        <p className="dim">{empty}</p>
      ) : (
        <>
          <p className="kill-name">{entity.name}</p>
          <div className="kill-efficiency" title={`Eficiencia ${efficiency(stats)}`}>
            <span style={{ width: `${destroyedShare}%` }} />
          </div>
          <Stat label="Naves destruidas" value={formatNum(stats.shipsDestroyed)} />
          <Stat label="Naves perdidas" value={formatNum(stats.shipsLost)} />
          <Stat label="ISK destruido" value={<Isk value={stats.iskDestroyed} />} />
          <Stat label="ISK perdido" value={<Isk value={stats.iskLost} />} />
          <Stat label="Eficiencia" value={efficiency(stats)} />
        </>
      )}
    </article>
  )
}

function spaceLabel(row: KillmailRow): string {
  if (row.security != null) return formatSecurity(row.security)
  if (row.space === 'w-space') return 'WH'
  if (row.space === 'abyssal') return 'Abisal'
  if (row.space === 'pochven') return 'Pochven'
  return ''
}

function KillRow({ row }: { row: KillmailRow }) {
  const security = row.security ?? (row.space === 'highsec' ? 0.9 : row.space === 'lowsec' ? 0.3 : row.space === 'nullsec' ? 0 : null)
  return (
    <tr
      className={row.loss ? 'kill-row loss' : 'kill-row kill'}
      onClick={() => void window.os?.openZkillKill?.(row.id)}
      title="Abrir en zKillboard"
    >
      <td className="mono" title={formatDotDateTime(row.time)}>
        <span className="kill-when">
          <span>{formatDotDate(row.time)}</span>
          <em>{formatDotTime(row.time)}</em>
        </span>
      </td>
      <td>
        <span className="item-name">
          <TypeIcon typeId={row.shipTypeId} name={row.shipName} size={32} />
          <span>
            {row.shipName}
            {row.solo ? <em className="kill-tag">solo</em> : null}
          </span>
        </span>
      </td>
      <td>
        <span className="kill-place">
          {security != null && <i style={{ color: securityColor(security) }}>{spaceLabel(row)}</i>}
          {row.systemName}
        </span>
      </td>
      <td>
        <span className="kill-pilot">
          {row.victimId ? <Portrait profileId={`eve-${row.victimId}`} name={row.victimName} small /> : <span className="portrait sm">{row.victimName.slice(0, 1)}</span>}
          <span>
            <strong>{row.victimName}</strong>
            {row.victimCorp ? <em title={row.victimCorp}>{row.victimCorp}</em> : null}
          </span>
        </span>
      </td>
      <td>
        <span className="kill-pilot">
          {row.finalBlowId ? (
            <Portrait profileId={`eve-${row.finalBlowId}`} name={row.finalBlowName} small />
          ) : (
            <span className="portrait sm">{row.finalBlowName.slice(0, 1)}</span>
          )}
          <span>
            <strong>{row.finalBlowName}</strong>
            <em>({formatNum(row.attackers)})</em>
          </span>
        </span>
      </td>
      <td className="num" title={`${formatNum(row.value, 2)} ISK`}>
        {formatCompactIsk(row.value, 'm')}
      </td>
    </tr>
  )
}

function rank(rows: Array<{ id: number; name: string; isk: number }>): KillTopEntry[] {
  const map = new Map<number, KillTopEntry>()
  for (const row of rows) {
    if (row.id <= 0) continue
    const current = map.get(row.id)
    if (current) {
      current.kills += 1
      current.isk += row.isk
    } else {
      map.set(row.id, { id: row.id, name: row.name, kills: 1, isk: row.isk })
    }
  }
  return [...map.values()].sort((a, b) => b.kills - a.kills || b.isk - a.isk)
}

function topsFromFeed(rows: KillmailRow[]): {
  topCharacters: KillTopEntry[]
  topCorporations: KillTopEntry[]
  topShips: KillTopEntry[]
} {
  return {
    topCharacters: rank(
      rows.map((row) =>
        row.loss
          ? { id: row.finalBlowId ?? 0, name: row.finalBlowName, isk: row.value }
          : { id: row.victimId ?? 0, name: row.victimName, isk: row.value }
      )
    ),
    topCorporations: rank(
      rows.map((row) =>
        row.loss
          ? { id: row.finalBlowCorpId ?? 0, name: row.finalBlowName, isk: row.value }
          : { id: row.victimCorpId ?? 0, name: row.victimCorp || row.victimName, isk: row.value }
      )
    ),
    topShips: rank(rows.map((row) => ({ id: row.shipTypeId, name: row.shipName, isk: row.value })))
  }
}

function TopList({
  title,
  rows,
  kind,
  metric,
  showTotal = false,
  loading = false
}: {
  title: string
  rows: KillTopEntry[]
  kind: 'character' | 'corporation' | 'ship'
  metric: 'kills' | 'isk'
  showTotal?: boolean
  loading?: boolean
}) {
  const ranked = useMemo(() => {
    const sorted =
      metric === 'isk'
        ? [...rows].sort((a, b) => b.isk - a.isk || b.kills - a.kills)
        : [...rows].sort((a, b) => b.kills - a.kills || b.isk - a.isk)
    const visible = sorted.slice(0, 10)
    const rest = sorted.slice(10)
    return {
      visible,
      rest:
        rest.length === 0
          ? null
          : {
              kills: rest.reduce((sum, row) => sum + row.kills, 0),
              isk: rest.reduce((sum, row) => sum + row.isk, 0)
            },
      totalKills: sorted.reduce((sum, row) => sum + row.kills, 0),
      totalIsk: sorted.reduce((sum, row) => sum + row.isk, 0)
    }
  }, [metric, rows])
  return (
    <article className="card kill-top">
      <header>
        <span>{title}</span>
        {loading && ranked.visible.length > 0 ? (
          <span className="dim loading-note">
            <Spinner /> Leyendo…
          </span>
        ) : showTotal && ranked.visible.length > 0 ? (
          <span className="kill-top-count">{metric === 'isk' ? formatCompactIsk(ranked.totalIsk) : formatNum(ranked.totalKills)}</span>
        ) : null}
      </header>
      {loading && ranked.visible.length === 0 ? (
        <p className="dim loading-note">
          <Spinner /> Leyendo…
        </p>
      ) : ranked.visible.length === 0 ? (
        <p className="dim">Sin datos.</p>
      ) : (
        <ol>
          {ranked.visible.map((row) => (
            <li key={row.id}>
              {kind === 'character' ? (
                <Portrait profileId={`eve-${row.id}`} name={row.name} small />
              ) : kind === 'ship' && row.id > 0 ? (
                <TypeIcon typeId={row.id} name={row.name} size={24} />
              ) : (
                <span className="portrait sm">{row.name.slice(0, 1)}</span>
              )}
              <span className="kill-top-name">{row.name}</span>
              <span className="kill-top-count">{metric === 'isk' ? formatCompactIsk(row.isk) : formatNum(row.kills)}</span>
            </li>
          ))}
          {ranked.rest ? (
            <li>
              <span className="portrait sm">+</span>
              <span className="kill-top-name">Resto</span>
              <span className="kill-top-count">{metric === 'isk' ? formatCompactIsk(ranked.rest.isk) : formatNum(ranked.rest.kills)}</span>
            </li>
          ) : null}
        </ol>
      )}
    </article>
  )
}

export const Killmails = memo(function Killmails() {
  const { profile } = useCharacter()
  const { killboardView, killboardPeriod, killboardEntity } = useSettings()
  const characterId = profile ? characterIdOf(profile.id) : null
  const [board, setBoard] = useState<KillmailBoard | null>(null)
  const [feed, setFeed] = useState<KillmailFeed | null>(null)
  const [loading, setLoading] = useState(false)
  const [feedLoading, setFeedLoading] = useState(false)
  const [topsLoading, setTopsLoading] = useState(false)
  const [error, setError] = useState('')
  const [period, setPeriod] = useState<KillPeriod>(killboardPeriod)
  const [kind, setKind] = useState<KillEntityKind>(killboardEntity)
  const [side, setSide] = useState<KillSide>('all')
  const [view, setView] = useState<KillViewMode>(killboardView)
  const [metric, setMetric] = useState<'kills' | 'isk'>('kills')

  useEffect(() => {
    setView(killboardView)
    setPeriod(killboardPeriod)
    setKind(killboardEntity)
  }, [killboardView, killboardPeriod, killboardEntity])

  useEffect(() => {
    if (!characterId || !window.os?.loadKillmails) {
      setBoard(null)
      return
    }
    let active = true
    setLoading(true)
    setError('')
    void window.os
      .loadKillmails(characterId)
      .then((next) => {
        if (active) setBoard(next)
      })
      .catch((reason: unknown) => {
        if (!active) return
        setBoard(null)
        setError(reason instanceof Error ? reason.message : 'No se han podido leer los killmails.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [characterId])

  const selected = useMemo(() => {
    if (!board) return null
    if (kind === 'corporation') return board.corporation
    if (kind === 'alliance') return board.alliance
    return board.character
  }, [board, kind])

  useEffect(() => {
    if (kind === 'alliance' && board && !board.alliance) setKind('character')
  }, [board, kind])

  useEffect(() => {
    if (kind !== 'character' && period === 'allTime') setPeriod('days30')
  }, [kind, period])

  useEffect(() => {
    if (view !== 'normal') {
      setFeed(null)
      setFeedLoading(false)
      setTopsLoading(false)
      return
    }
    if (!characterId || !window.os?.loadKillmailFeed) {
      setFeed(null)
      return
    }
    if (loading) return
    if (kind === 'alliance' && board && !board.alliance) {
      setFeed({ rows: [], notice: 'Este personaje no tiene alianza.', topCharacters: [], topCorporations: [], topShips: [], topShipsUsed: [] })
      setTopsLoading(false)
      return
    }
    if (kind !== 'character' && period === 'allTime') {
      setFeedLoading(false)
      setTopsLoading(false)
      return
    }
    let active = true
    const token = Date.now()
    let latestTops: KillmailTops = { topCharacters: [], topCorporations: [], topShips: [], topShipsUsed: [] }
    const stopTops = window.os?.onKillmailTops?.((progress) => {
      if (!active || progress.token !== token) return
      latestTops = {
        topCharacters: progress.topCharacters,
        topCorporations: progress.topCorporations,
        topShips: progress.topShips,
        topShipsUsed: progress.topShipsUsed
      }
      setFeed((current) => (current ? { ...current, ...latestTops } : current))
    })
    setFeedLoading(true)
    setTopsLoading(true)
    setFeed((current) =>
      current
        ? { ...current, topCharacters: [], topCorporations: [], topShips: [], topShipsUsed: [] }
        : current
    )
    void (async () => {
      const feedTask = (async () => {
        try {
          const next = await window.os!.loadKillmailFeed!(characterId, kind, side, period)
          if (!active) return
          setFeed({ ...next, ...latestTops })
        } catch (reason: unknown) {
          if (!active) return
          setFeed({
            rows: [],
            notice: reason instanceof Error ? reason.message : 'No se ha podido leer el listado de killmails.',
            ...latestTops
          })
        } finally {
          if (active) setFeedLoading(false)
        }
      })()
      const topsTask = (async () => {
        if (!window.os?.loadKillmailTops) {
          if (active) setTopsLoading(false)
          return
        }
        try {
          const tops: KillmailTops = await window.os.loadKillmailTops(characterId, kind, side, period, token)
          if (!active) return
          latestTops = tops
          setFeed((current) => (current ? { ...current, ...tops } : { rows: [], notice: null, ...tops }))
        } catch {
          if (!active) return
        } finally {
          if (active) setTopsLoading(false)
        }
      })()
      await Promise.all([feedTask, topsTask])
    })()
    return () => {
      active = false
      stopTops?.()
    }
  }, [characterId, kind, side, period, board, loading, view])

  const selectedTitle =
    kind === 'corporation' ? 'Corporación' : kind === 'alliance' ? 'Alianza' : 'Personaje'

  const tops = useMemo(() => {
    if (period === 'allTime' && side !== 'losses' && selected) {
      return {
        topCharacters: kind === 'character' ? selected.topCharacters : (feed?.topCharacters ?? []),
        topCorporations: kind === 'character' ? selected.topCorporations : (feed?.topCorporations ?? []),
        topShips: feed?.topShips ?? [],
        topShipsUsed: feed?.topShipsUsed ?? []
      }
    }
    const fromFeed = topsFromFeed(feed?.rows ?? [])
    return {
      topCharacters: kind === 'character' ? fromFeed.topCharacters : (feed?.topCharacters ?? []),
      topCorporations: kind === 'corporation' ? fromFeed.topCorporations : (feed?.topCorporations ?? []),
      topShips: feed?.topShips ?? [],
      topShipsUsed: feed?.topShipsUsed ?? []
    }
  }, [period, side, selected, feed, kind])

  return (
    <div className="stack kill-pane">
      <div className="toolbar">
        <div className="toolbar-start">
          <div className="settings-toggle kill-period" role="group" aria-label="Vista">
            <button type="button" className={view === 'normal' ? 'active' : ''} aria-pressed={view === 'normal'} onClick={() => setView('normal')}>
              Normal
            </button>
            <button type="button" className={view === 'stats' ? 'active' : ''} aria-pressed={view === 'stats'} onClick={() => setView('stats')}>
              Estadísticas
            </button>
          </div>
          <div className="settings-toggle kill-period" role="group" aria-label="Periodo">
            <button
              type="button"
              className={period === 'allTime' ? 'active' : ''}
              aria-pressed={period === 'allTime'}
              disabled={kind !== 'character'}
              onClick={() => setPeriod('allTime')}
            >
              Todos
            </button>
            <button type="button" className={period === 'days30' ? 'active' : ''} aria-pressed={period === 'days30'} onClick={() => setPeriod('days30')}>
              30 días
            </button>
            <button type="button" className={period === 'month' ? 'active' : ''} aria-pressed={period === 'month'} onClick={() => setPeriod('month')}>
              Este mes
            </button>
            <button type="button" className={period === 'year' ? 'active' : ''} aria-pressed={period === 'year'} onClick={() => setPeriod('year')}>
              Este año
            </button>
          </div>
          <div className="settings-toggle kill-period" role="group" aria-label="Entidad">
            <button type="button" className={kind === 'character' ? 'active' : ''} aria-pressed={kind === 'character'} onClick={() => setKind('character')}>
              Personaje
            </button>
            <button type="button" className={kind === 'corporation' ? 'active' : ''} aria-pressed={kind === 'corporation'} onClick={() => setKind('corporation')}>
              Corporación
            </button>
            <button
              type="button"
              className={kind === 'alliance' ? 'active' : ''}
              aria-pressed={kind === 'alliance'}
              disabled={!board?.alliance}
              onClick={() => setKind('alliance')}
            >
              Alianza
            </button>
          </div>
        </div>
        <span className="dim">
          {error
            ? error
            : loading
              ? (
                  <span className="loading-note">
                    <Spinner /> Leyendo…
                  </span>
                )
              : period === 'month'
                ? board?.monthLabel ?? 'Este mes'
                : period === 'year'
                  ? board?.yearLabel ?? 'Este año'
                  : period === 'days30'
                    ? 'Últimos 30 días'
                    : null}
        </span>
      </div>
      {board?.notice && <p className="ind-note">{board.notice}</p>}
      <div className="kill-scroll">
        {view === 'stats' ? (
          <>
            <div className="kill-grid">
              <EntityCard
                title="Personaje"
                kind="character"
                entity={board?.character ?? null}
                period={period}
                empty={loading ? 'Cargando…' : 'Sin datos del personaje.'}
                selected={kind === 'character'}
                onSelect={setKind}
              />
              <EntityCard
                title="Corporación"
                kind="corporation"
                entity={board?.corporation ?? null}
                period={period}
                empty={loading ? 'Cargando…' : 'Sin datos de la corporación.'}
                selected={kind === 'corporation'}
                onSelect={setKind}
              />
              <EntityCard
                title="Alianza"
                kind="alliance"
                entity={board?.alliance ?? null}
                period={period}
                empty={loading ? 'Cargando…' : board && !board.alliance ? 'Sin alianza.' : 'Sin datos de la alianza.'}
                selected={kind === 'alliance'}
                onSelect={setKind}
              />
            </div>
            <div className="kill-charts">
              <KillMonthChart points={selected?.months ?? []} title={`Actividad · ${selected?.name ?? selectedTitle}`} />
              <KillGroupChart groups={selected?.groups ?? []} title={`Clases de nave · ${selected?.name ?? selectedTitle}`} />
            </div>
          </>
        ) : (
          <div className="kill-board">
            <div className="kill-feed">
              <div className="toolbar">
                <div className="settings-toggle kill-period" role="group" aria-label="Listado">
                  <button type="button" className={side === 'all' ? 'active' : ''} aria-pressed={side === 'all'} onClick={() => setSide('all')}>
                    Todos
                  </button>
                  <button type="button" className={side === 'kills' ? 'active' : ''} aria-pressed={side === 'kills'} onClick={() => setSide('kills')}>
                    Naves destruidas
                  </button>
                  <button type="button" className={side === 'losses' ? 'active' : ''} aria-pressed={side === 'losses'} onClick={() => setSide('losses')}>
                    Naves perdidas
                  </button>
                </div>
                <span className="dim">
                  {feedLoading ? (
                    <span className="loading-note">
                      <Spinner /> Leyendo killmails…
                    </span>
                  ) : (
                    `${formatNum(feed?.rows.length ?? 0)} recientes · ${selected?.name ?? selectedTitle}`
                  )}
                </span>
              </div>
              {feed?.notice && !feedLoading && feed.rows.length === 0 ? (
                <p className="empty">{feed.notice}</p>
              ) : (
                <div className="kill-table-wrap">
                  <table className="kill-table">
                    <thead>
                      <tr>
                        <th>Hora</th>
                        <th>Nave</th>
                        <th>Ubicación</th>
                        <th>Víctima</th>
                        <th>Golpe final</th>
                        <th className="num">ISK</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(feed?.rows ?? []).map((row) => (
                        <KillRow key={row.id} row={row} />
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            <aside className="kill-tops">
              <div className="settings-toggle kill-period kill-tops-metric" role="group" aria-label="Orden de los tops">
                <button type="button" className={metric === 'kills' ? 'active' : ''} aria-pressed={metric === 'kills'} onClick={() => setMetric('kills')}>
                  N
                </button>
                <button type="button" className={metric === 'isk' ? 'active' : ''} aria-pressed={metric === 'isk'} onClick={() => setMetric('isk')}>
                  ISK
                </button>
              </div>
              {kind !== 'character' ? <TopList title="Top Characters" rows={tops.topCharacters} kind="character" metric={metric} loading={topsLoading} /> : null}
              {kind !== 'corporation' ? (
                <TopList
                  title="Top Corporations"
                  rows={tops.topCorporations}
                  kind="corporation"
                  metric={metric}
                  showTotal={kind === 'character'}
                  loading={topsLoading && !(period === 'allTime' && kind === 'character')}
                />
              ) : null}
              <TopList title="Top Ships" rows={tops.topShips} kind="ship" metric={metric} loading={topsLoading} />
              <TopList title="Top Ship Used" rows={tops.topShipsUsed} kind="ship" metric={metric} loading={topsLoading} />
            </aside>
          </div>
        )}
      </div>
    </div>
  )
})
