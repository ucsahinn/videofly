import { net, type Session } from 'electron'
import type { ProxyAuth } from './proxy'

export interface FetchOptions {
  session?: Session
  referer?: string
  maxBytes: number
  timeoutMs: number
  proxyAuth?: ProxyAuth
  /** Verilirse her yönlendirme buradan geçer. */
  allowRedirect?: (url: string) => boolean
}

/** net.fetch vekil kimliği soramadığı için net.request kullanılır. Ağ hatasında reddeder. */
export function fetchBuffer(url: string, options: FetchOptions): Promise<{ status: number; data: Buffer }> {
  return new Promise((resolve, reject) => {
    const request = net.request({
      url,
      ...(options.session ? { session: options.session } : {}),
      useSessionCookies: false,
      referrerPolicy: 'unsafe-url',
      ...(options.allowRedirect ? { redirect: 'manual' as const } : {})
    })
    if (options.referer) request.setHeader('Referer', options.referer)
    const timer = setTimeout(() => request.abort(), options.timeoutMs)
    const fail = (message: string) => {
      clearTimeout(timer)
      reject(new Error(message))
    }
    request.on('redirect', (_status, _method, next) => {
      // followRedirect eşzamanlı çağrılmazsa istek iptal olur.
      if (options.allowRedirect?.(next)) request.followRedirect()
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
        length += chunk.length
        if (length > options.maxBytes) request.abort()
        else chunks.push(chunk)
      })
      response.on('end', () => {
        clearTimeout(timer)
        resolve({ status: response.statusCode, data: Buffer.concat(chunks) })
      })
    })
    request.on('error', (e) => fail(e.message))
    request.on('abort', () => fail('request aborted (timeout or size limit)'))
    request.end()
  })
}
