import { memo } from 'react'
import { Isk } from '../components/Isk'
import { formatDotDateTime } from '../lib/format'
import { useCharacter } from '../state/character'
import { useSettings } from '../state/settings'
import { Market } from './Market'

type WalletTab = 'wallet' | 'market'

export const Wallet = memo(function Wallet({
  tab,
  onTab
}: {
  tab: WalletTab
  onTab: (tab: WalletTab) => void
}) {
  const profile = useCharacter().profile
  useSettings().clockMode
  if (!profile) return null
  const { character, journal } = profile
  return (
    <div className="stack">
      <div className="toolbar">
        <div className="toolbar-start">
          <div className="view-toggle settings-toggle" role="group" aria-label="Monedero y mercado">
            <button
              type="button"
              className={tab === 'wallet' ? 'active' : ''}
              aria-pressed={tab === 'wallet'}
              onClick={() => onTab('wallet')}
            >
              Monedero
            </button>
            <button
              type="button"
              className={tab === 'market' ? 'active' : ''}
              aria-pressed={tab === 'market'}
              onClick={() => onTab('market')}
            >
              Mercado
            </button>
          </div>
        </div>
      </div>
      {tab === 'wallet' ? (
        <>
          <div className="wallet-hero">
            <span className="dim">Saldo</span>
            <strong>
              <Isk value={character.wallet} />
            </strong>
          </div>
          <div className="pane grow">
            <table className="wallet-table">
              <colgroup>
                <col className="when" />
                <col className="ref" />
                <col className="party" />
                <col className="amount" />
                <col className="balance" />
              </colgroup>
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Referencia</th>
                  <th>Parte</th>
                  <th className="num">Importe</th>
                  <th className="num">Saldo</th>
                </tr>
              </thead>
              <tbody>
                {journal.length === 0 && (
                  <tr>
                    <td colSpan={5}>Sin movimientos visibles.</td>
                  </tr>
                )}
                {journal.map((row) => (
                  <tr key={`${row.when}-${row.ref}`}>
                    <td className="mono">{formatDotDateTime(row.when)}</td>
                    <td title={row.ref}>{row.ref}</td>
                    <td title={row.party}>{row.party}</td>
                    <td className={row.amount >= 0 ? 'num pos' : 'num neg'}>
                      <Isk value={row.amount} signed />
                    </td>
                    <td className="num">
                      <Isk value={row.balance} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <div className="stack-main">
          <Market />
        </div>
      )}
    </div>
  )
})
