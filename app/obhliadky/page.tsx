'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, PointerEvent } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft, ClipboardList, Pencil, Plus, Save } from 'lucide-react'
import { BrandLogo } from '@/components/BrandLogo'
import { getSessionWithTimeout } from '@/lib/auth-timeout'
import type { Customer, Inspection, Notice } from '@/lib/dashboard-types'
import { formatDate, getTodayDate } from '@/lib/dashboard-utils'
import { supabase } from '@/lib/supabase'
import { useFormDraft } from '@/lib/use-form-draft'

type InspectionForm = {
  customerId: string
  customerName: string
  inspectionDate: string
  inspectionType: string
  siteAddress: string
  contactName: string
  contactPhone: string
  contactEmail: string
  requestSummary: string
  currentState: string
  verificationNotes: string
  quoteNote: string
  status: Inspection['status']
  sketchDataUrl: string
}

type InspectionDraft = {
  editingId: string
  form: InspectionForm
  sketchPages: string[]
  activeSketchPage: number
}

const INSPECTION_TYPES = [
  { value: 'kamery', label: 'Kamery' },
  { value: 'siet', label: 'Sieť / Wi-Fi / LAN' },
  { value: 'alarm', label: 'Alarm' },
  { value: 'loxone', label: 'Loxone / smart home' },
  { value: 'elektro', label: 'Elektro' },
  { value: 'pc', label: 'PC / IT' },
  { value: 'satelit', label: 'Satelit' },
  { value: 'vseobecna', label: 'Všeobecná' },
]

const STATUS_LABELS: Record<Inspection['status'], string> = {
  draft: 'Rozpracovaná',
  done: 'Hotová',
  quoted: 'V ponuke',
}

const SKETCH_PAGES_PREFIX = 'itspot-sketch-pages:'

function parseSketchPages(value?: string | null) {
  if (!value) return ['']
  if (!value.startsWith(SKETCH_PAGES_PREFIX)) return [value]

  try {
    const pages = JSON.parse(value.slice(SKETCH_PAGES_PREFIX.length))
    return Array.isArray(pages) && pages.every((page) => typeof page === 'string') && pages.length ? pages : ['']
  } catch {
    return ['']
  }
}

function serializeSketchPages(pages: string[]) {
  if (pages.length <= 1) return pages[0] || ''
  return `${SKETCH_PAGES_PREFIX}${JSON.stringify(pages)}`
}

function createForm(): InspectionForm {
  return {
    customerId: '',
    customerName: '',
    inspectionDate: getTodayDate(),
    inspectionType: 'vseobecna',
    siteAddress: '',
    contactName: '',
    contactPhone: '',
    contactEmail: '',
    requestSummary: '',
    currentState: '',
    verificationNotes: '',
    quoteNote: '',
    status: 'draft',
    sketchDataUrl: '',
  }
}

function getInspectionTypeLabel(value: string) {
  return INSPECTION_TYPES.find((type) => type.value === value)?.label || value
}

