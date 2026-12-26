import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_PRESET } from '@shared/types'
import { download, type JobRequest } from '../../src/main/engine/download'
import { killAll, run } from '../../src/main/engine/run'
import { tempDir } from './helpers'

const killed: string[] = []
let child: EventEmitter & { pid: number; exitCode: number | null; signalCode: string | null; stdout: EventEmitter; stderr: EventEmitter }
let onSpawn: () => void = () => undefined
vi.mock('node:child_process', () => ({
  spawn: () => {
    child = Object.assign(new EventEmitter(), { pid: 4242, exitCode: null, signalCode: null, stdout: new EventEmitter(), stderr: new EventEmitter() })
    queueMicrotask(() => onSpawn())
    return child
  },
  execFile: (_f: string, args: string[]) => killed.push(args[1]!),
  execFileSync: (_f: string, args: string[]) => killed.push(args[1]!)
}))

describe('süreç sonlandırma', () => {
  it('çıkmış çocuğun PID numarasına dokunmaz, süren çocuğu kapatır', async () => {
    onSpawn = () => undefined
    const exited = run('x', [])
    child.exitCode = 0
    killAll()
    expect(killed).toEqual([])
    child.emit('close', 0)
    await exited
    const open = run('x', [])
    killAll()
    expect(killed).toEqual(['4242'])
    child.emit('close', 1)
    await open
  })
})

const job = (folder: string, patch: Partial<JobRequest> = {}): JobRequest => ({
  id: 'abcdefabcd', url: 'https://example.com/v', title: 'v', preset: DEFAULT_PRESET, folder, context: {}, rateKBps: 0, proxy: '',
  cookieArgs: [], signal: new AbortController().signal, onProgress: () => undefined, onProcessing: () => undefined, log: () => undefined, ...patch
})
const engines = { paths: () => ({ ytdlp: 'y', ffmpeg: 'C:\\f\\ffmpeg.exe', ffprobe: 'p', deno: 'd' }), env: () => ({}) } as never
const fails = (): void => {
  child.stderr.emit('data', Buffer.from('ERROR: boom\n'))
  child.emit('close', 1)
}

describe('yarım indirme klasörü', () => {
  it('hata sonrası boş klasör kalmaz, dolu olan kalır', async () => {
    const folder = tempDir()
    onSpawn = fails
    await expect(download(engines, job(folder))).rejects.toThrow()
    expect(existsSync(join(folder, '.videofly-temp'))).toBe(false)
  })

  it('kesit işi yeniden başlarken klasörü boşaltır: aynı dosya iki kez kesilmez', async () => {
    const folder = tempDir()
    const old = join(folder, '.videofly-temp', 'abcdefabcd', 'v.mp4')
    mkdirSync(join(old, '..'), { recursive: true })
    writeFileSync(old, 'kesilmiş')
    onSpawn = fails
    await expect(download(engines, job(folder, { clip: { start: 1, end: 2 } }))).rejects.toThrow()
    expect(existsSync(old)).toBe(false)
  })
})
