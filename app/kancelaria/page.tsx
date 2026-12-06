'use client'

import { useEffect, useMemo, useState } from 'react'
import type { CSSProperties } from 'react'
import Link from 'next/link'
import { ArrowUpRight, BellRing, CalendarDays, CheckCircle2, MessageSquare, TriangleAlert } from 'lucide-react'
import type { CalendarPlan, Customer, MaintenanceRevision, Order } from '@/lib/dashboard-types'
import { getSessionWithTimeout } from '@/lib/auth-timeout'
import { formatDate } from '@/lib/dashboard-utils'
import { supabase } from '@/lib/supabase'
import styles from './office.module.css'

type WeatherState = {
  temperature: number | null
  code: number | null
}
type AlertSummary = { count: number; latest: string | null }
type OfficePlan = Pick<CalendarPlan, 'id' | 'order_id' | 'customer_id' | 'title' | 'plan_date' | 'start_time' | 'end_time' | 'is_private'>
type OfficeOrder = Pick<Order, 'id' | 'nazov' | 'customer_id' | 'stav' | 'termin'>
const timeZone = 'Europe/Bratislava'
const dayFormatter = new Intl.DateTimeFormat('sv-SE', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
const planColumns = 'id,order_id,customer_id,title,plan_date,start_time,end_time,is_private'

function formatClock(date: Date) {
  return new Intl.DateTimeFormat('sk-SK', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
  }).format(date)
}

function formatLongDate(date: Date) {
  return new Intl.DateTimeFormat('sk-SK', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    timeZone,
  }).format(date)
}

function formatAlertDate(value: string, today: string) {
  const date = new Date(value)
  return dayFormatter.format(date) === today ? formatClock(date) : `${formatDate(dayFormatter.format(date))} · ${formatClock(date)}`
}

function getWeatherLabel(code: number | null) {
  if (code === null) return 'Počasie sa načítava'
  if ([0].includes(code)) return 'Jasno'
  if ([1, 2, 3].includes(code)) return 'Polooblačno'
  if ([45, 48].includes(code)) return 'Hmla'
  if ([51, 53, 55, 56, 57].includes(code)) return 'Mrholenie'
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return 'Dážď'
  if ([71, 73, 75, 77, 85, 86].includes(code)) return 'Sneh'
  if ([95, 96, 99].includes(code)) return 'Búrka'
  return 'Počasie'
}

