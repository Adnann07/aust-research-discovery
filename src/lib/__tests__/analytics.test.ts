import { describe, expect, it } from 'vitest'
import { stripUrlSecrets } from '../analytics'

describe('stripUrlSecrets', () => {
  it('removes the OAuth code and hash tokens', () => {
    expect(stripUrlSecrets({ type: 'pageview', url: 'https://x.app/buddy/auth?code=abc&next=%2F#access_token=t' }).url)
      .toBe('https://x.app/buddy/auth')
  })

  it('keeps the path and event type', () => {
    expect(stripUrlSecrets({ type: 'pageview', url: 'https://x.app/faculty/cse' })).toEqual({ type: 'pageview', url: 'https://x.app/faculty/cse' })
  })
})
