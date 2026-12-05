import { CalendarPlus, Copy, ExternalLink, Link2Off, X } from 'lucide-react'
import { useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { supabase } from '@/lib/supabase'

export function AppleCalendarSubscription({ buttonStyle, boxStyle }: { buttonStyle: CSSProperties; boxStyle: CSSProperties }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [failed, setFailed] = useState(false)

  async function manage(operation: 'get' | 'create' | 'revoke') {
    setBusy(true)
    setFailed(false)
    setMessage('')
    try {
      const { data, error } = await supabase.rpc('manage_calendar_subscription', { operation })
      if (error) {
        setFailed(true)
        setMessage(error.code === 'PGRST202'
          ? 'V Supabase najprv spusti skript supabase-calendar-colors-apple.sql.'
          : 'Odber sa nepodarilo spravovať. Skús to znova.')
        return
      }
      setUrl(data ? new URL(`/api/calendar/work.ics?token=${data}`, window.location.origin).href : '')
      if (operation === 'revoke') setMessage('Odkaz bol zrušený.')
    } catch {
      setFailed(true)
      setMessage('Odber sa nepodarilo spravovať. Skús to znova.')
    } finally {
      setBusy(false)
    }
  }

  async function copyUrl() {
    try {
      await navigator.clipboard.writeText(url)
      setMessage('Odkaz je skopírovaný.')
    } catch {
      setMessage('Odkaz môžeš skopírovať ručne z poľa.')
    }
  }

  return <>
    <button type="button" className="appleCalendarButton" aria-label="Apple Kalendár" title="Apple Kalendár" style={buttonStyle} disabled={busy} onClick={() => { setUrl(''); dialog.current?.showModal(); void manage('get') }}><CalendarPlus size={17}/><span>Apple Kalendár</span></button>
    <dialog ref={dialog} aria-labelledby="apple-calendar-title" style={{ ...boxStyle, width: 'min(440px, calc(100% - 28px))', padding: 16, boxSizing: 'border-box', color: '#0f172a' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <h3 id="apple-calendar-title" style={{ margin: 0 }}>Apple Kalendár</h3>
        <button type="button" style={buttonStyle} aria-label="Zavrieť" onClick={() => dialog.current?.close()}><X size={18}/></button>
      </div>
      <p>Odber obsahuje názvy a termíny pracovných úloh. Súkromné úlohy a poznámky sa nezdieľajú.</p>
      {url && <>
        <input aria-label="Odkaz na odber" value={url} readOnly onFocus={(event) => event.target.select()} style={{ width: '100%', boxSizing: 'border-box', padding: 8, marginBottom: 8 }}/>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <a style={buttonStyle} href={url.replace(/^https?:/, 'webcal:')}><ExternalLink size={15}/> Pridať do Apple Kalendára</a>
          <button type="button" style={buttonStyle} onClick={() => void copyUrl()}><Copy size={15}/> Kopírovať</button>
          <button type="button" style={buttonStyle} disabled={busy} onClick={() => { if (window.confirm('Zrušiť odkaz na odber kalendára?')) void manage('revoke') }}><Link2Off size={15}/> Zrušiť odber</button>
        </div>
        <p>Odkaz nezdieľaj. Kto ho má, môže vidieť pracovné termíny.</p>
      </>}
      {!url && !failed && <button type="button" style={buttonStyle} disabled={busy} onClick={() => void manage('create')}><CalendarPlus size={15}/> Vytvoriť odkaz</button>}
      {busy && <p role="status">Načítavam…</p>}
      {message && <p role="status">{message}</p>}
    </dialog>
  </>
}
