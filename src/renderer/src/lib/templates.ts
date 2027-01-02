/** Kayıtlı açıklama ve etiket şablonları: yalnız bu bilgisayarda, localStorage'da. */
import { fold } from '@shared/insights'

export type TemplateKind = 'description' | 'tags'
export interface Template { id: string; kind: TemplateKind; name: string; text: string }

export const TEMPLATE_KEY = 'videofly.templates'
/** Her tür için en çok kayıt. */
export const TEMPLATE_LIMIT = 20
export const NAME_MAX = 60
export const TEXT_MAX: Record<TemplateKind, number> = { description: 5000, tags: 2000 }

type Store = Pick<Storage, 'getItem' | 'setItem'>

function valid(value: unknown): value is Template {
  if (!value || typeof value !== 'object') return false
  const { id, kind, name, text } = value as Partial<Record<keyof Template, unknown>>
  return (
    typeof id === 'string' && !!id && (kind === 'description' || kind === 'tags') &&
    typeof name === 'string' && !!name.trim() && name.length <= NAME_MAX &&
    typeof text === 'string' && !!text.trim() && text.length <= TEXT_MAX[kind]
  )
}

/** damaged: kayıtta okunamayan bir şey var. */
export function parseTemplates(raw: string | null): { list: Template[]; damaged: boolean } {
  if (raw === null) return { list: [], damaged: false }
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return { list: [], damaged: true }
  }
  if (!Array.isArray(data)) return { list: [], damaged: true }
  const list: Template[] = []
  for (const entry of data) {
    if (valid(entry) && !list.some((t) => t.id === entry.id) && list.filter((t) => t.kind === entry.kind).length < TEMPLATE_LIMIT) {
      list.push({ id: entry.id, kind: entry.kind, name: entry.name, text: entry.text })
    }
  }
  return { list, damaged: list.length !== data.length }
}

export function loadTemplates(store: () => Store): { list: Template[]; damaged: boolean; failed: boolean } {
  try {
    return { ...parseTemplates(store().getItem(TEMPLATE_KEY)), failed: false }
  } catch {
    return { list: [], damaged: false, failed: true }
  }
}

export type TemplateError = 'name' | 'text' | 'exists' | 'full' | 'store'
export type TemplateResult = { ok: true; list: Template[] } | { ok: false; error: TemplateError }

/** Her işlem güncel kaydı okur: iki alanın listesi birbirinin üstüne yazmaz. */
function change(store: () => Store, edit: (list: Template[]) => Template[] | TemplateError): TemplateResult {
  const now = loadTemplates(store)
  if (now.failed) return { ok: false, error: 'store' }
  const next = edit(now.list)
  if (typeof next === 'string') return { ok: false, error: next }
  try {
    store().setItem(TEMPLATE_KEY, JSON.stringify(next))
  } catch {
    return { ok: false, error: 'store' }
  }
  return { ok: true, list: next }
}

export function addTemplate(store: () => Store, template: Template): TemplateResult {
  const name = template.name.trim().slice(0, NAME_MAX)
  return change(store, (list) => {
    if (!name) return 'name'
    if (!template.text.trim() || template.text.length > TEXT_MAX[template.kind]) return 'text'
    const same = list.filter((t) => t.kind === template.kind)
    if (same.some((t) => fold(t.name) === fold(name))) return 'exists'
    if (same.length >= TEMPLATE_LIMIT) return 'full'
    return [...list, { ...template, name }]
  })
}

export const removeTemplate = (store: () => Store, id: string): TemplateResult => change(store, (list) => list.filter((t) => t.id !== id))

/** Silineni eski yerine koyar. */
export const restoreTemplate = (store: () => Store, template: Template, at: number): TemplateResult =>
  change(store, (list) => {
    if (list.some((t) => t.id === template.id)) return list
    if (list.filter((t) => t.kind === template.kind).length >= TEMPLATE_LIMIT) return 'full'
    return [...list.slice(0, at), template, ...list.slice(at)]
  })

/** Alandaki metin silinmez, şablon sonuna eklenir. Alanın sınırı aşılırsa undefined. */
export function insertTemplate(kind: TemplateKind, current: string, text: string): string | undefined {
  const base = kind === 'tags' ? current.replace(/[,\s]+$/, '') : current.replace(/\s+$/, '')
  const next = base ? `${base}${kind === 'tags' ? ', ' : '\n\n'}${text}` : text
  return next.length <= TEXT_MAX[kind] ? next : undefined
}
