import type { AddRequest, AddResult, Download, Settings, Preset } from '@shared/types'
import { api } from '../api'
import { dictionaries } from '../i18n'
import { ACTIVE } from '../lib/list'
import { extractLinks } from '../lib/links'
import { onItemChange, useStore, type Toast } from './store'

export const dict = () => dictionaries[useStore.getState().settings.language]

let toastId = 0

export function toast(text: string, options: Omit<Toast, 'id' | 'text'> = {}): void {
  const next = { id: ++toastId, text, ...options }
  // Aynı metin yığılmasın.
  useStore.setState((s) => ({ toasts: [...s.toasts.filter((t) => t.text !== text).slice(-2), next] }))
}

export function dismissToast(id: number): void {
  useStore.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
}

/** Bu oturumda eklenen ve bir listenin de parçası olduğu henüz söylenmemiş indirmeler. */
const unannounced = new Set<string>()

export function offerList(item: Download | undefined): void {
  const listUrl = item?.listUrl
  if (!item || !listUrl || item.group || !unannounced.delete(item.id)) return
  const t = dict()
  toast(t.options.partOfList, { actions: [{ label: t.toast.getList, run: () => void add({ text: listUrl }) }] })
}

export function offerDuplicate(url: string, existingId: string, request?: AddRequest): void {
  const t = dict()
  toast(t.toast.duplicate, {
    actions: [
      { label: t.toast.open, run: () => void openFile(existingId) },
      { label: t.toast.again, run: () => void add({ ...request, text: url, allowDuplicate: true }) }
    ]
  })
}

export function reportAdd(result: AddResult, request: AddRequest): void {
  const t = dict()
  for (const id of result.added) {
    unannounced.add(id)
    offerList(useStore.getState().downloads[id])
  }
  for (const { url, existingId } of result.duplicates) offerDuplicate(url, existingId, request)
  if (result.invalid) toast(t.link.invalid(result.invalid))
  if (result.added.length) {
    useStore.setState((s) => ({ announcement: t.link.added(result.added.length), list: { ...s.list, state: 'all', kind: 'all', query: '' } }))
  }
}

export async function add(request: AddRequest): Promise<AddResult> {
  const result = await api().add(request)
  reportAdd(result, request)
  return result
}

/** Yapıştırma ve sürükle-bırak: bağlantı varsa hemen indirir, yoksa arama alanına koyar. */
export function takeText(text: string): void {
  const links = extractLinks(text)
  if (links.length) {
    useStore.setState({ view: 'downloads', field: '', search: null })
    void add({ text: links.join('\n') })
  } else if (text.trim()) {
    useStore.setState({ view: 'downloads', field: text.trim().slice(0, 200) })
  }
}

export async function openFile(id: string): Promise<void> {
  const result = await api().openFile(id)
  if (!result.ok) toast(dict().errors[result.error.code].what)
}

export async function showInFolder(id: string): Promise<void> {
  const result = await api().showInFolder(id)
  if (!result.ok) toast(dict().errors[result.error.code].what)
}

export async function updateSettings(patch: Partial<Settings>): Promise<void> {
  // Arayüz beklemeden güncellenir, ana sürecin yanıtı son sözü söyler.
  useStore.setState((s) => ({ settings: { ...s.settings, ...patch } }))
  useStore.setState({ settings: await api().updateSettings(patch) })
}

export function updatePreset(patch: Partial<Preset>): void {
  void updateSettings({ preset: { ...useStore.getState().settings.preset, ...patch } })
}

export async function pickDefaultFolder(): Promise<void> {
  const folder = await api().pickFolder()
  if (folder) await updateSettings({ folder })
}

/** Kayıtları listeden kaldırır; inen dosyalara dokunmaz. */
export function removeRecords(ids: string[]): void {
  const { downloads } = useStore.getState()
  const kept = ids.filter((id) => downloads[id]?.status === 'done' && !downloads[id]?.missing).length
  void api().remove(ids, false)
  toast(dict().toast.removed(ids.length, kept))
}

export function removeItems(ids: string[]): void {
  if (!ids.length) return
  const { downloads } = useStore.getState()
  const items = ids.flatMap((id) => downloads[id] ?? [])
  const unfinished = items.filter((i) => i.status !== 'choose' && ACTIVE.includes(i.status)).length
  // Onay metni için: biten dosya kalır, bitmeyenin (hatalı dahil) yarım verisi silinir.
  const finished = items.filter((i) => i.status === 'done').length
  const partial = items.filter((i) => i.status !== 'done' && i.status !== 'choose').length
  if (ids.length === 1 && !unfinished) {
    removeRecords(ids)
    return
  }
  const t = dict()
  const stopping = unfinished === ids.length
  useStore.setState({
    dialog: {
      type: 'confirm',
      title: stopping ? t.confirm.stopTitle(unfinished) : t.confirm.removeTitle(ids.length),
      body: t.confirm.removeBody(finished, partial),
      action: unfinished ? t.confirm.stopOk : t.confirm.removeOk,
      run: () => void api().remove(ids, false)
    }
  })
}

export function deleteFiles(ids: string[]): void {
  const t = dict()
  useStore.setState({
    dialog: { type: 'confirm', title: t.confirm.deleteTitle(ids.length), body: t.confirm.deleteBody, action: t.confirm.deleteOk, run: () => void api().remove(ids, true) }
  })
}

/** 'choose' satırı hazır olana kadar bekler; hata olursa false döner. */
export function whenChoosable(id: string): Promise<boolean> {
  const check = (item: Download | undefined) => (item?.status === 'choose' ? true : item?.status === 'error' ? false : null)
  const now = check(useStore.getState().downloads[id])
  if (now !== null) return Promise.resolve(now)
  return new Promise((resolve) => {
    const stop = onItemChange((item) => {
      const result = item.id === id ? check(item) : null
      if (result === null) return
      stop()
      resolve(result)
    })
  })
}
