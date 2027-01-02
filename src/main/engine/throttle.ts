/**
 * Toplam hız sınırı: yt-dlp ve FFmpeg bu yerel vekilden geçer, gelen bütün veri tek kovadan
 * akar. `--limit-rate` iş ve parça başınadır, çalışan işe de sonradan uygulanamaz.
 * Kullanıcının vekili varsa ona zincirlenir; desteklenmeyen tür için `route` boş döner.
 */
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import net from 'node:net'
import type { Duplex } from 'node:stream'
import { pipeline, Transform } from 'node:stream'
import tls from 'node:tls'

class Bucket {
  private rate = 0
  private next = 0

  setRate(bytesPerSecond: number): void {
    this.rate = bytesPerSecond
    this.next = 0
  }

  /** Canlı değişikliğe çabuk uyulsun diye parçalar küçük tutulur. */
  chunk(): number {
    return this.rate ? Math.max(1024, Math.min(16_384, Math.floor(this.rate / 16))) : 65_536
  }

  take(bytes: number): Promise<void> | undefined {
    if (!this.rate) return
    const now = performance.now()
    const start = Math.max(this.next, now - 100)
    this.next = start + (bytes / this.rate) * 1000
    if (this.next > now) return new Promise((done) => setTimeout(done, this.next - now))
  }
}

/** Bozuk % kaçışı ana süreci düşürmesin: olduğu gibi gönderilir. */
const decode = (value: string): string => {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}
const basic = (user: string, password: string): string => `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`
const credentials = (url: URL): string | undefined =>
  url.username || url.password ? basic(decode(url.username), decode(url.password)) : undefined
const hostOf = (url: URL): string => url.hostname.replace(/^\[|\]$/g, '')

const SUPPORTED = /^(https?|socks5h?):$/

async function connected(socket: net.Socket, event = 'connect'): Promise<net.Socket> {
  // Kalıcı dinleyici baştan: el sıkışma sırasındaki ECONNRESET ana süreçte yakalanmamış hata olmasın.
  socket.on('error', () => socket.destroy())
  await once(socket, event)
  return socket
}

/** Tam `length` bayt okur; fazlası akışta kalır. */
function read(socket: net.Socket, length: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const done = (): void => {
      socket.off('readable', attempt)
      socket.off('close', failed)
    }
    const failed = (): void => {
      done()
      reject(new Error('SOCKS bağlantısı kapandı'))
    }
    const attempt = (): void => {
      const data = socket.read(length) as Buffer | null
      if (data === null) return
      done()
      if (data.length < length) reject(new Error('SOCKS yanıtı eksik'))
      else resolve(data)
    }
    socket.on('readable', attempt)
    socket.on('close', failed)
    attempt()
  })
}

async function socks5(proxy: URL, host: string, port: number): Promise<net.Socket> {
  const socket = await connected(net.connect(Number(proxy.port || 1080), hostOf(proxy)))
  try {
    const user = Buffer.from(decode(proxy.username))
    const password = Buffer.from(decode(proxy.password))
    const name = Buffer.from(host)
    // SOCKS uzunlukları tek bayttır.
    if (name.length > 255 || user.length > 255 || password.length > 255) throw new Error('SOCKS için ad çok uzun')
    socket.write(Buffer.from(user.length ? [5, 2, 0, 2] : [5, 1, 0]))
    const [, method] = await read(socket, 2)
    if (method === 2 && user.length) {
      socket.write(Buffer.concat([Buffer.from([1, user.length]), user, Buffer.from([password.length]), password]))
      if ((await read(socket, 2))[1] !== 0) throw new Error('SOCKS kimliği reddedildi')
    } else if (method !== 0) throw new Error('SOCKS kimlik yöntemi kabul edilmedi')
    socket.write(Buffer.concat([Buffer.from([5, 1, 0, 3, name.length]), name, Buffer.from([port >> 8, port & 255])]))
    const head = await read(socket, 4)
    if (head[1] !== 0) throw new Error(`SOCKS bağlantısı reddedildi (${head[1]})`)
    const rest = head[3] === 1 ? 4 : head[3] === 4 ? 16 : (await read(socket, 1))[0]!
    await read(socket, rest + 2)
    return socket
  } catch (e) {
    socket.destroy()
    throw e
  }
}

/** Hedefe ham bir tünel: doğrudan ya da kullanıcının vekili üzerinden. */
async function tunnel(upstream: string, host: string, port: number): Promise<net.Socket> {
  if (!upstream) return connected(net.connect(port, host))
  const proxy = new URL(upstream)
  if (proxy.protocol.startsWith('socks')) return socks5(proxy, host, port)
  const secure = proxy.protocol === 'https:'
  const address = { host: hostOf(proxy), port: Number(proxy.port || (secure ? 443 : 80)) }
  const socket = secure
    ? await connected(tls.connect({ ...address, servername: net.isIP(address.host) ? undefined : address.host }), 'secureConnect')
    : await connected(net.connect(address))
  const authority = `${net.isIPv6(host) ? `[${host}]` : host}:${port}`
  const auth = credentials(proxy)
  const request = http.request({
    createConnection: () => socket, method: 'CONNECT', path: authority,
    headers: { host: authority, ...(auth ? { 'proxy-authorization': auth } : {}) }
  })
  request.end()
  const [response, , head] = (await once(request, 'connect')) as [http.IncomingMessage, net.Socket, Buffer]
  if (response.statusCode !== 200) {
    socket.destroy()
    throw new Error(`vekil CONNECT ${response.statusCode}`)
  }
  if (head.length) socket.unshift(head)
  return socket
}

