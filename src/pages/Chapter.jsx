import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import * as db from '../lib/db'
import * as act from '../lib/actions'
import { fmtDate } from '../lib/format'
import Composer from '../components/Composer'
import SessionItem from '../components/SessionItem'
import BlockCard from '../components/BlockCard'
import { EditBlockModal, VersionsModal } from '../components/Modals'
import Busy from '../components/Busy'

const KIND = { merge: 'Unire', move: 'Spostare', note: 'Osservazione' }

const TABS = [
  { key: 'write', label: 'Scrivi' },
  { key: 'review', label: 'Revisiona' },
  { key: 'split', label: 'Affiancate' },
]
const tabKey = chapterId => `wisiwriter:tab:${chapterId}`
const readTab = chapterId => {
  try {
    const v = localStorage.getItem(tabKey(chapterId))
    return TABS.some(t => t.key === v) ? v : null
  } catch {
    return null
  }
}

const FullscreenIcon = ({ exit }) => (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
    <path d={exit ? 'M6 2v4H2M10 2v4h4M6 14v-4H2M10 14v-4h4' : 'M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4'} />
  </svg>
)

export default function Chapter() {
  const { bookId, id } = useParams()
  const navigate = useNavigate()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [editing, setEditing] = useState(null)
  const [versions, setVersions] = useState(null)
  const [tab, setTab] = useState(() => readTab(id))
  const [focus, setFocus] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [name, setName] = useState('')
  const [showSummary, setShowSummary] = useState(false)

  const reload = useCallback(() => db.loadChapter(id).then(setData).catch(e => setError(e.message)), [id])
  useEffect(() => { reload() }, [reload])

  // Senza una scelta salvata: "Scrivi" se non ci sono mini-capitoli, altrimenti "Revisiona" (deciso al primo caricamento)
  useEffect(() => {
    if (data && !tab) setTab(data.blocks.length ? 'review' : 'write')
  }, [data, tab])

  const chooseTab = key => {
    setTab(key)
    try { localStorage.setItem(tabKey(id), key) } catch { /* memoria del browser non disponibile */ }
  }

  // Schermo intero: la classe su <html> nasconde navbar, footer e intestazione.
  // Va a tutto schermo l'intera pagina, così finestre e avvisi restano visibili.
  useEffect(() => {
    if (!focus) return
    const root = document.documentElement
    const onChange = () => !document.fullscreenElement && setFocus(false)
    const onKey = e => e.key === 'Escape' && setFocus(false)
    root.classList.add('focus-mode')
    document.addEventListener('fullscreenchange', onChange)
    document.addEventListener('keydown', onKey)
    return () => {
      root.classList.remove('focus-mode')
      document.removeEventListener('fullscreenchange', onChange)
      document.removeEventListener('keydown', onKey)
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
    }
  }, [focus])

  const toggleFocus = () => {
    // se il browser non supporta la Fullscreen API resta comunque la vista pulita
    if (!focus) document.documentElement.requestFullscreen?.().catch(() => {})
    setFocus(!focus)
  }

  // esegue un'azione con messaggio di attesa, gestione errori e ricarica
  const run = async (msg, fn) => {
    setBusy(msg)
    setError('')
    try {
      await fn()
      return true
    } catch (e) {
      setError(e.message)
      return false
    } finally {
      await reload()
      setBusy('')
    }
  }

  if (!data) return <p className={error ? 'error' : 'muted'}>{error || 'Caricamento…'}</p>
  const { chapter, sessions, blocks, suggestions } = data
  const structural = suggestions.filter(s => s.kind !== 'memory')
  const memorySugg = suggestions.filter(s => s.kind === 'memory')
  const blockNum = bid => blocks.findIndex(b => b.id === bid) + 1
  const view = tab || (blocks.length ? 'review' : 'write')

  // Prima salva l'originale (così non si perde mai), poi eventualmente rielabora
  const onSaveSession = async (text, type, process) => {
    let s
    try {
      s = await db.createSession(chapter.id, text, type)
    } catch (e) {
      setError(e.message)
      return false
    }
    if (process) {
      chooseTab('review')
      run('L’AI sta rielaborando…', () => act.processSession(chapter.id, s.id))
    } else {
      reload()
    }
    return true
  }

  const onProcess = s =>
    run('L’AI sta rielaborando…', () =>
      s.processed_at ? act.reprocessSession(chapter.id, s.id) : act.processSession(chapter.id, s.id)
    )

  const onDeleteSession = s => {
    const n = blocks.filter(b => b.session_id === s.id).length
    if (!window.confirm(`Eliminare questo originale?${n ? ` I ${n} mini-capitoli nati da qui restano.` : ''}`)) return
    run('Elimino…', () => db.deleteSession(s.id))
  }

  const actions = {
    approve: b => run('Approvo…', () => db.approveBlock(b)),
    unapprove: b => run('Riapro…', () => db.unapproveBlock(b.id)),
    keep: b => run('Salvo…', () => db.clearFlag(b.id)),
    remove: b => window.confirm(`Eliminare "${b.current.title}"?`) && run('Elimino…', () => db.deleteBlock(b.id)),
    addNote: (bid, quote, note) => run('Salvo la nota…', () => db.addNote(bid, quote, note)),
    deleteNote: nid => run('Elimino la nota…', () => db.deleteNote(nid)),
    revise: b => run('L’AI applica le tue note…', () => act.reviseBlock(chapter.id, b.id)),
    edit: b => setEditing(b),
    versions: b => setVersions(b),
    move: (b, dir) => {
      const i = blocks.findIndex(x => x.id === b.id)
      const other = blocks[i + dir]
      if (!other) return
      run('Sposto…', async () => {
        await db.setBlockPosition(b.id, other.position)
        await db.setBlockPosition(other.id, b.position)
      })
    },
  }

  const rename = async () => {
    if (name.trim() && name.trim() !== chapter.title) await run('Salvo…', () => db.updateChapter(chapter.id, { title: name.trim() }))
    setRenaming(false)
  }

  const removeChapter = async () => {
    if (!window.confirm(`Eliminare il capitolo "${chapter.title}" con tutti gli originali e i mini-capitoli?`)) return
    await db.deleteChapter(chapter.id)
    navigate(`/libro/${bookId}`)
  }

  return (
    <>
      <div className="chapter-head">
        <Link to={`/libro/${bookId}`} className="btn btn-ghost">← Capitoli</Link>
        {renaming ? (
          <input className="input serif" style={{ maxWidth: 480, fontSize: 20 }} autoFocus value={name}
            onChange={e => setName(e.target.value)} onBlur={rename} onKeyDown={e => e.key === 'Enter' && rename()} />
        ) : (
          <h1 onClick={() => { setName(chapter.title); setRenaming(true) }} title="Clicca per rinominare" style={{ cursor: 'text' }}>
            {chapter.title}
          </h1>
        )}
        <span className="mono muted" style={{ fontSize: 13 }}>{fmtDate(chapter.chapter_date)}</span>
        <span className="spacer" />
        {chapter.summary && <button className="btn btn-ghost btn-sm" onClick={() => setShowSummary(!showSummary)}>{showSummary ? 'Nascondi riassunto' : 'Riassunto'}</button>}
        <button className="btn btn-ghost btn-sm" onClick={removeChapter}>Elimina capitolo</button>
      </div>
      {showSummary && <div className="card serif muted chapter-summary" style={{ marginBottom: 20, padding: 16 }}>{chapter.summary}</div>}
      {error && <p className="error" style={{ marginBottom: 16 }}>{error}</p>}

      <div className="view-bar">
        <div className="tabs" role="tablist">
          {TABS.map(t => (
            <button key={t.key} type="button" role="tab" aria-selected={view === t.key}
              className={`tab ${view === t.key ? 'active' : ''}`} onClick={() => chooseTab(t.key)}>
              {t.label}
            </button>
          ))}
        </div>
        <button type="button" className="btn btn-sm" onClick={toggleFocus}>
          <FullscreenIcon exit={focus} />
          {focus ? 'Esci' : 'Schermo intero'}
        </button>
      </div>

      <div className="split" data-view={view}>
        <section className="col-original">
          <div className="label" style={{ marginBottom: 10 }}>Il tuo originale</div>
          {sessions.length === 0 && <p className="muted" style={{ fontSize: 14 }}>Ancora niente. Scrivi qui sotto o registra.</p>}
          {sessions.length > 0 && (
            <div className="sessions-list">
              {sessions.map((s, i) => (
                <SessionItem key={s.id + (s.original_updated_at || '')} session={s} index={i} disabled={!!busy}
                  blockCount={blocks.filter(b => b.session_id === s.id).length}
                  onSaveText={(sid, text) => run('Salvo l’originale…', () => db.updateSessionText(sid, text))}
                  onProcess={onProcess} onDelete={onDeleteSession} />
              ))}
            </div>
          )}
          <Composer onSave={onSaveSession} disabled={!!busy} />
        </section>

        <section className="col-book">
          {structural.length > 0 && (
            <div style={{ marginBottom: 16 }}>
              <div className="label" style={{ marginBottom: 8 }}>Suggerimenti dell'AI</div>
              {structural.map(s => (
                <div key={s.id} className="sugg">
                  <div style={{ marginBottom: 8 }}>
                    <strong>{KIND[s.kind]}</strong>
                    {s.block_ids.length > 0 && <span className="mono muted"> · blocchi {s.block_ids.map(blockNum).filter(n => n > 0).join(', ')}</span>}
                    {' — '}{s.text}
                  </div>
                  <div className="row">
                    <button className="btn btn-sm btn-primary" disabled={!!busy}
                      onClick={() => run(s.kind === 'merge' ? 'L’AI unisce i blocchi…' : 'Applico…', () => act.applySuggestion(chapter.id, s))}>
                      {s.kind === 'note' ? 'Aggiungi come nota' : 'Applica'}
                    </button>
                    <button className="btn btn-sm btn-ghost" disabled={!!busy} onClick={() => run('…', () => db.setSuggestionStatus(s.id, 'dismissed'))}>Ignora</button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {memorySugg.length > 0 && (
            <div className="sugg memory">
              <div className="label" style={{ marginBottom: 8 }}>Da aggiungere alla memoria del libro</div>
              {memorySugg.map(s => (
                <div key={s.id} className="row" style={{ padding: '4px 0', alignItems: 'flex-start' }}>
                  <span style={{ flex: 1 }}>{s.text}</span>
                  <button className="btn btn-sm" disabled={!!busy} onClick={() => run('Aggiungo…', () => act.applySuggestion(chapter.id, s))}>Aggiungi</button>
                  <button className="btn btn-sm btn-ghost" disabled={!!busy} onClick={() => run('…', () => db.setSuggestionStatus(s.id, 'dismissed'))}>✕</button>
                </div>
              ))}
              {memorySugg.length > 1 && (
                <button className="btn btn-sm" style={{ marginTop: 8 }} disabled={!!busy}
                  onClick={() => run('Aggiungo…', async () => { for (const s of memorySugg) await act.applySuggestion(chapter.id, s) })}>
                  Aggiungi tutti
                </button>
              )}
            </div>
          )}

          {blocks.length === 0 ? (
            <div className="card empty">
              <h2 className="serif" style={{ fontWeight: 400 }}>Qui nasce il capitolo</h2>
              <p className="muted">Scrivi o registra la tua giornata nella tab "Scrivi", poi premi "Salva e rielabora". L'AI la divide in mini-capitoli con titolo e frase finale.</p>
            </div>
          ) : (
            <>
              <p className="muted" style={{ fontSize: 13, marginTop: 0 }}>Seleziona una frase per lasciare una nota all'AI.</p>
              {blocks.map((b, i) => (
                <BlockCard key={b.id + b.current_version_id + b.status} block={b} index={i} total={blocks.length} disabled={!!busy} actions={actions} />
              ))}
            </>
          )}
        </section>
      </div>

      {editing && (
        <EditBlockModal block={editing} onClose={() => setEditing(null)}
          onSave={content => { setEditing(null); run('Salvo…', () => db.addVersion(editing.id, content, 'manual')) }} />
      )}
      {versions && (
        <VersionsModal block={versions} onClose={() => setVersions(null)}
          onRestore={v => { setVersions(null); run('Ripristino…', () => db.restoreVersion(versions.id, v.id)) }} />
      )}
      <Busy text={busy} />
    </>
  )
}
