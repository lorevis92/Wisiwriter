import { useState } from 'react'
import { fmtDateTime } from '../lib/format'

const SOURCE = { ai: 'AI', manual: 'Modifica tua', notes: 'Note applicate', reprocess: 'Da originale modificato', merge: 'Unione' }

export function EditBlockModal({ block, onClose, onSave }) {
  const [t, setT] = useState(block.current.title)
  const [b, setB] = useState(block.current.body)
  const [c, setC] = useState(block.current.closing_line)
  const [err, setErr] = useState('')
  const save = () => {
    if (!b.trim()) return setErr('Il testo non può essere vuoto.')
    onSave({ title: t.trim(), body: b.trim(), closing_line: c.trim() })
  }
  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 760 }} onClick={e => e.stopPropagation()}>
        <h3>Modifica mini-capitolo</h3>
        <label className="label">Titolo</label>
        <input className="input serif" value={t} onChange={e => setT(e.target.value)} style={{ margin: '6px 0 14px' }} />
        <label className="label">Testo</label>
        <textarea className="textarea serif" rows={14} value={b} onChange={e => { setB(e.target.value); setErr('') }} style={{ margin: '6px 0 14px', fontSize: 16 }} />
        <label className="label">Frase finale</label>
        <input className="input serif" value={c} onChange={e => setC(e.target.value)} style={{ margin: '6px 0 14px', fontStyle: 'italic' }} />
        {err && <p className="error">{err}</p>}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="btn" onClick={onClose}>Annulla</button>
          <button className="btn btn-primary" onClick={save}>Salva come nuova versione</button>
        </div>
      </div>
    </div>
  )
}

export function VersionsModal({ block, onClose, onRestore }) {
  const list = [...block.versions].reverse()
  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 680 }} onClick={e => e.stopPropagation()}>
        <h3>Versioni</h3>
        <p className="muted" style={{ fontSize: 13, marginTop: -8 }}>Quando approvi il blocco restano solo la versione approvata e il tuo originale.</p>
        {list.map(v => {
          const n = block.versions.indexOf(v) + 1
          const current = v.id === block.current_version_id
          return (
            <div key={v.id} className={`version ${current ? 'current' : ''}`}>
              <div className="row" style={{ marginBottom: 6 }}>
                <strong className="mono">v{n}</strong>
                <span className="muted" style={{ fontSize: 12 }}>{SOURCE[v.source] || v.source} · {fmtDateTime(v.created_at)}</span>
                <span className="spacer" />
                {current ? <span className="badge badge-red">Attuale</span> : <button className="btn btn-sm" onClick={() => onRestore(v)}>Ripristina</button>}
              </div>
              <div className="serif" style={{ fontWeight: 700 }}>{v.title}</div>
              <div className="serif muted" style={{ fontSize: 14, lineHeight: 1.5, marginTop: 4 }}>
                {v.body.length > 280 ? v.body.slice(0, 280) + '…' : v.body}
              </div>
            </div>
          )
        })}
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
          <button className="btn" onClick={onClose}>Chiudi</button>
        </div>
      </div>
    </div>
  )
}

export function OriginalVersionsModal({ versions, current, onClose, onRestore }) {
  const [open, setOpen] = useState(null)
  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 760 }} onClick={e => e.stopPropagation()}>
        <h3>Versioni dell'originale</h3>
        {versions.length === 0 && <p className="muted">Nessuna versione salvata.</p>}
        {versions.map((v, i) => {
          const isCurrent = i === 0 && v.text === current
          const full = open === v.id
          return (
            <div key={v.id} className={`version ${isCurrent ? 'current' : ''}`}>
              <div className="row" style={{ marginBottom: 6, flexWrap: 'wrap' }}>
                <strong className="mono" style={{ fontSize: 13 }}>{fmtDateTime(v.created_at)}</strong>
                <span className="muted" style={{ fontSize: 12 }}>{(v.text.match(/\S+/g) || []).length} parole</span>
                <span className="spacer" />
                <button className="btn btn-sm btn-ghost" onClick={() => setOpen(full ? null : v.id)}>{full ? 'Chiudi testo' : 'Vedi'}</button>
                {isCurrent ? <span className="badge badge-red">Attuale</span> : <button className="btn btn-sm" onClick={() => onRestore(v)}>Ripristina</button>}
              </div>
              <div className="muted" style={{ fontSize: 14, lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>
                {full || v.text.length <= 200 ? v.text || '(vuoto)' : v.text.slice(0, 200) + '…'}
              </div>
            </div>
          )
        })}
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
          <button className="btn" onClick={onClose}>Chiudi</button>
        </div>
      </div>
    </div>
  )
}
