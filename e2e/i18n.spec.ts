import { silence } from './silent'
import { expect, test, type Page } from '@playwright/test'
import { resources, type Locale } from '../src/locales'

const labels = (language: Locale) => resources[language].translation
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

async function checkLocale(page: Page, language: Locale) {
  await expect(page.locator('html')).toHaveAttribute('lang', language)
  await expect(page).toHaveTitle(labels(language).common.page)
}

test.use({ locale: 'en-GB' })

test('switches an open sign-in form and preserves the invitation, errors and language', async ({ page }) => {
  const en = labels('en')
  const ja = labels('ja')
  await silence(page)
  await page.goto('/?room=123456')
  await checkLocale(page, 'en')
  const name = 'Guest' + Date.now().toString(36)
  await page.getByLabel(en.auth.username, { exact: true }).fill(name)
  await page.getByLabel(en.auth.password, { exact: true }).fill(' ')
  await button(page, en.auth.submit).click()
  await expect(page.getByRole('alert')).toHaveText(en.message.wrongCredentials)

  await page.getByLabel(en.common.language).selectOption('ja')
  await checkLocale(page, 'ja')
  await expect(page.getByRole('alert')).toHaveText(ja.message.wrongCredentials)
  await expect(page.getByLabel(ja.auth.username, { exact: true })).toHaveValue(name)
  await expect(page.getByLabel(ja.auth.password, { exact: true })).toHaveValue(' ')
  await expect(page.locator('.join-target')).toContainText('123456')
  await button(page, ja.auth.register).click()
  await button(page, ja.auth.create).click()
  await expect(page.locator('dialog .code')).toHaveValue('123456')
  await button(page, ja.common.close).click()
  await page.locator('.lobby select').selectOption('zh-TW')
  await page.reload()
  await checkLocale(page, 'zh-TW')
  const zh = labels('zh-TW')
  await expect(page.locator('.network')).toHaveText(zh.common.connected)
  await button(page, zh.lobby.account).click()
  await button(page, zh.auth.signOut).click()
  await expect(page.locator('.auth-form select')).toHaveValue('zh-TW')
})

test('keeps the same live game and history across three independently localized browsers', async ({
  page,
  browser,
  baseURL,
}) => {
  const guests = await Promise.all(['ja-JP', 'zh-HK'].map((locale) => browser.newPage({ locale, baseURL })))
  const pages = [page, ...guests]
  const languages: Locale[] = ['en', 'ja', 'zh-TW']
  const d = (seat: number) => labels(languages[seat])
  const act = (seat: number, key: keyof ReturnType<typeof d>['action']) =>
    button(pages[seat], d(seat).action[key]).click()
  const names = ['<b>Sky</b>', 'River', 'Spades'].map((name) => name + Date.now().toString(36))
  const errors: string[] = []
  try {
    await Promise.all(
      pages.map(async (client, i) => {
        client.on('pageerror', (e) => errors.push(e.message))
        await silence(client)
        await client.goto('/')
        await checkLocale(client, languages[i])
        await button(client, d(i).auth.register).click()
        await client.locator('input[name=username]').fill(names[i])
        await client.locator('input[name=password]').fill('1')
        await button(client, d(i).auth.create).click()
        await expect(client.locator('.network')).toHaveText(d(i).common.connected)
      }),
    )
    await button(page, d(0).dialog.create).click()
    await button(page, d(0).room.forced).click()
    await button(page, d(0).room.create).click()
    const code = await page.getByTestId('room-code').innerText()
    for (const [i, guest] of guests.entries()) {
      await guest.goto('/?room=' + code)
      await guest.locator('dialog .game-btn').click()
      await expect(guest.locator('.room-rules')).toContainText(d(i + 1).lobby.forced)
    }
    await button(page, d(0).lobby.start).click()
    const table = page.locator('main.table')
    await table.waitFor()
    const first = Number(await table.getAttribute('data-current'))
    const order = [first, (first + 1) % 3, (first + 2) % 3]
    await button(pages[first], d(first).action.bid.replace('{{score}}', '2')).click()
    for (const seat of order.slice(1)) await act(seat, 'skipCall')
    for (const client of pages) await expect(client.locator('.factor strong')).toHaveText('2')
    await expect(button(pages[first], d(first).action.skipDouble)).toBeDisabled()
    for (const i of order.slice(1)) {
      await expect(pages[i].locator('.turn-label bdi')).toHaveText(names[first])
    }

    const card = page.locator('.hand button').last()
    await card.click()
    const before = await card.getAttribute('aria-label')
    const step = await table.getAttribute('data-step')
    await button(page, d(0).settings.open).click()
    await page.locator('.prefs select').selectOption('zh-CN')
    languages[0] = 'zh-CN'
    await button(page, d(0).common.close).click()
    await expect(card).toHaveAttribute('aria-pressed', 'true')
    await expect(card).not.toHaveAttribute('aria-label', before!)
    await expect(table).toHaveAttribute('data-step', step!)
    await page.locator('.hand button').last().click()
    for (const seat of order) await act(seat, 'double')
    await pages[first].locator('.hand button').last().click()
    await act(first, 'play')

    for (const [i, client] of pages.entries()) {
      await checkLocale(client, languages[i])
      await client.keyboard.down('h')
      const { history } = d(i)
      await expect(client.locator('.history-player span')).toHaveText([
        history.landlord,
        history.next,
        history.previous,
      ])
      await expect(client.locator('.history-player bdi')).toHaveText(order.map((seat) => names[seat]))
      await expect(client.locator('.history-hand b')).toHaveCount(1)
      await client.keyboard.up('h')
      await expect(client.locator('.counter')).toHaveAccessibleName(d(i).common.counter)
    }
    await button(page, d(0).dialog.dissolve).click()
    await button(page, d(0).vote.start).click()
    await expect(guests[1].locator('.vote-body')).toContainText(names[0])
    await button(guests[0], d(1).vote.agree).click()
    for (const [i, client] of pages.entries()) {
      await expect(client.locator('.final-screen h1')).toHaveText(d(i).score.closed)
    }
    expect(errors).toEqual([])
  } finally {
    await Promise.all(guests.map((guest) => guest.close()))
  }
})
