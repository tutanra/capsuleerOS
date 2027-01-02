import { formatDotDateTime, formatEveDate, formatIsk, formatNum, formatSecurity, formatSignedIsk } from './format'
import { isTraining, liveTrainingQueue, studiedPercent } from './training'
import type {
  Asset,
  AssetLocation,
  CharacterProfile,
  JournalRow,
  PlanetColony,
  PlanetSite,
  PlanetSiteKind,
  Skill,
  SkillGroup,
  TrainingJob
} from '../types'

export type AiExportParts = {
  skills: boolean
  inventory: boolean
  wallet: boolean
  planetary: boolean
}

export type AiExportColonyState = PlanetColony[] | null

function formatVolume(value: number): string {
  if (value <= 0) return formatNum(0)
  if (value < 1) return formatNum(value, 2)
  return formatNum(value, Number.isInteger(value) ? 0 : 1)
}

function treeValue(asset: Asset): number {
  return asset.value + asset.contents.reduce((sum, child) => sum + treeValue(child), 0)
}

function treeVolume(asset: Asset): number {
  return asset.volume + asset.contents.reduce((sum, child) => sum + treeVolume(child), 0)
}

function countAssets(assets: Asset[]): number {
  return assets.reduce((sum, asset) => sum + 1 + countAssets(asset.contents), 0)
}

function sumAssets(assets: Asset[]) {
  return {
    count: countAssets(assets),
    value: assets.reduce((sum, asset) => sum + treeValue(asset), 0),
    volume: assets.reduce((sum, asset) => sum + treeVolume(asset), 0)
  }
}

function roleLabel(kind: PlanetSiteKind): string {
  if (kind === 'extractor') return 'Extractor'
  if (kind === 'basic') return 'Fábrica básica'
  if (kind === 'advanced') return 'Fábrica avanzada'
  if (kind === 'hightech') return 'Alta tecnología'
  if (kind === 'storage') return 'Almacén'
  if (kind === 'launchpad') return 'Launchpad'
  return 'Mando'
}

function siteTitle(site: PlanetSite): string {
  if (site.kind === 'extractor') return site.product ?? 'Extractor'
  if (site.schematic) return site.schematic
  return roleLabel(site.kind)
}

function extractorRemain(site: PlanetSite, now: number): string | null {
  if (site.kind !== 'extractor') return null
  if (!site.expires) return 'sin programa'
  const minutes = Math.round((Date.parse(site.expires) - now) / 60_000)
  if (!Number.isFinite(minutes) || minutes <= 0 || site.expired) return 'caducado'
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor((minutes % 1440) / 60)
  const mins = minutes % 60
  if (days > 0) return `caduca en ${days} d ${hours} h`
  if (hours > 0) return `caduca en ${hours} h ${mins} min`
  return `caduca en ${mins} min`
}

function indent(depth: number): string {
  return '  '.repeat(depth)
}

function assetLine(asset: Asset, depth: number): string[] {
  const copy = asset.copy ? ' · copia' : ''
  const ship = asset.ship ? ' · nave' : ''
  const lines = [
    `${indent(depth)}${asset.name} x ${formatNum(asset.qty)} · ${formatVolume(asset.volume)} m³ · ${formatIsk(treeValue(asset))} ISK${copy}${ship}`
  ]
  for (const child of asset.contents) lines.push(...assetLine(child, depth + 1))
  return lines
}

function inventoryBlock(locations: AssetLocation[]): string[] {
  const totals = sumAssets(locations.flatMap((place) => place.assets))
  const lines = [
    'Inventario',
    `Totales: ${formatNum(totals.count)} objetos · ${formatVolume(totals.volume)} m³ · ${formatIsk(totals.value)} ISK`
  ]
  if (locations.length === 0 || totals.count === 0) {
    lines.push('Sin activos visibles.')
    return lines
  }
  for (const place of locations) {
    const placeTotals = sumAssets(place.assets)
    const detail = place.detail ? ` · ${place.detail}` : ''
    lines.push(
      `${place.name}${detail} · ${formatNum(placeTotals.count)} objetos · ${formatVolume(placeTotals.volume)} m³ · ${formatIsk(placeTotals.value)} ISK`
    )
    if (place.assets.length === 0) {
      lines.push('  Vacío.')
      continue
    }
    for (const asset of place.assets) lines.push(...assetLine(asset, 1))
  }
  return lines
}

