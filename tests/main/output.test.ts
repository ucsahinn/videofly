import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { DEFAULT_PRESET } from '@shared/types'
import { moveOutputs } from '../../src/main/engine/download'
import { probe, toUniversal } from '../../src/main/engine/ffmpeg'

const root = mkdtempSync(join(tmpdir(), 'vf-out-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

describe('çıktıları taşıma', () => {
  it('çok videolu gönderi: hepsi yan dosyalarıyla, var olan ezilmeden', () => {
    const folder = join(root, 'hedef')
    const work = join(folder, 'is')
    mkdirSync(work, { recursive: true })
    writeFileSync(join(folder, 'Başlık (1).mp4'), 'eski')
    const files = ['2.mp4', '1.mp4'].map((n) => join(work, n))
    for (const name of ['1.mp4', '2.mp4', '1.tr.srt', '2.jpg']) writeFileSync(join(work, name), name)
    const preset = { ...DEFAULT_PRESET, saveThumbnail: true, subtitles: { enabled: true, langs: ['tr'], auto: false, embed: false } }
    const moved = moveOutputs({ folder, title: 'Başlık', videoId: 'k1', preset }, work, files)
    expect(moved.files.map((f) => basename(f))).toEqual(['Başlık (1) [k1].mp4', 'Başlık (2).mp4'])
    expect(moved.extras.map((f) => basename(f))).toEqual(['Başlık (1) [k1].tr.srt', 'Başlık (2).jpg'])
    expect(readFileSync(join(folder, 'Başlık (1).mp4'), 'utf8')).toBe('eski')
  })
})

const bin = resolve('resources/bin')
const paths = { ytdlp: '', deno: '', ffmpeg: join(bin, 'ffmpeg.exe'), ffprobe: join(bin, 'ffprobe.exe') }

describe.skipIf(!existsSync(paths.ffmpeg))('universal dönüşümü (gerçek FFmpeg)', () => {
  it('VP9 + Opus kaynak H.264 + AAC MP4 olur', async () => {
    const source = join(root, 'kaynak.webm')
    execFileSync(paths.ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=30', '-f', 'lavfi', '-i', 'sine', '-t', '1', '-c:v', 'libvpx-vp9', '-c:a', 'libopus', source])
    const out = await toUniversal(paths, source, await probe(paths, source), new AbortController().signal, () => undefined)
    expect(await probe(paths, out)).toMatchObject({ vcodec: 'h264', acodec: 'aac', container: 'mp4', width: 320 })
    expect(existsSync(source)).toBe(false)
  }, 60_000)
  it('kapak görseli dönüşümde korunur', async () => {
    const cover = join(root, 'kapak.jpg')
    const source = join(root, 'kapakli.mkv')
    execFileSync(paths.ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=red:size=64x64', '-frames:v', '1', cover])
    execFileSync(paths.ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=30', '-t', '1', '-c:v', 'libvpx-vp9',
      '-attach', cover, '-metadata:s:t', 'mimetype=image/jpeg', '-metadata:s:t', 'filename=cover.jpg', source])
    const out = await toUniversal(paths, source, await probe(paths, source), new AbortController().signal, () => undefined)
    const streams = execFileSync(paths.ffprobe, ['-v', 'error', '-show_entries', 'stream=codec_name:stream_disposition=attached_pic', '-of', 'csv=p=0', out], { encoding: 'utf8' })
    expect(streams.trim().split(/\r?\n/)).toEqual(['h264,0', 'mjpeg,1'])
  }, 60_000)
})
