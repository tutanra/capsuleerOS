import { useState } from 'react'
import { AddCharacter } from './components/AddCharacter'
import { Spinner } from './components/Spinner'
import { Neocom } from './components/Neocom'
import { TitleBar } from './components/TitleBar'
import { UpdateBar } from './components/UpdateBar'
import { Appraisal } from './modules/Appraisal'
import { Industry } from './modules/Industry'
import { Inventory } from './modules/Inventory'
import { ItemMarket } from './modules/ItemMarket'
import { Killmails } from './modules/Killmails'
import { Market } from './modules/Market'
import { Overview } from './modules/Overview'
import { Planetary } from './modules/Planetary'
import { Settings } from './modules/Settings'
import { Skills } from './modules/Skills'
import { Wallet } from './modules/Wallet'
import { Wiki } from './modules/Wiki'
import { useCharacter } from './state/character'
import { MODULES, type ModuleId } from './types'

export function App() {
  const [module, setModule] = useState<ModuleId>('overview')
  const { profile, adding, refreshingAuth, setAdding, setRefreshingAuth, loadingCharacters, charactersReady } = useCharacter()
  const needsCharacter = module !== 'settings' && module !== 'prices' && module !== 'wiki' && module !== 'appraisal'

  return (
    <div className="shell">
      <TitleBar />
      <UpdateBar />
      <div className="body">
        <Neocom active={module} onSelect={setModule} />
        <main className="workspace">
          <section className="stage" aria-label={MODULES[module].title}>
            <header className="stage-title" hidden={(module === 'inventory' && !!profile) || (module === 'industry' && !!profile) || (module === 'planetary' && !!profile) || module === 'wiki'}>
              {MODULES[module].title}
            </header>
            <div className="stage-body">
              <div className="module-pane" hidden={module !== 'settings'}>
                <Settings />
              </div>
              <div className="module-pane" hidden={module !== 'prices'}>
                <ItemMarket />
              </div>
              <div className="module-pane" hidden={module !== 'wiki'}>
                <Wiki />
              </div>
              <div className="module-pane" hidden={module !== 'appraisal'}>
                <Appraisal />
              </div>
              {needsCharacter && loadingCharacters && (
                <div className="empty-app">
                  <p className="loading-note"><Spinner /> Cargando personajes....</p>
                </div>
              )}
              {needsCharacter && charactersReady && !loadingCharacters && !profile && (
                <div className="empty-app">
                  <p>No hay ningún personaje conectado.</p>
                  <button type="button" onClick={() => setAdding(true)}>
                    Añadir personaje
                  </button>
                </div>
              )}
              {profile && (
                <>
                  <div className="module-pane" hidden={module !== 'overview'}>
                    <Overview key={profile.id} onOpen={setModule} />
                  </div>
                  <div className="module-pane" hidden={module !== 'skills'}>
                    <Skills key={profile.id} />
                  </div>
                  <div className="module-pane" hidden={module !== 'market'}>
                    <Market key={profile.id} />
                  </div>
                  <div className="module-pane" hidden={module !== 'inventory'}>
                    <Inventory key={profile.id} />
                  </div>
                  <div className="module-pane" hidden={module !== 'wallet'}>
                    <Wallet key={profile.id} />
                  </div>
                  <div className="module-pane" hidden={module !== 'industry'}>
                    <Industry key={profile.id} onOpen={setModule} />
                  </div>
                  <div className="module-pane" hidden={module !== 'planetary'}>
                    <Planetary key={profile.id} />
                  </div>
                  <div className="module-pane" hidden={module !== 'kills'}>
                    <Killmails key={profile.id} />
                  </div>
                </>
              )}
            </div>
          </section>
        </main>
      </div>
      {(adding || refreshingAuth) && (
        <AddCharacter
          mode={refreshingAuth ? 'refresh' : 'add'}
          onClose={() => {
            setAdding(false)
            setRefreshingAuth(false)
          }}
        />
      )}
    </div>
  )
}
