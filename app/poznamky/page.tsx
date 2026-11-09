'use client'

import { useEffect, useMemo, useState } from 'react'
import type { CSSProperties } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowDown, ArrowUp, Check, ChevronDown, ChevronUp, Pencil, Pin, Plus, Save, Search, Trash2, X } from 'lucide-react'
import { BrandLogo } from '@/components/BrandLogo'
import { normalizeNoteRuns, noteRunsToText, RichNoteEditor } from '@/components/notes/RichNoteEditor'
import type { NoteRun, NoteTextColor } from '@/components/notes/RichNoteEditor'
import { getSessionWithTimeout } from '@/lib/auth-timeout'
import { formatDate } from '@/lib/dashboard-utils'
import { supabase } from '@/lib/supabase'
import { useFormDraft } from '@/lib/use-form-draft'

type NotePriority = 'normal' | 'important' | 'urgent'
type NoteScope = 'company' | 'private'
type NoteFilter = 'active' | 'urgent' | 'important' | 'done'

type PersonalNote = {
  id: string
  user_id: string
  title?: string | null
  content: string
  priority: NotePriority
  note_scope?: NoteScope
  text_color: NoteTextColor
  content_runs: unknown
  is_pinned?: boolean
  sort_order?: number
  deleted_at?: string | null
  completed: boolean
  completed_at: string | null
  created_at: string
  updated_at: string
}

const PRIORITIES: { value: NotePriority; label: string; color: string; background: string }[] = [
  { value: 'normal', label: 'Bežná', color: '#475569', background: '#f1f5f9' },
  { value: 'important', label: 'Dôležitá', color: '#9a3412', background: '#ffedd5' },
  { value: 'urgent', label: 'Súrna', color: '#b91c1c', background: '#fee2e2' },
]

const FILTERS: { value: NoteFilter; label: string }[] = [
  { value: 'active', label: 'Aktívne' },
  { value: 'urgent', label: 'Súrne' },
  { value: 'important', label: 'Dôležité' },
  { value: 'done', label: 'Hotové' },
]

const PRIORITY_ORDER: Record<NotePriority, number> = { urgent: 0, important: 1, normal: 2 }

function priorityConfig(priority: NotePriority) {
  return PRIORITIES.find((item) => item.value === priority) || PRIORITIES[0]
}

function formatCreatedAt(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return formatDate(value)
  return new Intl.DateTimeFormat('sk-SK', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date)
}

function noteTitle(note: Pick<PersonalNote, 'title' | 'content'>) {
  const savedTitle = note.title?.trim()
  if (savedTitle) return savedTitle
  const firstLine = note.content.split('\n').map((line) => line.trim()).find(Boolean) || 'Poznámka'
  return firstLine.length > 72 ? `${firstLine.slice(0, 69)}...` : firstLine
}

