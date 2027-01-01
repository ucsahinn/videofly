import { queuedIds, reordered } from '../lib/queue'
import type { AddRequest, AddResult, Download, ErrorCode, Settings, Shortcuts, Preset } from '@shared/types'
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
  // listUrl ilk satırla gelir. Listeye ait olmayan kimlikleri de burada bırak.
  if (!item || !unannounced.delete(item.id) || !listUrl || item.group) return
  const t = dict()
  toast(t.options.partOfList, { actions: [{ label: t.toast.getList, run: () => void add({ text: listUrl }) }] })
}

type Duplicate = AddResult['duplicates'][number]

/** Tek bildirim: biten "zaten indirildi", gerisi "zaten listede"; yeniden indirme yalnız bitmişe önerilir. */
export function offerDuplicates(duplicates: Duplicate[], request?: AddRequest): void {
  const [first] = duplicates
  if (!first) return
  const t = dict()
  const { downloads } = useStore.getState()
  const finished = duplicates.filter((d) => {
    const item = downloads[d.existingId]
    return item?.status === 'done' && !item.missing
  })
  // Dosyası silinmiş kayıt da yeniden indirilebilir.
  const again = duplicates.filter((d) => downloads[d.existingId]?.status === 'done')
  const redo = () => void add({ ...request, text: again.map((d) => d.url).join('\n'), allowDuplicate: true })
  const all = finished.length === duplicates.length

  if (duplicates.length === 1) {
    toast(all ? t.toast.duplicate : t.toast.listed, {
      actions: again.length
        ? [...(all ? [{ label: t.toast.open, run: () => void openFile(first.existingId) }] : []), { label: t.toast.again, run: redo }]
        : undefined
    })
    return
  }
  toast(all ? t.toast.duplicates(duplicates.length) : t.toast.listedMany(duplicates.length), {
    actions: again.length
      ? [{ label: again.length === duplicates.length ? t.toast.againAll : t.toast.againDone(again.length), run: redo }]
      : undefined
  })
}

let queued: Duplicate[] = []

/** Arayüz dışından gelenler tek tek bildirilir; art arda gelenler tek bildirimde toplanır. */
export function queueDuplicate(url: string, existingId: string): void {
  if (!queued.length) {
    setTimeout(() => {
      offerDuplicates(queued)
      queued = []
    }, 150)
  }
  queued.push({ url, existingId })
}

export function offerShortcut(): void {
  const key = 'vf-shortcut-offered'
  if (localStorage.getItem(key)) return
  localStorage.setItem(key, '1')
  const t = dict()
  toast(t.toast.shortcut, { sticky: true, actions: [{ label: t.toast.add, run: () => void createShortcut('startMenu') }] })
}

export async function createShortcut(where: keyof Shortcuts): Promise<void> {
  const result = await api().createShortcut(where)
  if (!result.ok) toast(`${dict().errors[result.error.code].what} ${dict().errors[result.error.code].next}`)
}

function failToast(code: ErrorCode): void {
  const error = dict().errors[code]
  toast(`${error.what} ${error.next}`)
}

export async function updateEngine(): Promise<void> {
  const result = await api().updateEngine()
  if (result.ok) toast(dict().settings.updated)
  else failToast(result.error.code)
}

/** Güncelleme durumu 'update' olayıyla gelir; burada yalnız reddedilen çağrı söylenir. */
export async function checkUpdate(): Promise<void> {
  const result = await api().checkAppUpdate()
  if (result.ok) useStore.setState({ update: result.value })
  else failToast(result.error.code)
}

let installing = false

/** Düzenleme ve döküm kapanışta yarıda kesilir, indirme gibi kaldığı yerden sürmez. */
export const editsRunning = (s: ReturnType<typeof useStore.getState>): boolean => s.drafting.length > 0 || Object.values(s.edits).some((job) => job.status === 'running')

