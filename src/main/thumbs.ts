import { createHash } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { net, protocol, session } from 'electron'
import { parseHttpUrl } from './lib/urls'

export const THUMB_SCHEME = 'vf-thumb'
const MAX_BYTES = 5_000_000

export function imageType(data: Buffer): string | null {
  if (data[0] === 0xff && data[1] === 0xd8) return 'image/jpeg'
  if (data.subarray(1, 4).toString() === 'PNG') return 'image/png'
  if (data.subarray(0, 4).toString() === 'RIFF' && data.subarray(8, 12).toString() === 'WEBP') return 'image/webp'
  if (data.subarray(0, 3).toString() === 'GIF') return 'image/gif'
  if (data.subarray(4, 12).toString() === 'ftypavif') return 'image/avif'
  return null
}

export class Thumbs {
  private sources = new Map<string, { url: string; referer: string }>()
  private loading = new Map<string, Promise<Buffer | null>>()

  constructor(private readonly dir: string) {}

  private get session() {
    return session.fromPartition('thumbs')
  }

  setProxy(proxy: string): Promise<void> {
    return this.session.setProxy(proxy ? { proxyRules: proxy } : { mode: 'system' })
  }

  register = (url: string, referer: string): string => {
    if (!parseHttpUrl(url)) return ''
    const key = createHash('sha1').update(url).digest('hex')
    this.sources.set(key, { url, referer })
    return `${THUMB_SCHEME}://c/${key}`
  }

  prefetch = (thumb: string): void => {
    const key = thumb.split('/').at(-1)
    if (key) void this.load(key)
  }

  private fetch(url: string, referer: string): Promise<Buffer | null> {
    return new Promise((resolve) => {
      const request = net.request({ url, session: this.session, useSessionCookies: false, referrerPolicy: 'unsafe-url' })
      // Instagram gibi CDN'ler Referer ister.
      request.setHeader('Referer', new URL(referer).origin + '/')
      const timer = setTimeout(() => request.abort(), 20_000)
      const done = (value: Buffer | null) => {
        clearTimeout(timer)
        resolve(value)
      }
      request.on('response', (response) => {
        const chunks: Buffer[] = []
        let length = 0
        response.on('data', (chunk: Buffer) => {
          length += chunk.length
          if (length > MAX_BYTES) request.abort()
          else chunks.push(chunk)
        })
        response.on('end', () => done(response.statusCode === 200 ? Buffer.concat(chunks) : null))
      })
      request.on('error', () => done(null))
      request.on('abort', () => done(null))
      request.end()
    })
  }

  /** Yalnız önbellekteki ya da ana sürecin kaydettiği görseller verilir. */
  private load(key: string): Promise<Buffer | null> {
    if (!/^[a-f0-9]{40}$/.test(key)) return Promise.resolve(null)
    const running = this.loading.get(key)
    if (running) return running
    const file = join(this.dir, key)
    const task = readFile(file)
      .catch(async () => {
        const source = this.sources.get(key)
        if (!source) return null
        const data = await this.fetch(source.url, source.referer)
        if (!data || !imageType(data)) return null
        await mkdir(this.dir, { recursive: true })
        await writeFile(`${file}.tmp`, data)
        await rename(`${file}.tmp`, file)
        return data
      })
      .catch(() => null)
      .finally(() => this.loading.delete(key))
    this.loading.set(key, task)
    return task
  }

  serve(): void {
    protocol.handle(THUMB_SCHEME, async (request) => {
      const data = await this.load(new URL(request.url).pathname.slice(1))
      const type = data && imageType(data)
      if (!data || !type) return new Response(null, { status: 404 })
      return new Response(new Uint8Array(data), { headers: { 'content-type': type, 'cache-control': 'max-age=86400' } })
    })
  }
}
