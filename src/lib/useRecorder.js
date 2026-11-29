import { useEffect, useRef, useState } from 'react'
import { aiTranscribe } from './ai'

const SEGMENT_MS = 8 * 60 * 1000 // spezza le registrazioni lunghe per stare sotto il limite di upload

function pickMime() {
  const opts = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg']
  return opts.find(t => window.MediaRecorder?.isTypeSupported?.(t)) || ''
}

// Registrazione + trascrizione. onText riceve ogni pezzo trascritto.
export function useRecorder(onText) {
  const [recording, setRecording] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const [pending, setPending] = useState(0)
  const [error, setError] = useState('')
  const onTextRef = useRef(onText)
  const streamRef = useRef(null)
  const recRef = useRef(null)
  const timerRef = useRef(null)
  const segStartRef = useRef(0)
  const stopAllRef = useRef(false)
  onTextRef.current = onText

  useEffect(() => () => stop(), [])

  const startSegment = () => {
    const mime = pickMime()
    const rec = new MediaRecorder(streamRef.current, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 32000 })
    const chunks = []
    rec.ondataavailable = e => e.data.size && chunks.push(e.data)
    rec.onstop = async () => {
      const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' })
      if (!stopAllRef.current) startSegment()
      if (blob.size < 2000) return
      setPending(p => p + 1)
      try {
        const { text } = await aiTranscribe(blob)
        if (text?.trim()) onTextRef.current(text.trim())
      } catch (err) {
        setError(`Trascrizione non riuscita: ${err.message}`)
      } finally {
        setPending(p => p - 1)
      }
    }
    rec.start()
    recRef.current = rec
    segStartRef.current = Date.now()
  }

  const start = async () => {
    setError('')
    try {
      streamRef.current = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch {
      return setError('Il microfono non è disponibile. Controlla i permessi del browser.')
    }
    stopAllRef.current = false
    const startedAt = Date.now()
    setElapsed(0)
    setRecording(true)
    startSegment()
    timerRef.current = setInterval(() => {
      setElapsed(Math.floor((Date.now() - startedAt) / 1000))
      if (Date.now() - segStartRef.current > SEGMENT_MS && recRef.current?.state === 'recording') recRef.current.stop()
    }, 500)
  }

  function stop() {
    stopAllRef.current = true
    clearInterval(timerRef.current)
    if (recRef.current?.state === 'recording') recRef.current.stop()
    streamRef.current?.getTracks().forEach(t => t.stop())
    setRecording(false)
  }

  const time = `${String(Math.floor(elapsed / 60)).padStart(2, '0')}:${String(elapsed % 60).padStart(2, '0')}`

  return { recording, time, pending, error, start, stop }
}
