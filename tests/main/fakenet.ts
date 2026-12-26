import { EventEmitter } from 'node:events'
import { request as httpRequest, type ClientRequest } from 'node:http'

/** electron net.request'in testlerde kullanılan kadarı, node:http üzerinde: gerçek fetchBuffer sınanır. */
export function fakeNetRequest(options: { url: string; method?: string; redirect?: string }) {
  const emitter = new EventEmitter()
  const headers: Record<string, string> = {}
  let current: ClientRequest | undefined
  let aborted = false
  const go = (url: string): void => {
    current = httpRequest(url, { method: options.method ?? 'GET', headers }, (res) => {
      if (res.statusCode! >= 300 && res.statusCode! < 400 && res.headers.location) {
        res.resume()
        const next = new URL(res.headers.location, url).toString()
        let follow = options.redirect !== 'manual'
        const request = emitter as EventEmitter & { followRedirect?: () => void }
        request.followRedirect = () => void (follow = true)
        emitter.emit('redirect', res.statusCode, options.method ?? 'GET', next)
        if (follow && !aborted) go(next)
        return
      }
      const response = Object.assign(new EventEmitter(), { statusCode: res.statusCode! })
      emitter.emit('response', response)
      res.on('data', (chunk) => response.emit('data', chunk))
      res.on('end', () => response.emit(res.complete ? 'end' : 'aborted'))
      res.on('aborted', () => response.emit('aborted'))
      res.on('error', (e) => response.emit('error', e))
    })
    current.on('error', (e) => !aborted && emitter.emit('error', e))
    current.end()
  }
  return Object.assign(emitter, {
    setHeader: (name: string, value: string) => void (headers[name] = value),
    end: () => go(options.url),
    abort: () => {
      aborted = true
      current?.destroy()
    },
    followRedirect: () => undefined as void
  })
}
