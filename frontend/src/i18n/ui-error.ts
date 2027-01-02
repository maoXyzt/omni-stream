import type { Message } from './index'

// Keep client-side validation messages separate from raw server diagnostics.
export class UiError extends Error {
  readonly key: Message

  constructor(key: Message) {
    super(key)
    this.key = key
  }
}
