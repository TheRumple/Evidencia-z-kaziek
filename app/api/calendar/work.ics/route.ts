import { createClient } from '@supabase/supabase-js'
import { buildCalendarFeed } from '@/lib/calendar-feed'
import type { FeedEvent } from '@/lib/calendar-feed'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get('token')
  const headers = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' }
  if (!token || !/^[a-f0-9]{64}$/.test(token)) {
    return new Response(null, { status: 404, headers })
  }

  const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  const { data, error } = await client.rpc('read_calendar_subscription', { feed_token: token })
  if (error) return new Response(null, { status: 503, headers })
  if (!Array.isArray(data)) return new Response(null, { status: 404, headers })

  return new Response(buildCalendarFeed(data as FeedEvent[]), {
    headers: { ...headers, 'Content-Type': 'text/calendar; charset=utf-8' },
  })
}
