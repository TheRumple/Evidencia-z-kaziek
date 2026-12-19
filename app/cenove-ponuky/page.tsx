'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, ChevronDown, ChevronUp, MoreHorizontal, Trash2 } from 'lucide-react'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { BrandLogo } from '@/components/BrandLogo'
import { getSessionWithTimeout } from '@/lib/auth-timeout'
import type { Customer, Notice, Quote } from '@/lib/dashboard-types'
import { PDF_FONT_NAME, formatDate, getTodayDate, loadFirstAvailableImage, pdfSafeText, registerPdfFont } from '@/lib/dashboard-utils'
import { supabase } from '@/lib/supabase'
import { useFormDraft } from '@/lib/use-form-draft'

type QuoteItem = {
  id: string
  name: string
  note: string
  imageUrl?: string
  imageDataUrl?: string
  quantity: string
  unit: string
  unitPrice: string
  vatRate: string
}

type QuoteFormDraft = {
  editingId: string
  customerId: string
  quoteNumber: string
  quoteDate: string
  validUntil: string
  status: Quote['status']
  title: string
  customerName: string
  contactName: string
  contactEmail: string
  quoteKind: QuoteKind
  realizationNote: string
  note: string
  discountType: 'none' | 'percent' | 'amount'
  discountValue: string
  totalHighlight: TotalHighlight
  items: QuoteItem[]
}
type QuoteDrafts = Record<string, QuoteFormDraft>
type StoredQuoteDrafts = QuoteFormDraft | { drafts: QuoteDrafts }

const STATUS_LABELS: Record<Quote['status'], string> = {
  draft: 'Rozpracovaná',
  sent: 'Odoslaná',
  approved: 'Schválená',
  rejected: 'Zamietnutá',
}

const MATERIAL_DELIVERY_NOTE = 'Dodanie podľa dostupnosti tovaru. Osobný odber alebo doručenie podľa dohody.'
const INSTALLATION_DELIVERY_NOTE = 'Termín realizácie podľa dohody.'
const MATERIAL_TERMS_NOTE = 'Ponuka je nezáväzná do jej odsúhlasenia zákazníkom. Platnosť ponuky je uvedená v hlavičke dokumentu.'
const INSTALLATION_TERMS_NOTE = 'Ceny sú uvedené bez nepredvídaného materiálu. Presný termín realizácie bude dohodnutý po schválení ponuky.'

type QuoteKind = 'sale' | 'installation'
type TotalHighlight = NonNullable<Quote['total_highlight']>

function getDeliveryProtocolHref(quoteId: string) {
  return `/odovzdavacie-protokoly?fromQuote=${encodeURIComponent(quoteId)}`
}

function normalizeTotalHighlight(value: unknown): TotalHighlight {
  return value === 'gross' ? 'gross' : 'net'
}

type ImportRecord = Record<string, unknown>

type QuotePrintSource = {
  number: string
  date: string
  valid: string
  title: string
  customer: string
  contact: string
  email: string
  kind: QuoteKind
  realization: string
  note: string
  discountType: 'none' | 'percent' | 'amount'
  discountValue: string
  totalHighlight: TotalHighlight
  items: QuoteItem[]
}

const QUOTE_KIND_LABELS: Record<QuoteKind, string> = {
  sale: 'Predaj materiálu',
  installation: 'S montážou',
}

const statusStyle: Record<Quote['status'], CSSProperties> = {
  draft: { background: '#fef3c7', color: '#92400e', border: '1px solid #fcd34d' },
  sent: { background: '#dbeafe', color: '#1e40af', border: '1px solid #93c5fd' },
  approved: { background: '#dcfce7', color: '#166534', border: '1px solid #86efac' },
  rejected: { background: '#fee2e2', color: '#991b1b', border: '1px solid #fca5a5' },
}

const flowiiQuote260802Items: QuoteItem[] = [
  { id: 'flowii-260802-1', name: 'Dahua Pentabridný AI videorekordér', note: '', quantity: '1', unit: 'ks', unitPrice: '127', vatRate: '23' },
  { id: 'flowii-260802-2', name: 'Montáž a nastavenie videorekordéra', note: '', quantity: '1', unit: 'ks', unitPrice: '60', vatRate: '23' },
  { id: 'flowii-260802-3', name: 'Seagate HDD2000S 24/7 SATA disk', note: '', quantity: '1', unit: 'ks', unitPrice: '139', vatRate: '23' },
  { id: 'flowii-260802-4', name: 'Dahua 5 Mpx turret HDCVI kamera', note: '', quantity: '2', unit: 'ks', unitPrice: '82', vatRate: '23' },
  { id: 'flowii-260802-5', name: 'Montáž a nastavenie kamier', note: '', quantity: '2', unit: 'ks', unitPrice: '50', vatRate: '23' },
  { id: 'flowii-260802-6', name: 'Dahua PFA137 prídavný límec pre kamery', note: '', quantity: '2', unit: 'ks', unitPrice: '12', vatRate: '23' },
  { id: 'flowii-260802-7', name: 'Simple PS 12/2000 napájací zdroj', note: '', quantity: '2', unit: 'ks', unitPrice: '11,5', vatRate: '23' },
  { id: 'flowii-260802-8', name: 'Dahua PFM800-4K súprava 1-kanálových pasívnych video prevodníkov BNC', note: '', quantity: '2', unit: 'ks', unitPrice: '8', vatRate: '23' },
  { id: 'flowii-260802-9', name: 'Zapojenie kamerového systému, konektory, oživenie', note: '', quantity: '1', unit: 'ks', unitPrice: '50', vatRate: '23' },
  { id: 'flowii-260802-10', name: 'AB Cryptobox 750HD', note: '', quantity: '1', unit: 'ks', unitPrice: '67', vatRate: '23' },
  { id: 'flowii-260802-11', name: 'Satelitná parabola LTC 110', note: '', quantity: '1', unit: 'ks', unitPrice: '45', vatRate: '23' },
  { id: 'flowii-260802-12', name: 'Montáž paraboly + LNB', note: '', quantity: '1', unit: 'ks', unitPrice: '60', vatRate: '23' },
  { id: 'flowii-260802-13', name: 'LNB Smart TWIN Titanium Edition', note: '', quantity: '1', unit: 'ks', unitPrice: '15', vatRate: '23' },
  { id: 'flowii-260802-14', name: 'Konzola T-sat 50 cm', note: '', quantity: '1', unit: 'ks', unitPrice: '23', vatRate: '23' },
  { id: 'flowii-260802-15', name: 'Nastavenie satelitu a nastavenie prijímača', note: '', quantity: '1', unit: 'ks', unitPrice: '80', vatRate: '23' },
]

const quoteItemTemplates: Array<Omit<QuoteItem, 'id'>> = [
  { name: 'Obhliadka a konzultácia u zákazníka', note: '', quantity: '1', unit: 'ks', unitPrice: '', vatRate: '23' },
  { name: 'Montáž a nastavenie zariadenia', note: '', quantity: '1', unit: 'ks', unitPrice: '', vatRate: '23' },
  { name: 'Programovanie a konfigurácia systému', note: '', quantity: '1', unit: 'ks', unitPrice: '', vatRate: '23' },
  { name: 'Zapojenie, konektory a oživenie systému', note: '', quantity: '1', unit: 'ks', unitPrice: '', vatRate: '23' },
  { name: 'Doprava', note: '', quantity: '1', unit: 'ks', unitPrice: '', vatRate: '23' },
]

function createQuoteItem(): QuoteItem {
  return {
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    name: '',
    note: '',
    imageUrl: '',
    imageDataUrl: '',
    quantity: '1',
    unit: 'ks',
    unitPrice: '',
    vatRate: '23',
  }
}

function addDays(dateValue: string, days: number) {
  const date = new Date(dateValue)
  if (Number.isNaN(date.getTime())) return getTodayDate()
  date.setDate(date.getDate() + days)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function parseMoney(value: string) {
  const parsed = Number(value.replace(',', '.').trim())
  return Number.isFinite(parsed) ? parsed : 0
}

function formatMoney(value: number) {
  return `${value.toLocaleString('sk-SK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`
}

function getQuoteKindFromRealization(value: string | null | undefined): QuoteKind {
  return String(value || '').trim() === MATERIAL_DELIVERY_NOTE ? 'sale' : 'installation'
}

function normalizeCustomerName(value: string | null | undefined) {
  return String(value || '')
    .toLowerCase()
    .replace(/\bs\.?\s*r\.?\s*o\.?\b/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

function getImportValue(record: ImportRecord, ...keys: string[]) {
  for (const key of keys) {
    if (record[key] !== undefined && record[key] !== null) return record[key]
  }
  return undefined
}

function importString(value: unknown, fallback = '') {
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return fallback
}

function importNumberString(value: unknown, fallback = '') {
  const text = importString(value, fallback)
  return text.replace('.', ',')
}

function escapeHtml(value: string | null | undefined) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

function readFileAsDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result)
      else reject(new Error('Nepodarilo sa spracovať obrázok.'))
    }
    reader.onerror = () => reject(new Error('Nepodarilo sa načítať obrázok.'))
    reader.readAsDataURL(file)
  })
}

function imageToJpegDataUrl(src: string) {
  return new Promise<string>((resolve, reject) => {
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = () => {
      const maxSide = 900
      const scale = Math.min(1, maxSide / Math.max(image.naturalWidth || image.width, image.naturalHeight || image.height))
      const width = Math.max(1, Math.round((image.naturalWidth || image.width) * scale))
      const height = Math.max(1, Math.round((image.naturalHeight || image.height) * scale))
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const context = canvas.getContext('2d')
      if (!context) {
        reject(new Error('Nepodarilo sa pripraviť obrázok pre PDF.'))
        return
      }
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, width, height)
      context.drawImage(image, 0, 0, width, height)
      resolve(canvas.toDataURL('image/jpeg', 0.86))
    }
    image.onerror = () => reject(new Error('Obrázok sa nepodarilo načítať pre PDF.'))
    image.src = src
  })
}

function getPdfImageFormat(dataUrl: string): 'JPEG' | 'PNG' {
  return dataUrl.startsWith('data:image/png') ? 'PNG' : 'JPEG'
}

function normalizeItems(items: unknown): QuoteItem[] {
  if (!Array.isArray(items)) return [createQuoteItem()]
  const normalized = items
    .map((item) => {
      const raw = item as Partial<QuoteItem>
      return {
        id: raw.id || createQuoteItem().id,
        name: raw.name || '',
        note: raw.note || '',
        imageUrl: (raw as Partial<QuoteItem>).imageUrl || '',
        imageDataUrl: (raw as Partial<QuoteItem>).imageDataUrl || '',
        quantity: raw.quantity || '1',
        unit: raw.unit || 'ks',
        unitPrice: raw.unitPrice || '',
        vatRate: raw.vatRate === null || raw.vatRate === undefined || raw.vatRate === '' ? '23' : String(raw.vatRate),
      }
    })
    .filter((item) => item.name.trim() || item.note.trim() || item.imageUrl.trim() || item.imageDataUrl.trim() || item.unitPrice.trim())
  return normalized.length > 0 ? normalized : [createQuoteItem()]
}

function prepareQuoteItemsForStorage(items: QuoteItem[]) {
  return items.map((item) => ({
    ...item,
    imageDataUrl: '',
  }))
}

function getItemTotals(item: QuoteItem) {
  const quantity = parseMoney(item.quantity)
  const unitPrice = parseMoney(item.unitPrice)
  const vatRate = parseMoney(item.vatRate)
  const net = quantity * unitPrice
  const vat = net * (vatRate / 100)
  return {
    net,
    vat,
    gross: net + vat,
  }
}

function getQuoteTotals(items: QuoteItem[], discountType: 'none' | 'percent' | 'amount', discountValue: string) {
  const base = items.reduce(
    (sum, item) => {
      const itemTotals = getItemTotals(item)
      return {
        net: sum.net + itemTotals.net,
        vat: sum.vat + itemTotals.vat,
        gross: sum.gross + itemTotals.gross,
      }
    },
    { net: 0, vat: 0, gross: 0 }
  )
  const rawDiscount = parseMoney(discountValue)
  const discount = discountType === 'percent'
    ? Math.min(base.net, Math.max(0, base.net * (rawDiscount / 100)))
    : discountType === 'amount'
      ? Math.min(base.net, Math.max(0, rawDiscount))
      : 0
  const net = base.net - discount
  const discountRatio = base.net > 0 ? net / base.net : 0
  const vat = base.vat * discountRatio
  const vatRates = Array.from(new Set(
    items
      .filter((item) => getItemTotals(item).net !== 0)
      .map((item) => parseMoney(item.vatRate))
  ))
  const vatLabel = vatRates.length === 1
    ? `DPH ${vatRates[0].toLocaleString('sk-SK', { maximumFractionDigits: 2 })} %`
    : vatRates.length > 1
      ? 'DPH spolu'
      : 'DPH'
  return {
    originalNet: base.net,
    discount,
    net,
    vat,
    gross: net + vat,
    vatLabel,
  }
}

