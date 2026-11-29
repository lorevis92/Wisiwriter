// Confronto a paragrafi tra l'originale attuale e quello dell'ultima rielaborazione (processed_text)

// Segnaposto messo dalla migrazione 003 al posto dei testi modificati dopo la loro rielaborazione
const MARKER = '[[ORIGINALE_MODIFICATO]]'

const paragraphs = text => (text || '').split(/\n+/).map(p => p.trim()).filter(Boolean)
const norm = p => p.replace(/\s+/g, ' ')

// Operazioni in ordine (sequenza comune più lunga): { type: 'same' | 'added' | 'removed', text }
function diffOps(before, after) {
  const a = before.map(norm)
  const b = after.map(norm)
  const len = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      len[i][j] = a[i] === b[j] ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1])
    }
  }
  const ops = []
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      ops.push({ type: 'same', text: after[j] })
      i++
      j++
    } else if (i < a.length && (j >= b.length || len[i + 1][j] >= len[i][j + 1])) {
      ops.push({ type: 'removed', text: before[i++] })
    } else {
      ops.push({ type: 'added', text: after[j++] })
    }
  }
  return ops
}

// Testo aggiunto in fondo (nuovi paragrafi, o frasi nuove dopo l'ultima già conclusa); null se è cambiato altro
function appendedText(before, after) {
  const n = before.length
  if (after.length < n) return null
  for (let i = 0; i < n - 1; i++) if (norm(before[i]) !== norm(after[i])) return null
  const last = norm(before[n - 1])
  const now = norm(after[n - 1])
  if (now === last) return after.slice(n).join('\n\n')
  const continued = now.startsWith(`${last} `) && /[.!?…"»”)]$/.test(last)
  return continued ? [now.slice(last.length).trim(), ...after.slice(n)].join('\n\n') : null
}

// Testo completo con le differenze evidenziate, per l'AI
function annotate(ops) {
  return ops
    .filter(o => !(o.type === 'removed' && o.text === MARKER))
    .map(o => {
      if (o.type === 'added') return `<modificato>\n${o.text}\n</modificato>`
      if (o.type === 'removed') return `<rimosso>\n${o.text}\n</rimosso>`
      return o.text
    })
    .join('\n\n')
}

// Decide cosa deve fare "Rielabora":
//   { mode: 'empty' }                    niente da rielaborare
//   { mode: 'full', text }               mai rielaborato (o nessun mini-capitolo)
//   { mode: 'none' }                     nessuna differenza
//   { mode: 'append', text }             solo testo aggiunto in fondo
//   { mode: 'edit', annotatedText }      testo modificato o inserito nel mezzo
export function planRewrite(text, processedText, blockCount) {
  const now = paragraphs(text)
  const before = paragraphs(processedText)
  if (!before.length || !blockCount) return now.length ? { mode: 'full', text: now.join('\n\n') } : { mode: 'empty' }

  const ops = diffOps(before, now)
  if (ops.every(o => o.type === 'same')) return { mode: 'none' }

  const tail = appendedText(before, now)
  if (tail) return { mode: 'append', text: tail }

  return { mode: 'edit', annotatedText: annotate(ops) }
}
