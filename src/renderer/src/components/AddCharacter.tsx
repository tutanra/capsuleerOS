import { useEffect, useRef, useState } from 'react'
import { EVE_SCOPES } from '../../../shared/eve'
import { Spinner } from './Spinner'
import { useCharacter } from '../state/character'

type Props = {
  mode?: 'add' | 'refresh'
  onClose: () => void
}

export function AddCharacter({ mode = 'add', onClose }: Props) {
  const { add } = useCharacter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const open = useRef(true)

  useEffect(() => {
    open.current = true
    return () => {
      open.current = false
      void window.os?.cancelAddCharacter()
    }
  }, [])

  function dismiss() {
    void window.os?.cancelAddCharacter()
    onClose()
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') dismiss()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  async function connect() {
    setError('')
    if (!window.os) {
      setError('Abre capsuleerOS con npm run dev. El navegador suelto no puede recibir el acceso de EVE.')
      return
    }
    setBusy(true)
    try {
      await add()
      if (!open.current) return
      onClose()
    } catch (caught) {
      if (!open.current) return
      const message = caught instanceof Error ? caught.message : ''
      if (message === 'Inicio de sesión cancelado.') return
      setError(message || (mode === 'refresh' ? 'No se pudieron actualizar los permisos.' : 'No se pudo añadir el personaje.'))
      setBusy(false)
    }
  }

  return (
    <div
      className="modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-character-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) dismiss()
      }}
    >
      <form
        className="modal-card"
        onSubmit={(event) => {
          event.preventDefault()
          void connect()
        }}
      >
        <header>
          <h2 id="add-character-title">{mode === 'refresh' ? 'Actualizar permisos' : 'Añadir personaje'}</h2>
          <button type="button" onClick={dismiss} aria-label="Cerrar">
            ×
          </button>
        </header>
        <p>
          {mode === 'refresh'
            ? 'EVE volverá a pedir acceso para este personaje. Acepta los permisos nuevos: al volver, planetary e industry se cargan sin reiniciar el programa.'
            : 'capsuleerOS usa su propia aplicación de EVE. El acceso es solo de lectura: no cambia habilidades, objetos, órdenes ni el monedero.'}
        </p>
        <p className="dim scopes">{EVE_SCOPES.join('  ·  ')}</p>
        {error && <p className="form-error">{error}</p>}
        {busy && <p className="dim">Elige el personaje en el navegador. Esta ventana esperará a que vuelvas.</p>}
        <div className="modal-actions">
          <button type="button" onClick={dismiss}>
            Cancelar
          </button>
          <button type="submit" className="primary" disabled={busy}>
            {busy ? <span className="loading-note"><Spinner /> Esperando a EVE…</span> : mode === 'refresh' ? 'Actualizar personaje' : 'Conectar personaje'}
          </button>
        </div>
      </form>
    </div>
  )
}
