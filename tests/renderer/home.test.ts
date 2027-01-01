import { beforeEach, describe, expect, it } from 'vitest'
import { findPlace, placeKeys } from '../../src/renderer/src/lib/place'
import { useNiche } from '../../src/renderer/src/store/niche'
import { home, openTool, setTool, showResearchStart, useTool } from '../../src/renderer/src/store/research'

describe('araştırma araçları', () => {
  beforeEach(() => {
    useTool.setState({ tool: 'feed', asked: false })
    useNiche.setState({ open: false, reveal: false })
    home.place = undefined
  })

  it('seçince odak istemez, başka yerden açınca ister', () => {
    setTool('studio')
    expect(useTool.getState()).toEqual({ tool: 'studio', asked: false })
    openTool('trial')
    expect(useTool.getState()).toEqual({ tool: 'trial', asked: true })
  })

  it('benzer kanallar niş aracını açar ve başlangıç sayfası onu korur', () => {
    useNiche.setState({ open: true, reveal: true })
    showResearchStart()
    expect(useTool.getState()).toEqual({ tool: 'niche', asked: true })
  })

  it('bildirimle açılan başlangıç sayfası akışa döner', () => {
    setTool('ranks')
    home.place = { top: 40, nth: 0 }
    showResearchStart()
    expect(useTool.getState().tool).toBe('feed')
    expect(home.place).toBeUndefined()
  })

  it('aynı adlı düğmelerden kalınanı bulur', () => {
    const button = (text: string) => ({ tagName: 'BUTTON', textContent: text, getAttribute: () => null })
    const keys = placeKeys([button('İncele'), button('İndir'), button('İncele')])
    expect(findPlace(keys, { top: 0, key: 'BUTTON:İncele', nth: 1 })).toBe(2)
    expect(findPlace(keys, { top: 0, key: 'BUTTON:Yok', nth: 0 })).toBe(-1)
    expect(findPlace(keys, { top: 0, nth: 0 })).toBe(-1)
  })
})