export default function QuotesPage() {
  const router = useRouter()
  const formRef = useRef<HTMLElement | null>(null)
  const importFileRef = useRef<HTMLInputElement | null>(null)
  const [checkingAuth, setCheckingAuth] = useState(true)
  const [userId, setUserId] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<Notice>(null)

  const [customers, setCustomers] = useState<Customer[]>([])
  const [quotes, setQuotes] = useState<Quote[]>([])

  const [editingId, setEditingId] = useState('')
  const [customerId, setCustomerId] = useState('')
  const [quoteNumber, setQuoteNumber] = useState('')
  const [quoteDate, setQuoteDate] = useState(getTodayDate())
  const [validUntil, setValidUntil] = useState(addDays(getTodayDate(), 14))
  const [status, setStatus] = useState<Quote['status']>('draft')
  const [title, setTitle] = useState('')
  const [customerName, setCustomerName] = useState('')
  const [contactName, setContactName] = useState('')
  const [contactEmail, setContactEmail] = useState('')
  const [quoteKind, setQuoteKind] = useState<QuoteKind>('sale')
  const [realizationNote, setRealizationNote] = useState(MATERIAL_DELIVERY_NOTE)
  const [note, setNote] = useState('')
  const [discountType, setDiscountType] = useState<'none' | 'percent' | 'amount'>('none')
  const [discountValue, setDiscountValue] = useState('')
  const [totalHighlight, setTotalHighlight] = useState<TotalHighlight>('net')
  const [items, setItems] = useState<QuoteItem[]>([createQuoteItem()])
  const [materialQuote, setMaterialQuote] = useState<Quote | null>(null)
  const [selectedMaterialItemIds, setSelectedMaterialItemIds] = useState<string[]>([])

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [activeSection, setActiveSection] = useState<'create' | 'list'>('list')
  const [drafts, setDrafts] = useState<QuoteDrafts>({})
  const [editorKey, setEditorKey] = useState('')
  const originalEditor = useRef<QuoteFormDraft | null>(null)
  const [openActions, setOpenActions] = useState('')
  const [showImport, setShowImport] = useState(false)
  const [importText, setImportText] = useState('')
  const [isCompact, setIsCompact] = useState(false)
  const [isNarrow, setIsNarrow] = useState(false)

  const quoteDraft = useMemo<QuoteFormDraft>(() => ({
    editingId, customerId, quoteNumber, quoteDate, validUntil, status, title, customerName, contactName,
    contactEmail, quoteKind, realizationNote, note, discountType, discountValue, totalHighlight, items,
  }), [contactEmail, contactName, customerId, customerName, discountType, discountValue, editingId, items, note, quoteDate, quoteKind, quoteNumber, realizationNote, status, title, totalHighlight, validUntil])

  const hasDraftContent = Boolean(title.trim() || customerName.trim() || note.trim() || contactName.trim() || contactEmail.trim() || discountType !== 'none' || totalHighlight !== 'net' || realizationNote !== MATERIAL_DELIVERY_NOTE || items.some((item) => item.name.trim() || item.note.trim() || item.unitPrice.trim() || item.imageUrl || item.imageDataUrl))
  const editorChanged = activeSection === 'create' && Boolean(editorKey) && (originalEditor.current
    ? JSON.stringify(originalEditor.current) !== JSON.stringify(quoteDraft)
    : hasDraftContent)
  const currentDrafts = useMemo(() => {
    if (!editorChanged) return drafts
    const next = { ...drafts }
    delete next[editorKey]
    next[editorKey] = quoteDraft
    return next
  }, [drafts, editorChanged, editorKey, quoteDraft])
  const storedDrafts = useMemo(() => ({ drafts: currentDrafts }), [currentDrafts])

  const { persistDraft, draftReady } = useFormDraft<StoredQuoteDrafts>(
    userId ? `quote-form:${userId}` : null,
    storedDrafts,
    (stored) => {
      if (!stored) return
      if ('drafts' in stored) setDrafts(stored.drafts)
      else if (Array.isArray(stored.items)) setDrafts({ [stored.editingId || 'new:previous']: stored })
    },
    editorChanged,
  )

  function applyDraft(draft: QuoteFormDraft) {
      setEditingId(draft.editingId || '')
      setCustomerId(draft.customerId || '')
      setQuoteNumber(draft.quoteNumber || '')
      setQuoteDate(draft.quoteDate || getTodayDate())
      setValidUntil(draft.validUntil || addDays(getTodayDate(), 14))
      setStatus(draft.status || 'draft')
      setTitle(draft.title || '')
      setCustomerName(draft.customerName || '')
      setContactName(draft.contactName || '')
      setContactEmail(draft.contactEmail || '')
      setQuoteKind(draft.quoteKind || 'sale')
      setRealizationNote(draft.realizationNote || MATERIAL_DELIVERY_NOTE)
      setNote(draft.note || '')
      setDiscountType(draft.discountType || 'none')
      setDiscountValue(draft.discountValue || '')
      setTotalHighlight(normalizeTotalHighlight(draft.totalHighlight))
      setItems(draft.items.length ? draft.items : [createQuoteItem()])
  }

  function storeDrafts(next: QuoteDrafts) {
    setDrafts(next)
    void persistDraft({ drafts: next }).then((saved) => {
      if (!saved) setNotice({ type: 'error', text: 'Koncept sa nepodarilo uložiť do prehliadača. Zatiaľ je dostupný v otvorenej aplikácii.' })
    })
  }

  function rememberEditor() {
    if (editorChanged) storeDrafts(currentDrafts)
  }

  function backToQuotes() {
    rememberEditor()
    setActiveSection('list')
    setOpenActions('')
    setNotice(null)
    window.scrollTo({ top: 0 })
  }

  function resumeDraft(key: string, draft: QuoteFormDraft) {
    rememberEditor()
    setOpenActions('')
    originalEditor.current = null
    setEditorKey(key)
    applyDraft(draft)
    setNotice(null)
    setActiveSection('create')
    window.scrollTo({ top: 0 })
  }

  useEffect(() => {
    if (!openActions) return
    function closeOutside(event: PointerEvent) {
      if (event.target instanceof Element && !event.target.closest('[data-quote-actions]')) setOpenActions('')
    }
    function closeWithEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpenActions('')
    }
    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('keydown', closeWithEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOutside)
      document.removeEventListener('keydown', closeWithEscape)
    }
  }, [openActions])

  useEffect(() => {
    let mounted = true

    async function initAuth() {
      const session = await getSessionWithTimeout()

      if (!mounted) return
      if (!session?.user) {
        router.replace('/login')
        return
      }

      setUserId(session.user.id)
      setCheckingAuth(false)
    }

    void initAuth()
    return () => {
      mounted = false
    }
  }, [router])

  useEffect(() => {
    if (!userId) return
    void loadData(userId)
  }, [userId])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), 4200)
    return () => window.clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    if (editingId || quoteNumber) return
    setQuoteNumber(generateQuoteNumber())
  }, [editingId, quoteNumber, quotes])

  useEffect(() => {
    const updateSize = () => {
      setIsCompact(window.innerWidth < 980)
      setIsNarrow(window.innerWidth < 760)
    }
    updateSize()
    window.addEventListener('resize', updateSize)
    return () => window.removeEventListener('resize', updateSize)
  }, [])

  const totals = useMemo(() => {
    return getQuoteTotals(items, discountType, discountValue)
  }, [discountType, discountValue, items])

  const commonVatRate = useMemo(() => {
    const rates = Array.from(new Set(items.map((item) => item.vatRate.trim() || '0')))
    return rates.length === 1 ? rates[0] : 'mixed'
  }, [items])

  const filteredQuotes = useMemo(() => {
    const term = search.trim().toLowerCase()
    return quotes
      .filter((quote) => {
        const matchesStatus = statusFilter === 'all' || quote.status === statusFilter
        const matchesSearch =
          !term ||
          quote.quote_number.toLowerCase().includes(term) ||
          quote.title.toLowerCase().includes(term) ||
          (quote.customer_name || '').toLowerCase().includes(term)
        return matchesStatus && matchesSearch
      })
      .sort((a, b) => b.quote_number.localeCompare(a.quote_number, 'sk', { numeric: true }))
  }, [quotes, search, statusFilter])

  async function loadData(currentUserId: string) {
    setLoading(true)
    try {
      const [customersResult, quotesResult] = await Promise.all([
        supabase.from('customers').select('*').eq('user_id', currentUserId).order('nazov', { ascending: true }),
        supabase.from('quotes').select('*').eq('user_id', currentUserId).order('updated_at', { ascending: false }),
      ])

      if (customersResult.error) {
        setNotice({ type: 'error', text: `Zákazníci: ${customersResult.error.message}` })
      } else {
        setCustomers((customersResult.data || []) as Customer[])
      }

      if (quotesResult.error) {
        if (quotesResult.error.code === '42P01') {
          setNotice({
            type: 'error',
            text: 'Chýba tabuľka quotes. Spusť SQL skript scripts/supabase-quotes.sql v Supabase.',
          })
        } else {
          setNotice({ type: 'error', text: `Cenové ponuky: ${quotesResult.error.message}` })
        }
      } else {
        setQuotes(((quotesResult.data || []) as Quote[]).filter((quote) => !quote.deleted_at))
      }
    } finally {
      setLoading(false)
    }
  }

  function generateQuoteNumber(dateValue = quoteDate || getTodayDate()) {
    const date = new Date(dateValue)
    const safeDate = Number.isNaN(date.getTime()) ? new Date() : date
    const year = String(safeDate.getFullYear()).slice(-2)
    const month = String(safeDate.getMonth() + 1).padStart(2, '0')
    const prefix = `${year}${month}`
    const numbers = [...quotes.map((quote) => quote.quote_number), ...Object.values(currentDrafts).map((draft) => draft.quoteNumber)]
    const lastNumberInMonth = numbers.reduce((highest, number) => {
      const match = String(number || '').trim().match(new RegExp(`^${prefix}(\\d{2,})$`))
      if (!match) return highest
      const order = Number(match[1])
      return Number.isFinite(order) ? Math.max(highest, order) : highest
    }, 0)
    return `${prefix}${String(lastNumberInMonth + 1).padStart(2, '0')}`
  }

  async function getNextQuoteNumber(dateValue = getTodayDate()) {
    const date = new Date(dateValue)
    const safeDate = Number.isNaN(date.getTime()) ? new Date() : date
    const prefix = `${String(safeDate.getFullYear()).slice(-2)}${String(safeDate.getMonth() + 1).padStart(2, '0')}`
    const localNumbers = [...quotes.map((quote) => quote.quote_number), ...Object.values(currentDrafts).map((draft) => draft.quoteNumber)].map((number) => String(number || '').trim())

    if (!userId) return generateQuoteNumber(dateValue)

    const { data, error } = await supabase
      .from('quotes')
      .select('quote_number')
      .eq('user_id', userId)
      .like('quote_number', `${prefix}%`)

    if (error) return generateQuoteNumber(dateValue)

    const allNumbers = [
      ...localNumbers,
      ...(data || []).map((quote) => String(quote.quote_number || '').trim()),
    ]
    const lastOrder = allNumbers.reduce((highest, number) => {
      const match = number.match(new RegExp(`^${prefix}(\\d{2,})$`))
      if (!match) return highest
      const order = Number(match[1])
      return Number.isFinite(order) ? Math.max(highest, order) : highest
    }, 0)

    return `${prefix}${String(lastOrder + 1).padStart(2, '0')}`
  }

  function resetForm() {
    const today = getTodayDate()
    setEditingId('')
    setCustomerId('')
    setQuoteNumber(generateQuoteNumber(today))
    setQuoteDate(today)
    setValidUntil(addDays(today, 14))
    setStatus('draft')
    setTitle('')
    setCustomerName('')
    setContactName('')
    setContactEmail('')
    setQuoteKind('sale')
    setRealizationNote(MATERIAL_DELIVERY_NOTE)
    setNote('')
    setDiscountType('none')
    setDiscountValue('')
    setTotalHighlight('net')
    setItems([createQuoteItem()])
  }

  async function startNewQuote() {
    if (!draftReady || saving) return
    const today = getTodayDate()
    setSaving(true)
    const nextNumber = await getNextQuoteNumber(today).finally(() => setSaving(false))
    rememberEditor()
    originalEditor.current = null
    setEditorKey(`new:${createQuoteItem().id}`)
    resetForm()
    setActiveSection('create')
    setOpenActions('')
    setQuoteNumber(nextNumber)
    setNotice({ type: 'success', text: `Nová cenová ponuka ${nextNumber} je pripravená.` })
    window.setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 50)
  }

  async function importQuoteFromText(rawText: string) {
    if (!rawText.trim()) {
      setNotice({ type: 'error', text: 'Vlož JSON ponuky alebo vyber JSON súbor.' })
      return
    }

    try {
      const cleanText = rawText
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/, '')
      const parsed: unknown = JSON.parse(cleanText)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Súbor neobsahuje platnú cenovú ponuku.')
      }

      const root = parsed as ImportRecord
      const nestedQuote = root.quote
      const source = nestedQuote && typeof nestedQuote === 'object' && !Array.isArray(nestedQuote)
        ? nestedQuote as ImportRecord
        : root
      const rawItems = getImportValue(source, 'items', 'polozky', 'položky')
      if (!Array.isArray(rawItems)) {
        throw new Error('V ponuke chýba zoznam položiek.')
      }

      const importedItems = rawItems
        .map((rawItem): QuoteItem | null => {
          if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) return null
          const item = rawItem as ImportRecord
          const name = importString(getImportValue(item, 'name', 'nazov', 'názov', 'item'))
          if (!name) return null
          return {
            id: createQuoteItem().id,
            name,
            note: importString(getImportValue(item, 'note', 'description', 'popis')),
            imageUrl: importString(getImportValue(item, 'imageUrl', 'image_url', 'obrazok', 'obrázok')),
            imageDataUrl: '',
            quantity: importNumberString(getImportValue(item, 'quantity', 'mnozstvo', 'množstvo'), '1'),
            unit: importString(getImportValue(item, 'unit', 'mj', 'jednotka'), 'ks'),
            unitPrice: importNumberString(getImportValue(item, 'unitPrice', 'unit_price', 'price', 'cena')),
            vatRate: importNumberString(getImportValue(item, 'vatRate', 'vat_rate', 'vat', 'dph'), '23'),
          } satisfies QuoteItem
        })
        .filter((item): item is QuoteItem => item !== null)

      if (importedItems.length === 0) {
        throw new Error('Ponuka neobsahuje žiadnu platnú položku.')
      }

      const importedTitle = importString(getImportValue(source, 'title', 'nazov', 'názov', 'subject'))
      if (!importedTitle) {
        throw new Error('V ponuke chýba názov.')
      }

      const customerValue = getImportValue(source, 'customer', 'zakaznik', 'zákazník')
      const customerRecord = customerValue && typeof customerValue === 'object' && !Array.isArray(customerValue)
        ? customerValue as ImportRecord
        : null
      const importedCustomerName = importString(
        getImportValue(source, 'customer_name', 'customerName')
          ?? (customerRecord ? getImportValue(customerRecord, 'name', 'nazov', 'názov') : customerValue),
      )
      const matchedCustomer = customers.find(
        (customer) => normalizeCustomerName(customer.nazov) === normalizeCustomerName(importedCustomerName),
      )
      const importedContact = importString(
        getImportValue(source, 'contact_name', 'contactName', 'contact')
          ?? (customerRecord ? getImportValue(customerRecord, 'contact', 'contact_name', 'kontakt') : undefined),
        matchedCustomer?.kontakt || '',
      )
      const importedEmail = importString(
        getImportValue(source, 'contact_email', 'contactEmail', 'email')
          ?? (customerRecord ? getImportValue(customerRecord, 'email') : undefined),
        matchedCustomer?.email || '',
      )
      const kindText = importString(getImportValue(source, 'kind', 'quote_kind', 'typ')).toLowerCase()
      const importedKind: QuoteKind = ['installation', 'montaz', 'montáž', 's montazou', 's montážou'].includes(kindText)
        ? 'installation'
        : 'sale'
      const importedDiscountType = importString(getImportValue(source, 'discount_type', 'discountType', 'typ_zlavy')).toLowerCase()
      const nextDiscountType: 'none' | 'percent' | 'amount' = ['percent', 'percento', '%'].includes(importedDiscountType)
        ? 'percent'
        : ['amount', 'suma', 'hodnota'].includes(importedDiscountType)
          ? 'amount'
          : 'none'
      const today = getTodayDate()
      const nextNumber = await getNextQuoteNumber(today)

      rememberEditor()
      originalEditor.current = null
      setEditorKey(`new:${createQuoteItem().id}`)
      setEditingId('')
      setCustomerId(matchedCustomer?.id || '')
      setQuoteNumber(nextNumber)
      setQuoteDate(today)
      setValidUntil(addDays(today, 14))
      setStatus('draft')
      setTitle(importedTitle)
      setCustomerName(importedCustomerName || matchedCustomer?.nazov || '')
      setContactName(importedContact)
      setContactEmail(importedEmail)
      setQuoteKind(importedKind)
      setRealizationNote(
        importString(getImportValue(source, 'realization_note', 'realizationNote', 'dodanie'))
          || (importedKind === 'sale' ? MATERIAL_DELIVERY_NOTE : INSTALLATION_DELIVERY_NOTE),
      )
      setNote(importString(getImportValue(source, 'note', 'terms', 'poznamka', 'poznámka')))
      setDiscountType(nextDiscountType)
      setTotalHighlight(normalizeTotalHighlight(getImportValue(source, 'total_highlight', 'totalHighlight')))
      setDiscountValue(nextDiscountType === 'none' ? '' : importNumberString(getImportValue(source, 'discount_value', 'discountValue', 'zlava', 'zľava')))
      setItems(importedItems)
      setActiveSection('create')
      setShowImport(false)
      setImportText('')
      setNotice({ type: 'success', text: `Ponuka „${importedTitle}“ bola načítaná na kontrolu.` })
      window.setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
    } catch (error) {
      setNotice({
        type: 'error',
        text: error instanceof Error ? `Import sa nepodaril: ${error.message}` : 'Import sa nepodaril.',
      })
    }
  }

  async function importQuoteFile(file: File | null | undefined) {
    if (!file) return
    if (!file.name.toLowerCase().endsWith('.json') || file.size > 2 * 1024 * 1024) {
      setNotice({ type: 'error', text: 'Vyber JSON súbor s veľkosťou najviac 2 MB.' })
      return
    }

    try {
      const text = await file.text()
      setImportText(text)
      await importQuoteFromText(text)
    } catch {
      setNotice({ type: 'error', text: 'JSON súbor sa nepodarilo načítať.' })
    } finally {
      if (importFileRef.current) importFileRef.current.value = ''
    }
  }

  function selectCustomer(customerIdValue: string) {
    const customer = customers.find((item) => item.id === customerIdValue)
    setCustomerId(customerIdValue)
    setCustomerName(customer?.nazov || '')
    setContactName(customer?.kontakt || '')
    setContactEmail(customer?.email || '')
  }

  function changeQuoteKind(nextKind: QuoteKind) {
    setQuoteKind(nextKind)
    const nextDefault = nextKind === 'sale' ? MATERIAL_DELIVERY_NOTE : INSTALLATION_DELIVERY_NOTE
    setRealizationNote((current) => {
      const trimmed = current.trim()
      if (!trimmed || trimmed === MATERIAL_DELIVERY_NOTE || trimmed === INSTALLATION_DELIVERY_NOTE) {
        return nextDefault
      }
      return current
    })
  }

  function startEdit(quote: Quote) {
    if (!draftReady) return
    if (currentDrafts[quote.id]) {
      resumeDraft(quote.id, currentDrafts[quote.id])
      return
    }
    rememberEditor()
    const kind = getQuoteKindFromRealization(quote.realization_note)
    const draft: QuoteFormDraft = {
      editingId: quote.id,
      customerId: quote.customer_id || '',
      quoteNumber: quote.quote_number,
      quoteDate: quote.quote_date || getTodayDate(),
      validUntil: quote.valid_until || addDays(getTodayDate(), 14),
      status: quote.status,
      title: quote.title || '',
      customerName: quote.customer_name || '',
      contactName: quote.contact_name || '',
      contactEmail: quote.contact_email || '',
      quoteKind: kind,
      realizationNote: quote.realization_note || MATERIAL_DELIVERY_NOTE,
      note: quote.note || '',
      discountType: quote.discount_type === 'percent' || quote.discount_type === 'amount' ? quote.discount_type : 'none',
      discountValue: quote.discount_value ? String(quote.discount_value).replace('.', ',') : '',
      totalHighlight: normalizeTotalHighlight(quote.total_highlight),
      items: normalizeItems(quote.items),
    }
    originalEditor.current = draft
    setEditorKey(quote.id)
    applyDraft(draft)
    setNotice(null)
    setOpenActions('')
    setActiveSection('create')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function updateItem(index: number, field: keyof Omit<QuoteItem, 'id'>, value: string) {
    setItems((current) => current.map((item, itemIndex) => (itemIndex === index ? { ...item, [field]: value } : item)))
  }

  function updateItemImage(index: number, imageUrl: string, imageDataUrl = '') {
    setItems((current) => current.map((item, itemIndex) => (itemIndex === index ? { ...item, imageUrl, imageDataUrl } : item)))
  }

  async function uploadQuoteItemImage(index: number, file: File | null | undefined) {
    if (!file) return
    if (!userId) {
      setNotice({ type: 'error', text: 'Najprv sa prihlás.' })
      return
    }

    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp']
    if (!allowedTypes.includes(file.type) || file.size > 8 * 1024 * 1024) {
      setNotice({ type: 'error', text: 'Obrázok môže byť JPG, PNG alebo WEBP, maximálne 8 MB.' })
      return
    }

    const extension = file.name.split('.').pop()?.toLowerCase() || 'jpg'
    const filePath = `ponuky/${userId}/${Date.now()}-${crypto.randomUUID()}.${extension}`
    let imageDataUrl = ''
    try {
      imageDataUrl = await imageToJpegDataUrl(await readFileAsDataUrl(file))
    } catch {
      imageDataUrl = ''
    }
    setSaving(true)
    const { error } = await supabase.storage
      .from('customer-request-files')
      .upload(filePath, file, { cacheControl: '3600', upsert: false })
    setSaving(false)

    if (error) {
      setNotice({ type: 'error', text: `Obrázok sa nenahral: ${error.message}` })
      return
    }

    const { data } = supabase.storage.from('customer-request-files').getPublicUrl(filePath)
    if (!data.publicUrl) {
      setNotice({ type: 'error', text: 'Obrázok sa nahral, ale nepodarilo sa získať verejný odkaz.' })
      return
    }

    updateItemImage(index, data.publicUrl, imageDataUrl)
    setNotice({ type: 'success', text: 'Obrázok produktu bol pridaný k položke.' })
  }

  async function setQuoteItemImageUrl(index: number) {
    const currentUrl = items[index]?.imageUrl || ''
    const nextUrl = window.prompt('Vlož URL obrázka produktu:', currentUrl)
    if (nextUrl === null) return
    const trimmedUrl = nextUrl.trim()
    if (!trimmedUrl) {
      updateItemImage(index, '', '')
      return
    }
    if (!/^https?:\/\//i.test(trimmedUrl)) {
      setNotice({ type: 'error', text: 'URL obrázka musí začínať na http:// alebo https://.' })
      return
    }
    updateItemImage(index, trimmedUrl, '')
    setNotice({ type: 'success', text: 'URL obrázka bola pridaná k položke. Do PDF sa načíta pri vytvorení ponuky.' })
  }

  function addItem() {
    setItems((current) => {
      const rates = Array.from(new Set(current.map((item) => item.vatRate.trim() || '0')))
      const vatRate = rates.length === 1 ? rates[0] : '23'
      return [...current, { ...createQuoteItem(), vatRate }]
    })
  }

  function addTemplateItem(template: Omit<QuoteItem, 'id'>) {
    setItems((current) => {
      const rates = Array.from(new Set(current.map((item) => item.vatRate.trim() || '0')))
      const vatRate = rates.length === 1 ? rates[0] : template.vatRate
      return [
        ...current.filter((item) => item.name.trim() || item.note.trim() || item.unitPrice.trim()),
        { ...template, id: createQuoteItem().id, vatRate },
      ]
    })
  }

  function setVatRateForAll(vatRate: string) {
    if (vatRate === 'mixed') return
    setItems((current) => current.map((item) => ({ ...item, vatRate })))
  }

  function removeItem(index: number) {
    setItems((current) => (current.length <= 1 ? current : current.filter((_item, itemIndex) => itemIndex !== index)))
  }

  function moveItem(index: number, direction: -1 | 1) {
    setItems((current) => {
      const targetIndex = index + direction
      if (targetIndex < 0 || targetIndex >= current.length) return current
      const next = [...current]
      const [movedItem] = next.splice(index, 1)
      next.splice(targetIndex, 0, movedItem)
      return next
    })
  }

  async function duplicateQuote(quote: Quote) {
    if (!draftReady || saving) return
    const today = getTodayDate()
    setSaving(true)
    const nextNumber = await getNextQuoteNumber(today).finally(() => setSaving(false))
    rememberEditor()
    originalEditor.current = null
    setEditorKey(`new:${createQuoteItem().id}`)
    setActiveSection('create')
    setEditingId('')
    setCustomerId(quote.customer_id || '')
    setQuoteNumber(nextNumber)
    setQuoteDate(today)
    setValidUntil(addDays(today, 14))
    setStatus('draft')
    setTitle(quote.title || '')
    setCustomerName(quote.customer_name || '')
    setContactName(quote.contact_name || '')
    setContactEmail(quote.contact_email || '')
    setQuoteKind(getQuoteKindFromRealization(quote.realization_note))
    setRealizationNote(quote.realization_note || MATERIAL_DELIVERY_NOTE)
    setNote(quote.note || '')
    setDiscountType((quote.discount_type === 'percent' || quote.discount_type === 'amount') ? quote.discount_type : 'none')
    setDiscountValue(quote.discount_value ? String(quote.discount_value).replace('.', ',') : '')
    setTotalHighlight(normalizeTotalHighlight(quote.total_highlight))
    setItems(normalizeItems(quote.items).map((item) => ({ ...item, id: createQuoteItem().id })))
    setNotice({ type: 'success', text: `Ponuka je skopírovaná ako nová rozpracovaná ponuka ${nextNumber}.` })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function openMaterialImport(quote: Quote) {
    const quoteItems = normalizeItems(quote.items).filter((item) => item.name.trim())
    setMaterialQuote(quote)
    setSelectedMaterialItemIds(quoteItems.map((item) => item.id))
    window.setTimeout(() => {
      document.getElementById('quote-material-import')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 0)
  }

  function toggleMaterialItem(itemId: string) {
    setSelectedMaterialItemIds((current) =>
      current.includes(itemId) ? current.filter((id) => id !== itemId) : [...current, itemId]
    )
  }

  async function resolveQuoteCustomer(quote: Quote) {
    if (quote.customer_id) return quote.customer_id
    if (!quote.customer_name?.trim()) return ''

    const normalizedQuoteCustomer = normalizeCustomerName(quote.customer_name)
    const existingCustomer = customers.find((customer) => normalizeCustomerName(customer.nazov) === normalizedQuoteCustomer)
    if (existingCustomer) return existingCustomer.id

    if (!userId) return ''
    const { data, error } = await supabase
      .from('customers')
      .insert([
        {
          user_id: userId,
          nazov: quote.customer_name.trim(),
          kontakt: quote.contact_name || null,
          telefon: null,
          email: quote.contact_email || null,
        },
      ])
      .select()
      .single()

    if (error || !data) {
      setNotice({ type: 'error', text: `Zákazník sa nevytvoril: ${error?.message || 'neznáma chyba'}` })
      return ''
    }

    const createdCustomer = data as Customer
    setCustomers((current) => [createdCustomer, ...current])
    return createdCustomer.id
  }

  async function addSelectedQuoteItemsToMaterial() {
    if (!userId || !materialQuote) return
    const quoteItems = normalizeItems(materialQuote.items).filter((item) => selectedMaterialItemIds.includes(item.id) && item.name.trim())

    if (quoteItems.length === 0) {
      setNotice({ type: 'error', text: 'Vyber aspoň jednu položku, ktorú treba objednať.' })
      return
    }

    setSaving(true)
    const finalCustomerId = await resolveQuoteCustomer(materialQuote)
    if (materialQuote.customer_name?.trim() && !finalCustomerId) {
      setSaving(false)
      return
    }

    const rows = quoteItems.map((item) => ({
      user_id: userId,
      customer_id: finalCustomerId || null,
      target_type: finalCustomerId ? 'customer' : 'internal',
      name: item.name.trim(),
      quantity: item.quantity || null,
      unit: item.unit || 'ks',
      supplier: null,
      status: 'to_order',
      priority: 'normal',
      needed_by: null,
      note: [`Z ponuky ${materialQuote.quote_number}.`, item.note?.trim() || ''].filter(Boolean).join(' '),
      updated_at: new Date().toISOString(),
    }))

    const { error } = await supabase.from('material_requests').insert(rows)
    setSaving(false)

    if (error) {
      const missingTable = error.code === '42P01'
        ? ' Chýba tabuľka material_requests. Spusť SQL skript scripts/supabase-material-requests.sql.'
        : ''
      setNotice({ type: 'error', text: `Materiál sa nepridal: ${error.message}${missingTable}` })
      return
    }

    setMaterialQuote(null)
    setSelectedMaterialItemIds([])
    setNotice({ type: 'success', text: `${quoteItems.length} položiek z ponuky ${materialQuote.quote_number} bolo pridaných do nákupu materiálu.` })
  }

  async function updateQuoteStatus(quote: Quote, nextStatus: Quote['status']) {
    if (!userId) return
    setSaving(true)
    const { data, error } = await supabase
      .from('quotes')
      .update({ status: nextStatus, updated_at: new Date().toISOString() })
      .eq('id', quote.id)
      .eq('user_id', userId)
      .select()
      .single()
    setSaving(false)

    if (error) {
      setNotice({ type: 'error', text: `Stav ponuky sa neuložil: ${error.message}` })
      return
    }

    const saved = data as Quote
    setQuotes((current) => current.map((item) => (item.id === saved.id ? saved : item)))
    if (editingId === saved.id) {
      setStatus(saved.status)
    }
    setNotice({ type: 'success', text: `Ponuka je označená ako ${STATUS_LABELS[nextStatus].toLowerCase()}.` })
  }

  async function deleteQuote(quote: Quote) {
    if (!userId || !window.confirm(`Presunúť ponuku ${quote.quote_number} do koša?`)) return
    const previous = quotes
    setQuotes((current) => current.filter((item) => item.id !== quote.id))
    const { error } = await supabase.from('quotes').update({ deleted_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('id', quote.id).eq('user_id', userId)
    if (error) { setQuotes(previous); setNotice({ type: 'error', text: `Ponuka sa nepresunula do koša: ${error.message}` }); return }
    if (currentDrafts[quote.id]) {
      const next = { ...currentDrafts }
      delete next[quote.id]
      storeDrafts(next)
    }
    setNotice({ type: 'success', text: `Ponuka ${quote.quote_number} bola presunutá do koša.` })
  }

  async function saveQuote() {
    if (!userId) return
    const cleanItems = items.filter((item) => item.name.trim() || item.note.trim() || item.unitPrice.trim())

    if (!title.trim()) {
      setNotice({ type: 'error', text: 'Zadaj názov ponuky.' })
      return
    }

    if (!customerName.trim()) {
      setNotice({ type: 'error', text: 'Vyber alebo zadaj zákazníka.' })
      return
    }

    if (cleanItems.length === 0) {
      setNotice({ type: 'error', text: 'Doplň aspoň jednu položku ponuky.' })
      return
    }

    const payload = {
      user_id: userId,
      customer_id: customerId || null,
      quote_number: quoteNumber.trim() || generateQuoteNumber(),
      quote_date: quoteDate,
      valid_until: validUntil || null,
      status,
      title: title.trim(),
      customer_name: customerName.trim(),
      contact_name: contactName.trim() || null,
      contact_email: contactEmail.trim() || null,
      realization_note: realizationNote.trim() || null,
      note: note.trim() || null,
      discount_type: discountType,
      discount_value: discountType === 'none' ? 0 : parseMoney(discountValue),
      total_highlight: totalHighlight,
      items: prepareQuoteItemsForStorage(cleanItems),
      updated_at: new Date().toISOString(),
    }

    setSaving(true)
    const request = editingId
      ? supabase.from('quotes').update(payload).eq('id', editingId).eq('user_id', userId).select().single()
      : supabase.from('quotes').insert([payload]).select().single()

    const { data, error } = await request
    setSaving(false)

    if (error) {
      setNotice({ type: 'error', text: error.message.includes('total_highlight')
        ? 'Pred uložením spusti v Supabase skript supabase-quotes-total-highlight.sql.'
        : `Ponuka sa neuložila: ${error.message}` })
      return
    }

    const saved = data as Quote
    setQuotes((current) => {
      const withoutSaved = current.filter((quote) => quote.id !== saved.id)
      return [saved, ...withoutSaved]
    })
    const remaining = { ...currentDrafts }
    delete remaining[editorKey]
    storeDrafts(remaining)
    setEditingId('')
    setEditorKey('')
    setActiveSection('list')
    window.scrollTo({ top: 0 })
    setNotice({ type: 'success', text: editingId ? 'Ponuka bola upravená.' : 'Ponuka bola uložená.' })
  }

  async function importFlowiiQuote260802() {
    if (!userId) return

    const payload = {
      user_id: userId,
      customer_id: null,
      quote_number: '260802',
      quote_date: '2026-08-20',
      valid_until: null,
      status: 'draft' as Quote['status'],
      title: 'Kamerový systém + Satelit',
      customer_name: 'Prochyra',
      contact_name: null,
      contact_email: null,
      realization_note: 'Termín realizácie podľa dohody.',
      note: 'Importované z pôvodnej ponuky Flowii číslo 260802.',
      discount_type: 'none' as const,
      discount_value: 0,
      items: flowiiQuote260802Items,
      updated_at: new Date().toISOString(),
    }

    setSaving(true)
    const { data, error } = await supabase
      .from('quotes')
      .upsert(payload, { onConflict: 'user_id,quote_number' })
      .select()
      .single()
    setSaving(false)

    if (error) {
      setNotice({ type: 'error', text: `Import sa nepodaril: ${error.message}` })
      return
    }

    const saved = data as Quote
    setQuotes((current) => {
      const withoutSaved = current.filter((quote) => quote.id !== saved.id && quote.quote_number !== saved.quote_number)
      return [saved, ...withoutSaved]
    })
    startEdit(saved)
    setNotice({ type: 'success', text: 'Ponuka 260802 bola uložená do našej evidencie.' })
  }

  async function createOrderFromQuote(quote: Quote) {
    if (!userId) return

    const quoteItems = normalizeItems(quote.items)
    const quoteDiscountType = (quote.discount_type === 'percent' || quote.discount_type === 'amount') ? quote.discount_type : 'none'
    const quoteDiscountValue = quote.discount_value ? String(quote.discount_value) : ''
    const quoteTotals = getQuoteTotals(quoteItems, quoteDiscountType, quoteDiscountValue)
    const requestedCustomerName = quote.customer_name?.trim() || 'Zákazník z ponuky'

    setSaving(true)

    let finalCustomerId = quote.customer_id || ''
    if (!finalCustomerId) {
      const normalizedQuoteCustomer = normalizeCustomerName(requestedCustomerName)
      const existingCustomer = customers.find((customer) => normalizeCustomerName(customer.nazov) === normalizedQuoteCustomer)

      if (existingCustomer) {
        finalCustomerId = existingCustomer.id
      } else {
        const { data: createdCustomer, error: customerError } = await supabase
          .from('customers')
          .insert([
            {
              user_id: userId,
              nazov: requestedCustomerName,
              kontakt: quote.contact_name || null,
              telefon: null,
              email: quote.contact_email || null,
            },
          ])
          .select()
          .single()

        if (customerError || !createdCustomer) {
          setSaving(false)
          setNotice({ type: 'error', text: `Zákazník sa nevytvoril: ${customerError?.message || 'neznáma chyba'}` })
          return
        }

        const newCustomer = createdCustomer as Customer
        finalCustomerId = newCustomer.id
        setCustomers((current) => [newCustomer, ...current])
      }
    }

    const itemLines = quoteItems.map((item, index) => {
      const itemTotals = getItemTotals(item)
      return `${index + 1}. ${item.name} - ${item.quantity || '1'} ${item.unit || 'ks'} x ${formatMoney(parseMoney(item.unitPrice))} bez DPH = ${formatMoney(itemTotals.net)}`
    })

    const description = [
      `Vytvorené z cenovej ponuky ${quote.quote_number}.`,
      `Cena spolu bez DPH: ${formatMoney(quoteTotals.net)}`,
      `Cena spolu s DPH: ${formatMoney(quoteTotals.gross)}`,
      '',
      'Položky:',
      ...itemLines,
      quote.note ? ['', 'Poznámka:', quote.note] : '',
    ]
      .flat()
      .filter(Boolean)
      .join('\n')

    const { data: existingOrders, error: existingOrderError } = await supabase
      .from('orders')
      .select('id, nazov')
      .eq('user_id', userId)
      .ilike('popis', `%cenovej ponuky ${quote.quote_number}%`)
      .limit(1)

    if (existingOrderError) {
      setSaving(false)
      setNotice({ type: 'error', text: `Kontrola existujúcej zákazky zlyhala: ${existingOrderError.message}` })
      return
    }

    if (existingOrders && existingOrders.length > 0) {
      setSaving(false)
      setNotice({ type: 'success', text: `Z tejto ponuky už existuje zákazka: ${existingOrders[0].nazov}.` })
      return
    }

    const { data: insertedOrder, error: orderError } = await supabase
      .from('orders')
      .insert([
        {
          user_id: userId,
          nazov: quote.title || `Zákazka z ponuky ${quote.quote_number}`,
          customer_id: finalCustomerId,
          stav: 'nova',
          praca: null,
          popis: description,
          requester_email: quote.contact_email || null,
          public_message: null,
          termin: null,
          prijatie_zakazky: getTodayDate(),
          hodiny: 0,
        },
      ])
      .select()
      .single()

    if (orderError || !insertedOrder) {
      setSaving(false)
      setNotice({ type: 'error', text: `Zákazka sa nevytvorila: ${orderError?.message || 'neznáma chyba'}` })
      return
    }

    const { data: updatedQuote, error: quoteError } = await supabase
      .from('quotes')
      .update({ status: 'approved', updated_at: new Date().toISOString() })
      .eq('id', quote.id)
      .eq('user_id', userId)
      .select()
      .single()

    setSaving(false)

    if (quoteError) {
      setNotice({ type: 'error', text: `Zákazka vznikla, ale ponuka sa neoznačila ako schválená: ${quoteError.message}` })
      return
    }

    const savedQuote = updatedQuote as Quote
    setQuotes((current) => current.map((item) => (item.id === savedQuote.id ? savedQuote : item)))
    if (editingId === savedQuote.id) setStatus(savedQuote.status)
    setNotice({ type: 'success', text: `Zo schválenej ponuky ${quote.quote_number} vznikla nová zákazka.` })
  }

  function getQuotePrintSource(quoteLike?: Quote): QuotePrintSource {
    return quoteLike
      ? {
          number: quoteLike.quote_number,
          date: quoteLike.quote_date,
          valid: quoteLike.valid_until || '',
          title: quoteLike.title,
          customer: quoteLike.customer_name || '',
          contact: quoteLike.contact_name || '',
          email: quoteLike.contact_email || '',
          kind: getQuoteKindFromRealization(quoteLike.realization_note),
          realization: quoteLike.realization_note || '',
          note: quoteLike.note || '',
          discountType: (quoteLike.discount_type === 'percent' || quoteLike.discount_type === 'amount') ? quoteLike.discount_type : 'none',
          discountValue: quoteLike.discount_value ? String(quoteLike.discount_value) : '',
          totalHighlight: normalizeTotalHighlight(quoteLike.total_highlight),
          items: normalizeItems(quoteLike.items),
        }
      : {
          number: quoteNumber || generateQuoteNumber(),
          date: quoteDate,
          valid: validUntil,
          title,
          customer: customerName,
          contact: contactName,
          email: contactEmail,
          kind: quoteKind,
          realization: realizationNote,
          note,
          discountType,
          discountValue,
          totalHighlight,
          items: items.filter((item) => item.name.trim() || item.note.trim() || item.unitPrice.trim()),
        }
  }

  function getPrintableHtml(quoteLike?: Quote) {
    const source = getQuotePrintSource(quoteLike)

    const sourceDiscountType = (source.discountType === 'percent' || source.discountType === 'amount') ? source.discountType : 'none'
    const quoteTotals = getQuoteTotals(source.items, sourceDiscountType, source.discountValue)
    const deliveryTitle = source.kind === 'sale' ? 'Dodanie' : 'Realizácia'
    const deliveryText = source.realization || (source.kind === 'sale' ? MATERIAL_DELIVERY_NOTE : INSTALLATION_DELIVERY_NOTE)
    const termsText = source.note || (source.kind === 'sale' ? MATERIAL_TERMS_NOTE : INSTALLATION_TERMS_NOTE)
    const discountLabel = source.discountType === 'percent'
      ? `Zľava ${escapeHtml(source.discountValue || '0')} %`
      : 'Zľava'

    const rows = source.items
      .map((item, index) => {
        const itemTotals = getItemTotals(item)
        return `
          <tr>
            <td>${index + 1}</td>
            <td>
              <div class="item-layout">
                ${item.imageUrl || item.imageDataUrl ? `<img class="item-image" src="${escapeHtml(item.imageUrl || item.imageDataUrl)}" alt="" />` : ''}
                <div class="item-copy">
                  <div class="item-name">${escapeHtml(item.name || '-')}</div>
                  ${item.note.trim() ? `<div class="item-note">${escapeHtml(item.note)}</div>` : ''}
                </div>
              </div>
            </td>
            <td class="num">${escapeHtml(item.quantity || '1')}</td>
            <td>${escapeHtml(item.unit || 'ks')}</td>
            <td class="num">${formatMoney(parseMoney(item.unitPrice))}</td>
            <td class="num">${escapeHtml(item.vatRate || '23')} %</td>
            <td class="num strong">${formatMoney(itemTotals.net)}</td>
          </tr>`
      })
      .join('')

    return `<!doctype html>
<html lang="sk">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(source.number)} - ${escapeHtml(source.customer)}</title>
<style>
  :root { --ink:#111827; --muted:#667085; --line:#d7dde7; --soft:#f6f8fb; --lime:#77d20b; --deep:#111827; }
  * { box-sizing: border-box; }
  body { margin:0; background:#dfe7f1; color:var(--ink); font-family:Arial,Helvetica,sans-serif; padding:24px; }
  .page { width:210mm; min-height:297mm; margin:0 auto; background:white; box-shadow:0 24px 70px rgba(15,23,42,.16); padding:10mm 14mm 9mm; position:relative; }
  .topline { height:3px; background:linear-gradient(90deg,var(--deep),var(--deep) 78%,var(--lime)); margin:-10mm -14mm 6mm; }
  .header { display:grid; grid-template-columns:1.28fr .72fr; gap:10mm; align-items:start; padding-bottom:5mm; border-bottom:1px solid var(--line); }
  .brand-block { display:flex; align-items:center; gap:5mm; }
  .brand-logo { display:block; flex:0 0 auto; width:34mm; aspect-ratio:2465 / 537; object-fit:contain; }
  .company { margin:0; font-size:9.5px; line-height:1.43; color:#344054; }
  .quote-box { border:1px solid var(--deep); padding:9px 11px; background:#fff; }
  .quote-label { font-size:8.5px; color:var(--muted); text-transform:uppercase; font-weight:900; letter-spacing:.09em; }
  .quote-number { margin-top:4px; font-size:23px; font-weight:950; line-height:1; color:var(--deep); }
  .quote-meta { display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-top:9px; font-size:10px; }
  .meta-card { border-top:1px solid var(--line); padding-top:5px; }
  .meta-card span { display:block; color:var(--muted); font-weight:900; font-size:9px; text-transform:uppercase; letter-spacing:.06em; }
  .meta-card strong { display:block; margin-top:3px; font-size:10.5px; }
  .customer-row { display:grid; grid-template-columns:1fr 1fr; gap:7mm; margin-top:5mm; }
  .panel { border:1px solid var(--line); padding:9px 10px; background:#fff; }
  .panel h2 { margin:0 0 5px; font-size:8.5px; color:var(--muted); text-transform:uppercase; letter-spacing:.08em; }
  .panel .name { font-size:14px; font-weight:950; margin-bottom:4px; }
  .panel p { margin:0; color:#475467; font-size:9.5px; line-height:1.4; white-space:pre-line; }
  .offer-title { margin-top:5mm; }
  .offer-title span { color:var(--lime); font-size:9px; font-weight:950; text-transform:uppercase; letter-spacing:.08em; }
  .offer-title h1 { margin:2px 0 0; font-size:18px; line-height:1.16; color:var(--ink); }
  table { width:100%; border-collapse:collapse; margin-top:4mm; font-size:9.5px; }
  thead { display:table-header-group; }
  tr { break-inside:avoid; page-break-inside:avoid; }
  th { background:#f0f3f7; color:#344054; padding:5px 6px; text-align:left; font-size:8px; text-transform:uppercase; letter-spacing:.04em; border-top:1px solid var(--line); border-bottom:1px solid var(--line); }
  td { padding:5px 6px; border-bottom:1px solid #e8edf3; vertical-align:top; }
  tbody tr:nth-child(even) td { background:#fbfcfe; }
  .num { text-align:right; white-space:nowrap; }
  .strong { font-weight:950; color:var(--ink); }
  .item-layout { display:flex; align-items:flex-start; gap:6px; }
  .item-copy { min-width:0; flex:1; overflow-wrap:anywhere; }
  .item-name { font-weight:850; }
  .item-note { margin-top:2px; color:var(--muted); font-size:9px; line-height:1.25; }
  .item-image { display:block; flex:0 0 auto; width:14mm; height:14mm; object-fit:contain; border:1px solid #e8edf3; border-radius:3px; padding:1px; background:white; }
  .summary { display:grid; grid-template-columns:1fr 76mm; gap:8mm; margin-top:5mm; align-items:start; break-inside:avoid; page-break-inside:avoid; }
  .terms { background:var(--soft); border:1px solid #e8edf3; padding:9px 10px; color:#475467; font-size:9.5px; line-height:1.4; white-space:pre-line; }
  .terms strong { display:block; color:var(--ink); margin-bottom:4px; }
  .totals { border:1px solid var(--line); background:#fff; break-inside:avoid; page-break-inside:avoid; }
  .total-row { display:flex; justify-content:space-between; gap:10px; padding:6px 9px; border-bottom:1px solid var(--line); font-size:10px; }
  .total-row strong { font-size:11px; white-space:nowrap; }
  .total-row.final { background:#eefbdc; color:#111827; border:2px solid var(--lime); margin:-1px; align-items:baseline; padding:9px; }
  .total-row.final span { font-size:10px; font-weight:950; text-transform:uppercase; letter-spacing:.04em; }
  .total-row.final strong { flex:0 0 auto; white-space:nowrap; font-size:20px; color:#111827; }
  .total-row.muted { color:var(--muted); }
  .footer { margin-top:7mm; display:flex; justify-content:space-between; gap:20px; border-top:1px solid var(--line); padding-top:6px; color:var(--muted); font-size:8.5px; font-weight:800; break-inside:avoid; page-break-inside:avoid; }
  .toolbar { position:fixed; right:20px; top:20px; display:flex; gap:8px; z-index:10; }
  .toolbar button { border:0; border-radius:10px; background:#77d20b; color:#111827; padding:10px 14px; font-weight:900; cursor:pointer; }
  .page.relaxed { display:flex; flex-direction:column; }
  .page.relaxed .header { padding-bottom:7mm; }
  .page.relaxed .customer-row { margin-top:7mm; }
  .page.relaxed .panel { padding:11px 12px; }
  .page.relaxed .offer-title { margin-top:7mm; }
  .page.relaxed table { margin-top:6mm; }
  .page.relaxed th { padding-top:7px; padding-bottom:7px; }
  .page.relaxed td { padding-top:7px; padding-bottom:7px; }
  .page.relaxed .item-note { margin-top:3px; line-height:1.35; }
  .page.relaxed .item-image { width:16mm; height:16mm; }
  .page.relaxed .summary { margin-top:7mm; }
  .page.relaxed .closing { flex:1; display:flex; flex-direction:column; }
  .page.relaxed .footer { margin-top:auto; }
  @page { size:A4; margin:0; }
  @media print {
    body { background:white; padding:0; }
    .page { box-shadow:none; margin:0; width:210mm; min-height:297mm; padding-bottom:7mm; }
    .footer { margin-top:5mm; }
    .toolbar { display:none; }
  }
</style>
</head>
<body>
<div class="toolbar"><button onclick="window.print()">Tlačiť / uložiť PDF</button></div>
<main class="page${source.items.length <= 6 ? ' relaxed' : ''}">
  <div class="topline"></div>
  <section class="header">
    <div class="brand-block">
      <img class="brand-logo" src="/itspot-black.svg" alt="ITspot" />
      <div class="company"><strong>ITspot s. r. o.</strong><br />Hájles 1703/6, 968 01 Nová Baňa<br />IČO: 56430388 · DIČ: 2122307462<br />IČ DPH: SK2122307462<br />info@itspot.sk · +421 908 806 691</div>
    </div>
    <div class="quote-box">
      <div class="quote-label">Cenová ponuka</div>
      <div class="quote-number">${escapeHtml(source.number)}</div>
      <div class="quote-meta">
        <div class="meta-card"><span>Vystavené</span><strong>${formatDate(source.date)}</strong></div>
        <div class="meta-card"><span>Platnosť</span><strong>${source.valid ? formatDate(source.valid) : '-'}</strong></div>
      </div>
    </div>
  </section>
  <section class="customer-row">
    <div class="panel"><h2>Odberateľ</h2><div class="name">${escapeHtml(source.customer || 'Bez zákazníka')}</div><p>${source.contact ? `Kontaktná osoba: ${escapeHtml(source.contact)}<br />` : ''}${source.email ? `Email: ${escapeHtml(source.email)}` : ''}</p></div>
    <div class="panel"><h2>${deliveryTitle}</h2><p>${escapeHtml(deliveryText)}</p></div>
  </section>
  <section class="offer-title"><span>Návrh riešenia</span><h1>${escapeHtml(source.title || 'Cenová ponuka')}</h1></section>
  <table>
    <thead><tr><th style="width:4%">Č.</th><th>Položka</th><th style="width:8%" class="num">Množstvo</th><th style="width:5%">MJ</th><th style="width:13%" class="num">Cena/MJ bez DPH</th><th style="width:6%" class="num">DPH</th><th style="width:13%" class="num">Spolu bez DPH</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <section class="closing">
    <section class="summary">
      <div class="terms"><strong>Poznámka a podmienky</strong>${escapeHtml(termsText)}</div>
      <div class="totals">
        ${quoteTotals.discount > 0 ? `<div class="total-row muted"><span>Pôvodná cena bez DPH</span><strong>${formatMoney(quoteTotals.originalNet)}</strong></div><div class="total-row"><span>${discountLabel}</span><strong>- ${formatMoney(quoteTotals.discount)}</strong></div>` : ''}
        <div class="total-row${source.totalHighlight === 'net' ? ' final' : ''}"><span>Celkom bez DPH</span><strong>${formatMoney(quoteTotals.net)}</strong></div>
        <div class="total-row"><span>${quoteTotals.vatLabel}</span><strong>${formatMoney(quoteTotals.vat)}</strong></div>
        <div class="total-row${source.totalHighlight === 'gross' ? ' final' : ''}"><span>Celkom s DPH</span><strong>${formatMoney(quoteTotals.gross)}</strong></div>
      </div>
    </section>
    <footer class="footer"><span>www.itspot.sk</span><span>info@itspot.sk</span><span>Cenová ponuka ${escapeHtml(source.number)}</span></footer>
  </section>
</main>
</body>
</html>`
  }

  function showQuote(quote?: Quote) {
    const html = getPrintableHtml(quote)
    const win = window.open('', '_blank')
    if (!win) {
      setNotice({ type: 'error', text: 'Prehliadač zablokoval otvorenie náhľadu.' })
      return
    }
    win.document.open()
    win.document.write(html)
    win.document.close()
  }

  async function downloadQuotePdf(quote?: Quote) {
    const source = getQuotePrintSource(quote)
    const sourceDiscountType = (source.discountType === 'percent' || source.discountType === 'amount') ? source.discountType : 'none'
    const quoteTotals = getQuoteTotals(source.items, sourceDiscountType, source.discountValue)
    const deliveryTitle = source.kind === 'sale' ? 'Dodanie' : 'Realizácia'
    const deliveryText = source.realization || (source.kind === 'sale' ? MATERIAL_DELIVERY_NOTE : INSTALLATION_DELIVERY_NOTE)
    const termsText = source.note || (source.kind === 'sale' ? MATERIAL_TERMS_NOTE : INSTALLATION_TERMS_NOTE)
    const discountLabel = source.discountType === 'percent' ? `Zľava ${source.discountValue || '0'} %` : 'Zľava'
    const relaxedLayout = source.items.length <= 6

    const logoDataUrl = await loadFirstAvailableImage(['/itspot-black.png'])
    const itemImages = await Promise.all(
      source.items.map(async (item) => {
        if (item.imageDataUrl) return item.imageDataUrl
        if (!item.imageUrl) return ''
        try {
          return await imageToJpegDataUrl(item.imageUrl)
        } catch {
          return ''
        }
      })
    )
    const missingImages = source.items.filter((item, index) => (item.imageUrl || item.imageDataUrl) && !itemImages[index]).length
    if (missingImages > 0) {
      setNotice({
        type: 'error',
        text: 'Niektoré obrázky sa nepodarilo vložiť do PDF. Ak sú z cudzej URL, nahraj ich radšej zo zariadenia.',
      })
      return false
    }

    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
    await registerPdfFont(doc)
    const pageWidth = doc.internal.pageSize.getWidth()
    const pageHeight = doc.internal.pageSize.getHeight()
    const margin = 12

    const companyCenterY = 19
    if (logoDataUrl) {
      const logo = doc.getImageProperties(logoDataUrl)
      const logoWidth = 34
      const logoHeight = logoWidth * logo.height / logo.width
      doc.addImage(logoDataUrl, 'PNG', margin, companyCenterY - logoHeight / 2, logoWidth, logoHeight)
    } else {
      doc.setFont(PDF_FONT_NAME, 'bold')
      doc.setFontSize(22)
      doc.text('ITspot', margin, companyCenterY, { baseline: 'middle' })
    }

    doc.setFont(PDF_FONT_NAME, 'normal')
    doc.setFontSize(7.3)
    doc.setTextColor(52, 64, 84)
    doc.text('ITspot s. r. o.', margin + 38, 12)
    doc.text('Hájles 1703/6, 968 01 Nová Baňa', margin + 38, 16)
    doc.text('IČO: 56430388 · DIČ: 2122307462', margin + 38, 20)
    doc.text('IČ DPH: SK2122307462', margin + 38, 24)
    doc.text('info@itspot.sk · +421 908 806 691', margin + 38, 28)

    doc.setDrawColor(17, 24, 39)
    doc.rect(134, 10, 64, 25)
    doc.setFont(PDF_FONT_NAME, 'bold')
    doc.setFontSize(7)
    doc.setTextColor(102, 112, 133)
    doc.text('CENOVÁ PONUKA', 138, 15)
    doc.setFontSize(16)
    doc.setTextColor(17, 24, 39)
    doc.text(pdfSafeText(source.number), 138, 22)
    doc.setDrawColor(215, 221, 231)
    doc.line(138, 25, 194, 25)
    doc.setFontSize(6.5)
    doc.setTextColor(102, 112, 133)
    doc.text('VYSTAVENÉ', 138, 29)
    doc.text('PLATNOSŤ', 167, 29)
    doc.setFontSize(7.3)
    doc.setTextColor(17, 24, 39)
    doc.text(formatDate(source.date), 138, 33)
    doc.text(source.valid ? formatDate(source.valid) : '-', 167, 33)

    doc.setDrawColor(215, 221, 231)
    doc.line(margin, 39, pageWidth - margin, 39)

    doc.setDrawColor(226, 232, 240)
    doc.rect(margin, 44, 89, 24)
    doc.rect(109, 44, 89, 24)
    doc.setFont(PDF_FONT_NAME, 'bold')
    doc.setFontSize(6.8)
    doc.setTextColor(102, 112, 133)
    doc.text('ODBERATEĽ', margin + 4, 49)
    doc.text(pdfSafeText(deliveryTitle).toUpperCase(), 113, 49)
    doc.setFontSize(9.5)
    doc.setTextColor(17, 24, 39)
    doc.text(pdfSafeText(source.customer || 'Bez zákazníka'), margin + 4, 55, { maxWidth: 81 })
    doc.setFont(PDF_FONT_NAME, 'normal')
    doc.setFontSize(7.2)
    doc.text(pdfSafeText([source.contact ? `Kontaktná osoba: ${source.contact}` : '', source.email ? `Email: ${source.email}` : ''].filter(Boolean).join('\n')), margin + 4, 60, { maxWidth: 81 })
    doc.text(pdfSafeText(deliveryText), 113, 55, { maxWidth: 81 })

    doc.setFont(PDF_FONT_NAME, 'bold')
    doc.setFontSize(7)
    doc.setTextColor(119, 210, 11)
    doc.text('NÁVRH RIEŠENIA', margin, 75)
    doc.setFontSize(14)
    doc.setTextColor(17, 24, 39)
    const titleLines = doc.splitTextToSize(pdfSafeText(source.title || 'Cenová ponuka'), pageWidth - (margin * 2)) as string[]
    doc.text(titleLines, margin, 81)
    const tableStartY = 84 + (Math.max(1, titleLines.length) * 5)

    autoTable(doc, {
      startY: tableStartY,
      margin: { left: margin, right: margin, bottom: 50 },
      head: [['Č.', 'Položka', 'Množstvo', 'MJ', 'Cena/MJ bez DPH', 'DPH', 'Spolu bez DPH']],
      body: source.items.map((item, index) => {
        const itemTotals = getItemTotals(item)
        return [
          String(index + 1),
          [item.name, item.note].filter(Boolean).join('\n'),
          item.quantity || '1',
          item.unit || 'ks',
          formatMoney(parseMoney(item.unitPrice)),
          `${item.vatRate || '23'} %`,
          formatMoney(itemTotals.net),
        ].map((value) => pdfSafeText(value))
      }),
      styles: {
        font: PDF_FONT_NAME,
        fontSize: relaxedLayout ? 8.2 : 7.8,
        cellPadding: relaxedLayout ? 2.4 : 1.7,
        textColor: [17, 24, 39],
        lineColor: [232, 237, 243],
        lineWidth: 0.25,
        valign: 'top',
        overflow: 'linebreak',
      },
      headStyles: {
        fillColor: [240, 243, 247],
        textColor: [52, 64, 84],
        fontStyle: 'bold',
        fontSize: 6.8,
        cellPadding: 1.5,
      },
      columnStyles: {
        0: { cellWidth: 7 },
        1: { cellWidth: 94 },
        2: { cellWidth: 16, halign: 'right' },
        3: { cellWidth: 10 },
        4: { cellWidth: 24, halign: 'right' },
        5: { cellWidth: 11, halign: 'right' },
        6: { cellWidth: 24, halign: 'right', fontStyle: 'bold' },
      },
      didDrawCell: (data) => {
        if (data.section !== 'body' || data.column.index !== 1) return
        const image = itemImages[data.row.index]
        if (!image) return
        const imageSize = relaxedLayout ? 13 : 11
        const imageOffset = relaxedLayout ? 2 : 1.7
        try {
          doc.addImage(image, getPdfImageFormat(image), data.cell.x + imageOffset, data.cell.y + imageOffset, imageSize, imageSize)
        } catch {}
      },
      didParseCell: (data) => {
        if (data.section === 'body' && data.column.index === 1 && itemImages[data.row.index]) {
          data.cell.styles.cellPadding = relaxedLayout
            ? { top: 2, right: 2, bottom: 2, left: 17 }
            : { top: 1.7, right: 1.7, bottom: 1.7, left: 14 }
          data.cell.styles.minCellHeight = Math.max(Number(data.cell.styles.minCellHeight || 0), relaxedLayout ? 17 : 14.4)
        }
      },
    })

    let y = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 130) + (relaxedLayout ? 10 : 7)
    if (y > pageHeight - 66) {
      doc.addPage()
      y = 18
    }

    doc.setDrawColor(232, 237, 243)
    doc.setFillColor(246, 248, 251)
    doc.rect(margin, y, 89, 24, 'FD')
    doc.setFont(PDF_FONT_NAME, 'bold')
    doc.setFontSize(8)
    doc.setTextColor(17, 24, 39)
    doc.text('Poznámka a podmienky', margin + 4, y + 7)
    doc.setFont(PDF_FONT_NAME, 'normal')
    doc.setFontSize(8)
    doc.setTextColor(71, 84, 103)
    doc.text(pdfSafeText(termsText), margin + 4, y + 13, { maxWidth: 81 })

    const totalsX = 109
    doc.setFont(PDF_FONT_NAME, 'bold')
    doc.setTextColor(17, 24, 39)
    let totalsY = y
    function drawTotalRow(label: string, value: string, highlighted = false) {
      if (highlighted) {
        doc.setDrawColor(119, 210, 11)
        doc.setFillColor(238, 251, 220)
        doc.setLineWidth(0.7)
        doc.rect(totalsX, totalsY, 89, 15, 'FD')
      } else {
        doc.setDrawColor(215, 221, 231)
        doc.setLineWidth(0.25)
        doc.rect(totalsX, totalsY, 89, 8)
      }
      doc.setFontSize(8)
      doc.text(highlighted ? label.toUpperCase() : label, totalsX + 4, totalsY + (highlighted ? 9 : 5.5))
      if (highlighted) doc.setFontSize(16)
      doc.text(value, totalsX + 85, totalsY + (highlighted ? 10 : 5.5), { align: 'right' })
      totalsY += highlighted ? 15 : 8
    }

    drawTotalRow('Celkom bez DPH', formatMoney(quoteTotals.net), source.totalHighlight === 'net')
    if (quoteTotals.discount > 0) {
      drawTotalRow(pdfSafeText(discountLabel), `- ${formatMoney(quoteTotals.discount)}`)
    }
    drawTotalRow(pdfSafeText(quoteTotals.vatLabel), formatMoney(quoteTotals.vat))
    drawTotalRow('Celkom s DPH', formatMoney(quoteTotals.gross), source.totalHighlight === 'gross')

    const signY = Math.max(y + 46, pageHeight - 36)
    doc.setLineWidth(0.25)
    doc.setDrawColor(152, 162, 179)
    doc.line(margin, signY, 92, signY)
    doc.setFontSize(8)
    doc.setTextColor(102, 112, 133)
    doc.text('Vystavil: ITspot s. r. o.', margin, signY + 6)

    doc.setDrawColor(215, 221, 231)
    doc.line(margin, pageHeight - 14, pageWidth - margin, pageHeight - 14)
    doc.text('www.itspot.sk', margin, pageHeight - 8)
    doc.text('info@itspot.sk', pageWidth / 2, pageHeight - 8, { align: 'center' })
    doc.text(`Cenová ponuka ${pdfSafeText(source.number)}`, pageWidth - margin, pageHeight - 8, { align: 'right' })

    const safeName = pdfSafeText(`CP-${source.number}-${source.customer || ''}`).replace(/[^a-zA-Z0-9\-_ ]/g, '').trim() || `CP-${source.number}`
    const blob = doc.output('blob')
    const url = URL.createObjectURL(blob)
    const downloadLink = document.createElement('a')
    downloadLink.href = url
    downloadLink.download = `${safeName}.pdf`
    document.body.appendChild(downloadLink)
    downloadLink.click()
    downloadLink.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 30000)
    return true
  }

  async function sendQuoteEmail(quote?: Quote) {
    const target = quote || null
    const recipient = target?.contact_email || contactEmail
    const number = target?.quote_number || quoteNumber || generateQuoteNumber()
    const targetTitle = target?.title || title || 'cenová ponuka'
    setSaving(true)
    try {
      const pdfDownloaded = await downloadQuotePdf(quote)
      if (!pdfDownloaded) return
      const body = [
        'Dobrý deň,',
        '',
        `v prílohe posielame cenovú ponuku ${number}: ${targetTitle}.`,
        '',
        'S pozdravom',
        'ITspot s. r. o.',
      ].join('\n')
      const mailto = `mailto:${encodeURIComponent(recipient || '')}?subject=${encodeURIComponent(`Cenová ponuka ${number}`)}&body=${encodeURIComponent(body)}`
      window.location.assign(mailto)
      setNotice({
        type: 'success',
        text: recipient
          ? 'PDF bolo stiahnuté. Prilož ho do otvoreného e-mailu.'
          : 'PDF bolo stiahnuté. V e-mailovom klientovi doplň adresu zákazníka.',
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Neznáma chyba.'
      setNotice({ type: 'error', text: `E-mail sa nepodarilo pripraviť: ${message}` })
    } finally {
      setSaving(false)
    }
  }

  if (checkingAuth) {
    return <div style={{ padding: 24 }}>Kontrolujem prihlásenie...</div>
  }

  const pageStyle: CSSProperties = {
    minHeight: '100vh',
    background: 'linear-gradient(135deg, #eef4fb 0%, #f8fafc 52%, #edf7e6 100%)',
    color: '#0f172a',
    padding: '12px min(18px, 3vw)',
  }

  const boxStyle: CSSProperties = {
    background: 'rgba(255,255,255,0.94)',
    border: '1px solid #cbd5e1',
    borderRadius: 10,
    boxShadow: '0 10px 28px rgba(15,23,42,0.06)',
  }

  const inputStyle: CSSProperties = {
    width: '100%',
    minHeight: 28,
    border: '1px solid #aebdce',
    borderRadius: 8,
    padding: '4px 7px',
    fontWeight: 800,
    fontSize: 12,
    background: '#fff',
    color: '#0f172a',
  }

  const labelStyle: CSSProperties = {
    display: 'block',
    marginBottom: 2,
    color: '#1e293b',
    fontSize: 10,
    fontWeight: 900,
  }

  const buttonStyle: CSSProperties = {
    border: '1px solid #cbd5e1',
    borderRadius: 8,
    background: '#fff',
    color: '#0f172a',
    cursor: 'pointer',
    fontWeight: 900,
    minHeight: 28,
    padding: '4px 9px',
    fontSize: 12,
    textDecoration: 'none',
  }

  const primaryButtonStyle: CSSProperties = {
    ...buttonStyle,
    borderColor: '#65a30d',
    background: '#77d20b',
    boxShadow: '0 12px 24px rgba(119,210,11,0.2)',
  }

  const tabButtonStyle = (active: boolean): CSSProperties => ({
    ...buttonStyle,
    borderColor: active ? '#101827' : '#cbd5e1',
    background: active ? '#101827' : '#fff',
    color: active ? '#fff' : '#0f172a',
  })

  function renderQuoteActions(quote: Quote) {
    const expanded = openActions === quote.id
    const actionStyle: CSSProperties = { ...buttonStyle, textAlign: 'left', display: 'block', width: '100%', boxSizing: 'border-box', borderColor: 'transparent' }
    return <div data-quote-actions style={{ display: 'flex', gap: 5, justifyContent: isCompact ? 'flex-start' : 'flex-end', flexWrap: 'wrap' }}>
      <button type="button" style={buttonStyle} onClick={() => showQuote(quote)}>Ukáž ponuku</button>
      <button type="button" style={buttonStyle} onClick={() => startEdit(quote)} disabled={!draftReady || saving}>Upraviť</button>
      <div style={{ position: 'relative' }}>
        <button type="button" title="Ďalšie akcie" aria-label={`Ďalšie akcie pre ponuku ${quote.quote_number}`} aria-expanded={expanded}
          style={{ ...buttonStyle, display: 'grid', placeItems: 'center', width: 32, padding: 0 }}
          onClick={() => setOpenActions(expanded ? '' : quote.id)}><MoreHorizontal size={17}/></button>
        {expanded && <div role="group" aria-label="Ďalšie akcie" style={{ position: 'absolute', top: 'calc(100% + 4px)', right: 0, zIndex: 20, width: 180, maxWidth: 'calc(100vw - 32px)', padding: 4, background: '#fff', border: '1px solid #cbd5e1', borderRadius: 8, boxShadow: '0 12px 24px #0f172a26' }}>
          <button type="button" style={actionStyle} disabled={!draftReady || saving} onClick={() => { setOpenActions(''); void duplicateQuote(quote) }}>Vytvoriť kópiu</button>
          <button type="button" style={actionStyle} onClick={() => { setOpenActions(''); void sendQuoteEmail(quote) }}>Odoslať e-mailom</button>
          <button type="button" style={actionStyle} onClick={() => { setOpenActions(''); openMaterialImport(quote) }}>Pridať do nákupu</button>
          <button type="button" style={actionStyle} disabled={saving} onClick={() => { setOpenActions(''); void createOrderFromQuote(quote) }}>Vytvoriť zákazku</button>
          <Link href={getDeliveryProtocolHref(quote.id)} style={actionStyle}>Odovzdávací protokol</Link>
          <button type="button" style={{ ...actionStyle, color: '#b91c1c' }} onClick={() => { setOpenActions(''); void deleteQuote(quote) }}>Presunúť do koša</button>
        </div>}
      </div>
    </div>
  }

  const workflowStepStyle = (active: boolean, tone: CSSProperties = {}): CSSProperties => ({
    ...buttonStyle,
    borderColor: active ? '#77d20b' : '#cbd5e1',
    background: active ? '#ecfccb' : '#fff',
    color: active ? '#365314' : '#334155',
    boxShadow: active ? 'inset 0 0 0 1px rgba(119,210,11,0.35)' : 'none',
    ...tone,
  })

  const editingQuote = editingId ? quotes.find((quote) => quote.id === editingId) : null

  return (
    <main style={pageStyle}>
      <div style={{ maxWidth: 1500, margin: '0 auto' }}>
        <header style={{ ...boxStyle, padding: 10, marginBottom: 8, display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <BrandLogo size="sm" />
            <div>
              <h1 style={{ margin: 0, fontSize: 24, fontWeight: 950 }}>Cenové ponuky</h1>
              <div style={{ color: '#64748b', fontWeight: 800, fontSize: 13 }}>Tvorba, evidencia a odosielanie ponúk</div>
            </div>
          </div>
          {activeSection === 'list' && <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button type="button" style={buttonStyle} disabled={!draftReady || saving} onClick={() => setShowImport(true)}>Importovať ponuku</button>
            <button type="button" style={primaryButtonStyle} disabled={!draftReady || saving} onClick={startNewQuote}>+ Nová ponuka</button>
          </div>}
        </header>

        {activeSection === 'create' && <div style={{ marginBottom: 8 }}>
          <button type="button" style={{ ...buttonStyle, display: 'inline-flex', gap: 6, alignItems: 'center' }} disabled={saving} onClick={backToQuotes}><ArrowLeft size={15}/> Späť na ponuky</button>
        </div>}

        {notice && (
          <div style={{ ...boxStyle, padding: 14, marginBottom: 16, borderColor: notice.type === 'success' ? '#86efac' : '#fecaca', color: notice.type === 'success' ? '#166534' : '#991b1b' }}>
            <strong>{notice.text}</strong>
          </div>
        )}

        {showImport && (
          <div
            role="presentation"
            onClick={() => setShowImport(false)}
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 1000,
              display: 'grid',
              placeItems: 'center',
              padding: 16,
              background: 'rgba(15, 23, 42, 0.62)',
            }}
          >
            <section
              role="dialog"
              aria-modal="true"
              aria-labelledby="quote-import-title"
              onClick={(event) => event.stopPropagation()}
              style={{
                ...boxStyle,
                width: 'min(720px, 100%)',
                maxHeight: 'calc(100vh - 32px)',
                padding: 16,
                overflow: 'auto',
                display: 'grid',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}>
                <div>
                  <div style={{ color: '#77d20b', fontSize: 11, fontWeight: 950, letterSpacing: '0.08em', textTransform: 'uppercase' }}>Import</div>
                  <h2 id="quote-import-title" style={{ margin: 0, fontSize: 20 }}>Importovať cenovú ponuku</h2>
                </div>
                <button
                  type="button"
                  style={{ ...buttonStyle, width: 32, minWidth: 32, padding: 0, fontSize: 20 }}
                  onClick={() => setShowImport(false)}
                  aria-label="Zavrieť"
                  title="Zavrieť"
                >
                  ×
                </button>
              </div>

              <div style={{ color: '#475569', fontWeight: 750, fontSize: 13 }}>
                Vlož JSON pripravený v ChatGPT alebo vyber súbor z počítača.
              </div>
              <textarea
                style={{ ...inputStyle, minHeight: 260, resize: 'vertical', fontFamily: 'Consolas, monospace', fontWeight: 600, lineHeight: 1.45 }}
                value={importText}
                onChange={(event) => setImportText(event.target.value)}
                placeholder={'{\n  "title": "Kamerový systém",\n  "customer_name": "Názov zákazníka",\n  "items": [...]\n}'}
                spellCheck={false}
              />
              <input
                ref={importFileRef}
                type="file"
                accept=".json,application/json"
                style={{ display: 'none' }}
                onChange={(event) => void importQuoteFile(event.target.files?.[0])}
              />
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" style={buttonStyle} onClick={() => importFileRef.current?.click()}>
                  Vybrať JSON súbor
                </button>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" style={buttonStyle} onClick={() => setShowImport(false)}>Zrušiť</button>
                  <button type="button" style={primaryButtonStyle} onClick={() => importQuoteFromText(importText)}>Importovať</button>
                </div>
              </div>
            </section>
          </div>
        )}

        {activeSection === 'create' && (
        <section ref={formRef} style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 8, alignItems: 'start' }}>
          <div style={{ ...boxStyle, padding: 8, display: 'grid', gap: 6 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
              <div style={{ color: '#77d20b', fontSize: 12, fontWeight: 950, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                {editingId ? 'Úprava ponuky' : 'Nová ponuka'}
              </div>
              <h2 style={{ margin: 0, fontSize: 18, overflowWrap: 'anywhere' }}>{[quoteNumber, customerName || title].filter(Boolean).join(' · ') || 'Základné údaje'}</h2>
            </div>

            <div style={{ display: 'grid', gap: 7, padding: '8px 10px', background: '#eef2f7', borderLeft: '4px solid #475569' }}>
              <div style={{ color: '#334155', fontSize: 10, fontWeight: 950, letterSpacing: '0.06em', textTransform: 'uppercase' }}>Ponuka</div>
              <div style={{ display: 'grid', gridTemplateColumns: isNarrow ? '1fr' : 'repeat(4, minmax(140px, 1fr))', gap: 6 }}>
              <div>
                <label style={labelStyle}>Číslo ponuky</label>
                <input style={inputStyle} value={quoteNumber} onChange={(event) => setQuoteNumber(event.target.value)} placeholder="260901" />
              </div>
              <div>
                <label style={labelStyle}>Stav</label>
                <select style={inputStyle} value={status} onChange={(event) => setStatus(event.target.value as Quote['status'])}>
                  {Object.entries(STATUS_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label style={labelStyle}>Dátum</label>
                <input type="date" style={inputStyle} value={quoteDate} onChange={(event) => setQuoteDate(event.target.value)} />
              </div>
              <div>
                <label style={labelStyle}>Platnosť do</label>
                <input type="date" style={inputStyle} value={validUntil} onChange={(event) => setValidUntil(event.target.value)} />
              </div>
              </div>

              <div style={{ display: 'flex', gap: 5, alignItems: 'center', flexWrap: 'wrap' }}>
                <span style={{ color: '#475569', fontSize: 11, fontWeight: 900 }}>Workflow</span>
                {(['draft', 'sent', 'approved'] as Quote['status'][]).map((step) => (
                  <button
                    key={step}
                    type="button"
                    style={workflowStepStyle(status === step)}
                    onClick={() => setStatus(step)}
                  >
                    {STATUS_LABELS[step]}
                  </button>
                ))}
                <button
                  type="button"
                  style={workflowStepStyle(status === 'rejected', { color: status === 'rejected' ? '#991b1b' : '#334155' })}
                  onClick={() => setStatus('rejected')}
                >
                  Zamietnutá
                </button>
                {editingQuote && (
                  <button
                    type="button"
                    style={{ ...workflowStepStyle(false), borderColor: '#86efac', background: '#dcfce7', color: '#166534' }}
                    onClick={() => void createOrderFromQuote(editingQuote)}
                    disabled={saving}
                  >
                    Vytvoriť zákazku
                  </button>
                )}
              </div>
            </div>

            <div style={{ display: 'grid', gap: 7, padding: '8px 10px', background: '#f8fafc', borderLeft: '4px solid #77d20b' }}>
              <div style={{ color: '#365314', fontSize: 10, fontWeight: 950, letterSpacing: '0.06em', textTransform: 'uppercase' }}>Odberateľ a riešenie</div>
              <div>
                <label style={labelStyle}>Zákazník</label>
                <select style={inputStyle} value={customerId} onChange={(event) => selectCustomer(event.target.value)}>
                  <option value="">Vyber zákazníka</option>
                  {customers.map((customer) => (
                    <option key={customer.id} value={customer.id}>{customer.nazov}</option>
                  ))}
                </select>
              </div>

              <div>
                <label style={labelStyle}>Názov riešenia</label>
                <input style={inputStyle} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Kamerový systém pre areál" />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: isNarrow ? '1fr' : '1fr 1fr', gap: 10 }}>
                <div>
                  <label style={labelStyle}>Kontaktná osoba</label>
                  <input style={inputStyle} value={contactName} onChange={(event) => setContactName(event.target.value)} />
                </div>
                <div>
                  <label style={labelStyle}>Email</label>
                  <input style={inputStyle} value={contactEmail} onChange={(event) => setContactEmail(event.target.value)} />
                </div>
              </div>
            </div>

            <div style={{ display: 'grid', gap: 7, padding: '8px 10px', background: '#eef2f7', borderLeft: '4px solid #38bdf8' }}>
              <div style={{ color: '#0c4a6e', fontSize: 10, fontWeight: 950, letterSpacing: '0.06em', textTransform: 'uppercase' }}>Podmienky a zľava</div>
              <div style={{ display: 'grid', gridTemplateColumns: isNarrow ? '1fr' : '180px 1fr', gap: 10, alignItems: 'end' }}>
                <div>
                  <label style={labelStyle}>Typ ponuky</label>
                  <select style={inputStyle} value={quoteKind} onChange={(event) => changeQuoteKind(event.target.value as QuoteKind)}>
                    {Object.entries(QUOTE_KIND_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={labelStyle}>{quoteKind === 'sale' ? 'Dodanie' : 'Realizácia'}</label>
                  <textarea
                    style={{ ...inputStyle, minHeight: 42, resize: 'vertical' }}
                    value={realizationNote}
                    onChange={(event) => setRealizationNote(event.target.value)}
                    placeholder={quoteKind === 'sale' ? MATERIAL_DELIVERY_NOTE : INSTALLATION_DELIVERY_NOTE}
                  />
                </div>
              </div>

              <div>
                <label style={labelStyle}>Poznámka a podmienky</label>
                <textarea style={{ ...inputStyle, minHeight: 46, resize: 'vertical' }} value={note} onChange={(event) => setNote(event.target.value)} placeholder={quoteKind === 'sale' ? MATERIAL_TERMS_NOTE : INSTALLATION_TERMS_NOTE} />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: isNarrow ? '1fr' : '1fr 1fr', gap: 10 }}>
                <div>
                  <label style={labelStyle}>Zľava</label>
                  <select style={inputStyle} value={discountType} onChange={(event) => setDiscountType(event.target.value as 'none' | 'percent' | 'amount')}>
                    <option value="none">Bez zľavy</option>
                    <option value="percent">Percentá %</option>
                    <option value="amount">Suma bez DPH €</option>
                  </select>
                </div>
                <div>
                  <label style={labelStyle}>Hodnota zľavy</label>
                  <input
                    style={inputStyle}
                    value={discountValue}
                    onChange={(event) => setDiscountValue(event.target.value)}
                    placeholder={discountType === 'percent' ? 'napr. 5' : discountType === 'amount' ? 'napr. 100' : '0'}
                    disabled={discountType === 'none'}
                  />
                </div>
              </div>
            </div>
          </div>

          <div style={{ ...boxStyle, padding: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, alignItems: 'center', marginBottom: 6, flexWrap: 'wrap' }}>
              <div>
                <div style={{ color: '#77d20b', fontSize: 12, fontWeight: 950, letterSpacing: '0.08em', textTransform: 'uppercase' }}>Položky</div>
                <h2 style={{ margin: 0, fontSize: 18 }}>Rozpočet ponuky</h2>
              </div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'flex-end', flexWrap: 'wrap' }}>
                <div>
                  <label style={labelStyle}>DPH pre všetky položky</label>
                  <select
                    style={{ ...inputStyle, width: 175, minHeight: 32 }}
                    value={commonVatRate}
                    onChange={(event) => setVatRateForAll(event.target.value)}
                  >
                    {commonVatRate === 'mixed' && <option value="mixed">Rôzne sadzby</option>}
                    <option value="23">23 %</option>
                    <option value="0">0 % (bez DPH)</option>
                  </select>
                </div>
                <button type="button" style={buttonStyle} onClick={addItem}>+ Pridať položku</button>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginBottom: 6 }}>
              {quoteItemTemplates.map((template) => (
                <button
                  key={template.name}
                  type="button"
                  style={{ ...buttonStyle, background: '#f8fafc', color: '#334155' }}
                  onClick={() => addTemplateItem(template)}
                >
                  + {template.name.replace(' u zákazníka', '').replace(' systému', '')}
                </button>
              ))}
            </div>

            <div style={{ border: '1px solid #b8c4d4', borderRadius: 8, overflow: 'hidden', background: '#fff' }}>
              {!isCompact && (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '36px minmax(280px, 2.35fr) minmax(76px, 0.5fr) 60px minmax(110px, 0.68fr) 68px minmax(118px, 0.72fr) 82px',
                    gap: 6,
                    alignItems: 'center',
                    padding: '8px 8px',
                    background: '#dfe6ef',
                    color: '#1e293b',
                    borderBottom: '1px solid #aebdce',
                    fontSize: 10,
                    fontWeight: 950,
                    letterSpacing: '0.04em',
                    textTransform: 'uppercase',
                  }}
                >
                  <span style={{ textAlign: 'center' }}>Č.</span>
                  <span>Položka a popis</span>
                  <span>Množstvo</span>
                  <span>MJ</span>
                  <span>Cena/MJ bez DPH</span>
                  <span>DPH %</span>
                  <span>Spolu bez DPH</span>
                  <span />
                </div>
              )}
              {items.map((item, index) => {
                const itemTotals = getItemTotals(item)
                if (isCompact) {
                  return (
                    <div key={item.id} style={{ display: 'grid', gap: 6, padding: 8, background: index % 2 ? '#edf2f7' : '#fff', borderTop: index === 0 ? 'none' : '1px solid #cbd5e1' }}>
                      <div style={{ color: '#64748b', fontSize: 11, fontWeight: 950 }}>Položka {index + 1}</div>
                      <div>
                        <label style={labelStyle}>Položka</label>
                        <input style={inputStyle} value={item.name} onChange={(event) => updateItem(index, 'name', event.target.value)} placeholder="Názov položky" />
                        <textarea style={{ ...inputStyle, minHeight: 48, marginTop: 4, fontSize: 11, lineHeight: 1.35, resize: 'vertical', color: '#475569' }} value={item.note} onChange={(event) => updateItem(index, 'note', event.target.value)} placeholder="Poznámka k položke" />
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginTop: 4 }}>
                          <label style={{ ...buttonStyle, minHeight: 28, background: '#f8fafc', color: '#334155', cursor: 'pointer' }}>
                            Obrázok
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              style={{ display: 'none' }}
                              onChange={(event) => {
                                void uploadQuoteItemImage(index, event.target.files?.[0])
                                event.currentTarget.value = ''
                              }}
                            />
                          </label>
                          <button type="button" style={{ ...buttonStyle, minHeight: 28, background: '#eef2ff', color: '#3730a3' }} onClick={() => void setQuoteItemImageUrl(index)}>
                            URL
                          </button>
                          {(item.imageUrl || item.imageDataUrl) && (
                            <>
                              <img src={item.imageUrl || item.imageDataUrl} alt="" style={{ width: 34, height: 34, objectFit: 'cover', borderRadius: 6, border: '1px solid #dbe4ef' }} />
                              <button type="button" style={{ ...buttonStyle, minHeight: 28, color: '#991b1b' }} onClick={() => updateItemImage(index, '', '')}>Odstrániť</button>
                            </>
                          )}
                        </div>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: isNarrow ? '1fr 1fr' : '0.75fr 0.55fr 0.9fr 0.65fr 1fr 82px', gap: 5, alignItems: 'end' }}>
                        <div>
                          <label style={labelStyle}>Množstvo</label>
                          <input style={inputStyle} value={item.quantity} onChange={(event) => updateItem(index, 'quantity', event.target.value)} />
                        </div>
                        <div>
                          <label style={labelStyle}>MJ</label>
                          <input style={inputStyle} value={item.unit} onChange={(event) => updateItem(index, 'unit', event.target.value)} />
                        </div>
                        <div>
                          <label style={labelStyle}>Cena bez DPH</label>
                          <input style={inputStyle} value={item.unitPrice} onChange={(event) => updateItem(index, 'unitPrice', event.target.value)} placeholder="0,00" />
                        </div>
                        <div>
                          <label style={labelStyle}>DPH %</label>
                          <input style={inputStyle} value={item.vatRate} onChange={(event) => updateItem(index, 'vatRate', event.target.value)} />
                        </div>
                        <div>
                          <label style={labelStyle}>Spolu bez DPH</label>
                          <div style={{ ...inputStyle, display: 'flex', alignItems: 'center', background: '#dfe6ef' }}>{formatMoney(itemTotals.net)}</div>
                        </div>
                        <div style={{ display: 'flex', gap: 3, justifyContent: 'flex-end', alignItems: 'center' }}>
                          <button type="button" style={{ ...buttonStyle, width: 25, minWidth: 25, minHeight: 28, padding: 0, display: 'grid', placeItems: 'center' }} onClick={() => moveItem(index, -1)} disabled={index === 0} aria-label={`Posunúť položku ${index + 1} vyššie`} title="Posunúť vyššie">
                            <ChevronUp size={14} strokeWidth={2.5} />
                          </button>
                          <button type="button" style={{ ...buttonStyle, width: 25, minWidth: 25, minHeight: 28, padding: 0, display: 'grid', placeItems: 'center' }} onClick={() => moveItem(index, 1)} disabled={index === items.length - 1} aria-label={`Posunúť položku ${index + 1} nižšie`} title="Posunúť nižšie">
                            <ChevronDown size={14} strokeWidth={2.5} />
                          </button>
                          <button type="button" style={{ ...buttonStyle, width: 25, minWidth: 25, minHeight: 28, padding: 0, color: '#991b1b', display: 'grid', placeItems: 'center' }} onClick={() => removeItem(index)} disabled={items.length <= 1} aria-label={`Odstrániť položku ${index + 1}`} title="Odstrániť položku">
                            <Trash2 size={13} strokeWidth={2.4} />
                          </button>
                        </div>
                      </div>
                    </div>
                  )
                }
                return (
                  <div
                    key={item.id}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '36px minmax(280px, 2.35fr) minmax(76px, 0.5fr) 60px minmax(110px, 0.68fr) 68px minmax(118px, 0.72fr) 82px',
                      gap: 6,
                      alignItems: 'start',
                      padding: '9px 8px',
                      borderTop: index === 0 ? 'none' : '1px solid #cbd5e1',
                      background: index % 2 ? '#edf2f7' : '#fff',
                    }}
                  >
                    <div style={{ paddingTop: 7, textAlign: 'center', color: '#475569', fontWeight: 900, fontSize: 12 }}>{index + 1}</div>
                    <div>
                      <input style={{ ...inputStyle, minHeight: 30, fontSize: 12, background: '#fff' }} value={item.name} onChange={(event) => updateItem(index, 'name', event.target.value)} placeholder="Názov položky" />
                      <textarea
                        style={{ ...inputStyle, minHeight: 48, marginTop: 4, fontSize: 11, lineHeight: 1.35, resize: 'vertical', color: '#334155', background: '#fff' }}
                        value={item.note}
                        onChange={(event) => updateItem(index, 'note', event.target.value)}
                        placeholder="Popis položky"
                      />
                      <div style={{ display: 'flex', gap: 5, alignItems: 'center', flexWrap: 'wrap', marginTop: 3 }}>
                        <label style={{ ...buttonStyle, minHeight: 24, padding: '0 8px', fontSize: 11, background: '#f8fafc', color: '#334155', cursor: 'pointer' }}>
                          Obrázok
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            style={{ display: 'none' }}
                            onChange={(event) => {
                              void uploadQuoteItemImage(index, event.target.files?.[0])
                              event.currentTarget.value = ''
                            }}
                          />
                        </label>
                        <button type="button" style={{ ...buttonStyle, minHeight: 24, padding: '0 8px', fontSize: 11, background: '#eef2ff', color: '#3730a3' }} onClick={() => void setQuoteItemImageUrl(index)}>
                          URL
                        </button>
                        {(item.imageUrl || item.imageDataUrl) && (
                          <>
                            <img src={item.imageUrl || item.imageDataUrl} alt="" style={{ width: 26, height: 26, objectFit: 'cover', borderRadius: 5, border: '1px solid #dbe4ef' }} />
                            <button type="button" style={{ ...buttonStyle, minHeight: 24, padding: '0 8px', fontSize: 11, color: '#991b1b' }} onClick={() => updateItemImage(index, '', '')}>Preč</button>
                          </>
                        )}
                      </div>
                    </div>
                    <div>
                      <input style={{ ...inputStyle, minHeight: 30 }} value={item.quantity} onChange={(event) => updateItem(index, 'quantity', event.target.value)} aria-label={`Množstvo položky ${index + 1}`} />
                    </div>
                    <div>
                      <input style={{ ...inputStyle, minHeight: 30 }} value={item.unit} onChange={(event) => updateItem(index, 'unit', event.target.value)} aria-label={`Merná jednotka položky ${index + 1}`} />
                    </div>
                    <div>
                      <input style={{ ...inputStyle, minHeight: 30, textAlign: 'right' }} value={item.unitPrice} onChange={(event) => updateItem(index, 'unitPrice', event.target.value)} placeholder="0,00" aria-label={`Cena bez DPH položky ${index + 1}`} />
                    </div>
                    <div>
                      <input style={{ ...inputStyle, minHeight: 30, textAlign: 'right' }} value={item.vatRate} onChange={(event) => updateItem(index, 'vatRate', event.target.value)} aria-label={`DPH položky ${index + 1}`} />
                    </div>
                    <div>
                      <div style={{ ...inputStyle, minHeight: 30, display: 'flex', justifyContent: 'flex-end', alignItems: 'center', background: '#dfe6ef', fontWeight: 950 }}>{formatMoney(itemTotals.net)}</div>
                    </div>
                    <div style={{ display: 'flex', gap: 3, justifyContent: 'flex-end', alignItems: 'center' }}>
                      <button type="button" style={{ ...buttonStyle, width: 25, minWidth: 25, minHeight: 30, padding: 0, display: 'grid', placeItems: 'center' }} onClick={() => moveItem(index, -1)} disabled={index === 0} aria-label={`Posunúť položku ${index + 1} vyššie`} title="Posunúť vyššie">
                        <ChevronUp size={14} strokeWidth={2.5} />
                      </button>
                      <button type="button" style={{ ...buttonStyle, width: 25, minWidth: 25, minHeight: 30, padding: 0, display: 'grid', placeItems: 'center' }} onClick={() => moveItem(index, 1)} disabled={index === items.length - 1} aria-label={`Posunúť položku ${index + 1} nižšie`} title="Posunúť nižšie">
                        <ChevronDown size={14} strokeWidth={2.5} />
                      </button>
                      <button type="button" style={{ ...buttonStyle, width: 25, minWidth: 25, minHeight: 30, padding: 0, color: '#991b1b', display: 'grid', placeItems: 'center' }} onClick={() => removeItem(index)} disabled={items.length <= 1} aria-label={`Odstrániť položku ${index + 1}`} title="Odstrániť položku">
                        <Trash2 size={13} strokeWidth={2.4} />
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-start', marginTop: 7 }}>
              <button type="button" style={{ ...buttonStyle, background: '#f0fdf4', borderColor: '#86efac', color: '#166534' }} onClick={addItem}>+ Pridať položku</button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: isCompact ? '1fr' : '1fr 260px', gap: 8, marginTop: 6, alignItems: 'start' }}>
              <div role="group" aria-labelledby="quote-total-highlight" style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                <strong id="quote-total-highlight" style={{ fontSize: 12 }}>Zvýrazniť celkom:</strong>
                {(['net', 'gross'] as const).map((value) => (
                  <button type="button" key={value} aria-pressed={totalHighlight === value} onClick={() => setTotalHighlight(value)}
                    style={{ ...buttonStyle, ...(totalHighlight === value ? { background: '#101827', borderColor: '#101827', color: '#fff' } : {}) }}>
                    {value === 'net' ? 'Bez DPH' : 'S DPH'}
                  </button>
                ))}
              </div>
              <div style={{ border: '1px solid #dbe3ee', borderRadius: 7, overflow: 'hidden' }}>
                {totals.discount > 0 && (
                  <>
                    <div style={{ display: 'flex', justifyContent: 'space-between', padding: 5, borderBottom: '1px solid #dbe3ee', color: '#64748b', fontSize: 12 }}>
                      <span>Pôvodná cena bez DPH</span>
                      <strong>{formatMoney(totals.originalNet)}</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', padding: 5, borderBottom: '1px solid #dbe3ee', color: '#166534', fontSize: 12 }}>
                      <span>Zľava</span>
                      <strong>- {formatMoney(totals.discount)}</strong>
                    </div>
                  </>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: 7, background: totalHighlight === 'net' ? '#101827' : undefined, color: totalHighlight === 'net' ? '#fff' : undefined, alignItems: 'baseline', fontSize: 13 }}>
                  <span>Celkom bez DPH</span>
                  <strong style={{ fontSize: totalHighlight === 'net' ? 19 : 13 }}>{formatMoney(totals.net)}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: 5, borderBottom: '1px solid #dbe3ee', fontSize: 12 }}>
                  <span>{totals.vatLabel}</span>
                  <strong>{formatMoney(totals.vat)}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: 7, background: totalHighlight === 'gross' ? '#101827' : undefined, color: totalHighlight === 'gross' ? '#fff' : undefined, alignItems: 'baseline', fontSize: 13 }}>
                  <span>Celkom s DPH</span>
                  <strong style={{ fontSize: totalHighlight === 'gross' ? 19 : 13 }}>{formatMoney(totals.gross)}</strong>
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
              <button type="button" style={primaryButtonStyle} onClick={saveQuote} disabled={saving}>{saving ? 'Ukladám...' : 'Uložiť a späť do zoznamu'}</button>
              <button type="button" style={buttonStyle} onClick={() => showQuote()}>Ukáž ponuku</button>
              <button type="button" style={buttonStyle} onClick={() => sendQuoteEmail()}>Odoslať mailom</button>
              {editingId && <Link href={getDeliveryProtocolHref(editingId)} style={buttonStyle}>Odovzdávací protokol</Link>}
              {editingId && (
                <button
                  type="button"
                  style={{ ...buttonStyle, borderColor: '#86efac', background: '#dcfce7', color: '#166534' }}
                  onClick={() => {
                    const quote = quotes.find((item) => item.id === editingId)
                    if (quote) void createOrderFromQuote(quote)
                  }}
                  disabled={saving}
                >
                  Vytvoriť zákazku
                </button>
              )}
              {editingId && (
                <button
                  type="button"
                  style={{ ...buttonStyle, borderColor: '#fbbf24', background: '#fef3c7', color: '#92400e' }}
                  onClick={() => {
                    const quote = quotes.find((item) => item.id === editingId)
                    if (quote) openMaterialImport(quote)
                  }}
                  disabled={saving}
                >
                  Pridať do nákupu
                </button>
              )}
            </div>
          </div>
        </section>
        )}

        {activeSection === 'list' && Object.keys(drafts).length > 0 && (
          <section aria-label="Koncepty ponúk" style={{ ...boxStyle, padding: 10, marginTop: 8 }}>
            <h2 style={{ margin: '0 0 6px', fontSize: 14 }}>Koncepty ponúk</h2>
            {Object.entries(drafts).reverse().map(([key, draft]) => <div key={key} style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: '7px 0', borderTop: '1px solid #e2e8f0' }}>
              <strong style={{ fontSize: 13, overflowWrap: 'anywhere' }}>{[draft.quoteNumber, draft.customerName, draft.title].filter(Boolean).join(' · ') || 'Rozpísaná ponuka'}</strong>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" style={buttonStyle} disabled={saving} onClick={() => resumeDraft(key, draft)}>Pokračovať</button>
                <button type="button" style={{ ...buttonStyle, color: '#b91c1c' }} title="Zahodiť koncept" aria-label="Zahodiť koncept"
                  disabled={saving} onClick={() => {
                    if (!window.confirm('Zahodiť rozpísané zmeny? Uloženej ponuky sa to nedotkne.')) return
                    const next = { ...drafts }
                    delete next[key]
                    storeDrafts(next)
                  }}><Trash2 size={14}/></button>
              </div>
            </div>)}
          </section>
        )}

        {activeSection === 'list' && (
        <section style={{ ...boxStyle, padding: 10, marginTop: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
            <div>
              <div style={{ color: '#77d20b', fontSize: 12, fontWeight: 950, letterSpacing: '0.08em', textTransform: 'uppercase' }}>Evidencia</div>
              <h2 style={{ margin: 0, fontSize: 18 }}>Uložené ponuky ({quotes.length})</h2>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <input style={{ ...inputStyle, width: isNarrow ? '100%' : 245 }} value={search} onChange={(event) => { setSearch(event.target.value); setOpenActions('') }} placeholder="Číslo, zákazník alebo názov" aria-label="Hľadať ponuku" />
            </div>
          </div>
          <div role="group" aria-label="Filtrovať podľa stavu" style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginBottom: 8 }}>
            {Object.entries({ all: 'Všetky', draft: 'Rozpracované', sent: 'Odoslané', approved: 'Schválené', rejected: 'Zamietnuté' }).map(([value, label]) => (
              <button type="button" key={value} aria-pressed={statusFilter === value} style={tabButtonStyle(statusFilter === value)} onClick={() => { setStatusFilter(value); setOpenActions('') }}>{label}</button>
            ))}
          </div>

          {loading ? <div style={{ color: '#64748b', fontWeight: 800 }}>Načítavam...</div> : null}
          {!loading && filteredQuotes.length === 0 ? (
            <div style={{ display: 'grid', gap: 12, color: '#64748b', fontWeight: 800 }}>
              <div>{search.trim() || statusFilter !== 'all' ? 'Žiadna ponuka nezodpovedá vyhľadávaniu alebo filtru.' : 'Zatiaľ tu nie sú žiadne ponuky.'}</div>
              {!quotes.length && !search.trim() && statusFilter === 'all' && <button type="button" style={{ ...buttonStyle, width: 'fit-content' }} onClick={importFlowiiQuote260802} disabled={saving || !draftReady}>
                {saving ? 'Ukladám...' : 'Uložiť ponuku 260802 z Flowii'}
              </button>}
            </div>
          ) : null}

          <div style={{ border: '1px solid #e2e8f0', borderRadius: 8, background: '#fff' }}>
            {!isCompact && filteredQuotes.length > 0 && (
              <div style={{ display: 'grid', gridTemplateColumns: '105px minmax(0, 1fr) minmax(0, 1.5fr) 142px 105px 88px 210px', gap: 8, alignItems: 'center', background: '#f8fafc', color: '#475569', fontSize: 10, fontWeight: 950, letterSpacing: '0.06em', textTransform: 'uppercase', padding: '7px 8px', borderBottom: '1px solid #e2e8f0' }}>
                <span>Číslo</span>
                <span>Zákazník</span>
                <span>Názov</span>
                <span>Stav</span>
                <span style={{ textAlign: 'right' }}>Bez DPH</span>
                <span>Dátum</span>
                <span style={{ textAlign: 'right' }}>Akcie</span>
              </div>
            )}
            {filteredQuotes.map((quote, index) => {
              const quoteItems = normalizeItems(quote.items)
              const quoteDiscountType = (quote.discount_type === 'percent' || quote.discount_type === 'amount') ? quote.discount_type : 'none'
              const quoteTotals = getQuoteTotals(quoteItems, quoteDiscountType, quote.discount_value ? String(quote.discount_value) : '')

              if (isCompact) {
                return (
                  <div key={quote.id} style={{ display: 'grid', gap: 6, padding: 9, borderTop: index === 0 ? 'none' : '1px solid #e2e8f0' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
                      <div>
                        <strong>{quote.quote_number}</strong>
                        <div style={{ fontWeight: 950 }}>{quote.title}</div>
                        <div style={{ color: '#64748b', fontWeight: 800, fontSize: 12 }}>{quote.customer_name || 'Bez zákazníka'} · {formatMoney(quoteTotals.net)} bez DPH</div>
                      </div>
                      <select
                        style={{ ...inputStyle, ...statusStyle[quote.status], minHeight: 34, width: 142, padding: '4px 8px', fontWeight: 950, fontSize: 12 }}
                        value={quote.status}
                        onChange={(event) => void updateQuoteStatus(quote, event.target.value as Quote['status'])}
                        disabled={saving}
                      >
                        {Object.entries(STATUS_LABELS).map(([value, label]) => (
                          <option key={value} value={value}>{label}</option>
                        ))}
                      </select>
                    </div>
                    {renderQuoteActions(quote)}
                  </div>
                )
              }

              return (
                <div key={quote.id} style={{ display: 'grid', gridTemplateColumns: '105px minmax(0, 1fr) minmax(0, 1.5fr) 142px 105px 88px 210px', gap: 8, alignItems: 'center', padding: '6px 8px', borderTop: index === 0 ? 'none' : '1px solid #e2e8f0', background: index % 2 ? '#fbfdff' : '#fff' }}>
                  <strong style={{ fontSize: 13 }}>{quote.quote_number}</strong>
                  <div style={{ color: '#334155', fontWeight: 900, fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{quote.customer_name || 'Bez zákazníka'}</div>
                  <div style={{ fontWeight: 950, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{quote.title}</div>
                  <select
                    style={{ ...inputStyle, ...statusStyle[quote.status], minHeight: 34, padding: '4px 8px', fontWeight: 950, fontSize: 12 }}
                    value={quote.status}
                    onChange={(event) => void updateQuoteStatus(quote, event.target.value as Quote['status'])}
                    disabled={saving}
                  >
                    {Object.entries(STATUS_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                  </select>
                  <strong style={{ textAlign: 'right', fontSize: 13 }}>{formatMoney(quoteTotals.net)}</strong>
                  <div style={{ color: '#64748b', fontWeight: 800, fontSize: 12 }}>{formatDate(quote.quote_date)}</div>
                  {renderQuoteActions(quote)}
                </div>
              )
            })}
          </div>
        </section>
        )}

        {materialQuote && (
          <section
            id="quote-material-import"
            style={{
              ...boxStyle,
              padding: 0,
              marginTop: 8,
              overflow: 'hidden',
              borderColor: '#fbbf24',
              boxShadow: '0 18px 45px rgba(15, 23, 42, 0.12)',
            }}
            aria-label="Nákup materiálu z ponuky"
          >
              <div style={{ padding: isNarrow ? 10 : 14, borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'start' }}>
                <div>
                  <div style={{ color: '#65a30d', fontSize: 12, fontWeight: 950, letterSpacing: '0.08em', textTransform: 'uppercase' }}>Nákup materiálu</div>
                  <h3 style={{ margin: '2px 0 0', fontSize: isNarrow ? 18 : 22, fontWeight: 950 }}>Položky z ponuky {materialQuote.quote_number}</h3>
                  <div style={{ marginTop: 3, color: '#64748b', fontWeight: 800, fontSize: 13 }}>
                    Zaškrtni len to, čo treba objednať. Prácu, dopravu alebo veci skladom nechaj vypnuté.
                  </div>
                </div>
                <button type="button" style={buttonStyle} onClick={() => setMaterialQuote(null)}>
                  Zavrieť
                </button>
              </div>

              <div style={{ padding: isNarrow ? 10 : 14, display: 'grid', alignContent: 'start', gap: 8 }}>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 2 }}>
                  <button
                    type="button"
                    style={buttonStyle}
                    onClick={() => setSelectedMaterialItemIds(normalizeItems(materialQuote.items).filter((item) => item.name.trim()).map((item) => item.id))}
                  >
                    Označiť všetko
                  </button>
                  <button type="button" style={buttonStyle} onClick={() => setSelectedMaterialItemIds([])}>
                    Odznačiť všetko
                  </button>
                </div>

                <div style={{ border: '1px solid #dbe4ef', borderRadius: 10, overflow: 'hidden' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: isNarrow ? '34px minmax(0, 1fr) 74px' : '46px minmax(0, 1.7fr) 95px 90px', gap: 8, padding: '7px 10px', background: '#0f172a', color: '#fff', fontSize: 11, fontWeight: 950, textTransform: 'uppercase' }}>
                    <span></span>
                    <span>Položka</span>
                    <span>Množstvo</span>
                    {!isNarrow && <span>Cena</span>}
                  </div>
                  {normalizeItems(materialQuote.items).filter((item) => item.name.trim()).map((item, index) => {
                    const checked = selectedMaterialItemIds.includes(item.id)
                    return (
                      <label
                        key={item.id}
                        style={{
                          display: 'grid',
                          gridTemplateColumns: isNarrow ? '34px minmax(0, 1fr) 74px' : '46px minmax(0, 1.7fr) 95px 90px',
                          gap: 8,
                          alignItems: 'center',
                          padding: '8px 10px',
                          borderTop: index === 0 ? 'none' : '1px solid #e2e8f0',
                          background: checked ? '#f7fee7' : index % 2 ? '#fbfdff' : '#fff',
                          cursor: 'pointer',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleMaterialItem(item.id)}
                          style={{ width: 18, height: 18 }}
                        />
                        <span style={{ minWidth: 0 }}>
                          <strong style={{ display: 'block', fontSize: 13, fontWeight: 950, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: isNarrow ? 'normal' : 'nowrap' }}>{item.name}</strong>
                          {item.note && <small style={{ display: 'block', color: '#64748b', fontWeight: 800, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.note}</small>}
                        </span>
                        <span style={{ fontWeight: 900 }}>{item.quantity || '1'} {item.unit || 'ks'}</span>
                        {!isNarrow && <span style={{ color: '#64748b', fontWeight: 900 }}>{formatMoney(parseMoney(item.unitPrice))}</span>}
                      </label>
                    )
                  })}
                </div>
              </div>

              <div style={{ padding: isNarrow ? 10 : 14, borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                <div style={{ color: '#64748b', fontWeight: 900 }}>
                  Vybrané položky: {selectedMaterialItemIds.length}
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button type="button" style={buttonStyle} onClick={() => setMaterialQuote(null)}>
                    Zrušiť
                  </button>
                  <button
                    type="button"
                    style={{ ...primaryButtonStyle, minHeight: 34 }}
                    onClick={addSelectedQuoteItemsToMaterial}
                    disabled={saving}
                  >
                    {saving ? 'Pridávam...' : 'Pridať vybrané do nákupu'}
                  </button>
                </div>
              </div>
          </section>
        )}
      </div>
    </main>
  )
}
