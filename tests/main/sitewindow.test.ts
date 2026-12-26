import { describe, expect, it } from 'vitest'
import { isMediaPage } from '../../src/main/lib/urls'

describe('site penceresinde indirme düğmesi', () => {
  it.each([
    'https://accounts.google.com/v3/signin/identifier?continue=x', 'https://www.google.com/search?q=a', 'https://www.youtube.com/', 'https://www.youtube.com/feed/subscriptions',
    'https://www.instagram.com/accounts/login/', 'https://www.instagram.com/', 'https://x.com/i/flow/login', 'https://x.com/home', 'https://www.facebook.com/login.php',
    'https://www.facebook.com/two_step_verification/two_factor/', 'https://www.tiktok.com/login/phone', 'https://vimeo.com/log_in', 'https://www.reddit.com/login/', 'https://www.twitch.tv/', 'about:blank'
  ])('giriş ya da ana sayfada çıkmaz: %s', (url) => expect(isMediaPage(url)).toBe(false))
  it.each([
    'https://www.youtube.com/watch?v=4P5IxXT2h0I', 'https://www.youtube.com/shorts/abc', 'https://www.youtube.com/@kanal/videos', 'https://www.instagram.com/reel/abc/', 'https://www.instagram.com/stories/ad/1/',
    'https://x.com/NASA/status/1', 'https://www.tiktok.com/@a/video/1', 'https://www.facebook.com/watch/?v=1', 'https://vimeo.com/123', 'https://www.reddit.com/r/a/comments/b/c/', 'https://www.twitch.tv/videos/1', 'https://homevideo.example/v/1'
  ])('video sayfasında çıkar: %s', (url) => expect(isMediaPage(url)).toBe(true))
})
