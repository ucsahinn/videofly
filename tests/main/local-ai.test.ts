import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { LocalAi, stripThinking } from '../../src/main/local-ai'

const servers: ReturnType<typeof createServer>[] = []
afterEach(() => {
  for (const s of servers.splice(0)) {
    s.closeAllConnections()
    s.close()
  }
})

type Handler = (req: IncomingMessage, res: ServerResponse, body: string) => void
function serve(handler: Handler): Promise<string> {
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => handler(req, res, body))
  })
  servers.push(server)
  return new Promise((done) => server.listen(0, '127.0.0.1', () => done(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)))
}
const json = (res: ServerResponse, value: unknown) => res.end(JSON.stringify(value))

const TAGS = { models: [
  { name: 'qwen3:8b' }, { name: 'gpt-oss:120b-cloud' }, { name: 'kimi:cloud' }, { name: 'uzak', remote_host: 'https://ollama.com' },
  { name: 'uzak2', remote_model: 'x' }, { name: 'nomic-embed-text' }, { name: 'bge', details: { family: 'bert' } }, { name: 'e5', capabilities: ['embedding'] }
] }

describe('yerel model', () => {
  it('yalnız yerel sohbet modellerini listeler, listelenene sorar ve düşünmeyi atar', async () => {
    const seen: { url?: string; body: string }[] = []
    const ollama = await serve((req, res, body) => {
      seen.push({ url: req.url, body })
      json(res, req.url === '/api/tags' ? TAGS : { message: { content: '<think>gizli</think>Merhaba' } })
    })
    const lmstudio = await serve((req, res) =>
      json(res, req.url === '/v1/models' ? { data: [{ id: 'llama-3' }, { id: 'text-embedding-nomic' }] } : { choices: [{ message: { content: 'Selam' } }] }))
    const ai = new LocalAi({ ollama, lmstudio })
    expect(await ai.ask('ollama:qwen3:8b', 'x')).toMatchObject({ ok: false, error: { code: 'unavailable' } })
    expect(seen).toEqual([])
    const listed = await ai.models()
    expect(listed.ok && listed.value.map((m) => m.id)).toEqual(['ollama:qwen3:8b', 'lmstudio:llama-3'])
    expect(await ai.ask('ollama:qwen3:8b', 'soru')).toEqual({ ok: true, value: 'Merhaba' })
    expect(JSON.parse(seen.at(-1)!.body)).toEqual({ model: 'qwen3:8b', messages: [{ role: 'user', content: 'soru' }], stream: false, truncate: false, think: false, options: { num_ctx: 4098, num_predict: 4096 } })
    expect(await ai.ask('lmstudio:llama-3', 'soru')).toEqual({ ok: true, value: 'Selam' })
    expect(await ai.ask('ollama:kimi:cloud', 'soru')).toMatchObject({ ok: false, error: { code: 'unavailable' } })
    expect(await ai.ask('lmstudio:llama-3', 'a'.repeat(100_001))).toMatchObject({ ok: false, error: { code: 'unsupported' } })
  })

  it('yeni soru öncekini, boş metin süreni iptal eder; süre ve boy sınırı', async () => {
    let hang = true
    const ollama = await serve((req, res) => {
      if (req.url === '/api/tags') return void json(res, { models: [{ name: 'm' }] })
      if (!hang) json(res, { message: { content: 'x'.repeat(2000) } })
    })
    const ai = new LocalAi({ ollama, lmstudio: 'http://127.0.0.1:1', answerMs: 300, maxBytes: 1000 })
    await ai.models()
    const first = ai.ask('ollama:m', 'bir')
    const second = ai.ask('ollama:m', 'iki')
    expect(await first).toMatchObject({ ok: false, error: { detail: 'aborted' } })
    expect(await ai.ask('', '')).toMatchObject({ ok: false, error: { detail: 'aborted' } })
    expect(await second).toMatchObject({ ok: false, error: { detail: 'aborted' } })
    expect(await ai.ask('ollama:m', 'üç')).toMatchObject({ ok: false, error: { code: 'network', detail: 'Model zamanında yanıt vermedi' } })
    hang = false
    expect(await ai.ask('ollama:m', 'dört')).toMatchObject({ ok: false, error: { code: 'network', detail: 'yanıt çok büyük' } })
  })

  it('yönlendirme izlemez; yanıt vermeyen sunucu boş liste', async () => {
    let followed = false
    const target = await serve((_req, res) => {
      followed = true
      json(res, TAGS)
    })
    const ollama = await serve((_req, res) => res.writeHead(302, { Location: `${target}/api/tags` }).end())
    const lmstudio = await serve(() => undefined)
    expect(await new LocalAi({ ollama, lmstudio, probeMs: 200 }).models()).toEqual({ ok: true, value: [] })
    expect(followed).toBe(false)
  })

  it('modele sığmayan metin gönderilmez', async () => {
    const asked: (string | undefined)[] = []
    const ollama = await serve((req, res) => {
      asked.push(req.url)
      json(res, req.url === '/api/tags' ? { models: [{ name: 'm' }] } : { model_info: { 'llama.context_length': 6000 }, message: { content: 'tamam' } })
    })
    const lmstudio = await serve((req, res) => {
      asked.push(req.url)
      json(res, req.url === '/v1/models' ? { data: [{ id: 'k' }] }
        : req.url === '/api/v1/models' ? { models: [{ key: 'k', loaded_instances: [{ id: 'k', config: { context_length: 6000 } }] }] }
          : { choices: [{ message: { content: 'tamam' } }] })
    })
    const ai = new LocalAi({ ollama, lmstudio })
    await ai.models()
    for (const id of ['ollama:m', 'lmstudio:k']) {
      expect(await ai.ask(id, 'a'.repeat(9000))).toMatchObject({ ok: false, error: { code: 'unsupported' } })
      expect(await ai.ask(id, 'kısa')).toEqual({ ok: true, value: 'tamam' })
    }
    expect(asked.filter((u) => u === '/api/chat' || u === '/v1/chat/completions')).toHaveLength(2)
  })

  it('düşünme blokları', () => {
    expect(stripThinking('a\n</think>\nb')).toBe('b')
    expect(stripThinking('b <think>yarım')).toBe('b')
    expect(stripThinking('a <think>x</think>b <THINK>y</think>c')).toBe('a b c')
    expect(stripThinking('<think>'.repeat(500_000))).toBe('')
  })
})
