import { describe, expect, it } from 'vitest'
import { filterNetscape, toNetscape } from '../../src/main/accounts/netscape'

describe('çerez dosyası', () => {
  it('Netscape biçimi ve alan adı süzgeci', () => {
    const text = toNetscape([
      { name: 'a', value: '1', domain: '.youtube.com', httpOnly: true, secure: true, expirationDate: 9.5 },
      { name: 'b', value: '2', domain: 'evil.com' }
    ])
    expect(text).toContain('#HttpOnly_.youtube.com\tTRUE\t/\tTRUE\t9\ta\t1')
    const filtered = filterNetscape(text, ['youtube.com'])!
    expect(filtered).toContain('youtube.com')
    expect(filtered).not.toContain('evil.com')
    expect(filterNetscape(text, ['x.com'])).toBeNull()
  })
})
