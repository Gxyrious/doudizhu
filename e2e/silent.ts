import type { Page } from '@playwright/test'

export async function silence(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperties(window, {
      AudioContext: { value: undefined },
      speechSynthesis: { value: undefined },
    })
  })
}