export default function OfficeDashboardPage() {
  const [checkingAuth, setCheckingAuth] = useState(true)
  const [userId, setUserId] = useState<string | null>(null)
  const [now, setNow] = useState(new Date())
  const [orders, setOrders] = useState<OfficeOrder[] | null>(null)
  const [customers, setCustomers] = useState<Pick<Customer, 'id' | 'nazov'>[]>([])
  const [revisions, setRevisions] = useState<Pick<MaintenanceRevision, 'next_due_date'>[] | null>(null)
  const [pendingRequests, setPendingRequests] = useState<AlertSummary | null>(null)
  const [customerUpdates, setCustomerUpdates] = useState<AlertSummary | null>(null)
  const [alertsUnavailable, setAlertsUnavailable] = useState(false)
  const [calendarUnavailable, setCalendarUnavailable] = useState(false)
  const [calendar, setCalendar] = useState<{ date: string; plans: OfficePlan[]; next: OfficePlan | null } | null>(null)
  const [weather, setWeather] = useState<WeatherState>({ temperature: null, code: null })
  const today = dayFormatter.format(now)

  useEffect(() => {
    let mounted = true

    async function checkSession() {
      const session = await getSessionWithTimeout()

      if (!mounted) return

      if (!session?.user) {
        window.location.href = '/login'
        return
      }

      setUserId(session.user.id)
      setCheckingAuth(false)
    }

    void checkSession()

    return () => {
      mounted = false
    }
  }, [])

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 10000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    if (!userId) return

    let active = true
    let running = false
    async function refresh() {
      if (!userId || running) return
      running = true
      try {
        await loadData(userId, today, () => active)
      } finally {
        running = false
      }
    }
    void refresh()
    const timer = window.setInterval(() => {
      void refresh()
    }, 30000)

    return () => { active = false; window.clearInterval(timer) }
  }, [userId, today])

  useEffect(() => {
    void loadWeather()
    const timer = window.setInterval(() => {
      void loadWeather()
    }, 15 * 60 * 1000)

    return () => window.clearInterval(timer)
  }, [])

  async function loadData(currentUserId: string, date: string, isActive: () => boolean) {
    const [ordersResult, pendingResult, revisionsResult, updatesResult, plansResult, nextResult, customersResult] = await Promise.all([
      supabase.from('orders').select('id,nazov,customer_id,stav,termin').eq('user_id', currentUserId),
      supabase.from('customer_requests').select('created_at', { count: 'exact' }).eq('stav', 'na_schvalenie').order('created_at', { ascending: false }).limit(1),
      supabase.from('maintenance_revisions').select('next_due_date').eq('user_id', currentUserId).eq('active', true),
      supabase
        .from('customer_order_updates')
        .select('created_at', { count: 'exact' })
        .eq('user_id', currentUserId)
        .is('seen_at', null).order('created_at', { ascending: false }).limit(1),
      supabase.from('calendar_plans').select(planColumns).eq('user_id', currentUserId).eq('plan_date', date).order('start_time').order('id'),
      supabase.from('calendar_plans').select(planColumns).eq('user_id', currentUserId).gt('plan_date', date).order('plan_date').order('start_time').order('id').limit(1),
      supabase.from('customers').select('id,nazov').eq('user_id', currentUserId),
    ])

    if (!isActive()) return
    if (!ordersResult.error) setOrders(ordersResult.data || [])
    if (!customersResult.error) setCustomers(customersResult.data || [])
    if (!pendingResult.error && pendingResult.count !== null) setPendingRequests({ count: pendingResult.count, latest: pendingResult.data?.[0]?.created_at ?? null })
    if (!revisionsResult.error) setRevisions(revisionsResult.data || [])
    if (!updatesResult.error && updatesResult.count !== null) setCustomerUpdates({ count: updatesResult.count, latest: updatesResult.data?.[0]?.created_at ?? null })
    setAlertsUnavailable(Boolean(pendingResult.error || updatesResult.error || pendingResult.count === null || updatesResult.count === null))
    setCalendarUnavailable(Boolean(plansResult.error || (!plansResult.data?.length && nextResult.error)))
    if (!plansResult.error) setCalendar({ date, plans: plansResult.data || [], next: nextResult.data?.[0] ?? null })
  }

  async function loadWeather() {
    try {
      const response = await fetch(
        'https://api.open-meteo.com/v1/forecast?latitude=48.4237&longitude=18.6407&current=temperature_2m,weather_code&timezone=Europe%2FBratislava'
      )
      const data = await response.json()
      setWeather({
        temperature: typeof data?.current?.temperature_2m === 'number' ? data.current.temperature_2m : null,
        code: typeof data?.current?.weather_code === 'number' ? data.current.weather_code : null,
      })
    } catch {
      setWeather({ temperature: null, code: null })
    }
  }

  const stats = useMemo(() => {
    const activeStatuses = ['nova', 'rozpracovana', 'cenova_ponuka', 'obhliadka', 'caka']
    const dueLimit = new Date(`${today}T00:00:00Z`)
    dueLimit.setUTCDate(dueLimit.getUTCDate() + 30)
    const lastDueDate = dueLimit.toISOString().slice(0, 10)

    return {
      active: orders?.filter((order) => activeStatuses.includes(order.stav)).length,
      inProgress: orders?.filter((order) => order.stav === 'rozpracovana').length,
      ready: orders?.filter((order) => order.stav === 'hotova').length,
      overdue: orders?.filter((order) => activeStatuses.includes(order.stav) && order.termin && order.termin < today).length,
      waiting: orders?.filter((order) => order.stav === 'caka').length,
      revisionsDue: revisions?.filter((revision) => revision.next_due_date && revision.next_due_date <= lastDueDate).length,
    }
  }, [orders, revisions, today])

  const orderMap = useMemo(() => new Map(orders?.map((order) => [order.id, order])), [orders])
  const customerMap = useMemo(() => new Map(customers.map((customer) => [customer.id, customer.nazov])), [customers])
  const calendarDate = calendar?.date
  const dayPlans = calendarDate === today ? calendar?.plans ?? [] : []
  const nextPlan = calendarDate === today ? calendar?.next : null
  const clock = formatClock(now)
  const nextToday = dayPlans.find((plan) => plan.start_time && plan.start_time.slice(0, 5) > clock)

  function renderPlan(plan: OfficePlan, upcoming: boolean) {
    const start = plan.start_time?.slice(0, 5)
    const end = plan.end_time?.slice(0, 5)
    const current = plan.plan_date === today && start && end && clock >= start && clock < end
    const order = !plan.is_private && plan.order_id ? orderMap.get(plan.order_id) : undefined
    const customer = !plan.is_private && customerMap.get(order?.customer_id || plan.customer_id || '')
    return <li key={plan.id} className={`${styles.event} ${current ? styles.current : ''}`}>
      <span className={styles.eventTime}>{start ? (end ? `${start} – ${end}` : start) : 'Bez času'}</span>
      <div className={styles.eventName}>
        <strong>{plan.is_private ? 'Obsadené' : order?.nazov || plan.title || 'Pracovná úloha'}</strong>
        {customer && <small>{customer}</small>}
      </div>
      {(current || upcoming) && <span className={styles.eventStatus}>{current ? 'Teraz' : 'Nasleduje'}</span>}
    </li>
  }

  if (checkingAuth) return <main className={styles.screen}>Načítavam…</main>

  return (
    <main className={styles.screen}>
      <div className={styles.shell}>
        <header className={styles.header}>
          <img className={styles.logo} src="/itspot-white.svg" alt="ITspot" />
          <div className={styles.clock}>
            <strong>{clock}</strong>
            <time dateTime={today}>{formatLongDate(now)}</time>
          </div>
          <div className={styles.weather}>
            <strong>{weather.temperature === null ? '—' : `${Math.round(weather.temperature)} °C`}</strong>
            <span>Nová Baňa · {getWeatherLabel(weather.code)}</span>
          </div>
        </header>

        <section className={styles.alerts} aria-label="Upozornenia" aria-live="polite">
          {(pendingRequests?.count || 0) > 0 && (
            <Link href="/admin/requests" className={`${styles.alert} ${styles.requests}`}>
              <BellRing aria-hidden="true" size={24}/>
              <div><strong>Nové žiadosti z portálu</strong>{pendingRequests?.latest && <small>Najnovšia: {formatAlertDate(pendingRequests.latest, today)}</small>}</div>
              <b>{pendingRequests?.count}</b>
            </Link>
          )}
          {(customerUpdates?.count || 0) > 0 && (
            <Link href="/zakazky" className={`${styles.alert} ${styles.updates}`}>
              <MessageSquare aria-hidden="true" size={24}/>
              <div><strong>Neprečítané úpravy od zákazníkov</strong>{customerUpdates?.latest && <small>Najnovšia: {formatAlertDate(customerUpdates.latest, today)}</small>}</div>
              <b>{customerUpdates?.count}</b>
            </Link>
          )}
          {alertsUnavailable && <div className={`${styles.quiet} ${styles.warning}`}><TriangleAlert size={19}/> Upozornenia sa nepodarilo obnoviť</div>}
          {!alertsUnavailable && pendingRequests?.count === 0 && customerUpdates?.count === 0 && <div className={styles.quiet}><CheckCircle2 size={19}/> Bez nových upozornení</div>}
          {!alertsUnavailable && (!pendingRequests || !customerUpdates) && <div className={styles.quiet}>Načítavam upozornenia…</div>}
        </section>

        <div className={styles.content}>
          <section className={styles.program} aria-labelledby="office-program">
            <div className={styles.sectionHeading}><h1 id="office-program"><CalendarDays size={26}/> Dnešný program</h1><Link href="/kalendar">Kalendár <ArrowUpRight size={17}/></Link></div>
            {calendarUnavailable && <p className={styles.warning}>Kalendár sa nepodarilo obnoviť.</p>}
            {dayPlans.length > 0 ? (
              <ol className={styles.schedule}>
                {dayPlans.map((plan) => renderPlan(plan, plan === nextToday))}
              </ol>
            ) : calendarDate !== today ? (
              !calendarUnavailable && <p className={styles.empty}>Načítavam program…</p>
            ) : (
              <>
                <p className={styles.empty}>Dnes bez naplánovaných termínov.</p>
                {nextPlan && <><h2 className={styles.nextHeading}>Najbližší termín · {formatDate(nextPlan.plan_date)}</h2><ol className={styles.schedule}>{renderPlan(nextPlan, true)}</ol></>}
              </>
            )}
          </section>

          <aside className={styles.tasks} aria-labelledby="office-tasks">
            <div className={styles.sectionHeading}><h2 id="office-tasks">Na vybavenie</h2></div>
            <ul className={styles.taskList}>
              {([
                ['Dokončené na fakturáciu', stats.ready, '/zakazky', '#86efac'],
                ['Zákazky po termíne', stats.overdue, '/zakazky', '#fca5a5'],
                ['Čaká na materiál', stats.waiting, '/zakazky', '#fdba74'],
                ['Revízie do 30 dní', stats.revisionsDue, '/revizie', '#fcd34d'],
              ] as const).map(([label, count, href, accent]) => (
                <li key={label} style={{ '--accent': accent } as CSSProperties}>
                  <Link href={String(href)}><span>{label}</span><strong>{count ?? '—'}</strong></Link>
                </li>
              ))}
            </ul>
            <p className={styles.summary}>Aktívne zákazky <strong>{stats.active ?? '—'}</strong><span>Rozpracované <strong>{stats.inProgress ?? '—'}</strong></span></p>
          </aside>
        </div>
      </div>
    </main>
  )
}
