import { version as packageVersion } from '../../../../package.json'
import { useUpdate } from '../state/update'
import { ModuleIcon } from './Icons'
import { MODULES, NEOCOM, UTILITIES, type ModuleId } from '../types'

type Props = {
  active: ModuleId
  onSelect: (module: ModuleId) => void
}

function NeoButton({
  id,
  active,
  util,
  onSelect
}: {
  id: ModuleId
  active: ModuleId
  util?: boolean
  onSelect: (module: ModuleId) => void
}) {
  const meta = MODULES[id]
  const classes = ['neo-btn']
  if (util) classes.push('util')
  const selected = active === id || (id === 'wallet' && active === 'market')
  if (selected) classes.push('active')
  return (
    <button
      type="button"
      className={classes.join(' ')}
      data-label={meta.title}
      aria-label={meta.title}
      aria-current={selected ? 'page' : undefined}
      onClick={() => onSelect(id)}
    >
      <ModuleIcon id={id} />
    </button>
  )
}

export function Neocom({ active, onSelect }: Props) {
  const { version } = useUpdate()
  return (
    <nav className="neocom" aria-label="Módulos">
      <div className="neo-group neo-character">
        {NEOCOM.map((id) => (
          <NeoButton key={id} id={id} active={active} onSelect={onSelect} />
        ))}
      </div>
      <span className="neo-spacer" />
      <div className="neo-group neo-utilities">
        <span className="neo-util">Utilidades</span>
        {UTILITIES.map((id) => (
          <NeoButton key={id} id={id} active={active} util onSelect={onSelect} />
        ))}
      </div>
      <span className="neo-ver">{version || packageVersion}</span>
    </nav>
  )
}
