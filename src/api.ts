import type { MessageCode } from '../shared/messages'
import en from '../locales/en.json' with { type: 'json' }

class RequestError extends Error {
  constructor(readonly code: MessageCode) {
    super(code)
  }
}

export async function api<T>(path: string, body?: object): Promise<T> {
  const response = await fetch(
    '/api/' + path,
    body === undefined
      ? { cache: 'no-store' }
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
  )
  const value = await response.json()
  if (!response.ok) {
    const code = value?.error
    throw new RequestError(
      typeof code === 'string' && Object.hasOwn(en.message, code) ? (code as MessageCode) : 'retry',
    )
  }
  return value as T
}
export function requestIssue(error: unknown): MessageCode {
  return error instanceof RequestError ? error.code : 'networkError'
}
