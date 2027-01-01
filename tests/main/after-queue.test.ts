import type { execFile } from 'node:child_process'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppEvent } from '@shared/types'
import { AfterQueueRunner, COUNTDOWN_MS, powerCommand, runPowerAction } from '../../src/main/after-queue'

beforeEach(() => void vi.useFakeTimers({ now: 1_000 }))
afterEach(() => void vi.useRealTimers())

const make = () => {
  const state = { busy: true }
  const events: AppEvent[] = []
  const run = vi.fn()
  const log = vi.fn()
  const runner = new AfterQueueRunner({ busy: () => state.busy, run, emit: (e) => events.push(e), log })
  const done = () => {
    state.busy = false
    runner.update()
  }
  return { runner, state, events, run, log, done }
}
const last = (events: AppEvent[]) => (events.at(-1) as Extract<AppEvent, { type: 'after-queue' }>).after

describe('iş bitince', () => {
  it('iş yoksa kurulmaz; bilinmeyen işlem reddedilir', () => {
    const { runner, state } = make()
    state.busy = false
    expect(runner.set('sleep')).toMatchObject({ ok: false, error: { code: 'unavailable' } })
    expect(runner.set('reboot' as 'sleep')).toMatchObject({ ok: false, error: { code: 'unsupported' } })
    expect(runner.set('none')).toEqual({ ok: true, value: { action: 'none' } })
  })

  it('iş bitince 60 saniye sayar, çalıştırır ve sıfırlanır', async () => {
    const { runner, events, run, done } = make()
    expect(runner.set('shutdown')).toEqual({ ok: true, value: { action: 'shutdown' } })
    done()
    runner.update()
    expect(last(events)).toEqual({ action: 'shutdown', at: 1_000 + COUNTDOWN_MS })
    await vi.advanceTimersByTimeAsync(COUNTDOWN_MS - 1)
    expect(run).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(run).toHaveBeenCalledExactlyOnceWith('shutdown')
    expect(last(events)).toEqual({ action: 'none' })
    expect(runner.get()).toEqual({ action: 'none' })
  })

  it('vazgeçilince ve yeni iş gelince sayım durur', async () => {
    const { runner, state, events, run, done } = make()
    runner.set('sleep')
    done()
    state.busy = true
    runner.update()
    expect(last(events)).toEqual({ action: 'sleep' })
    await vi.advanceTimersByTimeAsync(COUNTDOWN_MS * 2)
    expect(run).not.toHaveBeenCalled()
    done()
    expect(runner.set('none')).toEqual({ ok: true, value: { action: 'none' } })
    await vi.advanceTimersByTimeAsync(COUNTDOWN_MS * 2)
    expect(run).not.toHaveBeenCalled()
  })

  it('sayım sırasında seçim değişebilir; kapanışta durur', async () => {
    const { runner, run, done } = make()
    runner.set('sleep')
    done()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(runner.set('shutdown')).toMatchObject({ ok: true, value: { at: 31_000 + COUNTDOWN_MS } })
    runner.stop()
    await vi.advanceTimersByTimeAsync(COUNTDOWN_MS * 2)
    expect(run).not.toHaveBeenCalled()
  })

  it('haber verilmeden başlayan iş ve uykuda geçen sayım çalıştırmaz', async () => {
    const { runner, state, run, done } = make()
    runner.set('shutdown')
    done()
    state.busy = true
    await vi.advanceTimersByTimeAsync(COUNTDOWN_MS)
    expect(run).not.toHaveBeenCalled()
    expect(runner.get()).toEqual({ action: 'shutdown' })
    done()
    vi.setSystemTime(Date.now() + 3_600_000)
    await vi.advanceTimersByTimeAsync(COUNTDOWN_MS)
    expect(run).not.toHaveBeenCalled()
    expect(runner.get()).toEqual({ action: 'none' })
  })

  it('komut olmazsa günlüğe yazar', async () => {
    const { runner, run, log, done } = make()
    run.mockRejectedValue(new Error('erişim yok'))
    runner.set('sleep')
    done()
    await vi.advanceTimersByTimeAsync(COUNTDOWN_MS)
    expect(log).toHaveBeenCalledWith('iş bitince sleep olmadı: erişim yok')
  })

  it('komutlar System32 tam yolunda, sabit argümanla, zorlamasız', () => {
    expect(powerCommand('shutdown', 'D:\\Win')).toEqual({ file: 'D:\\Win\\System32\\shutdown.exe', args: ['/s', '/t', '0'] })
    expect(powerCommand('sleep', 'goreli')).toEqual({ file: 'C:\\Windows\\System32\\rundll32.exe', args: ['powrprof.dll,SetSuspendState', '0,0,0'] })
  })

  it('sahte çalıştırıcıya kabuksuz verir, hatayı iletir', async () => {
    const calls: unknown[][] = []
    const exec = (error: Error | null) => ((file: string, args: string[], options: object, cb: (e: Error | null) => void) => {
      calls.push([file, args, options])
      cb(error)
    }) as unknown as typeof execFile
    await runPowerAction('shutdown', exec(null))
    expect(calls[0]![2]).toEqual({ windowsHide: true })
    await expect(runPowerAction('sleep', exec(new Error('olmadı')))).rejects.toThrow('olmadı')
  })
})
