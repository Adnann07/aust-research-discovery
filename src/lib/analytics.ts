import type { BeforeSendEvent } from '@vercel/analytics/react'

/** Drops the query string and hash so OAuth callback codes and tokens never reach analytics. */
export function stripUrlSecrets(event: BeforeSendEvent): BeforeSendEvent {
  const url = new URL(event.url)
  url.search = ''
  url.hash = ''
  return { ...event, url: url.toString() }
}
