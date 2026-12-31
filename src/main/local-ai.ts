/**
 * Bu bilgisayardaki model sunucuları: Ollama (11434) ve LM Studio (1234).
 * node:http vekil kullanmaz ve yönlendirme izlemez; adresler sabit 127.0.0.1'dir. Arayüz istemeden bağlanılmaz.
 */
import { request } from 'node:http'
import type { ErrorCode, LocalModel, Result } from '@shared/types'
import { isObject } from './settings'

export const PROMPT_LIMIT = 100_000
const PROBE_MS = 1_500
const ANSWER_MS = 10 * 60_000
/** Düşünmesi kapatılamayan model sonsuza dek düşünmesin; yanıtlarımız kısadır. */
const ANSWER_TOKENS = 4096
const MAX_BYTES = 4_000_000
/** Türkçede birim başına yaklaşık 2,5 karakter; yanıta da yer kalır. */
const contextFor = (prompt: string): number => Math.ceil(prompt.length / 2.5) + ANSWER_TOKENS

export interface LocalAiOptions {
  /** Testler sahte sunucu verir. */
  ollama?: string
  lmstudio?: string
  probeMs?: number
  answerMs?: number
  maxBytes?: number
}

type Server = LocalModel['server']

const fail = (code: ErrorCode, detail: string): { ok: false; error: { code: ErrorCode; detail: string } } => ({ ok: false, error: { code, detail } })
const rows = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(isObject) : [])

/** Buluta aktaran ve yalnız gömme yapan modeller listelenmez. */
function usable(name: string, raw: Record<string, unknown>): boolean {
  if (!name || name.length > 300) return false
  if (raw.remote_host || raw.remote_model || /cloud$/i.test(name)) return false
  const capabilities = Array.isArray(raw.capabilities) ? raw.capabilities : []
  if (capabilities.includes('embedding') && !capabilities.includes('completion')) return false
  const family = isObject(raw.details) ? String(raw.details.family ?? '') : ''
  return !/embed/i.test(name) && !/bert/i.test(family)
}

/** Düşünme blokları yanıttan sayılmaz; açılışı şablonda kalan ya da yarıda biten blok da atılır. */
export function stripThinking(text: string): string {
  let out = ''
  let open = false
  let last = 0
  for (const tag of text.matchAll(/<\/?think>/gi)) {
    const closing = tag[0][1] === '/'
    if (closing && !open) out = ''
    else if (!closing && !open) out += text.slice(last, tag.index)
    open = !closing
    last = tag.index + tag[0].length
  }
  return (open ? out : out + text.slice(last)).trim()
}

export class LocalAi {
  private readonly bases: Record<Server, string>
  private listed = new Map<string, { server: Server; name: string }>()
  private current?: AbortController

  constructor(private readonly options: LocalAiOptions = {}) {
    this.bases = { ollama: options.ollama ?? 'http://127.0.0.1:11434', lmstudio: options.lmstudio ?? 'http://127.0.0.1:1234' }
  }