/** Dosyanın yeniden doğrulanması ve kurulumun açılması saniyeler sürer: tıklama hemen karşılık bulur. */
export async function installUpdate(): Promise<void> {
  if (installing) return
  const now = useStore.getState()
  if (editsRunning(now)) {
    accepted = now.update?.version
    return void toast(dict().update.afterEdits)
  }
  installing = true
  const starting = dict().update.installing
  toast(starting, { sticky: true })
  try {
    if ((await api().installAppUpdate()).ok) return
    // Dosya doğrulanırken bir düzenleme başladı: o bitince yeniden denenir.
    if (editsRunning(useStore.getState())) {
      installing = false
      accepted = now.update?.version
      useStore.setState((s) => ({ toasts: s.toasts.filter((t) => t.text !== starting) }))
      return void toast(dict().update.afterEdits)
    }
  } catch {
    // IPC bağlantısı kesilirse de düğme yeniden kullanılabilsin.
  }
  installing = false
  useStore.setState((s) => ({ toasts: s.toasts.filter((t) => t.text !== starting) }))
  // Kurulumdan önceki denetim daha yeni sürüm bulduysa o iner; hata değildir.
  const { update } = useStore.getState()
  toast(update?.state === 'downloading' ? dict().update.downloading(update.version ?? '') : dict().update.installFailed)
}

/** Bu açılışta sorulan sürüm: "Sonra" denirse bir sonraki açılışta yeniden sorulur. */
let asked: string | undefined
/** Kullanıcının "yükle" dediği, inmesi beklenen sürüm. */
let accepted: string | undefined

/** Güncelleme durumu ya da açık pencere değişince çağrılır: yeni sürümü sorar, onaylanmışsa inince kurar. */
export function followUpdate(): void {
  const { update, dialog } = useStore.getState()
  if (!update) return
  const busy = !!dialog || editsRunning(useStore.getState())
  const { state, version } = update
  if (accepted) {
    if (state === 'ready') {
      // Açık pencerede yazılan ya da süren düzenleme yarıda kesilmez.
      if (busy) return
      accepted = undefined
      void installUpdate()
    } else if (state === 'available') {
      // İnen dosya bu arada kaybolmuş: onay durduğu için yeniden indirilir.
      void checkUpdate()
    } else if (state === 'error' || state === 'idle') {
      accepted = undefined
      toast(dict().update.other)
    }
    return
  }
  const offered = state === 'available' || state === 'downloading' || state === 'ready'
  // Açık pencerenin üstüne çıkmaz; kapanınca sorulur.
  if (!offered || !version || version === asked || dialog) return
  asked = version
  useStore.setState({ dialog: { type: 'update' } })
}

/** "Sonra": önceden verilmiş onayı da geri alır. */
export function postponeUpdate(): void {
  accepted = undefined
}

export function acceptUpdate(): void {
  useStore.setState({ dialog: null })
  const { update } = useStore.getState()
  if (update?.state === 'ready') return void installUpdate()
  accepted = update?.version
  toast(dict().update.waiting)
  if (update?.state === 'available' || update?.state === 'error') void checkUpdate()
}

/** İlerleme diğer düzenleme işleriyle aynı şeritte görünür. */
export async function transcribe(id: string): Promise<void> {
  try {
    const result = await api().transcribe(id)
    // Olay yanıttan önce gelmiş olabilir: daha yeni durumun üstüne yazılmaz.
    if (result.ok) useStore.setState((s) => ({ edits: { [result.value.id]: result.value, ...s.edits } }))
    else if (result.error.code === 'file_missing') fileFailed(id, result.error.code)
    else if (result.error.code === 'unsupported' || result.error.code === 'unknown') toast(dict().edit.captionsFailed)
    else failToast(result.error.code)
  } catch {
    toast(dict().edit.captionsFailed)
  }
}

export async function runDiagnosis(): Promise<void> {
  if (useStore.getState().diagnosis?.running) return
  useStore.setState({ diagnosis: { running: true, results: [] } })
  try {
    const results = await api().diagnose()
    useStore.setState({ diagnosis: { running: false, results } })
  } catch {
    useStore.setState({ diagnosis: null })
    toast(dict().diagnose.failed)
  }
}

export async function saveReport(): Promise<void> {
  const result = await api().saveReport()
  if (!result.ok) failToast(result.error.code)
  else if (result.value) toast(dict().diagnose.saved)
}