function journalLine(row: JournalRow): string {
  return `  ${formatDotDateTime(row.when)} | ${row.ref} | ${row.party} | ${formatSignedIsk(row.amount)} | ${formatIsk(row.balance)}`
}

function walletBlock(wallet: number, journal: JournalRow[]): string[] {
  const lines = ['Monedero', `Saldo: ${formatIsk(wallet)} ISK`, 'Diario:']
  if (journal.length === 0) {
    lines.push('  Sin movimientos visibles.')
    return lines
  }
  for (const row of journal) lines.push(journalLine(row))
  return lines
}

function holdText(name: string, amount: number, volume: number, value: number): string {
  const worth = value > 0 ? ` · ${formatIsk(value)} ISK` : ''
  return `${name} x ${formatNum(amount)} · ${formatVolume(volume)} m³${worth}`
}

function siteBlock(site: PlanetSite, now: number): string[] {
  const remain = extractorRemain(site, now)
  const role = roleLabel(site.kind)
  const title = siteTitle(site)
  const bits = title === role ? [role] : [role, title]
  if (remain) bits.push(remain)
  if (site.capacity != null && site.capacity > 0) bits.push(`capacidad ${formatVolume(site.capacity)} m³`)
  const lines = [`  ${bits.join(' · ')}`]
  if (site.contents.length === 0) lines.push('    Vacío.')
  for (const item of site.contents) {
    lines.push(`    ${holdText(item.name, item.amount, item.volume, item.value)}`)
  }
  for (const route of site.routes) {
    lines.push(`    Ruta: ${route.name} x ${formatNum(route.quantity)} → ${route.to}`)
  }
  return lines
}

function colonyBlock(colony: PlanetColony, now: number): string[] {
  const bits = [`${colony.name} (${colony.system})`, colony.planetType, `nivel ${colony.upgradeLevel}`]
  if (colony.incomePerHour != null) bits.push(`${formatIsk(colony.incomePerHour)} ISK/h`)
  if (colony.estimatedFinal != null) bits.push(`estimado ${formatIsk(colony.estimatedFinal)} ISK`)
  if (colony.updated) bits.push(`actualizado ${formatDotDateTime(colony.updated)}`)
  const lines = [bits.join(' · ')]
  if (colony.sites.length === 0) {
    lines.push('  Sin instalaciones.')
    return lines
  }
  for (const site of colony.sites) lines.push(...siteBlock(site, now))
  return lines
}

function planetaryBlock(colonies: AiExportColonyState | undefined, now: number): string[] {
  const lines = ['Planetary']
  if (colonies === null) {
    lines.push('Sin permiso para leer las colonias.')
    return lines
  }
  const rows = colonies ?? []
  if (rows.length === 0) {
    lines.push('Sin colonias.')
    return lines
  }
  for (const colony of rows) lines.push(...colonyBlock(colony, now))
  return lines
}

function skillLine(skill: Skill): string {
  const bits = [`${skill.name} · nivel ${skill.level}`]
  if (skill.rank != null) bits.push(`rango ${skill.rank}`)
  bits.push(`${formatNum(skill.sp)} SP`)
  if (skill.nextSp != null && skill.level < 5) bits.push(`siguiente ${formatNum(skill.nextSp)} SP`)
  return `  ${bits.join(' · ')}`
}

function queueLine(job: TrainingJob, index: number, now: number): string {
  const training = index === 0 && isTraining(job, now)
  const bits = [`${index + 1}. ${job.name} ${job.from} → ${job.to}`]
  if (training) bits.push(`${studiedPercent(job, now)}%`)
  bits.push(`${formatNum(job.remainingSp ?? 0)} SP`)
  bits.push(job.remaining || 'en pausa')
  bits.push(`fin ${formatEveDate(job.finishAt)}`)
  return `  ${bits.join(' · ')}`
}

