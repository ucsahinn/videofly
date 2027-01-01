import { writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_PRESET } from '@shared/types'
import { download } from '../../src/main/engine/download'
import type { Engines } from '../../src/main/engine/paths'
import { tempDir } from './helpers'

const upload = vi.hoisted(() => ({ date: '' }))
vi.mock('../../src/main/engine/run', () => ({
  run: async (exe: string, args: string[], options: { onStdout?: (line: string) => void }) => {
    if (exe !== 'yt-dlp') return { code: 1, stdout: '', stderr: '' }
    const file = join(args[args.indexOf('-P') + 1]!.replace(/^home:/, ''), '0.mp4')
    writeFileSync(file, 'x')
    options.onStdout?.(`__vfdate__\t${upload.date}`)
    options.onStdout?.(`__vffile__\t${file}`)
    return { code: 0, stdout: '', stderr: '' }
  }
}))

const engines = { paths: () => ({ ytdlp: 'yt-dlp', deno: 'd', ffmpeg: 'f', ffprobe: 'p' }), env: () => ({}) } as unknown as Engines

describe('inen dosyanın adı', () => {
  it.each([['20260531', '03 2026-05-31 Kanal - Deneme.mp4'], ['', '03 Kanal - Deneme.mp4']])('yükleme tarihi "%s"', async (date, name) => {
    upload.date = date
    const result = await download(engines, {
      id: 'j', url: 'https://example.com/v', title: 'Deneme', naming: { pattern: 'date-channel', author: 'Kanal', prefix: '03' },
      preset: DEFAULT_PRESET, folder: tempDir(), context: {}, rateKBps: 0, proxy: '', cookieArgs: [],
      signal: new AbortController().signal, onProgress: () => undefined, onProcessing: () => undefined, log: () => undefined
    })
    expect(basename(result.files[0]!)).toBe(name)
  })
})
