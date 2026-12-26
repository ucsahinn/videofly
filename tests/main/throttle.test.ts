import http from 'node:http'
import net, { type AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Throttle } from '../../src/main/engine/throttle'

const body = Buffer.alloc(64 * 1024, 1)
const origin = http.createServer((req, res) => {
  const size = Number(new URL(req.url!, 'http://x').searchParams.get('n'))
  res.writeHead(200, { 'content-length': size * body.length })
  for (let i = 0; i < size; i++) res.write(body)
  res.end()
})
const throttle = new Throttle()
let port = 0

const listen = async (server: net.Server): Promise<number> => {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  return (server.address() as AddressInfo).port
}
beforeAll(async () => { port = await listen(origin) })
afterAll(() => {
  throttle.close()
  origin.closeAllConnections()
  origin.close()
})

const auth = (proxy: URL) => ({ 'proxy-authorization': `Basic ${Buffer.from(`${proxy.username}:${proxy.password}`).toString('base64')}` })

/** Vekil üzerinden indirir; tunnel ise CONNECT kullanır. Gelen bayt sayısını döndürür. */
function fetchVia(via: string, chunks: number, tunnel = false): Promise<number> {
  const proxy = new URL(via)
  const url = `http://127.0.0.1:${port}/?n=${chunks}`
  const count = (res: http.IncomingMessage, done: (n: number) => void) => {
    let size = 0
    res.on('data', (c: Buffer) => { size += c.length })
    res.on('end', () => done(size))
  }
  return new Promise((done, reject) => {
    if (!tunnel) {
      http.get({ host: proxy.hostname, port: proxy.port, path: url, headers: auth(proxy), agent: false }, (res) => {
        if (res.statusCode !== 200) reject(new Error(String(res.statusCode)))
        else count(res, done)
      }).on('error', reject)
      return
    }
    const request = http.request({ host: proxy.hostname, port: proxy.port, method: 'CONNECT', path: `127.0.0.1:${port}`, headers: auth(proxy) })
    request.on('connect', (res, socket) => {
      if (res.statusCode !== 200) return reject(new Error(String(res.statusCode)))
      http.get(url, { createConnection: () => socket }, (inner) => count(inner, (n) => { socket.destroy(); done(n) }))
    })
    request.on('error', reject)
    request.end()
  })
}

async function measure(run: () => Promise<number[]>): Promise<{ bytes: number; kBps: number }> {
  const start = performance.now()
  const bytes = (await run()).reduce((a, b) => a + b, 0)
  return { bytes, kBps: bytes / 1024 / ((performance.now() - start) / 1000) }
}

describe('toplam hız sınırı', () => {
  it('dört paralel bağlantının toplamı sınırı aşmaz', async () => {
    throttle.setRate(400)
    const via = (await throttle.route(''))!
    const { bytes, kBps } = await measure(() => Promise.all([fetchVia(via, 3), fetchVia(via, 3), fetchVia(via, 3, true), fetchVia(via, 3, true)]))
    expect(bytes).toBe(12 * body.length)
    expect(kBps).toBeLessThan(440)
    expect(kBps).toBeGreaterThan(300)
  }, 20_000)

  it('sınır süren aktarıma hemen uygulanır', async () => {
    throttle.setRate(64)
    const via = (await throttle.route(''))!
    setTimeout(() => throttle.setRate(0), 700)
    const start = performance.now()
    expect(await fetchVia(via, 40)).toBe(40 * body.length)
    expect(performance.now() - start).toBeLessThan(3000)
  }, 20_000)

  it('kimliksiz istek reddedilir, desteklenmeyen üst vekil yönlendirilmez', async () => {
    const via = (await throttle.route(''))!
    await expect(fetchVia(via.replace(/:[0-9a-f]+@/, ':yanlis@'), 1)).rejects.toThrow('407')
    expect(await throttle.route('socks4://127.0.0.1:1')).toBeUndefined()
  })

  it('kullanıcının HTTP ve SOCKS5 vekiline kimliğiyle zincirlenir', async () => {
    throttle.setRate(0)
    const seen: string[] = []
    const upstream = http.createServer((req, res) => {
      seen.push(`http ${req.headers['proxy-authorization']}`)
      http.get(req.url!, (r) => { res.writeHead(r.statusCode!, r.headers); r.pipe(res) })
    })
    const socks = net.createServer((socket) => {
      socket.once('data', () => {
        socket.write(Buffer.from([5, 2]))
        socket.once('data', (login) => {
          seen.push(`socks ${login.subarray(2, 2 + login[1]!)}`)
          socket.write(Buffer.from([1, 0]))
          socket.once('data', (request) => {
            const target = net.connect(request.readUInt16BE(request.length - 2), request.subarray(5, 5 + request[4]!).toString(), () => {
              socket.write(Buffer.from([5, 0, 0, 1, 127, 0, 0, 1, 0, 0]))
              socket.pipe(target).pipe(socket)
            })
          })
        })
      })
      socket.on('error', () => undefined)
    })
    const a = (await throttle.route(`http://a:b@127.0.0.1:${await listen(upstream)}`))!
    const b = (await throttle.route(`socks5://kim:sir@127.0.0.1:${await listen(socks)}`))!
    expect(await fetchVia(a, 1)).toBe(body.length)
    expect(await fetchVia(b, 1)).toBe(body.length)
    expect(await fetchVia(b, 1, true)).toBe(body.length)
    expect(seen).toEqual([`http Basic ${Buffer.from('a:b').toString('base64')}`, 'socks kim', 'socks kim'])
    upstream.closeAllConnections()
    upstream.close()
    socks.close()
  }, 20_000)
})

describe('el sıkışmada kopan SOCKS', () => {
  it('yakalanmamış hata üretmez, istek 502 ile biter', async () => {
    const reset = net.createServer((socket) => socket.once('data', () => socket.resetAndDestroy()))
    const socks = await listen(reset)
    const via = await throttle.route(`socks5://127.0.0.1:${socks}`)
    await expect(fetchVia(via!, 1, true)).rejects.toThrow()
    await expect(fetchVia(via!, 1)).rejects.toThrow('502')
    await new Promise((done) => setTimeout(done, 100))
    reset.close()
  })
})
