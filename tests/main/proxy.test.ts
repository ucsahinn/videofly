import { describe, expect, it } from 'vitest'
import { redact } from '../../src/main/engine/errors'
import { BLOCKED_RULES, chromiumProxy } from '../../src/main/lib/proxy'

describe('vekil', () => {
  it('http kimliği kurallardan ayrılır', () => {
    expect(chromiumProxy('http://ali:p%40ss@vekil:8080')).toEqual({ rules: 'http://vekil:8080', auth: { username: 'ali', password: 'p@ss' } })
    expect(chromiumProxy('https://vekil')).toEqual({ rules: 'https://vekil' })
  })
  it('socks5h ve socks4a Chromium adlarına çevrilir', () => {
    expect(chromiumProxy('socks5h://127.0.0.1:1080').rules).toBe('socks5://127.0.0.1:1080')
    expect(chromiumProxy('socks4a://h:1').rules).toBe('socks4://h:1')
  })
  it('uygulanamayan vekil doğrudan bağlanmaz, kapalı kalır', () => {
    expect(chromiumProxy('socks5://ali:x@h:1080')).toEqual({ rules: BLOCKED_RULES })
    expect(chromiumProxy('ftp://h')).toEqual({ rules: BLOCKED_RULES })
  })
  it('kimlik bilgisi günlükte görünmez', () => {
    expect(redact('Unable to connect to proxy socks5://ali:s3cr@t@h:1080 now')).not.toMatch(/ali|s3cr/)
    expect(redact('https://www.tiktok.com/@ali/video/1')).toContain('/@ali/')
  })
})
