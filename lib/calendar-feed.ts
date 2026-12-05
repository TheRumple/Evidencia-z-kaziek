export type FeedEvent = {
  id: string
  title: string
  date: string
  start: string | null
  end: string | null
  stamp: string
}

function escapeText(value: string) {
  return value.replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/[,;]/g, '\\$&')
}

function foldLine(line: string) {
  let result = ''
  let bytes = 0
  for (const char of line) {
    const size = Buffer.byteLength(char)
    if (bytes + size > 75) {
      result += '\r\n '
      bytes = 1
    }
    result += char
    bytes += size
  }
  return result
}

export function buildCalendarFeed(events: FeedEvent[]) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//ITspot//Work Calendar//SK',
    'CALSCALE:GREGORIAN',
    'X-WR-CALNAME:ITspot',
  ]
  for (const event of events) {
    lines.push('BEGIN:VEVENT', `UID:${event.id}@itspot.sk`, `DTSTAMP:${event.stamp}`)
    lines.push(event.start ? `DTSTART:${event.start}` : `DTSTART;VALUE=DATE:${event.date}`)
    if (event.end) lines.push(`DTEND:${event.end}`)
    lines.push(`SUMMARY:${escapeText(event.title)}`, 'END:VEVENT')
  }
  lines.push('END:VCALENDAR')
  return lines.map(foldLine).join('\r\n') + '\r\n'
}