export async function copyReport(): Promise<void> {
  const result = await api().copyReport()
  if (result.ok) toast(dict().diagnose.copied)
  else failToast(result.error.code)
}

export function clearLogs(): void {
  const t = dict()
  const run = async () => {
    const result = await api().clearLogs()
    if (result.ok) toast(t.diagnose.cleared)
    else failToast(result.error.code)
  }
  useStore.setState({
    dialog: { type: 'confirm', title: t.diagnose.clearTitle, body: t.diagnose.clearBody, action: t.diagnose.clear, run: () => void run() }
  })
}

export async function reorder(ids: string[], before: string | null): Promise<void> {
  try {
    await api().reorder(ids, before)
  } catch {
    return void toast(dict().subs.operationFailed)
  }
  useStore.setState((s) => {
    const downloads = reordered(s.downloads, ids, before)
    return { downloads, announcement: dict().row.queuePosition(queuedIds(downloads).indexOf(ids[0]!) + 1) }
  })
}

let seenQueue: NonNullable<AddResult['seen']> = []

/** Pano ve site penceresinden gelenler: art arda gelenler tek bildirimde toplanır. */
export function queueSeen(item: NonNullable<AddResult['seen']>[number]): void {
  if (!seenQueue.length) {
    setTimeout(() => {
      offerSeen(seenQueue, { text: '' })
      seenQueue = []
    }, 150)
  }
  seenQueue.push(item)
}

function offerSeen(seen: NonNullable<AddResult['seen']>, request: AddRequest): void {
  const [first] = seen
  if (!first) return
  const t = dict()
  const redo = () => void add({ ...request, text: seen.map((item) => item.url).join('\n'), allowDuplicate: true })
  const text = seen.length === 1 ? t.toast.seen(first.title, new Date(first.at).toLocaleDateString(useStore.getState().settings.language)) : t.toast.seenMany(seen.length)
  toast(text, { actions: [{ label: t.toast.anyway, run: redo }], sticky: true })
}

export function reportAdd(result: AddResult, request: AddRequest): void {
  const t = dict()
  const { downloads } = useStore.getState()
  for (const id of result.added) {
    unannounced.add(id)
    offerList(downloads[id])
  }
  offerDuplicates(result.duplicates, request)
  offerSeen(result.seen ?? [], request)
  if (result.invalid) toast(t.link.invalid(result.invalid))
  if (result.added.length) {
    useStore.setState((s) => ({ announcement: t.link.added(result.added.length), list: { ...s.list, state: 'all', kind: 'all', query: '' } }))
  }
}

export async function add(request: AddRequest): Promise<AddResult> {
  let result: AddResult
  try {
    result = await api().add(request)
  } catch {
    toast(dict().link.addFailed)
    return { added: [], duplicates: [], invalid: 0 }
  }
  reportAdd(result, request)
  return result
}

/** Yapıştırma ve sürükle-bırak: bağlantı varsa hemen indirir, yoksa arama alanına koyar. */
export function takeText(text: string): void {
  const links = extractLinks(text)
  if (useStore.getState().view === 'research') {
    const query = links[0] ?? text.trim().slice(0, 200)
    // research.ts bu dosyayı kullandığı için döngü olmasın diye geç yüklenir.
    if (query) void import('./research').then((m) => m.runResearch(query))
  } else if (links.length) {
    useStore.setState({ view: 'downloads', field: '', search: null })
    void add({ text: links.join('\n') })
  } else if (text.trim()) {
    useStore.setState({ view: 'downloads', field: text.trim().slice(0, 200) })
  }
}

function fileFailed(id: string, code: ErrorCode): void {
  const t = dict()
  toast(t.errors[code].what, code === 'file_missing' ? { actions: [{ label: t.toast.again, run: () => void api().retry([id]) }] } : {})
}

export async function openFile(id: string): Promise<void> {
  const result = await api().openFile(id)
  if (!result.ok) fileFailed(id, result.error.code)
}

export async function showInFolder(id: string): Promise<void> {
  const result = await api().showInFolder(id)
  if (!result.ok) fileFailed(id, result.error.code)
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
