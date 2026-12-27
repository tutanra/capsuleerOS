import { useMemo, useState } from 'react'
import { formatCompactIsk, formatNum } from '../lib/format'
import type { KillGroupStat, KillMonthPoint } from '../types'

type Metric = 'ships' | 'isk'

function maxOf(points: KillMonthPoint[], metric: Metric): number {
  return Math.max(
    1,
    ...points.map((point) => (metric === 'ships' ? Math.max(point.shipsDestroyed, point.shipsLost) : Math.max(point.iskDestroyed, point.iskLost)))
  )
}

export function KillMonthChart({ points, title }: { points: KillMonthPoint[]; title: string }) {
  const [metric, setMetric] = useState<Metric>('ships')
  const [hover, setHover] = useState<number | null>(null)
  const peak = useMemo(() => maxOf(points, metric), [points, metric])
  const active = hover != null ? points[hover] : null
  const empty = points.every((point) => point.shipsDestroyed + point.shipsLost === 0)

  return (
    <article className="card kill-chart-card">
      <header>
        <span>{title}</span>
        <div className="settings-toggle kill-period" role="group" aria-label="Métrica del gráfico">
          <button type="button" className={metric === 'ships' ? 'active' : ''} aria-pressed={metric === 'ships'} onClick={() => setMetric('ships')}>
            Naves
          </button>
          <button type="button" className={metric === 'isk' ? 'active' : ''} aria-pressed={metric === 'isk'} onClick={() => setMetric('isk')}>
            ISK
          </button>
        </div>
      </header>
      {empty ? (
        <p className="dim">Sin actividad en los últimos 12 meses.</p>
      ) : (
        <>
          <div className="kill-chart" onMouseLeave={() => setHover(null)}>
            {points.map((point, index) => {
              const destroyed = metric === 'ships' ? point.shipsDestroyed : point.iskDestroyed
              const lost = metric === 'ships' ? point.shipsLost : point.iskLost
              return (
                <button
                  key={point.key}
                  type="button"
                  className={hover === index ? 'kill-month active' : 'kill-month'}
                  onMouseEnter={() => setHover(index)}
                  onFocus={() => setHover(index)}
                >
                  <span className="kill-bars">
                    <i className="kill" style={{ height: `${(destroyed / peak) * 100}%` }} />
                    <i className="loss" style={{ height: `${(lost / peak) * 100}%` }} />
                  </span>
                  <span className="kill-month-label">{point.label}</span>
                </button>
              )
            })}
          </div>
          <p className="kill-chart-legend">
            <span className="kill">Destruidas</span>
            <span className="loss">Perdidas</span>
            <span className="dim">
              {active
                ? metric === 'ships'
                  ? `${active.label}: ${formatNum(active.shipsDestroyed)} destruidas · ${formatNum(active.shipsLost)} perdidas`
                  : `${active.label}: ${formatCompactIsk(active.iskDestroyed)} ISK destruidos · ${formatCompactIsk(active.iskLost)} ISK perdidos`
                : 'Últimos 12 meses'}
            </span>
          </p>
        </>
      )}
    </article>
  )
}

export function KillGroupChart({ groups, title }: { groups: KillGroupStat[]; title: string }) {
  const peak = Math.max(1, ...groups.map((group) => Math.max(group.shipsDestroyed, group.shipsLost)))
  return (
    <article className="card kill-chart-card">
      <header>
        <span>{title}</span>
      </header>
      {groups.length === 0 ? (
        <p className="dim">Sin clases de nave registradas.</p>
      ) : (
        <ul className="kill-groups">
          {groups.map((group) => (
            <li key={group.groupId}>
              <span className="kill-group-name">{group.name}</span>
              <span className="kill-group-bars">
                <i className="kill" style={{ width: `${(group.shipsDestroyed / peak) * 100}%` }} />
                <i className="loss" style={{ width: `${(group.shipsLost / peak) * 100}%` }} />
              </span>
              <span className="kill-group-count">
                {formatNum(group.shipsDestroyed)} / {formatNum(group.shipsLost)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </article>
  )
}
