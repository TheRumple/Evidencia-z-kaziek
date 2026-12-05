import { CalendarPlus, Copy, ExternalLink, Link2Off, RefreshCw, X } from 'lucide-react'
import { useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import type { CalendarPlan, Order } from '@/lib/dashboard-types'
import { formatDate } from '@/lib/dashboard-utils'
import { supabase } from '@/lib/supabase'

export function AppleCalendarSubscription({ buttonStyle, boxStyle, plans, orderMap }: {
  buttonStyle: CSSProperties
  boxStyle: CSSProperties
  plans: CalendarPlan[]
  orderMap: ReadonlyMap<string, Order>
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [failed, setFailed] = useState(false)
  const [feedIds, setFeedIds] = useState<Set<string> | null>(null)
  const [checkingFeed, setCheckingFeed] = useState(false)
  const [includePrivate, setIncludePrivate] = useState<boolean | null>(null)
  const recentPlans = feedIds && [...plans]
    .sort((a, b) => (b.created_at || b.plan_date).localeCompare(a.created_at || a.plan_date))
    .slice(0, 8)

  async function manage(operation: 'get' | 'create' | 'revoke') {
    setBusy(true)
    setFailed(false)
    setMessage('')
    setFeedIds(null)
    setIncludePrivate(null)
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
      if (data) {
        const privacy = await supabase.rpc('calendar_subscription_privacy')
        if (typeof privacy.data === 'boolean') setIncludePrivate(privacy.data)
        else setMessage(privacy.error?.code === 'PGRST202'
          ? 'Pre súkromné úlohy spusti v Supabase skript supabase-calendar-private-subscription.sql.'
          : 'Nastavenie súkromných úloh sa nepodarilo načítať.')
      }
      if (operation === 'revoke') setMessage('Odkaz bol zrušený.')
    } catch {
      setFailed(true)
      setMessage('Odber sa nepodarilo spravovať. Skús to znova.')
    } finally {
      setBusy(false)
    }
  }

  async function savePrivacy(checked: boolean) {
    setBusy(true)
    setMessage('')
    setFeedIds(null)
    try {
      const { data, error } = await supabase.rpc('calendar_subscription_privacy', { include_private_events: checked })
      if (error || typeof data !== 'boolean') throw new Error('Privacy setting was not saved')
      setIncludePrivate(data)
      setMessage(data ? 'Odber zahŕňa aj súkromné úlohy.' : 'Odber už nezahŕňa súkromné úlohy.')
    } catch {
      setMessage('Nastavenie sa nepodarilo uložiť. Skús to znova.')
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

  async function checkFeed() {
    setCheckingFeed(true)
    setFeedIds(null)
    setMessage('')
    try {
      const response = await fetch(url, { cache: 'no-store', referrerPolicy: 'no-referrer' })
      if (!response.ok) {
        setMessage(`ITspot odber neodpovedal správne (HTTP ${response.status}).`)
        return
      }
      const feed = await response.text()
      if (!feed.startsWith('BEGIN:VCALENDAR\r\n') || !feed.endsWith('\r\nEND:VCALENDAR\r\n')) {
        setMessage('ITspot nevrátil platný kalendár.')
        return
      }
      const ids = feed.split('\r\n').flatMap((line) => {
        const match = /^UID:([0-9a-f-]{36})@itspot\.sk$/i.exec(line)
        return match ? [match[1].toLowerCase()] : []
      })
      setFeedIds(new Set(ids))
    } catch {
      setMessage('Odber sa nepodarilo načítať. Skús to znova.')
    } finally {
      setCheckingFeed(false)
    }
  }

  return <>
    <button type="button" className="appleCalendarButton" aria-label="Apple Kalendár" title="Apple Kalendár" style={buttonStyle} disabled={busy || checkingFeed} onClick={() => { setUrl(''); dialog.current?.showModal(); void manage('get') }}><CalendarPlus size={17}/><span>Apple Kalendár</span></button>
    <dialog ref={dialog} aria-labelledby="apple-calendar-title" style={{ ...boxStyle, width: 'min(440px, calc(100% - 28px))', padding: 16, boxSizing: 'border-box', color: '#0f172a' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <h3 id="apple-calendar-title" style={{ margin: 0 }}>Apple Kalendár</h3>
        <button type="button" style={buttonStyle} aria-label="Zavrieť" onClick={() => dialog.current?.close()}><X size={18}/></button>
      </div>
      <p>Odber obsahuje názvy a termíny úloh, bez poznámok.</p>
      {url && <>
        {includePrivate !== null && <label style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 44 }}>
          <input type="checkbox" checked={includePrivate} disabled={busy || checkingFeed} onChange={(event) => void savePrivacy(event.target.checked)}/>
          Zahrnúť súkromné úlohy
        </label>}
        <input aria-label="Odkaz na odber" value={url} readOnly onFocus={(event) => event.target.select()} style={{ width: '100%', boxSizing: 'border-box', padding: 8, marginBottom: 8 }}/>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <a style={buttonStyle} href={url.replace(/^https?:/, 'webcal:')}><ExternalLink size={15}/> Pridať do Apple Kalendára</a>
          <button type="button" style={buttonStyle} onClick={() => void copyUrl()}><Copy size={15}/> Kopírovať</button>
          <button type="button" style={buttonStyle} disabled={busy || checkingFeed} onClick={() => { if (window.confirm('Zrušiť odkaz na odber kalendára?')) void manage('revoke') }}><Link2Off size={15}/> Zrušiť odber</button>
          <button type="button" style={buttonStyle} disabled={busy || checkingFeed} onClick={() => void checkFeed()}><RefreshCw size={15}/> Skontrolovať odber</button>
        </div>
        <p>Odkaz nezdieľaj. Kto ho má, môže vidieť všetky úlohy zahrnuté v odbere.</p>
      </>}
      {!url && !failed && <button type="button" style={buttonStyle} disabled={busy} onClick={() => void manage('create')}><CalendarPlus size={15}/> Vytvoriť odkaz</button>}
      {busy && <p role="status">Načítavam…</p>}
      {checkingFeed && <p role="status">Kontrolujem odber…</p>}
      {feedIds && <section aria-label="Výsledok kontroly odberu" style={{ overflowWrap: 'anywhere' }}>
        <p role="status"><strong>Udalosti v odbere: {feedIds.size}</strong></p>
        {recentPlans && recentPlans.length > 0 && <>
          <h4 style={{ margin: '0 0 6px' }}>Naposledy pridané úlohy</h4>
          <ul style={{ margin: 0, paddingLeft: 20 }}>
            {recentPlans.map((plan) => <li key={plan.id} style={{ marginBottom: 6 }}>
              {formatDate(plan.plan_date)} · {(plan.order_id && orderMap.get(plan.order_id)?.nazov) || plan.title || 'Úloha'}
              <br/><strong>{feedIds.has(plan.id.toLowerCase()) ? 'V odbere' : plan.is_private && includePrivate !== true ? 'Súkromná, mimo odberu' : 'Chýba v odbere'}</strong>
            </li>)}
          </ul>
        </>}
      </section>}
      {message && <p role="status">{message}</p>}
    </dialog>
  </>
}
