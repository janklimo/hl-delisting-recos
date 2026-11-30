import type { Payload } from './types'

const cache = new Map<string, Promise<Payload>>()

export function fetchPayload(path: string): Promise<Payload> {
  if (!cache.has(path)) cache.set(path, fetch(`data/${path}`).then((r) => (r.ok ? r.json() : Promise.reject(r.status))))
  return cache.get(path)!
}
