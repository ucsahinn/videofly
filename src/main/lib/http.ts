import { net, type Session } from 'electron'
import type { ProxyAuth } from './proxy'

export interface FetchOptions {
  session?: Session
  referer?: string
  maxBytes: number
  timeoutMs: number
  proxyAuth?: ProxyAuth
  /** Her yönlendirme buradan geçer; verilmezse yönlendirme reddedilir (GitHub indirmeleri gibi yönlenen isteklerde verilmeli). */
  allowRedirect?: (url: string) => boolean
  method?: 'GET' | 'HEAD'
  headers?: Record<string, string>
  priority?: 'idle' | 'lowest' | 'medium'
  signal?: AbortSignal
  /** Verilirse gövde bellekte toplanmaz, parça parça buraya yazılır. */
  sink?: (chunk: Buffer) => void
  /** Oturum çerezleri yalnız istenirse gider (Instagram profil listesi). */
  useSessionCookies?: boolean
  /** Süre sınırı bütün istek için değil, veri gelmeyen süre içindir (büyük indirme). */
  idle?: boolean
}

/** net.fetch vekil kimliği soramadığı için net.request kullanılır. Ağ hatasında reddeder. */
export function fetchBuffer(url: string, options: FetchOptions): Promise<{ status: number; data: Buffer; headers: Record<string, string | string[]> }> {
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) return reject(new Error('request aborted'))
    const request = net.request({
      url,
      ...(options.session ? { session: options.session } : {}),
      ...(options.method ? { method: options.method } : {}),
      ...(options.priority ? { priority: options.priority } : {}),
      useSessionCookies: options.useSessionCookies === true,
      referrerPolicy: 'unsafe-url',
      ...(options.allowRedirect ? { redirect: 'manual' as const } : {})
    })
    if (options.referer) request.setHeader('Referer', options.referer)
    for (const [name, value] of Object.entries(options.headers ?? {})) request.setHeader(name, value)
    let settled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const done = (): boolean => {
      if (settled) return false
      settled = true
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', cancel)
      return true
    }
    const fail = (error: unknown) => {
      if (!done()) return
      request.abort()
      reject(error instanceof Error ? error : new Error(String(error)))
    }
    const cancel = () => fail(new Error('request aborted'))
    const arm = () => {
      clearTimeout(timer)
      timer = setTimeout(() => fail(new Error('request aborted (timeout)')), options.timeoutMs)
    }
    options.signal?.addEventListener('abort', cancel, { once: true })
    arm()
    request.on('redirect', (_status, _method, next) => {
      // followRedirect eşzamanlı çağrılmazsa istek iptal olur.
      if (options.allowRedirect?.(next)) request.followRedirect()
      else fail(new Error('redirect refused'))
    })
    let asked = false
    request.on('login', (info, callback) => {
      if (info.isProxy && options.proxyAuth && !asked) callback(options.proxyAuth.username, options.proxyAuth.password)
      else callback()
      asked = true
    })
    request.on('response', (response) => {
      const chunks: Buffer[] = []
      let length = 0
      response.on('data', (chunk: Buffer) => {
        if (settled) return
        length += chunk.length
        if (length > options.maxBytes) return fail(new Error('request aborted (size limit)'))
        try {
          if (options.sink) options.sink(chunk)
          else chunks.push(chunk)
        } catch (e) {
          return fail(e)
        }
        if (options.idle) arm()
      })
      response.on('aborted', () => fail(new Error('network connection interrupted')))
      response.on('error', (e: Error) => fail(e))
      response.on('end', () => {
        if (done()) resolve({ status: response.statusCode, data: Buffer.concat(chunks), headers: response.headers ?? {} })
      })
    })
    request.on('error', (e) => fail(e))
    request.on('abort', () => fail(new Error('request aborted')))
    request.end()
  })
}
