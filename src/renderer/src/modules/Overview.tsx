import { memo, useEffect, useState, type ReactNode } from 'react'
import { Portrait } from '../components/Portrait'
import { Isk } from '../components/Isk'
import { Pips } from '../components/Pips'
import { Spinner } from '../components/Spinner'
import { formatEveDate, formatNum, formatSecurity, securityColor } from '../lib/format'
import { isTraining, liveTrainingQueue, queueRemainingLabel, studiedPercent, useNow } from '../lib/training'
import { useCharacter } from '../state/character'
import { useSettings } from '../state/settings'
import type { CharacterOrder, IndustryCatalog, ModuleId, PlanetColony } from '../types'

type Props = {
  onOpen: (module: ModuleId) => void
}

function characterIdOf(profileId: string): number | null {
  const id = profileId.startsWith('eve-') ? Number(profileId.slice(4)) : Number.NaN
  return Number.isInteger(id) && id > 0 ? id : null
}

function colonyBoard(colonies: PlanetColony[]) {
  let launchpad = 0
  for (const colony of colonies) {
    for (const site of colony.sites ?? []) {
      if (site.kind === 'launchpad') {
        for (const item of site.contents) launchpad += item.value
      }
    }
  }
  return { count: colonies.length, launchpad }
}

function orderBoard(orders: CharacterOrder[]) {
  let buys = 0
  let sells = 0
  let buyIsk = 0
  let sellIsk = 0
  for (const order of orders) {
    const value = order.price * order.remain
    if (order.buy) {
      buys += 1
      buyIsk += value
    } else {
      sells += 1
      sellIsk += value
    }
  }
  return { buys, sells, buyIsk, sellIsk }
}

function industryBoard(catalog: IndustryCatalog | null) {
  const rows = catalog?.blueprints ?? []
  const copies = rows.filter((row) => row.copy).length
  const systems = new Set(rows.map((row) => row.system).filter(Boolean)).size
  return { total: rows.length, originals: rows.length - copies, copies, systems }
}

function BoardStat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="board-stat">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  )
}

function BoardCard({
  title,
  module,
  onOpen,
  children
}: {
  title: string
  module: ModuleId
  onOpen: (module: ModuleId) => void
  children: ReactNode
}) {
  return (
    <button type="button" className="card board-card" onClick={() => onOpen(module)}>
      <header>
        <span>{title}</span>
      </header>
      <div className="board-body">{children}</div>
    </button>
  )
}