  private json(url: string, signal: AbortSignal, body?: unknown): Promise<unknown> {
    const max = this.options.maxBytes ?? MAX_BYTES
    const payload = body === undefined ? undefined : JSON.stringify(body)
    return new Promise((resolve, reject) => {
      const req = request(url, {
        method: payload === undefined ? 'GET' : 'POST',
        agent: false,
        signal,
        headers: payload === undefined ? {} : { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
      }, (res) => {
        const chunks: Buffer[] = []
        let size = 0
        res.on('error', reject)
        res.on('data', (chunk: Buffer) => {
          size += chunk.length
          if (size <= max) return void chunks.push(chunk)
          reject(new Error('yanıt çok büyük'))
          req.destroy()
        })
        res.on('end', () => {
          if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode}`))
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
          } catch {
            reject(new Error('yanıt okunamadı'))
          }
        })
      })
      req.on('error', reject)
      req.end(payload)
    })
  }

  private async list(server: Server): Promise<LocalModel[]> {
    try {
      const signal = AbortSignal.timeout(this.options.probeMs ?? PROBE_MS)
      const data = await this.json(`${this.bases[server]}${server === 'ollama' ? '/api/tags' : '/v1/models'}`, signal)
      if (!isObject(data)) return []
      return rows(server === 'ollama' ? data.models : data.data).flatMap((raw) => {
        const value = server === 'ollama' ? raw.name ?? raw.model : raw.id
        const name = typeof value === 'string' ? value : ''
        return usable(name, raw) ? [{ id: `${server}:${name}`, name, server }] : []
      })
    } catch {
      // Sunucu çalışmıyor.
      return []
    }
  }

  /** Modelin bağlam sınırı. Bilinmiyorsa undefined; LM Studio'da yalnız yüklü modelinki kesindir. */
  private async context({ server, name }: { server: Server; name: string }, signal: AbortSignal): Promise<number | undefined> {
    try {
      const limited = AbortSignal.any([signal, AbortSignal.timeout(this.options.probeMs ?? PROBE_MS)])
      if (server === 'ollama') {
        const data = await this.json(`${this.bases.ollama}/api/show`, limited, { model: name })
        const info = isObject(data) && isObject(data.model_info) ? data.model_info : {}
        const value = Object.entries(info).find(([key]) => key.endsWith('.context_length'))?.[1]
        return typeof value === 'number' ? value : undefined
      }
      const data = await this.json(`${this.bases.lmstudio}/api/v1/models`, limited)
      const loaded = rows(isObject(data) ? data.models : undefined)
        .flatMap((m) => rows(m.loaded_instances).filter((i) => i.id === name || m.key === name))
        .flatMap((i) => (isObject(i.config) && typeof i.config.context_length === 'number' ? [i.config.context_length] : []))
      return loaded.length ? Math.min(...loaded) : undefined
    } catch {
      return undefined
    }
  }

  async models(): Promise<Result<LocalModel[]>> {
    const found = (await Promise.all([this.list('ollama'), this.list('lmstudio')])).flat()
    this.listed = new Map(found.map((m) => [m.id, { server: m.server, name: m.name }]))
    return { ok: true, value: found }
  }

  async ask(modelId: unknown, prompt: unknown): Promise<Result<string>> {
    this.stop()
    if (typeof prompt !== 'string' || !prompt.trim()) return fail('unknown', 'aborted')
    if (prompt.length > PROMPT_LIMIT) return fail('unsupported', 'Metin çok uzun')
    const model = typeof modelId === 'string' ? this.listed.get(modelId) : undefined
    if (!model) return fail('unavailable', 'Model bulunamadı')
    const controller = (this.current = new AbortController())
    const timeout = AbortSignal.timeout(this.options.answerMs ?? ANSWER_MS)
    const path = model.server === 'ollama' ? '/api/chat' : '/v1/chat/completions'
    try {
      // Sığmayan metni sunucu sessizce kırpabilir: yarım metne dayanan yanıt yerine hata verilir.
      const need = contextFor(prompt)
      const limit = await this.context(model, controller.signal)
      if (controller.signal.aborted) return fail('unknown', 'aborted')
      if (limit !== undefined && limit < need) return fail('unsupported', 'Metin bu modele sığmıyor')
      const data = await this.json(`${this.bases[model.server]}${path}`, AbortSignal.any([controller.signal, timeout]), {
        model: model.name, messages: [{ role: 'user', content: prompt }], stream: false,
        // Ollama'nın varsayılanı çoğu bilgisayarda 4096'dır.
        ...(model.server === 'ollama' ? { truncate: false, think: false, options: { num_ctx: need, num_predict: ANSWER_TOKENS } } : { max_tokens: ANSWER_TOKENS })
      })
      if (controller.signal.aborted) return fail('unknown', 'aborted')
      const message = !isObject(data) ? undefined : model.server === 'ollama' ? data.message : rows(data.choices)[0]?.message
      const answer = isObject(message) && typeof message.content === 'string' ? stripThinking(message.content) : ''
      return answer ? { ok: true, value: answer } : fail('unavailable', 'Model yanıtı bitiremedi')
    } catch (e) {
      if (controller.signal.aborted) return fail('unknown', 'aborted')
      if (timeout.aborted) return fail('network', 'Model zamanında yanıt vermedi')
      return fail('network', e instanceof Error ? e.message.slice(0, 200) : 'bağlantı kurulamadı')
    } finally {
      if (this.current === controller) this.current = undefined
    }
  }

  stop(): void {
    this.current?.abort()
    this.current = undefined
  }
}
