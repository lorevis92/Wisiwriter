import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useBlocker } from 'react-router-dom'
import * as db from '../lib/db'
import { useRecorder } from '../lib/useRecorder'
import { OriginalVersionsModal } from './Modals'

const LEAVE_MSG = 'Ci sono modifiche non salvate. Vuoi uscire e perderle?'

// Inserisce il testo dettato nella posizione del cursore, con gli spazi giusti
function insertAt(value, pos, chunk) {
  const before = value.slice(0, pos)
  const after = value.slice(pos)
  const atEnd = !after.trim()
  const lead = !before || /\s$/.test(before) ? '' : atEnd ? '\n\n' : ' '
  const trail = !after || /^[\s.,;:!?…)]/.test(after) ? '' : ' '
  const head = before + lead + chunk
  return { text: head + trail + after, cursor: head.length + trail.length }
}

// L'unico documento originale del capitolo. Resta montato anche quando la tab è nascosta.
export default function OriginalEditor({ chapterId, session, onSaved, onProcess, disabled, leavingRef }) {
  const [text, setText] = useState(session?.original_text || '')
  const [saved, setSaved] = useState(session?.original_text || '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [versions, setVersions] = useState(null)
  const areaRef = useRef(null)
  const textRef = useRef(text)
  const savedRef = useRef(saved)
  const sessionRef = useRef(session)
  const voiceRef = useRef(false)
  const typedRef = useRef(false)
  const cursorRef = useRef(null)
  const queueRef = useRef(Promise.resolve())

  const change = value => {
    textRef.current = value
    setText(value)
    setError('')
  }

  const recorder = useRecorder(chunk => {
    const pos = areaRef.current?.selectionEnd ?? textRef.current.length
    const next = insertAt(textRef.current, pos, chunk)
    voiceRef.current = true
    cursorRef.current = next.cursor
    change(next.text)
  })

  // All'apertura il cursore va in fondo; dopo un inserimento, subito dopo il testo inserito
  useEffect(() => {
    const end = textRef.current.length
    areaRef.current?.setSelectionRange(end, end)
  }, [])
  useLayoutEffect(() => {
    if (cursorRef.current === null) return
    areaRef.current?.setSelectionRange(cursorRef.current, cursorRef.current)
    cursorRef.current = null
  }, [text])

  const inputType = () => {
    const old = sessionRef.current?.input_type
    const voice = voiceRef.current || old === 'voice' || old === 'mixed'
    const typed = typedRef.current || old === 'text' || old === 'mixed'
    return voice && typed ? 'mixed' : voice ? 'voice' : 'text'
  }

  const write = async () => {
    const value = textRef.current
    if (value === savedRef.current) return true
    setSaving(true)
    setError('')
    try {
      if (sessionRef.current) {
        await db.updateOriginal(sessionRef.current.id, value, inputType())
        sessionRef.current = { ...sessionRef.current, input_type: inputType() }
      } else {
        sessionRef.current = await db.createOriginal(chapterId, value, inputType())
      }
      await db.addOriginalVersion(chapterId, value)
      savedRef.current = value
      setSaved(value)
      await onSaved()
      return true
    } catch (e) {
      setError(`Salvataggio non riuscito: ${e.message}`)
      return false
    } finally {
      setSaving(false)
    }
  }

  // i salvataggi vanno in coda, così due Ctrl+S ravvicinati non si accavallano
  const save = () => (queueRef.current = queueRef.current.then(write))

  const dirty = text !== saved
  const unsavedRef = useRef(false)
  unsavedRef.current = dirty || recorder.recording || recorder.pending > 0

  useEffect(() => {
    const onKey = e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        save()
      }
    }
    const onUnload = e => {
      if (!unsavedRef.current) return
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('beforeunload', onUnload)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('beforeunload', onUnload)
    }
  }, [])

  // Avviso anche quando si cambia pagina dentro l'app (link, tasto Indietro)
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      unsavedRef.current && !leavingRef.current && currentLocation.pathname !== nextLocation.pathname
  )
  useEffect(() => {
    if (blocker.state !== 'blocked') return
    if (window.confirm(LEAVE_MSG)) blocker.proceed()
    else blocker.reset()
  }, [blocker])

  const rewrite = async () => {
    if (await save()) onProcess()
  }

  const openVersions = async () => {
    setError('')
    try {
      setVersions(await db.listOriginalVersions(chapterId))
    } catch (e) {
      setError(e.message)
    }
  }

  // Prima mette al sicuro le modifiche in corso, poi salva la versione scelta come nuova versione
  const restore = async v => {
    setVersions(null)
    if (!(await save())) return
    cursorRef.current = v.text.length
    change(v.text)
    await save()
  }

  const busyVoice = recorder.recording || recorder.pending > 0

  return (
    <div className="editor">
      <textarea
        ref={areaRef}
        className="textarea"
        value={text}
        aria-label="Il tuo originale"
        placeholder="Racconta la giornata come viene. Scrivi o premi Registra: il testo trascritto finisce dove hai il cursore e puoi correggerlo prima di mandarlo all'AI."
        onChange={e => { typedRef.current = true; change(e.target.value) }}
      />
      <div className="row editor-bar">
        {!recorder.recording ? (
          <button className="btn" onClick={recorder.start}>● Registra</button>
        ) : (
          <button className="btn" onClick={recorder.stop} style={{ borderColor: 'var(--primaryBorder)' }}>
            <span className="rec-dot" /> <span className="mono">{recorder.time}</span> Stop
          </button>
        )}
        {recorder.pending > 0 && <span className="muted" style={{ fontSize: 12 }}>Trascrivo…</span>}
        <span className={`editor-status ${dirty ? 'dirty' : ''}`} role="status">
          {saving ? 'Salvo…' : dirty ? '● Modifiche non salvate' : saved ? 'Salvato' : ''}
        </span>
        <span className="spacer" />
        <button className="btn btn-ghost btn-sm" onClick={openVersions}>Versioni</button>
        <button className="btn" onClick={save} disabled={!dirty || saving} title="Ctrl+S / Cmd+S">Salva</button>
        <button className="btn btn-primary" onClick={rewrite} disabled={disabled || saving || busyVoice}>Rielabora</button>
      </div>
      {(error || recorder.error) && <p className="error">{error || recorder.error}</p>}

      {versions && (
        <OriginalVersionsModal versions={versions} current={saved} onClose={() => setVersions(null)} onRestore={restore} />
      )}
    </div>
  )
}