export default function InspectionsPage() {
  const router = useRouter()
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const drawingRef = useRef(false)
  const lastPointRef = useRef<{ x: number; y: number } | null>(null)
  const activePointersRef = useRef(new Set<number>())
  const multiTouchRef = useRef(false)
  const sketchSnapshotRef = useRef<ImageData | null>(null)
  const [checkingAuth, setCheckingAuth] = useState(true)
  const [userId, setUserId] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<Notice>(null)
  const [customers, setCustomers] = useState<Customer[]>([])
  const [inspections, setInspections] = useState<Inspection[]>([])
  const [editingId, setEditingId] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState(createForm)
  const [baseline, setBaseline] = useState<InspectionForm | null>(form)
  const [formSection, setFormSection] = useState<'notes' | 'sketch'>('notes')
  const [formError, setFormError] = useState('')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'active' | Inspection['status'] | 'all'>('active')
  const [penColor, setPenColor] = useState('#0f172a')
  const [penWidth, setPenWidth] = useState(4)
  const [sketchTool, setSketchTool] = useState<'pen' | 'eraser'>('pen')
  const [isSketchFullscreen, setIsSketchFullscreen] = useState(false)
  const [sketchPages, setSketchPages] = useState<string[]>([''])
  const [activeSketchPage, setActiveSketchPage] = useState(0)
  const [undoStacks, setUndoStacks] = useState<string[][]>([[]])
  const [redoStacks, setRedoStacks] = useState<string[][]>([[]])

  const hasChanges = baseline !== form
  const inspectionDraft = useMemo<InspectionDraft>(() => ({ editingId, form, sketchPages, activeSketchPage }), [activeSketchPage, editingId, form, sketchPages])
  const { clearDraft: clearInspectionDraft, persistDraft, draftReady, lastSavedAt: inspectionDraftSavedAt } = useFormDraft(
    userId ? `inspection-form:${userId}` : null,
    inspectionDraft,
    (draft) => {
      if (!draft?.form) return
      const pages = Array.isArray(draft.sketchPages) && draft.sketchPages.length ? draft.sketchPages : ['']
      setEditingId(draft.editingId || '')
      setForm({ ...createForm(), ...draft.form })
      setBaseline(null)
      setSketchPages(pages)
      setActiveSketchPage(Math.min(Math.max(0, draft.activeSketchPage || 0), pages.length - 1))
      setUndoStacks(pages.map(() => []))
      setRedoStacks(pages.map(() => []))
      setShowForm(true)
      setNotice({ type: 'success', text: 'Obnovil sa rozpracovaný koncept obhliadky.' })
    },
    showForm && hasChanges && !saving,
  )

  const boxStyle: CSSProperties = {
    background: '#fff',
    border: '1px solid #dbe4ef',
    borderRadius: 8,
    boxShadow: '0 12px 34px rgba(15, 23, 42, 0.08)',
  }

  const inputStyle: CSSProperties = {
    width: '100%',
    minHeight: 42,
    border: '1px solid #cbd5e1',
    borderRadius: 8,
    padding: '6px 9px',
    fontSize: 16,
    fontWeight: 500,
    color: '#0f172a',
    background: '#fff',
  }
  const textareaStyle: CSSProperties = { ...inputStyle, minHeight: undefined }

  const buttonStyle: CSSProperties = {
    minHeight: 32,
    border: '1px solid #cbd5e1',
    borderRadius: 8,
    padding: '6px 10px',
    background: '#fff',
    color: '#0f172a',
    fontWeight: 900,
    fontSize: 12,
    cursor: 'pointer',
    textDecoration: 'none',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  }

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
    if (!showForm) return
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    const pageData = sketchPages[activeSketchPage] || ''
    if (!pageData) return

    const image = new Image()
    image.onload = () => {
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    }
    image.src = pageData
  }, [showForm, sketchPages, activeSketchPage])

  async function loadData(currentUserId: string) {
    setLoading(true)
    const [customersResult, inspectionsResult] = await Promise.all([
      supabase.from('customers').select('*').eq('user_id', currentUserId).order('nazov', { ascending: true }),
      supabase.from('inspections').select('*').eq('user_id', currentUserId).order('updated_at', { ascending: false }),
    ])
    setLoading(false)

    if (customersResult.error) {
      setNotice({ type: 'error', text: `Zákazníci: ${customersResult.error.message}` })
    } else {
      setCustomers((customersResult.data || []) as Customer[])
    }

    if (inspectionsResult.error) {
      if (inspectionsResult.error.code === '42P01') {
        setNotice({ type: 'error', text: 'Chýba tabuľka inspections. Spusť SQL skript scripts/supabase-inspections.sql v Supabase.' })
      } else {
        setNotice({ type: 'error', text: `Obhliadky: ${inspectionsResult.error.message}` })
      }
      setInspections([])
      return
    }

    setInspections(((inspectionsResult.data || []) as Inspection[]).filter((inspection) => !inspection.deleted_at))
  }

  const filteredInspections = useMemo(() => {
    const term = search.trim().toLowerCase()
    return inspections
      .filter((item) => {
        if (statusFilter === 'active' && item.status === 'quoted') return false
        if (statusFilter !== 'all' && statusFilter !== 'active' && item.status !== statusFilter) return false
        if (!term) return true
        return [
          item.customer_name,
          item.site_address,
          item.contact_name,
          item.request_summary,
          item.current_state,
          item.verification_notes,
          item.quote_note,
          getInspectionTypeLabel(item.inspection_type),
        ]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(term))
      })
      .sort((a, b) => (b.inspection_date || '').localeCompare(a.inspection_date || '') || (b.updated_at || '').localeCompare(a.updated_at || ''))
  }, [inspections, search, statusFilter])

  function updateForm<K extends keyof InspectionForm>(key: K, value: InspectionForm[K]) {
    if (formError) setFormError('')
    setForm((current) => ({ ...current, [key]: value }))
  }

  function selectCustomer(customerId: string) {
    setFormError('')
    const customer = customers.find((item) => item.id === customerId)
    setForm((current) => ({
      ...current,
      customerId,
      customerName: customer?.nazov || '',
      contactName: customer?.kontakt || '',
      contactPhone: customer?.telefon || '',
      contactEmail: customer?.email || '',
    }))
  }

  function startNewInspection() {
    if (!draftReady || !canReplaceDraft()) return
    clearInspectionDraft(0)
    setEditingId('')
    const next = createForm()
    setForm(next)
    setBaseline(next)
    setSketchPages([''])
    setActiveSketchPage(0)
    setUndoStacks([[]])
    setRedoStacks([[]])
    openEditor()
  }

  function editInspection(inspection: Inspection) {
    if (!draftReady) return
    if (hasChanges && editingId === inspection.id) {
      openEditor()
      return
    }
    if (!canReplaceDraft()) return
    clearInspectionDraft(0)
    const pages = parseSketchPages(inspection.sketch_data_url)
    setEditingId(inspection.id)
    const next: InspectionForm = {
      customerId: inspection.customer_id || '',
      customerName: inspection.customer_name || '',
      inspectionDate: inspection.inspection_date || getTodayDate(),
      inspectionType: inspection.inspection_type || 'vseobecna',
      siteAddress: inspection.site_address || '',
      contactName: inspection.contact_name || '',
      contactPhone: inspection.contact_phone || '',
      contactEmail: inspection.contact_email || '',
      requestSummary: inspection.request_summary || '',
      currentState: inspection.current_state || '',
      verificationNotes: inspection.verification_notes || '',
      quoteNote: inspection.quote_note || '',
      status: inspection.status || 'draft',
      sketchDataUrl: inspection.sketch_data_url || '',
    }
    setForm(next)
    setBaseline(next)
    setSketchPages(pages)
    setActiveSketchPage(0)
    setUndoStacks(pages.map(() => []))
    setRedoStacks(pages.map(() => []))
    openEditor()
  }

  function canReplaceDraft() {
    return !hasChanges || window.confirm('Máš rozpracovanú obhliadku v tomto zariadení. Naozaj ju chceš zahodiť?')
  }

  function openEditor() {
    setFormSection('notes')
    setFormError('')
    setNotice(null)
    setShowForm(true)
    window.scrollTo({ top: 0 })
  }

  async function closeEditor() {
    if (saving) return
    if (hasChanges && !await persistDraft(inspectionDraft)) {
      setFormError('Koncept sa nepodarilo uložiť do zariadenia. Ulož obhliadku alebo skús návrat znova.')
      return
    }
    setFormError('')
    setShowForm(false)
    window.scrollTo({ top: 0 })
  }

  function showFieldError(message: string, fieldId: string) {
    setFormSection('notes')
    setFormError(message)
    window.requestAnimationFrame(() => {
      const field = document.getElementById(fieldId)
      const section = field?.closest('details')
      if (section) section.open = true
      field?.focus()
    })
  }

  function getCanvasPoint(event: PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current
    if (!canvas) return { x: 0, y: 0 }
    const rect = canvas.getBoundingClientRect()
    return {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height,
    }
  }

  function startDrawing(event: PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    activePointersRef.current.add(event.pointerId)
    if (activePointersRef.current.size > 1) {
      multiTouchRef.current = true
      drawingRef.current = false
      lastPointRef.current = null
      if (sketchSnapshotRef.current) ctx.putImageData(sketchSnapshotRef.current, 0, 0)
      return
    }
    multiTouchRef.current = false
    sketchSnapshotRef.current = ctx.getImageData(0, 0, canvas.width, canvas.height)
    drawingRef.current = true
    canvas.setPointerCapture(event.pointerId)
    lastPointRef.current = getCanvasPoint(event)
  }

  function draw(event: PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current) return
    if (activePointersRef.current.size > 1) {
      const canvas = canvasRef.current
      const ctx = canvas?.getContext('2d')
      multiTouchRef.current = true
      drawingRef.current = false
      lastPointRef.current = null
      if (ctx && sketchSnapshotRef.current) ctx.putImageData(sketchSnapshotRef.current, 0, 0)
      return
    }
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    const lastPoint = lastPointRef.current
    if (!canvas || !ctx || !lastPoint) return
    const point = getCanvasPoint(event)
    ctx.beginPath()
    ctx.moveTo(lastPoint.x, lastPoint.y)
    ctx.lineTo(point.x, point.y)
    ctx.strokeStyle = sketchTool === 'eraser' ? '#ffffff' : penColor
    ctx.lineWidth = sketchTool === 'eraser' ? penWidth * 4 : penWidth
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.stroke()
    lastPointRef.current = point
  }

  function stopDrawing(event: PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current
    const wasDrawing = drawingRef.current
    activePointersRef.current.delete(event.pointerId)
    drawingRef.current = false
    lastPointRef.current = null
    if (canvas?.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId)
    if (canvas && wasDrawing && !multiTouchRef.current) {
      const nextPage = canvas.toDataURL('image/png')
      const previousPage = sketchPages[activeSketchPage] || ''
      setUndoStacks((current) => current.map((stack, index) => (index === activeSketchPage ? [...stack, previousPage] : stack)))
      setRedoStacks((current) => current.map((stack, index) => (index === activeSketchPage ? [] : stack)))
      updateSketchPage(activeSketchPage, nextPage)
    }
    if (activePointersRef.current.size === 0) {
      multiTouchRef.current = false
      sketchSnapshotRef.current = null
    }
  }

  function updateSketchPage(pageIndex: number, value: string) {
    const next = sketchPages.map((page, index) => (index === pageIndex ? value : page))
    setSketchPages(next)
    updateForm('sketchDataUrl', serializeSketchPages(next))
  }

  function addSketchPage() {
    const next = [...sketchPages, '']
    setSketchPages(next)
    updateForm('sketchDataUrl', serializeSketchPages(next))
    setUndoStacks((current) => [...current, []])
    setRedoStacks((current) => [...current, []])
    setActiveSketchPage(sketchPages.length)
  }

  function undoSketch() {
    const stack = undoStacks[activeSketchPage] || []
    if (!stack.length) return
    const previousPage = stack[stack.length - 1]
    const currentPage = sketchPages[activeSketchPage] || ''
    setUndoStacks((current) => current.map((item, index) => (index === activeSketchPage ? item.slice(0, -1) : item)))
    setRedoStacks((current) => current.map((item, index) => (index === activeSketchPage ? [...item, currentPage] : item)))
    updateSketchPage(activeSketchPage, previousPage)
  }

  function redoSketch() {
    const stack = redoStacks[activeSketchPage] || []
    if (!stack.length) return
    const nextPage = stack[stack.length - 1]
    const currentPage = sketchPages[activeSketchPage] || ''
    setRedoStacks((current) => current.map((item, index) => (index === activeSketchPage ? item.slice(0, -1) : item)))
    setUndoStacks((current) => current.map((item, index) => (index === activeSketchPage ? [...item, currentPage] : item)))
    updateSketchPage(activeSketchPage, nextPage)
  }

  function clearSketch() {
    if (!sketchPages[activeSketchPage]) return
    if (!window.confirm(`Naozaj chceš vymazať celý List ${activeSketchPage + 1}? Tento krok môžeš následne vrátiť.`)) return
    const currentPage = sketchPages[activeSketchPage] || ''
    setUndoStacks((current) => current.map((stack, index) => (index === activeSketchPage ? [...stack, currentPage] : stack)))
    setRedoStacks((current) => current.map((stack, index) => (index === activeSketchPage ? [] : stack)))
    updateSketchPage(activeSketchPage, '')
  }

  async function saveInspection() {
    if (!userId || saving) return
    if (!form.customerName.trim()) {
      showFieldError('Vyber zákazníka zo zoznamu alebo zadaj jeho meno.', 'customerName')
      return
    }
    if (!form.inspectionDate) {
      showFieldError('Doplň dátum obhliadky.', 'inspectionDate')
      return
    }
    const email = document.getElementById('contactEmail') as HTMLInputElement | null
    if (email?.validity.typeMismatch) {
      showFieldError('Skontroluj e-mailovú adresu.', 'contactEmail')
      return
    }

    const payload = {
      user_id: userId,
      customer_id: form.customerId || null,
      inspection_date: form.inspectionDate,
      inspection_type: form.inspectionType,
      site_address: form.siteAddress.trim() || null,
      customer_name: form.customerName.trim() || null,
      contact_name: form.contactName.trim() || null,
      contact_phone: form.contactPhone.trim() || null,
      contact_email: form.contactEmail.trim() || null,
      request_summary: form.requestSummary.trim() || null,
      current_state: form.currentState.trim() || null,
      verification_notes: form.verificationNotes.trim() || null,
      quote_note: form.quoteNote.trim() || null,
      sketch_data_url: form.sketchDataUrl || null,
      status: form.status,
      updated_at: new Date().toISOString(),
    }

    setSaving(true)
    setFormError('')
    setNotice(null)
    const query = editingId
      ? supabase.from('inspections').update(payload).eq('id', editingId).eq('user_id', userId).select().single()
      : supabase.from('inspections').insert([payload]).select().single()
    const { data, error } = await query
    setSaving(false)

    if (error) {
      setFormError(`Obhliadka sa neuložila: ${error.message}`)
      return
    }

    const saved = data as Inspection
    setEditingId(saved.id)
    setBaseline(form)
    setInspections((current) => [saved, ...current.filter((item) => item.id !== saved.id)])
    clearInspectionDraft(0)
    setNotice({ type: 'success', text: 'Obhliadka je uložená.' })
  }

  async function deleteInspection(inspectionId: string) {
    if (!userId || !window.confirm('Presunúť túto obhliadku do koša?')) return
    const previous = inspections
    setInspections((current) => current.filter((item) => item.id !== inspectionId))
    const { error } = await supabase.from('inspections').update({ deleted_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('id', inspectionId).eq('user_id', userId)
    if (error) {
      setInspections(previous)
      setNotice({ type: 'error', text: `Obhliadka sa nezmazala: ${error.message}` })
      return
    }
    if (editingId === inspectionId) {
      clearInspectionDraft(0)
      setEditingId('')
      setShowForm(false)
      const next = createForm()
      setForm(next)
      setBaseline(next)
    }
    setNotice({ type: 'success', text: 'Obhliadka bola presunutá do koša.' })
  }

  if (checkingAuth) {
    return <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', fontWeight: 900 }}>Načítavam...</main>
  }

  return (
    <main className="inspectionPage">
      <style jsx global>{`
        body {
          margin: 0;
          background: #eaf0f7;
          color: #0f172a;
          font-family: Arial, Helvetica, sans-serif;
        }

        .inspectionPage {
          min-height: 100vh;
          padding: 12px;
        }

        .inspectionShell {
          max-width: 1480px;
          margin: 0 auto;
          display: grid;
          gap: 10px;
        }

        .inspectionHero {
          padding: 10px 12px;
          display: flex;
          justify-content: space-between;
          gap: 10px;
          align-items: center;
          background: linear-gradient(135deg, #0b1120 0%, #172033 68%, #365314 100%) !important;
          color: #fff;
          border: 0 !important;
        }

        .inspectionHero h1,
        .inspectionForm h2,
        .inspectionList h2 {
          margin: 0;
          font-weight: 900;
          letter-spacing: 0;
        }

        .inspectionActions,
        .inspectionFilters,
        .inspectionButtonRow,
        .sketchTools {
          display: flex;
          gap: 6px;
          flex-wrap: wrap;
          align-items: center;
        }

        .inspectionWorkspace {
          display: grid;
          grid-template-columns: minmax(0, 1fr);
          gap: 10px;
          align-items: start;
        }

        .inspectionForm,
        .inspectionList {
          padding: 10px;
        }

        .inspectionForm {
          width: 100%;
          max-width: 1080px;
          margin-inline: auto;
          padding: 0;
        }

        .inspectionFormHeader, .inspectionFormBody { padding: 14px 18px; }
        .inspectionFormHeader { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
        .inspectionForm h2 { font-size: 20px; overflow-wrap: anywhere; }
        .inspectionFormHeader small { color: #475569; }
        .inspectionTabs {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 4px;
          padding: 5px;
          background: #eaf0f7;
          margin: 0 18px;
          border-radius: 8px;
        }
        .inspectionTabs button {
          display: flex;
          justify-content: center;
          align-items: center;
          gap: 8px;
          min-height: 42px;
          border: 1px solid transparent;
          border-radius: 6px;
          background: transparent;
          color: #334155;
          font: inherit;
          font-weight: 750;
          cursor: pointer;
        }
        .inspectionTabs button[aria-pressed='true'] {
          background: #fff;
          border-color: #b6c7d9;
          color: #10233b;
        }
        .inspectionFormBody { margin: 0; border: 0; min-inline-size: 0; }
        .inspectionNotes:not([hidden]) { display: grid; gap: 14px; }

        .inspectionGrid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 10px 12px;
        }

        .inspectionField {
          display: grid;
          min-width: 0;
          gap: 5px;
        }

        .inspectionField label {
          color: #24354a;
          font-size: 13px;
          font-weight: 800;
        }

        .inspectionField :is(input, select, textarea) {
          min-width: 0;
          box-sizing: border-box;
          scroll-margin-top: 85px;
        }

        .inspectionTextarea {
          min-height: 86px;
          line-height: 1.45;
          resize: vertical;
        }

        .inspectionPrimaryNote label { font-size: 16px; }
        .inspectionPrimaryNote .inspectionTextarea { min-height: 120px; border-color: #8ca4bc; }
        .inspectionDetails { border-top: 1px solid #dbe4ef; }
        .inspectionDetails summary {
          padding: 12px 0;
          color: #24354a;
          font-weight: 750;
          cursor: pointer;
        }
        .inspectionSaveBar {
          position: sticky;
          bottom: 0;
          z-index: 3;
          display: flex;
          flex-wrap: wrap;
          justify-content: space-between;
          align-items: center;
          gap: 8px;
          padding: 9px 18px max(9px, env(safe-area-inset-bottom));
          background: #fff;
          border-top: 1px solid #dbe4ef;
          border-radius: 0 0 8px 8px;
        }
        .inspectionSaveBar p { margin: 0; font-size: 13px; font-weight: 750; color: #475569; }
        .inspectionSaveBar .inspectionError { color: #991b1b; }
        .inspectionSaveBar button { margin-left: auto; }

        .sketchPanel {
          border: 1px solid #dbe4ef;
          border-radius: 12px;
          overflow: hidden;
          background: #f8fafc;
        }

        .sketchPanelFullscreen {
          position: fixed;
          inset: 0;
          z-index: 130;
          border: 0;
          border-radius: 0;
          background: #eaf0f7;
          display: flex;
          flex-direction: column;
        }

        .sketchHeader {
          display: flex;
          justify-content: space-between;
          gap: 10px;
          align-items: center;
          padding: 8px;
          border-bottom: 1px solid #dbe4ef;
        }

        .sketchPanelFullscreen .sketchHeader {
          background: #fff;
          flex: 0 0 auto;
        }

        .sketchPageBar {
          display: flex;
          align-items: center;
          gap: 6px;
          padding: 7px 8px;
          overflow-x: auto;
          border-bottom: 1px solid #dbe4ef;
          background: #eef2f7;
        }

        .sketchPageButton {
          flex: 0 0 auto;
          min-height: 30px;
          border: 1px solid #cbd5e1;
          border-radius: 7px;
          padding: 5px 10px;
          background: #fff;
          color: #334155;
          font-size: 12px;
          font-weight: 900;
          cursor: pointer;
        }

        .sketchPageButton.active {
          border-color: #65a30d;
          background: #ecfccb;
          color: #365314;
          box-shadow: inset 0 0 0 1px #84cc16;
        }

        .sketchCanvas {
          display: block;
          width: 100%;
          height: min(54vh, 520px);
          background: #fff;
          touch-action: pinch-zoom;
          cursor: crosshair;
        }

        .sketchPanelFullscreen .sketchCanvas {
          flex: 1 1 auto;
          height: auto;
          min-height: 0;
        }

        .inspectionItems {
          display: grid;
          border: 1px solid #dbe4ef;
          border-radius: 10px;
          overflow: hidden;
        }

        .inspectionTableHeader,
        .inspectionRow {
          display: grid;
          grid-template-columns: 100px 120px minmax(0, 1fr) minmax(0, 1.3fr) 105px 156px;
          gap: 8px;
          align-items: center;
        }

        .inspectionTableHeader {
          padding: 7px 9px;
          background: #0f172a;
          color: #fff;
          font-size: 11px;
          font-weight: 900;
          text-transform: uppercase;
        }

        .inspectionRow {
          padding: 6px 9px;
          border-bottom: 1px solid #e2e8f0;
          background: #fff;
          overflow-wrap: anywhere;
        }

        .inspectionFilters input, .inspectionFilters select { max-width: 100%; }
        .inspectionFilters { min-width: 0; }
        .inspectionPreview {
          display: -webkit-box;
          -webkit-box-orient: vertical;
          -webkit-line-clamp: 2;
          overflow: hidden;
        }
        .inspectionRow:nth-child(even) {
          background: #f8fafc;
        }

        .inspectionRow:last-child {
          border-bottom: 0;
        }

        .statusBadge {
          width: fit-content;
          border: 1px solid #cbd5e1;
          border-radius: 999px;
          padding: 4px 8px;
          font-size: 12px;
          font-weight: 900;
          background: #f8fafc;
        }

        .muted {
          color: #64748b;
          font-size: 12px;
          font-weight: 800;
        }

        @media (max-width: 1040px) {
          .inspectionTableHeader {
            display: none;
          }

          .inspectionRow {
            grid-template-columns: 1fr;
            gap: 5px;
          }
        }

        @media (max-width: 680px) {
          .inspectionPage {
            padding: 8px;
          }

          .inspectionHero {
            align-items: flex-start;
            flex-direction: column;
          }

          .inspectionGrid {
            grid-template-columns: 1fr;
          }

          .inspectionFormHeader, .inspectionFormBody { padding: 12px; }
          .inspectionTabs { margin-inline: 12px; }
          .inspectionSaveBar { padding-inline: 12px; }
          .inspectionSaveBar button { flex: 1 1 100%; }
          .sketchHeader { flex-wrap: wrap; }
          .sketchCanvas {
            height: 48vh;
          }
        }
      `}</style>

      <div className="inspectionShell">
        {!showForm && <section className="inspectionHero" style={boxStyle}>
          <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
            <BrandLogo size="sm" tone="dark" />
            <h1>Obhliadky</h1>
          </div>
          <div className="inspectionActions">
            {hasChanges && <button type="button" style={{ ...buttonStyle, minHeight: 42 }} onClick={openEditor}>Pokračovať v koncepte</button>}
            <button type="button" style={{ ...buttonStyle, minHeight: 42, background: '#84cc16', borderColor: '#65a30d' }} disabled={!draftReady} onClick={startNewInspection}>
              <Plus size={16}/> Nová obhliadka
            </button>
          </div>
        </section>}

        {notice && !showForm && (
          <div
            style={{
              ...boxStyle,
              padding: 12,
              background: notice.type === 'error' ? '#fff1f2' : '#f7fee7',
              borderColor: notice.type === 'error' ? '#fecaca' : '#bef264',
              color: notice.type === 'error' ? '#991b1b' : '#365314',
              fontWeight: 900,
            }}
          >
            {notice.text}
          </div>
        )}

        <section className="inspectionWorkspace">
          {showForm && (
            <form
              id="inspection-form"
              className="inspectionForm"
              style={boxStyle}
              noValidate
              onSubmit={(event) => {
                event.preventDefault()
                void saveInspection()
              }}
            >
              <div className="inspectionFormHeader">
                <button type="button" style={{ ...buttonStyle, minHeight: 42 }} onClick={() => void closeEditor()} disabled={saving}>
                  <ArrowLeft size={16}/> Zoznam
                </button>
                <div>
                  <h2>{editingId ? form.customerName.trim() || 'Upraviť obhliadku' : 'Nová obhliadka'}</h2>
                  {editingId && <small>{formatDate(form.inspectionDate)} · {STATUS_LABELS[form.status]}</small>}
                </div>
              </div>
              <div className="inspectionTabs" role="group" aria-label="Časť obhliadky">
                <button type="button" aria-pressed={formSection === 'notes'} aria-controls="inspection-notes" onClick={() => setFormSection('notes')}><ClipboardList size={17}/> Zápis</button>
                <button type="button" aria-pressed={formSection === 'sketch'} aria-controls="inspection-sketch" onClick={() => setFormSection('sketch')}><Pencil size={17}/> Náčrt</button>
              </div>

              <fieldset disabled={saving} className="inspectionFormBody">
              <div id="inspection-notes" className="inspectionNotes" hidden={formSection !== 'notes'}>
              <div className="inspectionGrid">
                <div className="inspectionField">
                  <label htmlFor="customer">Zákazník</label>
                  <select id="customer" style={inputStyle} value={form.customerId} onChange={(event) => selectCustomer(event.target.value)}>
                    <option value="">Zadať meno ručne</option>
                    {form.customerId && !customers.some((customer) => customer.id === form.customerId) && (
                      <option value={form.customerId}>{form.customerName || 'Uložený zákazník'}</option>
                    )}
                    {customers.map((customer) => (
                      <option key={customer.id} value={customer.id}>
                        {customer.nazov}
                      </option>
                    ))}
                  </select>
                </div>

                {(!form.customerId || !form.customerName.trim()) && <div className="inspectionField">
                  <label htmlFor="customerName">Meno alebo názov firmy</label>
                  <input id="customerName" style={inputStyle} value={form.customerName} onChange={(event) => updateForm('customerName', event.target.value)} />
                </div>}

                <div className="inspectionField">
                  <label htmlFor="inspectionType">Typ obhliadky</label>
                  <select id="inspectionType" style={inputStyle} value={form.inspectionType} onChange={(event) => updateForm('inspectionType', event.target.value)}>
                    {INSPECTION_TYPES.map((type) => (
                      <option key={type.value} value={type.value}>
                        {type.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="inspectionField" style={{ gridColumn: '1 / -1' }}>
                  <label htmlFor="siteAddress">Miesto realizácie</label>
                  <input id="siteAddress" style={inputStyle} value={form.siteAddress} onChange={(event) => updateForm('siteAddress', event.target.value)} />
                </div>
              </div>

              <div className="inspectionField inspectionPrimaryNote">
                <label htmlFor="requestSummary">Dohodnuté práce a materiál</label>
                <textarea id="requestSummary" className="inspectionTextarea" style={textareaStyle} value={form.requestSummary} onChange={(event) => updateForm('requestSummary', event.target.value)} />
              </div>

              <details className="inspectionDetails">
                <summary>Doplňujúce poznámky</summary>
                <div className="inspectionGrid">
                  <div className="inspectionField">
                    <label htmlFor="currentState">Čo je na mieste teraz</label>
                    <textarea id="currentState" className="inspectionTextarea" style={textareaStyle} value={form.currentState} onChange={(event) => updateForm('currentState', event.target.value)} />
                  </div>
                  <div className="inspectionField">
                    <label htmlFor="verificationNotes">Čo ešte preveriť</label>
                    <textarea id="verificationNotes" className="inspectionTextarea" style={textareaStyle} value={form.verificationNotes} onChange={(event) => updateForm('verificationNotes', event.target.value)} />
                  </div>
                  <div className="inspectionField" style={{ gridColumn: '1 / -1' }}>
                    <label htmlFor="quoteNote">Poznámka pre cenovú ponuku</label>
                    <textarea id="quoteNote" className="inspectionTextarea" style={textareaStyle} value={form.quoteNote} onChange={(event) => updateForm('quoteNote', event.target.value)} />
                  </div>
                </div>
              </details>

              <details className="inspectionDetails">
                <summary>Kontakt, dátum a stav</summary>
                <div className="inspectionGrid">
                <div className="inspectionField">
                  <label htmlFor="contactName">Kontaktná osoba</label>
                  <input id="contactName" style={inputStyle} value={form.contactName} onChange={(event) => updateForm('contactName', event.target.value)} />
                </div>

                <div className="inspectionField">
                  <label htmlFor="contactPhone">Telefón</label>
                  <input id="contactPhone" type="tel" style={inputStyle} value={form.contactPhone} onChange={(event) => updateForm('contactPhone', event.target.value)} />
                </div>

                <div className="inspectionField">
                  <label htmlFor="contactEmail">E-mail</label>
                  <input id="contactEmail" type="email" style={inputStyle} value={form.contactEmail} onChange={(event) => updateForm('contactEmail', event.target.value)} />
                </div>
                <div className="inspectionField">
                  <label htmlFor="inspectionDate">Dátum obhliadky</label>
                  <input id="inspectionDate" type="date" style={inputStyle} value={form.inspectionDate} onChange={(event) => updateForm('inspectionDate', event.target.value)} />
                </div>

                <div className="inspectionField">
                  <label htmlFor="status">Stav</label>
                  <select id="status" style={inputStyle} value={form.status} onChange={(event) => updateForm('status', event.target.value as Inspection['status'])}>
                    <option value="draft">Rozpracovaná</option>
                    <option value="done">Hotová</option>
                    <option value="quoted">V ponuke</option>
                  </select>
                </div>
                </div>
              </details>
              </div>

              <div id="inspection-sketch" hidden={formSection !== 'sketch'}>
              <div className={isSketchFullscreen ? 'sketchPanel sketchPanelFullscreen' : 'sketchPanel'}>
                <div className="sketchHeader">
                  <strong>Kreslená poznámka</strong>
                  <div className="sketchTools">
                    <button
                      type="button"
                      style={{
                        ...buttonStyle,
                        background: sketchTool === 'pen' ? '#0f172a' : '#fff',
                        borderColor: sketchTool === 'pen' ? '#0f172a' : '#cbd5e1',
                        color: sketchTool === 'pen' ? '#fff' : '#0f172a',
                      }}
                      onClick={() => setSketchTool('pen')}
                    >
                      Pero
                    </button>
                    <button
                      type="button"
                      style={{
                        ...buttonStyle,
                        background: sketchTool === 'eraser' ? '#0f172a' : '#fff',
                        borderColor: sketchTool === 'eraser' ? '#0f172a' : '#cbd5e1',
                        color: sketchTool === 'eraser' ? '#fff' : '#0f172a',
                      }}
                      onClick={() => setSketchTool('eraser')}
                    >
                      Guma
                    </button>
                    {['#0f172a', '#dc2626', '#16a34a', '#2563eb'].map((color) => (
                      <button
                        key={color}
                        type="button"
                        aria-label={`Farba ${color}`}
                        style={{
                          width: 28,
                          height: 28,
                          borderRadius: 999,
                          border: penColor === color ? '3px solid #0f172a' : '1px solid #cbd5e1',
                          background: color,
                          cursor: 'pointer',
                          opacity: sketchTool === 'eraser' ? 0.45 : 1,
                        }}
                        onClick={() => {
                          setPenColor(color)
                          setSketchTool('pen')
                        }}
                      />
                    ))}
                    <select aria-label="Hrúbka čiary" style={{ ...inputStyle, width: 110 }} value={penWidth} onChange={(event) => setPenWidth(Number(event.target.value))}>
                      <option value={2}>Tenké</option>
                      <option value={4}>Stredné</option>
                      <option value={7}>Hrubé</option>
                    </select>
                    <button type="button" style={buttonStyle} onClick={undoSketch} disabled={(undoStacks[activeSketchPage] || []).length === 0} title="Vrátiť posledný ťah">
                      ↶ Späť
                    </button>
                    <button type="button" style={buttonStyle} onClick={redoSketch} disabled={(redoStacks[activeSketchPage] || []).length === 0} title="Obnoviť vrátený ťah">
                      ↷ Dopredu
                    </button>
                    <button type="button" style={buttonStyle} onClick={clearSketch} disabled={!sketchPages[activeSketchPage]}>
                      Vymazať list
                    </button>
                    <button type="button" style={buttonStyle} onClick={() => setIsSketchFullscreen((current) => !current)}>
                      {isSketchFullscreen ? 'Späť na obhliadku' : 'Celá obrazovka'}
                    </button>
                  </div>
                </div>
                <div className="sketchPageBar" aria-label="Listy kreslenej poznámky">
                  {sketchPages.map((page, index) => (
                    <button
                      key={index}
                      type="button"
                      className={`sketchPageButton${activeSketchPage === index ? ' active' : ''}`}
                      onClick={() => setActiveSketchPage(index)}
                    >
                      List {index + 1}{page ? ' •' : ''}
                    </button>
                  ))}
                  <button type="button" className="sketchPageButton" onClick={addSketchPage}>
                    + Nový list
                  </button>
                </div>
                <canvas
                  ref={canvasRef}
                  width={1200}
                  height={720}
                  className="sketchCanvas"
                  onPointerDown={startDrawing}
                  onPointerMove={draw}
                  onPointerUp={stopDrawing}
                  onPointerCancel={stopDrawing}
                />
              </div>
              </div>
              </fieldset>

              <div className="inspectionSaveBar">
                {formError ? <p className="inspectionError" role="alert">{formError}</p> : (
                  <p role="status">{notice?.text || (hasChanges && inspectionDraftSavedAt ? 'Koncept uložený v tomto zariadení' : '')}</p>
                )}
                <button type="submit" style={{ ...buttonStyle, minHeight: 44, background: '#84cc16', borderColor: '#65a30d' }} disabled={saving}>
                  <Save size={16}/> {saving ? 'Ukladám...' : 'Uložiť obhliadku'}
                </button>
              </div>
            </form>
          )}

          {!showForm && <section className="inspectionList" style={boxStyle}>
            <div className="inspectionButtonRow" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
              <div>
                <div style={{ color: '#65a30d', fontSize: 12, fontWeight: 900, textTransform: 'uppercase' }}>Evidencia</div>
                <h2>Uložené obhliadky</h2>
              </div>
              <div className="inspectionFilters">
                <input style={{ ...inputStyle, width: 260 }} placeholder="Hľadať..." value={search} onChange={(event) => setSearch(event.target.value)} />
                <select style={{ ...inputStyle, width: 170 }} value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)}>
                  <option value="active">Aktívne</option>
                  <option value="all">Všetky</option>
                  <option value="draft">Rozpracované</option>
                  <option value="done">Hotové</option>
                  <option value="quoted">V ponuke</option>
                </select>
              </div>
            </div>

            {loading ? (
              <div className="muted">Načítavam...</div>
            ) : filteredInspections.length === 0 ? (
              <div className="muted">Zatiaľ tu nie sú žiadne obhliadky.</div>
            ) : (
              <div className="inspectionItems">
                <div className="inspectionTableHeader">
                  <div>Dátum</div>
                  <div>Typ</div>
                  <div>Zákazník</div>
                  <div>Poznámka</div>
                  <div>Stav</div>
                  <div>Akcie</div>
                </div>
                {filteredInspections.map((inspection) => {
                  return (
                    <article key={inspection.id} className="inspectionRow">
                      <div>
                        <strong>{formatDate(inspection.inspection_date)}</strong>
                        {inspection.site_address && <div className="muted">{inspection.site_address}</div>}
                      </div>
                      <div>{getInspectionTypeLabel(inspection.inspection_type)}</div>
                      <div>
                        <strong>{inspection.customer_name || 'Bez zákazníka'}</strong>
                        {inspection.contact_name && <div className="muted">{inspection.contact_name}</div>}
                      </div>
                      <div>
                        <strong className="inspectionPreview">{inspection.request_summary || inspection.quote_note || '-'}</strong>
                        {inspection.sketch_data_url ? <div className="muted">Kresba uložená</div> : null}
                      </div>
                      <div>
                        <span className="statusBadge">{STATUS_LABELS[inspection.status] || inspection.status}</span>
                      </div>
                      <div className="inspectionButtonRow">
                        <button type="button" style={buttonStyle} onClick={() => editInspection(inspection)}>
                          Upraviť
                        </button>
                        <button type="button" style={buttonStyle} onClick={() => void deleteInspection(inspection.id)}>
                          Do koša
                        </button>
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </section>}
        </section>
      </div>
    </main>
  )
}