function skillsBlock(profile: CharacterProfile, now: number): string[] {
  const trained = profile.skillGroups.flatMap((group) => group.skills)
  const queue = liveTrainingQueue(profile.trainingQueue, now)
  const queueSp = queue.reduce((sum, job) => sum + (job.remainingSp ?? 0), 0)
  const lines = [
    'Habilidades',
    `Puntos: ${formatNum(profile.character.skillpoints)} SP`,
    `Entrenadas: ${formatNum(trained.length)}`
  ]
  if (profile.accelerator) {
    const bonus = profile.accelerator.name.includes(`+${profile.accelerator.bonus}`)
      ? profile.accelerator.name
      : `${profile.accelerator.name} +${profile.accelerator.bonus}`
    lines.push(`Implantes: ${bonus}`)
  }
  if (profile.multipilot) lines.push(`Multipilot: ${profile.multipilot.activeQueues} colas activas`)
  lines.push('Cola:')
  if (queue.length === 0) {
    lines.push('  Sin trabajos en la cola.')
  } else {
    lines.push(`  ${formatNum(queue.length)} trabajos · ${formatNum(queueSp)} SP restantes · ${profile.queueSummary}`)
    for (const [index, job] of queue.entries()) lines.push(queueLine(job, index, now))
  }
  if (profile.skillGroups.length === 0) {
    lines.push('Sin habilidades visibles.')
    return lines
  }
  for (const group of profile.skillGroups) {
    lines.push(...skillGroupLines(group))
  }
  return lines
}

function skillGroupLines(group: SkillGroup): string[] {
  const lines = [`${group.name} · ${formatNum(group.skills.length)}`]
  for (const skill of group.skills) lines.push(skillLine(skill))
  return lines
}

function situationBlock(profile: CharacterProfile): string[] {
  const { character } = profile
  const lines = [
    `=== ${character.name} ===`,
    `Corporación: ${character.corp}`,
    `Alianza: ${character.alliance}`,
    `Sistema: ${formatSecurity(character.security)} ${character.system} · ${character.region}`,
    `Estación: ${character.station}`,
    `Nave: ${character.ship}`,
    `Clon: ${character.clone}`
  ]
  if (profile.notice) lines.push(`Aviso: ${profile.notice}`)
  return lines
}

export function characterIdOf(profileId: string): number | null {
  const id = profileId.startsWith('eve-') ? Number(profileId.slice(4)) : Number.NaN
  return Number.isInteger(id) && id > 0 ? id : null
}

export function coloniesWithSites(colonies: PlanetColony[] | undefined): PlanetColony[] {
  return (colonies ?? []).filter((colony) => Array.isArray(colony.sites))
}

export async function loadExportColonies(profile: CharacterProfile): Promise<AiExportColonyState> {
  const cached = coloniesWithSites(profile.colonies)
  const id = characterIdOf(profile.id)
  if (!id || !window.os?.loadColonies) return cached
  try {
    const rows = await window.os.loadColonies(id)
    if (rows == null) return null
    return rows
  } catch {
    return cached
  }
}

export function buildAiExport(
  profiles: CharacterProfile[],
  parts: AiExportParts,
  coloniesByProfile: Map<string, AiExportColonyState>,
  exportedAt: Date = new Date()
): string {
  const blocks = ['capsuleerOS', `Exportado: ${formatDotDateTime(exportedAt)}`]
  for (const profile of profiles) {
    const section = [...situationBlock(profile)]
    if (parts.skills) {
      section.push('')
      section.push(...skillsBlock(profile, exportedAt.getTime()))
    }
    if (parts.inventory) {
      section.push('')
      section.push(...inventoryBlock(profile.locations))
    }
    if (parts.wallet) {
      section.push('')
      section.push(...walletBlock(profile.character.wallet, profile.journal))
    }
    if (parts.planetary) {
      section.push('')
      section.push(...planetaryBlock(coloniesByProfile.get(profile.id), exportedAt.getTime()))
    }
    blocks.push('', ...section)
  }
  return `${blocks.join('\n')}\n`
}