export default function NotesPage() {
  const router = useRouter()
  const [checkingAuth, setCheckingAuth] = useState(true)
  const [userId, setUserId] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null)
  const [notes, setNotes] = useState<PersonalNote[]>([])
  const [quickTitle, setQuickTitle] = useState('')
  const [quickRuns, setQuickRuns] = useState<NoteRun[]>([])
  const [quickPriority, setQuickPriority] = useState<NotePriority>('normal')
  const [quickScope, setQuickScope] = useState<NoteScope>('company')
  const [filter, setFilter] = useState<NoteFilter>('active')
  const [search, setSearch] = useState('')
  const [editingId, setEditingId] = useState('')
  const [editingTitle, setEditingTitle] = useState('')
  const [editingRuns, setEditingRuns] = useState<NoteRun[]>([])
  const [editingPriority, setEditingPriority] = useState<NotePriority>('normal')
  const [editingScope, setEditingScope] = useState<NoteScope>('company')
  const [expandedNoteIds, setExpandedNoteIds] = useState<string[]>([])

  const quickText = useMemo(() => noteRunsToText(quickRuns), [quickRuns])
  const editingText = useMemo(() => noteRunsToText(editingRuns), [editingRuns])
  const draftValue = useMemo(() => ({ quickTitle, quickRuns, quickPriority, quickScope }), [quickPriority, quickRuns, quickScope, quickTitle])
  const { clearDraft, lastSavedAt } = useFormDraft(
    userId ? `quick-note:${userId}` : null,
    draftValue,
    (draft) => {
      if (!Array.isArray(draft?.quickRuns)) return
      setQuickTitle(draft.quickTitle || '')
      setQuickRuns(normalizeNoteRuns(draft.quickRuns))
      setQuickPriority(draft.quickPriority || 'normal')
      setQuickScope(draft.quickScope || 'company')
    },
    Boolean(quickTitle.trim() || quickText.trim()),
  )

  useEffect(() => {
    let mounted = true
    async function initialize() {
      const session = await getSessionWithTimeout()
      if (!mounted) return
      if (!session?.user) { router.replace('/login'); return }
      setUserId(session.user.id)
      setCheckingAuth(false)
    }
    void initialize()
    return () => { mounted = false }
  }, [router])

  useEffect(() => {
    if (!userId) return
    void loadNotes(userId)
  }, [userId])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), 4200)
    return () => window.clearTimeout(timer)
  }, [notice])

  async function loadNotes(currentUserId: string) {
    setLoading(true)
    const { data, error } = await supabase.from('personal_notes').select('*').eq('user_id', currentUserId).order('created_at', { ascending: false })
    setLoading(false)
    if (error) {
      setNotice({ type: 'error', text: error.code === '42P01' ? 'Poznámky ešte nemajú databázovú tabuľku. Spusť skript scripts/supabase-personal-notes.sql v Supabase SQL Editore.' : `Poznámky sa nenačítali: ${error.message}` })
      return
    }
    setNotes(((data || []) as PersonalNote[]).filter((note) => !note.deleted_at))
  }

  const filteredNotes = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase('sk')
    return notes
      .filter((note) => {
        if (filter === 'done' && !note.completed) return false
        if (filter !== 'done' && note.completed) return false
        if (filter === 'urgent' && note.priority !== 'urgent') return false
        if (filter === 'important' && note.priority !== 'important') return false
        return !needle || noteTitle(note).toLocaleLowerCase('sk').includes(needle) || note.content.toLocaleLowerCase('sk').includes(needle)
      })
      .sort((a, b) => {
        if (Boolean(a.is_pinned) !== Boolean(b.is_pinned)) return a.is_pinned ? -1 : 1
        const orderA = a.sort_order || new Date(a.created_at).getTime()
        const orderB = b.sort_order || new Date(b.created_at).getTime()
        if (orderA !== orderB) return orderB - orderA
        return PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]
      })
  }, [filter, notes, search])

  const counts = useMemo(() => ({
    active: notes.filter((note) => !note.completed).length,
    urgent: notes.filter((note) => !note.completed && note.priority === 'urgent').length,
    important: notes.filter((note) => !note.completed && note.priority === 'important').length,
    done: notes.filter((note) => note.completed).length,
  }), [notes])

  async function addNote() {
    if (!userId || !quickTitle.trim() || !quickText.trim() || saving) return
    setSaving(true)
    const commonPayload = { user_id: userId, priority: quickPriority, note_scope: quickScope, text_color: 'black', content_runs: quickRuns, sort_order: Date.now(), is_pinned: false }
    let result = await supabase.from('personal_notes').insert([{ ...commonPayload, title: quickTitle.trim(), content: quickText.trim() }]).select().single()
    if (result.error?.message.toLocaleLowerCase().includes('title')) {
      result = await supabase.from('personal_notes').insert([{ ...commonPayload, content: `${quickTitle.trim()}\n${quickText.trim()}` }]).select().single()
    }
    const { data, error } = result
    setSaving(false)
    if (error || !data) { setNotice({ type: 'error', text: `Poznámka sa neuložila: ${error?.message || 'neznáma chyba'}` }); return }
    setNotes((current) => [data as PersonalNote, ...current])
    setQuickTitle('')
    setQuickRuns([])
    setQuickPriority('normal')
    setQuickScope('company')
    clearDraft()
    setFilter('active')
  }

  function beginEdit(note: PersonalNote) {
    setEditingId(note.id)
    setEditingTitle(noteTitle(note))
    setEditingRuns(normalizeNoteRuns(note.content_runs, note.content, note.text_color || 'black'))
    setEditingPriority(note.priority)
    setEditingScope(note.note_scope || 'company')
  }

  async function saveEdit(note: PersonalNote) {
    if (!userId || !editingTitle.trim() || !editingText.trim() || saving) return
    setSaving(true)
    const updatedAt = new Date().toISOString()
    const commonPatch = { priority: editingPriority, note_scope: editingScope, text_color: 'black', content_runs: editingRuns, updated_at: updatedAt }
    let result = await supabase.from('personal_notes').update({ ...commonPatch, title: editingTitle.trim(), content: editingText.trim() }).eq('id', note.id).eq('user_id', userId).select().single()
    if (result.error?.message.toLocaleLowerCase().includes('title')) {
      result = await supabase.from('personal_notes').update({ ...commonPatch, content: `${editingTitle.trim()}\n${editingText.trim()}` }).eq('id', note.id).eq('user_id', userId).select().single()
    }
    const { data, error } = result
    setSaving(false)
    if (error || !data) { setNotice({ type: 'error', text: `Poznámka sa neupravila: ${error?.message || 'neznáma chyba'}` }); return }
    setNotes((current) => current.map((item) => item.id === note.id ? data as PersonalNote : item))
    setEditingId('')
  }

  async function toggleCompleted(note: PersonalNote) {
    if (!userId || saving) return
    const completed = !note.completed
    if (completed && !window.confirm('Označiť túto poznámku ako hotovú? Potom ju nájdeš vo filtri Hotové.')) return
    const patch = { completed, completed_at: completed ? new Date().toISOString() : null, updated_at: new Date().toISOString() }
    setNotes((current) => current.map((item) => item.id === note.id ? { ...item, ...patch } : item))
    const { error } = await supabase.from('personal_notes').update(patch).eq('id', note.id).eq('user_id', userId)
    if (error) {
      setNotes((current) => current.map((item) => item.id === note.id ? note : item))
      setNotice({ type: 'error', text: `Stav poznámky sa nezmenil: ${error.message}` })
    }
  }

  async function togglePinned(note: PersonalNote) {
    if (!userId || saving) return
    const patch = { is_pinned: !note.is_pinned, sort_order: Date.now(), updated_at: new Date().toISOString() }
    setNotes((current) => current.map((item) => item.id === note.id ? { ...item, ...patch } : item))
    const { error } = await supabase.from('personal_notes').update(patch).eq('id', note.id).eq('user_id', userId)
    if (error) {
      setNotes((current) => current.map((item) => item.id === note.id ? note : item))
      setNotice({ type: 'error', text: `Pripnutie sa nezmenilo: ${error.message}` })
    }
  }

  async function moveNote(note: PersonalNote, direction: 'up' | 'down') {
    if (!userId || saving) return
    const index = filteredNotes.findIndex((item) => item.id === note.id)
    const targetIndex = direction === 'up' ? index - 1 : index + 1
    const target = filteredNotes[targetIndex]
    if (index < 0 || !target || Boolean(target.is_pinned) !== Boolean(note.is_pinned)) return
    const noteOrder = note.sort_order || new Date(note.created_at).getTime()
    const targetOrder = target.sort_order || new Date(target.created_at).getTime()
    setNotes((current) => current.map((item) => item.id === note.id ? { ...item, sort_order: targetOrder } : item.id === target.id ? { ...item, sort_order: noteOrder } : item))
    const [first, second] = await Promise.all([
      supabase.from('personal_notes').update({ sort_order: targetOrder }).eq('id', note.id).eq('user_id', userId),
      supabase.from('personal_notes').update({ sort_order: noteOrder }).eq('id', target.id).eq('user_id', userId),
    ])
    if (first.error || second.error) {
      setNotes((current) => current.map((item) => item.id === note.id ? { ...item, sort_order: noteOrder } : item.id === target.id ? { ...item, sort_order: targetOrder } : item))
      setNotice({ type: 'error', text: `Poradie sa neuložilo: ${first.error?.message || second.error?.message}` })
    }
  }

  async function deleteNote(note: PersonalNote) {
    if (!userId || !window.confirm('Presunúť túto poznámku do koša?')) return
    const previous = notes
    setNotes((current) => current.filter((item) => item.id !== note.id))
    const { error } = await supabase.from('personal_notes').update({ deleted_at: new Date().toISOString() }).eq('id', note.id).eq('user_id', userId)
    if (error) { setNotes(previous); setNotice({ type: 'error', text: `Poznámka sa neodstránila: ${error.message}` }) }
  }

  const buttonStyle: CSSProperties = { minHeight: 34, border: '1px solid #cbd5e1', borderRadius: 7, padding: '7px 11px', background: '#fff', color: '#0f172a', fontWeight: 900, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }

  if (checkingAuth) return <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', fontWeight: 900 }}>Načítavam...</main>

  return <main className="notesPage">
    <style jsx global>{`
      body{margin:0;background:#eaf0f7;color:#0f172a;font-family:Arial,Helvetica,sans-serif}.notesPage{min-height:100vh;padding:10px}.notesShell{max-width:1180px;margin:0 auto;display:grid;gap:9px}.notesHeader,.notesComposer,.notesList{background:#fff;border:1px solid #dbe4ef;border-radius:8px;box-shadow:0 8px 24px rgba(15,23,42,.06)}.notesHeader{padding:9px 12px;display:flex;justify-content:space-between;align-items:center;gap:10px}.notesBrand{display:flex;align-items:center;gap:12px}.notesBrand h1{margin:0;font-size:19px}.notesBrand p{margin:2px 0 0;color:#64748b;font-size:11px;font-weight:700}.notesComposer{padding:12px;display:grid;gap:8px}.noteTitleInput{width:100%;box-sizing:border-box;min-height:38px;border:1px solid #b8c5d6;border-radius:7px;padding:8px 10px;color:#0f172a;background:#fff;font-size:15px;font-weight:900}.noteTitleInput:focus{outline:2px solid #84cc16;outline-offset:1px}.composerFooter,.notesToolbar,.priorityPicker,.noteActions,.scopePicker{display:flex;gap:6px;align-items:center;flex-wrap:wrap}.composerFooter{justify-content:space-between}.priorityButton,.scopeButton{min-height:32px;border:1px solid #cbd5e1;border-radius:7px;padding:6px 10px;font-weight:900;cursor:pointer}.scopePicker{padding-left:8px;border-left:1px solid #cbd5e1}.scopeButton.active{background:#e0f2fe;border-color:#0284c7;color:#075985}.notesToolbar{padding:8px 10px;border-bottom:1px solid #dbe4ef}.filterButton{min-height:31px;border:1px solid transparent;border-radius:7px;padding:5px 9px;background:transparent;color:#475569;font-weight:900;cursor:pointer}.filterButton.active{background:#0f172a;color:#fff}.filterButton span{margin-left:5px;opacity:.75}.searchBox{margin-left:auto;position:relative}.searchBox svg{position:absolute;left:9px;top:8px;color:#64748b}.searchBox input{width:230px;min-height:32px;border:1px solid #cbd5e1;border-radius:7px;padding:6px 9px 6px 30px;font-weight:700}.noteRow{display:grid;grid-template-columns:105px minmax(0,1fr) 130px auto;gap:10px;align-items:start;margin:8px;padding:11px 12px;border:1px solid #dbe4ef;border-left:5px solid transparent;border-radius:7px;background:#fff;box-shadow:0 3px 10px rgba(15,23,42,.045)}.noteRow.urgent{border-left-color:#dc2626}.noteRow.important{border-left-color:#f97316}.noteRow.normal{border-left-color:#94a3b8}.noteLabels{display:grid;gap:4px}.priorityTag,.scopeTag{display:inline-flex;justify-content:center;border-radius:999px;padding:4px 7px;font-size:10px;font-weight:950}.scopeTag{background:#e0f2fe;color:#075985}.scopeTag.private{background:#f3e8ff;color:#7e22ce}.noteBody{min-width:0}.noteHeading{margin:0 0 6px;font-size:16px;line-height:1.25;font-weight:950;color:#0f172a}.noteContent{white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px;line-height:1.45;font-weight:650;color:#334155}.noteContent.collapsed{max-height:5.8em;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:4}.noteExpandButton{margin-top:5px;border:0;background:transparent;color:#2563eb;padding:2px 0;font-size:11px;font-weight:900;cursor:pointer;display:inline-flex;align-items:center;gap:3px}.noteDone .noteHeading,.noteDone .noteContent{text-decoration:line-through;color:#64748b!important}.noteDate{color:#64748b;font-size:10px;font-weight:700;line-height:1.4}.iconButton{width:31px;height:31px;border:1px solid #cbd5e1;border-radius:7px;background:#fff;display:grid;place-items:center;cursor:pointer;color:#334155}.doneButton{min-height:31px;border:1px solid #bbf7d0;border-radius:7px;padding:5px 8px;background:#f0fdf4;color:#166534;font-weight:900;cursor:pointer;display:inline-flex;gap:5px;align-items:center}.editArea{display:grid;gap:7px}.notesEmpty{padding:38px;text-align:center;color:#64748b;font-weight:800}.notesNotice{padding:9px 11px;border-radius:8px;font-size:12px;font-weight:900}.notesNotice.success{background:#f7fee7;color:#365314;border:1px solid #bef264}.notesNotice.error{background:#fff1f2;color:#991b1b;border:1px solid #fecaca}@media(max-width:760px){.notesPage{padding:6px}.notesHeader{align-items:flex-start}.notesBrand p{display:none}.noteRow{grid-template-columns:82px minmax(0,1fr);margin:6px;padding:9px}.noteDate{grid-column:1/3}.noteActions{grid-column:1/3}.searchBox{width:100%;margin-left:0}.searchBox input{width:100%;box-sizing:border-box}.composerFooter{align-items:flex-start;flex-direction:column}.composerFooter>button{width:100%}.scopePicker{padding-left:0;border-left:0}}
    `}</style>
    <div className="notesShell">
      <header className="notesHeader"><div className="notesBrand"><BrandLogo size="sm" tone="light"/><div><h1>Moje poznámky</h1><p>Rýchly pracovný zápisník</p></div></div><Link href="/zakazky" style={buttonStyle}>Zákazky a evidencia</Link></header>
      {notice && <div className={`notesNotice ${notice.type}`}>{notice.text}</div>}
      <section className="notesComposer">
        <input className="noteTitleInput" placeholder="Nadpis poznámky" value={quickTitle} onChange={(event)=>setQuickTitle(event.target.value)} maxLength={120}/>
        <RichNoteEditor runs={quickRuns} onChange={setQuickRuns} onSubmit={() => void addNote()} autoFocus/>
        <div className="composerFooter"><div><div className="priorityPicker">{PRIORITIES.map((priority) => <button key={priority.value} type="button" className="priorityButton" onClick={() => setQuickPriority(priority.value)} style={{ color: priority.color, background: quickPriority === priority.value ? priority.background : '#fff', borderColor: quickPriority === priority.value ? priority.color : '#cbd5e1' }}>{priority.label}</button>)}<div className="scopePicker"><button type="button" className={`scopeButton ${quickScope==='company'?'active':''}`} onClick={()=>setQuickScope('company')}>Firemná</button><button type="button" className={`scopeButton ${quickScope==='private'?'active':''}`} onClick={()=>setQuickScope('private')}>Súkromná</button></div></div>{lastSavedAt && (quickTitle.trim() || quickText.trim()) && <small style={{ display:'block', marginTop:5, color:'#64748b', fontWeight:700 }}>Rozpísaná poznámka je uložená automaticky</small>}</div><button type="button" style={{...buttonStyle,background:'#84cc16',borderColor:'#65a30d'}} disabled={!quickTitle.trim() || !quickText.trim() || saving} onClick={() => void addNote()}><Plus size={16}/>{saving?'Ukladám...':'Pridať poznámku'}</button></div>
      </section>
      <section className="notesList">
        <div className="notesToolbar">{FILTERS.map((item) => <button key={item.value} type="button" className={`filterButton ${filter===item.value?'active':''}`} onClick={() => setFilter(item.value)}>{item.label}<span>{counts[item.value]}</span></button>)}<div className="searchBox"><Search size={15}/><input placeholder="Hľadať v poznámkach..." value={search} onChange={(event) => setSearch(event.target.value)}/></div></div>
        {loading ? <div className="notesEmpty">Načítavam poznámky...</div> : filteredNotes.length === 0 ? <div className="notesEmpty">V tomto zozname zatiaľ nie sú žiadne poznámky.</div> : filteredNotes.map((note) => {
          const priority = priorityConfig(note.priority)
          const isEditing = editingId === note.id
          const displayRuns = normalizeNoteRuns(note.content_runs, note.content, note.text_color || 'black')
          const noteIndex = filteredNotes.findIndex((item) => item.id === note.id)
          const canMoveUp = noteIndex > 0 && Boolean(filteredNotes[noteIndex - 1]?.is_pinned) === Boolean(note.is_pinned)
          const canMoveDown = noteIndex < filteredNotes.length - 1 && Boolean(filteredNotes[noteIndex + 1]?.is_pinned) === Boolean(note.is_pinned)
          const isLongNote = note.content.length > 260 || note.content.split('\n').length > 4
          const isExpanded = expandedNoteIds.includes(note.id)
          return <article key={note.id} className={`noteRow ${note.priority} ${note.completed?'noteDone':''}`}><div className="noteLabels"><span className="priorityTag" style={{color:priority.color,background:priority.background}}>{priority.label}</span><span className={`scopeTag ${note.note_scope==='private'?'private':''}`}>{note.note_scope==='private'?'Súkromná':'Firemná'}</span></div>{isEditing?<div className="editArea"><input className="noteTitleInput" value={editingTitle} onChange={(event)=>setEditingTitle(event.target.value)} maxLength={120}/><RichNoteEditor runs={editingRuns} onChange={setEditingRuns} compact/><div className="priorityPicker">{PRIORITIES.map((item)=><button key={item.value} type="button" className="priorityButton" style={{color:item.color,background:editingPriority===item.value?item.background:'#fff'}} onClick={()=>setEditingPriority(item.value)}>{item.label}</button>)}<div className="scopePicker"><button type="button" className={`scopeButton ${editingScope==='company'?'active':''}`} onClick={()=>setEditingScope('company')}>Firemná</button><button type="button" className={`scopeButton ${editingScope==='private'?'active':''}`} onClick={()=>setEditingScope('private')}>Súkromná</button></div></div></div>:<div className="noteBody"><h2 className="noteHeading">{noteTitle(note)}</h2><div className={`noteContent ${isLongNote&&!isExpanded?'collapsed':''}`}>{displayRuns.map((run,index)=><span key={`${note.id}-${index}`} style={{color:({black:'#0f172a',red:'#b91c1c',green:'#15803d',blue:'#1d4ed8'} as const)[run.color]}}>{run.text}</span>)}</div>{isLongNote&&<button type="button" className="noteExpandButton" onClick={()=>setExpandedNoteIds((current)=>isExpanded?current.filter((id)=>id!==note.id):[...current,note.id])}>{isExpanded?<><ChevronUp size={14}/>Zbaliť</>:<><ChevronDown size={14}/>Rozbaliť celú poznámku</>}</button>}</div>}<div className="noteDate">{formatCreatedAt(note.created_at)}{note.updated_at!==note.created_at&&<><br/>upravené</>}</div><div className="noteActions"><button type="button" className="iconButton" title={note.is_pinned?'Odopnúť':'Pripnúť navrch'} style={{color:note.is_pinned?'#4d7c0f':'#334155',background:note.is_pinned?'#ecfccb':'#fff'}} onClick={()=>void togglePinned(note)}><Pin size={15}/></button><button type="button" className="iconButton" title="Posunúť vyššie" disabled={!canMoveUp} onClick={()=>void moveNote(note,'up')}><ArrowUp size={15}/></button><button type="button" className="iconButton" title="Posunúť nižšie" disabled={!canMoveDown} onClick={()=>void moveNote(note,'down')}><ArrowDown size={15}/></button>{isEditing?<><button type="button" className="iconButton" title="Uložiť" disabled={!editingTitle.trim() || !editingText.trim()} onClick={()=>void saveEdit(note)}><Save size={15}/></button><button type="button" className="iconButton" title="Zrušiť" onClick={()=>setEditingId('')}><X size={15}/></button></>:<button type="button" className="iconButton" title="Upraviť" onClick={()=>beginEdit(note)}><Pencil size={15}/></button>}<button type="button" className="doneButton" title={note.completed?'Vrátiť medzi aktívne':'Označiť ako hotové'} onClick={()=>void toggleCompleted(note)}><Check size={14}/>{note.completed?'Vrátiť':'Hotovo'}</button><button type="button" className="iconButton" title="Presunúť do koša" style={{color:'#b91c1c',borderColor:'#fecaca'}} onClick={()=>void deleteNote(note)}><Trash2 size={15}/></button></div></article>
        })}
      </section>
    </div>
  </main>
}