export class Throttle {
  private readonly bucket = new Bucket()
  private readonly password = randomBytes(18).toString('hex')
  /** Kullanıcı adı hangi üst vekile gidileceğini seçer. */
  private readonly upstreams: string[] = []
  private readonly sockets = new Set<Duplex>()
  private server: Promise<http.Server> | undefined

  setRate(kBps: number): void {
    this.bucket.setRate(Math.max(0, kBps) * 1024)
  }

  /** İndirmeye verilecek vekil adresi. */
  async route(upstream: string): Promise<string | undefined> {
    if (upstream) {
      const url = URL.canParse(upstream) ? new URL(upstream) : undefined
      if (!url || !SUPPORTED.test(url.protocol)) return
    }
    const opening = (this.server ??= this.listen())
    const server = await opening.catch((e: unknown) => {
      // Açılamayan sunucu saklanmaz: sonraki indirme yeniden dener.
      if (this.server === opening) this.server = undefined
      throw e
    })
    let index = this.upstreams.indexOf(upstream)
    if (index < 0) index = this.upstreams.push(upstream) - 1
    return `http://u${index}:${this.password}@127.0.0.1:${(server.address() as AddressInfo).port}`
  }

  close(): void {
    for (const socket of this.sockets) socket.destroy()
    this.sockets.clear()
    void this.server?.then((server) => server.close())
    this.server = undefined
  }

  private track<T extends Duplex>(socket: T): T {
    this.sockets.add(socket)
    socket.once('close', () => this.sockets.delete(socket))
    socket.on('error', () => socket.destroy())
    return socket
  }

  private upstreamOf(request: http.IncomingMessage): string | undefined {
    const [scheme, value = ''] = (request.headers['proxy-authorization'] ?? '').split(' ')
    const [user = '', password] = Buffer.from(value, 'base64').toString().split(':')
    if (scheme?.toLowerCase() !== 'basic' || password !== this.password) return
    return this.upstreams[Number(user.slice(1))]
  }

  private slow(): Transform {
    const bucket = this.bucket
    return new Transform({
      async transform(chunk: Buffer, _encoding, done) {
        for (let at = 0; at < chunk.length && !this.destroyed;) {
          const piece = chunk.subarray(at, at + bucket.chunk())
          at += piece.length
          await bucket.take(piece.length)
          if (!this.destroyed) this.push(piece)
        }
        done()
      }
    })
  }

  private async listen(): Promise<http.Server> {
    const server = http.createServer((request, response) => this.forward(request, response))
    server.on('connection', (socket) => this.track(socket))
    server.on('connect', (request, client: Duplex, head: Buffer) => {
      const upstream = this.upstreamOf(request)
      client.on('error', () => client.destroy())
      if (upstream === undefined) {
        client.end('HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="videofly"\r\nContent-Length: 0\r\nConnection: close\r\n\r\n')
        return
      }
      if (!URL.canParse(`http://${request.url}`)) return void client.destroy()
      const target = new URL(`http://${request.url}`)
      tunnel(upstream, hostOf(target), Number(target.port || 80)).then((remote) => {
        this.track(remote)
        if (client.destroyed) return remote.destroy()
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
        remote.write(head)
        client.pipe(remote)
        pipeline(remote, this.slow(), client, () => {
          remote.destroy()
          client.destroy()
        })
      }, () => client.end('HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\nConnection: close\r\n\r\n'))
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    server.unref()
    return server
  }

  private forward(request: http.IncomingMessage, response: http.ServerResponse): void {
    const upstream = this.upstreamOf(request)
    if (upstream === undefined) {
      response.writeHead(407, { 'proxy-authenticate': 'Basic realm="videofly"', 'content-length': 0 }).end()
      return
    }
    const fail = (): void => {
      if (response.headersSent) response.destroy()
      else response.writeHead(502, { 'content-length': 0 }).end()
    }
    if (!request.url || !URL.canParse(request.url)) return fail()
    const target = new URL(request.url)
    const headers = { ...request.headers }
    delete headers['proxy-authorization']
    delete headers['proxy-connection']

    let options: http.RequestOptions
    const proxy = upstream ? new URL(upstream) : undefined
    if (proxy?.protocol === 'http:') {
      const auth = credentials(proxy)
      if (auth) headers['proxy-authorization'] = auth
      options = { host: hostOf(proxy), port: proxy.port || 80, path: request.url }
    } else {
      const port = Number(target.port || 80)
      options = { host: hostOf(target), port, path: `${target.pathname}${target.search}` }
      // agent verilmezse createConnection kullanılır; agent: false onu yok sayıp doğrudan bağlanırdı.
      if (proxy) {
        options.createConnection = (_options, done) => {
          tunnel(upstream, hostOf(target), port).then((socket) => done(null, socket), (e: Error) => done(e, undefined as never))
          return undefined as never
        }
      }
    }
    const outgoing = http.request({ ...options, method: request.method, headers }, (incoming) => {
      const status = incoming.statusCode ?? 502
      if (status < 200 || status > 599) {
        incoming.destroy()
        return fail()
      }
      response.writeHead(status, incoming.headers)
      pipeline(incoming, this.slow(), response, () => undefined)
    })
    outgoing.on('error', fail)
    response.on('close', () => outgoing.destroy())
    request.pipe(outgoing)
  }
}