export const Overview = memo(function Overview({ onOpen }: Props) {
  const { profile, authGeneration } = useCharacter()
  useSettings().clockMode
  const now = useNow()
  const [colonies, setColonies] = useState<PlanetColony[] | null>(null)
  const [colonyDenied, setColonyDenied] = useState(false)
  const [industry, setIndustry] = useState<IndustryCatalog | null>(null)

  useEffect(() => {
    if (!profile) return
    const cached = (profile.colonies ?? []).filter((colony) => Array.isArray(colony.sites))
    setColonies(cached.length > 0 ? cached : null)
    setColonyDenied(profile.notice?.includes('planetary') ?? false)
    const id = characterIdOf(profile.id)
    if (!id || !window.os?.loadColonies) {
      setColonies(cached)
      return
    }
    let active = true
    void window.os
      .loadColonies(id)
      .then((rows) => {
        if (!active) return
        if (rows == null) {
          setColonyDenied(true)
          setColonies([])
          return
        }
        setColonyDenied(false)
        setColonies(rows)
      })
      .catch(() => {
        if (!active) return
        setColonies(cached)
      })
    return () => {
      active = false
    }
  }, [profile, authGeneration])

  useEffect(() => {
    if (!profile) return
    const id = characterIdOf(profile.id)
    if (!id || !window.os?.listIndustry) {
      setIndustry({ blueprints: [], efficiencyKnown: false, notice: 'Industry necesita un personaje de ESI.' })
      return
    }
    let active = true
    setIndustry(null)
    void window.os
      .listIndustry(id)
      .then((result) => {
        if (active) setIndustry(result)
      })
      .catch(() => {
        if (active) setIndustry({ blueprints: [], efficiencyKnown: false, notice: 'No se pudo leer la industria.' })
      })
    return () => {
      active = false
    }
  }, [profile, authGeneration])

  if (!profile) return null
  const { character, trainingQueue, accelerator, multipilot } = profile
  const queue = liveTrainingQueue(trainingQueue, now)
  const current = queue[0]
  const training = isTraining(current, now)
  const studied = current && training ? studiedPercent(current, now) : null
  const colony = colonies ? colonyBoard(colonies) : null
  const market = orderBoard(profile.orders)
  const industryStats = industryBoard(industry)

  return (
    <div className="overview">
      <div className="overview-col">
        <div className="identity">
          <Portrait profileId={profile.id} name={character.name} />
          <div>
            <h2>{character.name}</h2>
            <p>{character.corp}</p>
            <p className="dim">{character.alliance}</p>
          </div>
        </div>

        <section className="card">
          <header>
            <span>Entrenando</span>
            <span className="dim">Cola {queueRemainingLabel(trainingQueue, now)}</span>
          </header>
          {current ? (
            <>
              <div className="train-now">
                <strong>
                  {training && <i className="train-blink" title="Entrenando" />}
                  {current.name}
                </strong>
                <span className="train-now-meta">
                  {studied != null && <span className="train-pct">{studied}%</span>}
                  <Pips
                    level={current.from}
                    queueTo={current.to}
                    trainingTo={training ? current.to : undefined}
                  />
                </span>
              </div>
              <div className="bar" aria-hidden="true">
                <span style={{ width: `${studied ?? Math.round(current.progress * 100)}%` }} />
              </div>
              <div className="train-eta">
                <span className="train-eta-left dim">Restante {current.remaining}</span>
                <span className="train-eta-right mono">{formatEveDate(current.finishAt)}</span>
              </div>
            </>
          ) : (
            <p className="dim">Sin entrenamiento activo</p>
          )}
        </section>

        <dl className="facts">
          <div>
            <dt>Sistema</dt>
            <dd>
              <i style={{ color: securityColor(character.security) }}>{formatSecurity(character.security)}</i>{' '}
              {character.system}
            </dd>
          </div>
          <div>
            <dt>Estación</dt>
            <dd>{character.station}</dd>
          </div>
          <div>
            <dt>Nave</dt>
            <dd>{character.ship}</dd>
          </div>
          <div>
            <dt>Clon</dt>
            <dd>{character.clone}</dd>
          </div>
          <div>
            <dt>Puntos de habilidad</dt>
            <dd className="mono">{formatNum(character.skillpoints)}</dd>
          </div>
          <div>
            <dt>Monedero</dt>
            <dd className="mono">
              <Isk value={character.wallet} />
            </dd>
          </div>
          {accelerator && (
            <div>
              <dt>Implantes</dt>
              <dd>
                {accelerator.name.includes(`+${accelerator.bonus}`)
                  ? accelerator.name
                  : `${accelerator.name} +${accelerator.bonus}`}{' '}
                · <em className="status-on">Activo</em>
              </dd>
            </div>
          )}
          {multipilot && (
            <div>
              <dt>Multipilot</dt>
              <dd>
                <em className="status-on">Activo</em>
              </dd>
            </div>
          )}
        </dl>
      </div>

      <div className="overview-col overview-board">
        <BoardCard title="Colonias" module="planetary" onOpen={onOpen}>
          {colonyDenied ? (
            <p className="dim">Sin permiso para leer las colonias.</p>
          ) : colonies == null ? (
            <p className="dim">
              <Spinner /> Leyendo colonias…
            </p>
          ) : colonies.length === 0 ? (
            <p className="dim">Sin colonias.</p>
          ) : (
            <>
              <BoardStat label="Colonias" value={formatNum(colony?.count ?? 0)} />
              <BoardStat label="En launchpads" value={<Isk value={colony?.launchpad ?? 0} />} />
            </>
          )}
        </BoardCard>

        <BoardCard title="Industria" module="industry" onOpen={onOpen}>
          {industry == null ? (
            <p className="dim">
              <Spinner /> Leyendo planos…
            </p>
          ) : industry.notice ? (
            <p className="dim">{industry.notice}</p>
          ) : industryStats.total === 0 ? (
            <p className="dim">Sin planos.</p>
          ) : (
            <>
              <BoardStat label="Planos" value={formatNum(industryStats.total)} />
              <BoardStat label="Originales" value={formatNum(industryStats.originals)} />
              <BoardStat label="Copias" value={formatNum(industryStats.copies)} />
              <BoardStat label="Sistemas" value={formatNum(industryStats.systems)} />
            </>
          )}
        </BoardCard>

        <BoardCard title="Mercado" module="market" onOpen={onOpen}>
          {profile.orders.length === 0 ? (
            <p className="dim">Sin órdenes abiertas.</p>
          ) : (
            <>
              <BoardStat label="Compras" value={formatNum(market.buys)} />
              <BoardStat label="Ventas" value={formatNum(market.sells)} />
              <BoardStat label="ISK en compra" value={<Isk value={market.buyIsk} />} />
              <BoardStat label="Valor en venta" value={<Isk value={market.sellIsk} />} />
            </>
          )}
        </BoardCard>
      </div>
    </div>
  )
})
