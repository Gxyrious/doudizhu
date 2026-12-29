import { expect, test, type Page } from '@playwright/test'
import { silence } from './silent'
import { createInstance } from 'i18next'
import zh from '../locales/zh-CN.json' with { type: 'json' }

const locale = 'zh-CN'
test.use({ locale })
const translations = createInstance()
void translations.init({ lng: locale, initAsync: false, resources: { [locale]: { translation: zh } } })
const t = translations.getFixedT(locale)
const bid = (score: number) => t('action.bid', { score })

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const click = (page: Page, name: string) => button(page, name).first().click()
const uiErrors: string[] = []
async function observe(p: Page) {
  await silence(p)
  p.on('pageerror', (e) => uiErrors.push(e.message))
}
test.beforeEach(async ({ page }) => {
  uiErrors.length = 0
  await observe(page)
  await page.goto('/')
  await register(page, 'Player')
})
test.afterEach(() => expect(uiErrors).toEqual([]))

async function register(p: Page, prefix: string, password = '1') {
  const name = prefix + Date.now().toString(36).slice(-5) + Math.floor(Math.random() * 100)
  await click(p, zh.auth.register)
  await p.getByLabel(zh.auth.username, { exact: true }).fill(name)
  await p.getByLabel(zh.auth.password, { exact: true }).fill(password)
  await click(p, zh.auth.create)
  await expect(p.locator('.network')).toHaveText(zh.common.connected)
  return name
}
async function login(p: Page, username: string, password: string) {
  await click(p, zh.auth.signIn)
  await p.getByLabel(zh.auth.username, { exact: true }).fill(username)
  await p.getByLabel(zh.auth.password, { exact: true }).fill(password)
  await click(p, zh.auth.submit)
}
async function setAvatar(p: Page, avatar: string) {
  await click(p, zh.lobby.account)
  await click(p, avatar)
  await click(p, zh.common.save)
  await expect(p.locator('.personal')).toHaveCount(0)
}
async function verifyDeck(page: Page, desktop = false) {
  const cards = await page.locator('.hand .poker').evaluateAll(
    (buttons, labels) =>
      buttons.map((b) => {
        const { x, y, width, height } = b.getBoundingClientRect()
        const corner = b.querySelector('.index')!.getBoundingClientRect()
        const back = b.querySelector('.mirror')!
        const isJoker = labels.includes(b.getAttribute('aria-label') ?? '')
        return {
          x,
          y,
          width,
          height,
          right: corner.right,
          visible: getComputedStyle(back).display !== 'none',
          cornersOnly: b.querySelector('.face')?.children.length === 2,
          valid:
            !isJoker ||
            (b.querySelectorAll('.joker').length === 2 &&
              b.querySelector('.joker')?.textContent === 'JOKER' + b.getAttribute('aria-label')),
        }
      }),
    [zh.cards.high, zh.cards.low],
  )
  expect(cards.length).toBeGreaterThan(0)
  for (const [i, card] of cards.entries()) {
    expect(card.width / card.height).toBeCloseTo(2 / 3, 2)
    expect(card.cornersOnly).toBe(true)
    expect(card.valid).toBe(true)
    const next = cards[i + 1]
    if (!next || next.x <= card.x) continue
    expect(next.x - card.right).toBeGreaterThan(-1)
    expect((next.x - card.x) / card.width).toBeLessThan(0.38)
    expect(card.visible).toBe(false)
    if (desktop) expect(card.width).toBeGreaterThanOrEqual(120)
  }
  expect(cards.at(-1)?.visible).toBe(true)
}

async function counterTotal(p: Page) {
  return (await p.locator('.count-grid b').allTextContents()).reduce((total, n) => total + Number(n), 0)
}

async function assertBounds(page: Page) {
  const problems = await page.evaluate(() => {
    const issues: string[] = []
    const table = document.querySelector('main')!
    if (table.scrollTop || table.scrollLeft) issues.push('table moved')
    for (const el of document.querySelectorAll<HTMLElement>(
      'main button:not(.poker),main .hand,main .player,.profile,.kitty',
    )) {
      if (!el.getClientRects().length) continue
      const r = el.getBoundingClientRect()
      if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) {
        issues.push('viewport: ' + el.outerHTML.slice(0, 80))
      }
      if (el.tagName === 'BUTTON' && !el.hasAttribute('disabled')) {
        const front = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
        if (!el.contains(front)) issues.push('blocked: ' + el.outerHTML.slice(0, 80))
      }
    }
    const counter = document.querySelector('.counter')?.getBoundingClientRect()
    if (counter) {
      const factor = document.querySelector('.factor')!.getBoundingClientRect()
      if (Math.abs(factor.top + factor.height / 2 - (counter.top + counter.height / 2)) > 1)
        issues.push('base score and counter are not aligned')
      const info = document.querySelector('.round-info')!
      if (info.scrollWidth > info.clientWidth + 1 || info.scrollHeight > info.clientHeight + 1)
        issues.push('table info clipped')
      for (const selector of ['.kitty', '.player.left', '.player.right']) {
        const box = document.querySelector(selector)!.getBoundingClientRect()
        if (
          box.x < counter.right &&
          counter.x < box.right &&
          box.y < counter.bottom &&
          counter.y < box.bottom
        )
          issues.push('counter blocked ' + selector)
      }
    }
    const clock = document.querySelector('.clock')?.getBoundingClientRect()
    const self = document.querySelector('.recent.self .spread')?.getBoundingClientRect()
    if (clock && self && clock.y < self.bottom && self.y < clock.bottom) issues.push('clock covered')
    return issues
  })
  expect(problems).toEqual([])
}
test('checks server health and persists preferences', async ({ page, request }) => {
  const health = await request.get('/health')
  expect(await health.json()).toEqual({ ok: true })
  await setAvatar(page, zh.avatar.spade)
  await click(page, zh.settings.open)
  await expect(page.locator('.prefs .slider')).toHaveCount(2)
  await page.getByLabel(zh.settings.reduced).check()
  await page.getByLabel(zh.settings.muteAll).check()
  await click(page, zh.common.close)
  await page.reload()
  await expect(page.locator('.identity strong')).toContainText('Player')
  await expect(page.locator('.profile .avatar-1')).toBeVisible()
  await expect(button(page, zh.settings.unmute)).toBeVisible()
  await click(page, zh.dialog.rules)
  await expect(page.getByRole('dialog')).toContainText(zh.score.counterSpring)
  await page.keyboard.press('Escape')
  await click(page, zh.dialog.join)
  await page.getByLabel(zh.common.code).fill('123')
  await expect(page.getByRole('dialog').getByRole('button', { name: zh.dialog.join })).toBeDisabled()
  await page.getByLabel(zh.common.code).fill('000000')
  await page.getByRole('dialog').getByRole('button', { name: zh.dialog.join }).click()
  await expect(page.getByRole('status')).toContainText(zh.message.notFound)
})

test('persists single-player progress, avatar, results and rematches', async ({ page }) => {
  await setAvatar(page, zh.avatar.star)
  await click(page, zh.lobby.play)
  await expect(page.locator('.hand button')).toHaveCount(17)
  const cards = await page.locator('.hand button').evaluateAll((xs) => xs.map((x) => x.ariaLabel))
  await page.reload()
  await expect(page.locator('.hand button')).toHaveCount(17)
  expect(await page.locator('.hand button').evaluateAll((xs) => xs.map((x) => x.ariaLabel))).toEqual(cards)
  await expect(page.locator('.player.self')).toContainText('Player')
  await assertBounds(page)
  await click(page, zh.action.auto)
  await click(page, zh.action.stop)
  await expect(button(page, zh.action.auto)).toBeVisible()
  await click(page, zh.action.auto)
  await expect(page.locator('.result')).toBeVisible({ timeout: 125000 })
  const scores = await page.locator('.scoreboard b').allTextContents()
  expect(scores.map(Number).reduce((a, b) => a + b)).toBe(0)
  await click(page, zh.score.again)
  await expect(page.locator('.room-meta')).toContainText(t('common.round', { round: 2 }))
  await click(page, zh.dialog.exit)
  await click(page, zh.room.exit)
  await click(page, zh.dialog.records)
  await expect(page.locator('.record')).toHaveCount(1)
  await expect(page.locator('.totals b').first()).toHaveText('1')
})

test('plays through a full round across three browsers and reconnects', async ({
  browser,
  page,
  baseURL,
}) => {
  const guests = await Promise.all([
    browser.newContext({ locale, baseURL, viewport: { width: 1280, height: 720 } }),
    browser.newContext({
      locale,
      baseURL,
      viewport: { width: 844, height: 390 },
      hasTouch: true,
      isMobile: true,
    }),
  ])
  try {
    const players = [page, ...(await Promise.all(guests.map((c) => c.newPage())))]
    for (const p of players.slice(1)) {
      await observe(p)
      await p.goto('/')
      await register(p, p === players[1] ? 'Alex' : 'Pat')
    }
    await Promise.all(
      players.map((p, i) => setAvatar(p, [zh.avatar.default, zh.avatar.club, zh.avatar.spade][i])),
    )
    await click(page, zh.dialog.create)
    await click(page, zh.room.create)
    const code = await page.getByTestId('room-code').innerText()
    for (const p of players.slice(1)) {
      await click(p, zh.dialog.join)
      await p.getByLabel(zh.common.code).fill(code)
      await p.getByRole('dialog').getByRole('button', { name: zh.dialog.join }).click()
      await expect(p.getByTestId('room-code')).toHaveText(code)
    }
    for (const p of players) {
      await expect(p.locator('.room-rules')).toContainText(t('lobby.rounds', { count: 8 }))
      await expect(p.locator('.room-rules')).toContainText(zh.lobby.counterOn)
    }
    await click(page, zh.lobby.start)
    for (const p of players) await expect(p.locator('.hand button')).toHaveCount(17)
    const hands = await Promise.all(
      players.map((p) => p.locator('.hand button').evaluateAll((xs) => xs.map((x) => x.ariaLabel))),
    )
    expect(new Set(hands.flat()).size).toBe(51)
    for (const [i, p] of players.entries()) {
      const counts = await p.locator('.count-grid b').allTextContents()
      expect(counts).toEqual(
        [zh.cards.high, zh.cards.low, '2', 'A', 'K', 'Q', 'J', '10', '9', '8', '7', '6', '5', '4', '3'].map(
          (rank, j) => String((j < 2 ? 1 : 4) - hands[i].filter((c) => c?.endsWith(rank)).length),
        ),
      )
    }
    await click(page, zh.dialog.dissolve)
    await click(page, zh.vote.start)
    for (const p of players)
      await expect(p.locator('.quorum')).toContainText(t('vote.count', { yes: 1, required: 2 }))
    await click(players[1], zh.vote.no)
    await expect(players[2].locator('.voters')).toContainText(zh.vote.no)
    await click(players[2], zh.vote.no)
    await expect(page.locator('.vote')).toHaveCount(0)
    await expect(page.locator('.table')).toHaveAttribute('data-step', '0')
    await guests[0].setOffline(true)
    await expect(players[1].locator('.connecting')).toBeVisible()
    await guests[0].setOffline(false)
    await expect(players[1].locator('.connecting')).toBeHidden()
    const table = page.locator('.table')
    const first = Number(await table.getAttribute('data-current'))
    const landlord = (first + 1) % 3
    await expect(page.locator('.counter > span')).toHaveCSS('writing-mode', 'vertical-rl')
    await expect(button(page, zh.dialog.exit)).toHaveCount(0)
    await click(players[first], bid(1))
    await expect(button(players[landlord], bid(1))).toBeDisabled()
    await expect(button(players[landlord], bid(2))).toBeEnabled()
    await click(players[landlord], bid(2))
    const last = players[(landlord + 1) % 3]
    await expect(button(last, bid(2))).toBeDisabled()
    await click(last, zh.action.skipCall)
    await expect(table).toHaveAttribute('data-phase', 'double')
    await expect(table).toHaveAttribute('data-current', String(landlord))
    for (const p of players) {
      await expect(p.locator('.factor strong')).toHaveText('2')
      await expect(p.locator('.player .score')).toHaveCount(3)
      await expect(p.locator('.player[data-role="landlord"] .avatar')).toHaveCSS(
        'background-color',
        'rgb(237, 118, 43)',
      )
      await expect(p.locator('.player[data-role="farmer"]')).toHaveCount(2)
    }
    let actions = 0
    let checkedLog = false
    while (actions++ < 185) {
      const turn = await table.evaluate((el) => [
        el.getAttribute('data-step')!,
        el.getAttribute('data-phase')!,
        el.getAttribute('data-current')!,
      ])
      const [step, phase, seat] = turn
      if (phase === 'over') break
      const p = players[Number(seat)]
      await expect(p.locator('.table')).toHaveAttribute('data-step', step)
      if (phase === 'play') {
        const hint = button(p, zh.action.hint)
        if (await hint.isDisabled()) await click(p, zh.action.cantBeat)
        else {
          await hint.click()
          expect(await p.locator('.hand .selected').count()).toBeGreaterThan(0)
          if (actions < 18) await assertBounds(p)
          await click(p, zh.action.play)
        }
      } else {
        expect(phase).toBe('double')
        await click(p, zh.action.double)
      }
      await expect(table).not.toHaveAttribute('data-step', step)
      if (phase === 'play' && !checkedLog) {
        const area = await page.locator('.table-info').boundingBox()
        const info = await page.locator('.round-info').boundingBox()
        const hand = await page.locator('.hand').boundingBox()
        const rankFont = await page
          .locator('.hand .index text')
          .first()
          .evaluate((el) => getComputedStyle(el).fontFamily)
        await expect(page.locator('.kitty .index text').first()).toHaveCSS('font-family', rankFont)
        await expect(page.locator('.count-grid > div > span').last()).toHaveCSS('font-family', rankFont)
        const key = button(page, zh.history.button)
        await key.hover()
        await page.mouse.down()
        await expect(key).toHaveAttribute('aria-pressed', 'true')
        await expect(page.getByRole('dialog')).toHaveCount(0)
        await expect(page.locator('.kitty,.counter')).toHaveCount(0)
        await expect(page.locator('.play-history tr')).toHaveCount(3)
        await expect(page.locator('.play-history tr').first()).toHaveAttribute('data-seat', seat)
        await expect(page.locator('.history-hand').first()).toBeVisible()
        await expect(page.locator('.history-hand b').first()).toHaveCSS('font-family', rankFont)
        expect(await page.locator('.table-info').boundingBox()).toEqual(area)
        expect(await page.locator('.play-history').boundingBox()).toEqual(info)
        expect(await page.locator('.hand').boundingBox()).toEqual(hand)
        await page.mouse.move(450, 410)
        await expect(page.locator('.play-history')).toBeVisible()
        await page.mouse.up()
        await expect(page.locator('.play-history')).toHaveCount(0)
        await expect(page.locator('.counter')).toBeVisible()
        await expect(page.locator('.kitty')).toBeVisible()
        checkedLog = true
      }
    }
    expect(checkedLog).toBe(true)
    expect(actions).toBeLessThan(185)
    for (const p of players) {
      await expect(p.locator('.summary')).toBeVisible()
      await expect(p.locator('.scoreboard b')).toHaveText(
        await page.locator('.scoreboard b').allTextContents(),
      )
    }
    const scores = await page
      .locator('.scoreboard .score-row')
      .evaluateAll((rows) =>
        rows.map((row) => [row.getAttribute('data-seat'), row.querySelector('b')!.textContent!]),
      )
    for (const p of players) {
      await expect(p.locator('.next-deal [role=timer]')).toBeVisible()
      await expect(button(p, zh.score.again)).toHaveCount(0)
      await expect(button(p, zh.common.lobby)).toHaveCount(0)
    }
    for (const p of players) {
      await expect(p.locator('.room-meta')).toContainText(t('common.round', { round: 2 }), { timeout: 10000 })
      await expect(p.locator('.table')).toHaveAttribute('data-current', String((landlord + 1) % 3))
      for (const [seat, points] of scores)
        await expect(p.locator(`.player[data-seat="${seat}"] .score`)).toHaveAttribute('data-short', points!)
      await expect(p.locator('.hand button')).toHaveCount(17)
    }
    for (const p of players) expect(await counterTotal(p)).toBe(37)
    await page.keyboard.down('h')
    await expect(page.locator('.history-hand')).toHaveCount(0)
    await expect(page.locator('.history-empty')).toBeVisible()
    await page.keyboard.up('h')
    await click(players[2], zh.dialog.dissolve)
    await click(players[2], zh.vote.start)
    await expect(page.locator('.vote')).toBeVisible()
    await players[1].reload()
    await expect(players[1].locator('.voters')).toHaveText(new RegExp('Pat.*' + zh.vote.yes))
    await click(players[1], zh.vote.agree)
    for (const p of players) {
      await expect(p.locator('.final-screen')).toContainText(zh.score.closed)
      await expect(p.locator('.final-screen')).toContainText(t('score.complete', { round: 1, total: 8 }))
      await expect(p.locator('.final-screen')).toContainText(zh.score.discarded)
      await expect(p.locator('.standings b')).toHaveCount(3)
      expect((await p.locator('.standings b').allTextContents()).map(Number).reduce((a, b) => a + b)).toBe(0)
    }
    await page.reload()
    await expect(page.locator('.final-screen')).toContainText(t('score.complete', { round: 1, total: 8 }))
    await click(page, zh.common.lobby)
    await click(page, zh.dialog.records)
    await expect(page.locator('.totals b').first()).toHaveText('1')
  } finally {
    await Promise.all(guests.map((c) => c.close()))
  }
})

test('selects cards by touch, rotates the viewport and manages bot seats', async ({ browser, baseURL }) => {
  const context = await browser.newContext({
    locale,
    baseURL,
    viewport: { width: 844, height: 390 },
    isMobile: true,
    hasTouch: true,
  })
  const p = await context.newPage()
  await observe(p)
  try {
    await p.goto('/')
    await register(p, 'Touch')
    await assertBounds(p)
    await button(p, zh.dialog.create).tap()
    await button(p, zh.room.create).tap()
    await button(p, zh.lobby.addBot).first().tap()
    await button(p, zh.lobby.removeBot).tap()
    await expect(p.locator('.empty')).toHaveCount(2)
    await button(p, zh.lobby.addBot).first().tap()
    await button(p, zh.lobby.addBot).first().tap()
    await button(p, zh.lobby.start).tap()
    await expect(p.locator('.hand button')).toHaveCount(17)
    await p.waitForTimeout(820)
    await assertBounds(p)
    const box = await p.locator('.hand button').first().boundingBox()
    const end = await p.locator('.hand button').nth(4).boundingBox()
    if (!box || !end) throw Error('Hand not dealt')
    await p.touchscreen.tap(box.x + 6, box.y + 18)
    await expect(p.locator('.hand .selected')).toHaveCount(1)
    await p.touchscreen.tap(422, 146)
    await p.touchscreen.tap(423, 145)
    await expect(p.locator('.hand .selected')).toHaveCount(0)
    await p.touchscreen.tap(box.x + 6, box.y + 18)
    const session = await context.newCDPSession(p)
    const historyKey = button(p, zh.history.button)
    const keyBox = await historyKey.boundingBox()
    if (!keyBox) throw Error('History button is missing')
    for (const type of ['touchEnd', 'touchCancel'] as const) {
      await session.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: keyBox.x + keyBox.width / 2, y: keyBox.y + keyBox.height / 2 }],
      })
      await expect(historyKey).toHaveAttribute('aria-pressed', 'true')
      await expect(p.locator('.counter,.kitty,dialog')).toHaveCount(0)
      await session.send('Input.dispatchTouchEvent', { type, touchPoints: [] })
      await expect(historyKey).toHaveAttribute('aria-pressed', 'false')
      await expect(p.locator('.counter')).toBeVisible()
      await expect(p.locator('.hand .selected')).toHaveCount(1)
    }
    await button(p, zh.action.clear).tap()
    for (const [type, x] of [
      ['touchStart', box.x + 5],
      ['touchMove', end.x + 5],
      ['touchEnd', end.x + 5],
    ] as const) {
      await session.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x, y: box.y + 30 }],
      })
    }
    await expect(p.locator('.hand .selected')).toHaveCount(5)
    for (const [width, height] of [
      [1366, 768],
      [1024, 768],
      [844, 390],
      [667, 375],
      [568, 320],
      [390, 844],
    ]) {
      await p.setViewportSize({ width, height })
      await assertBounds(p)
      await verifyDeck(p)
    }
    await p.waitForFunction(
      () => window.visualViewport?.width === 390 && window.visualViewport?.height === 844,
    )
    await expect(button(p, zh.action.clear)).toBeVisible()
    await button(p, zh.action.clear).tap()
    await expect(p.locator('.hand .selected')).toHaveCount(0)
    await expect(button(p, zh.dialog.exit)).toHaveCount(0)
    await button(p, zh.dialog.dissolve).tap()
    await button(p, zh.vote.confirm).tap()
    await button(p, zh.common.lobby).tap()
    await expect(button(p, zh.lobby.play)).toBeVisible()
  } finally {
    await context.close()
  }
})

test('fills the room code from an invite and only allows dissolution between rounds', async ({
  browser,
  page,
  baseURL,
}) => {
  const guest = await browser.newPage({
    locale,
    baseURL,
    viewport: { width: 812, height: 375 },
    isMobile: true,
    hasTouch: true,
  })
  await observe(guest)
  try {
    await click(page, zh.dialog.create)
    await click(page, zh.room.create)
    const code = await page.getByTestId('room-code').innerText()
    await click(page, zh.dialog.invite)
    const url = new URL('/?room=' + code, baseURL).href
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname)
    if (local) await expect(page.getByRole('dialog')).toContainText(zh.room.localInvite)
    else {
      await expect(page.getByLabel(zh.room.link)).toHaveValue(url)
      await expect(page.locator('.invitation svg')).toBeVisible()
    }
    await click(page, zh.common.close)
    await guest.goto(url)
    await expect(guest.locator('.join-target')).toContainText(code)
    await register(guest, 'Guest')
    await expect(guest.getByLabel(zh.common.code)).toHaveValue(code)
    await expect(guest.locator('dialog input')).toHaveCount(1)
    await guest.locator('dialog .game-btn').tap()
    await expect(page.locator('.seats')).toContainText('Guest')
    await click(page, zh.lobby.addBot)
    await click(page, zh.lobby.start)
    await Promise.all([page, guest].map((p) => click(p, zh.action.auto)))
    await expect(guest.locator('.result')).toBeVisible({ timeout: 125000 })
    const scores = await guest.locator('.scoreboard b').allTextContents()
    await expect(button(page, zh.common.lobby)).toHaveCount(0)
    await expect(button(guest, zh.score.again)).toHaveCount(0)
    await guest.reload()
    await expect(guest.locator('.scoreboard b')).toHaveText(scores)
    await click(guest, zh.common.close)
    await expect(guest.locator('.turn-head')).toContainText(/\d/)
    await click(guest, zh.table.showResult)
    await guest.locator('.summary').getByRole('button', { name: zh.dialog.dissolve }).click()
    await click(guest, zh.vote.confirm)
    for (const p of [guest, page]) {
      await expect(p.locator('.final-screen')).toContainText(t('score.complete', { round: 1, total: 8 }))
      await expect(p.locator('.final-screen')).not.toContainText(zh.score.discarded)
    }
  } finally {
    await guest.close()
  }
})

test('supports mouse selection on an overlapping desktop hand and ends at the round limit', async ({
  page,
}) => {
  await click(page, zh.dialog.create)
  await expect(page.getByLabel(zh.common.counter)).toBeChecked()
  await expect(button(page, t('room.preset', { rounds: 8 }))).toHaveAttribute('aria-pressed', 'true')
  await page.getByLabel(zh.room.customRounds).fill('100')
  await expect(button(page, zh.room.create)).toBeDisabled()
  await page.getByLabel(zh.room.customRounds).fill('0')
  await expect(button(page, zh.room.create)).toBeDisabled()
  await click(page, t('room.preset', { rounds: 1 }))
  await page.getByLabel(zh.common.counter).uncheck()
  await click(page, zh.room.create)
  await expect(page.locator('.room-rules')).toContainText(t('lobby.rounds', { count: 1 }))
  await expect(page.locator('.room-rules')).toContainText(zh.lobby.counterOff)
  await click(page, zh.lobby.addBot)
  await click(page, zh.lobby.addBot)
  await click(page, zh.lobby.start)
  await expect(page.locator('.hand button')).toHaveCount(17)
  await expect(page.locator('.counter')).toHaveCount(0)
  await page.reload()
  await expect(page.locator('.room-meta')).toContainText(t('common.roundOf', { round: 1, total: 1 }))
  await expect(page.locator('.counter')).toHaveCount(0)
  await page.mouse.move(0, 0)
  for (const [width, height] of [
    [1280, 720],
    [1366, 768],
    [1440, 900],
    [1536, 864],
    [1920, 1080],
  ]) {
    await page.setViewportSize({ width, height })
    await assertBounds(page)
    await verifyDeck(page, true)
  }
  const hand = page.locator('.hand button')
  const a = await hand.nth(2).boundingBox()
  const b = await hand.nth(7).boundingBox()
  if (!a || !b) throw Error('Missing hand')
  await page.mouse.move(a.x + 10, a.y + 18)
  await page.mouse.down()
  await page.mouse.move(b.x + 10, b.y + 18, { steps: 12 })
  await expect(page.locator('.hand .selected')).toHaveCount(6)
  await page.mouse.move(a.x + 10, a.y + 18, { steps: 10 })
  await page.mouse.up()
  await expect(page.locator('.hand .selected')).toHaveCount(1)
  await page.mouse.dblclick(b.x + 10, b.y + 18)
  await expect(page.locator('.hand .selected')).toHaveCount(1)
  await page.mouse.click(960, 385)
  await expect(page.locator('.hand .selected')).toHaveCount(1)
  await page.mouse.dblclick(960, 385)
  await expect(page.locator('.hand .selected')).toHaveCount(0)
  await click(page, zh.action.auto)
  await expect(page.locator('.final-screen')).toContainText(zh.score.final, { timeout: 125000 })
  await expect(page.locator('.final-screen')).toContainText(t('score.complete', { round: 1, total: 1 }))
  await expect(button(page, zh.score.again)).toHaveCount(0)
  await expect(page.locator('.standings b')).toHaveCount(3)
  const score = await page.locator('.standings .is-me b').innerText()
  await click(page, zh.common.lobby)
  await click(page, zh.dialog.records)
  await expect(page.locator('.record b')).toHaveText(score)
})

test('transfers ownership and closes a two-player room with one vote', async ({ browser, page, baseURL }) => {
  const p = await browser.newPage({ locale, baseURL })
  await observe(p)
  try {
    await click(page, zh.dialog.create)
    await page.getByLabel(zh.room.customRounds).fill('13')
    await page.getByLabel(zh.common.counter).uncheck()
    await click(page, zh.room.create)
    const code = await page.getByTestId('room-code').innerText()
    await p.goto('/?room=' + code)
    await register(p, zh.lobby.friend)
    await p.locator('dialog .game-btn').click()
    await expect(p.locator('.room-rules')).toContainText(t('lobby.rounds', { count: 13 }))
    await expect(p.locator('.room-rules')).toContainText(zh.lobby.counterOff)
    await click(page, zh.lobby.leave)
    await expect(button(p, zh.lobby.addBot)).toHaveCount(2)
    await page.goto('/?room=' + code)
    await page.locator('dialog .game-btn').click()
    await expect(page.locator('.room-rules')).toContainText(t('lobby.rounds', { count: 13 }))
    await click(page, zh.dialog.dissolve)
    await expect(page.getByRole('dialog')).toContainText(zh.vote.alone)
    await click(page, zh.vote.confirm)
    for (const client of [p, page]) {
      await expect(client.locator('.final-screen')).toContainText(
        t('score.complete', { round: 0, total: 13 }),
      )
      await expect(client.locator('.standings')).toHaveCount(0)
    }
    await click(page, zh.common.lobby)
    await click(page, zh.dialog.create)
    await click(page, zh.room.create)
    const another = await page.getByTestId('room-code').innerText()
    await p.goto('/?room=' + another)
    await click(p, zh.common.lobby)
    await expect(p.getByLabel(zh.common.code)).toHaveValue(another)
    await p.locator('dialog .game-btn').click()
    await expect(p.getByTestId('room-code')).toHaveText(another)
  } finally {
    await p.close()
  }
})

test('keeps both rounds and totals in sync after a reload', async ({ page }) => {
  test.setTimeout(285000)
  await click(page, zh.dialog.create)
  await page.getByLabel(zh.room.customRounds).fill('2')
  await click(page, zh.room.create)
  await click(page, zh.lobby.addBot)
  await click(page, zh.lobby.addBot)
  await click(page, zh.lobby.start)
  await click(page, zh.action.auto)
  await expect(page.locator('.result')).toBeVisible({ timeout: 125000 })
  const first = await page.locator('.scoreboard .is-me b').innerText()
  await page.locator('.summary').getByRole('button', { name: zh.dialog.dissolve }).click()
  await click(page, zh.common.cancel)
  await expect(page.locator('.next-deal')).toBeVisible()
  await expect(button(page, zh.score.again)).toHaveCount(0)
  await expect(page.locator('.room-meta')).toContainText(t('common.roundOf', { round: 2, total: 2 }), {
    timeout: 10000,
  })
  await expect(page.locator('.counter')).toBeVisible()
  await click(page, zh.action.auto)
  await expect(page.locator('.final-screen')).toContainText(t('score.complete', { round: 2, total: 2 }), {
    timeout: 125000,
  })
  await page.reload()
  await page.locator('details summary').click()
  const totals = await page.locator('.standings b').allTextContents()
  const rows = page.locator('.breakdown tbody tr')
  await expect(rows).toHaveCount(2)
  const [one, two] = await Promise.all([0, 1].map((i) => rows.nth(i).locator('td').allTextContents()))
  expect(totals.map(Number)).toEqual(one.map((x, i) => Number(x) + Number(two[i])))
  expect(one.map(Number).reduce((a, b) => a + b)).toBe(0)
  expect(two.map(Number).reduce((a, b) => a + b)).toBe(0)
  expect(
    one[
      await page
        .locator('.standings .is-me')
        .evaluate((e) => Array.from(e.parentElement!.children).indexOf(e) - 1)
    ],
  ).toBe(first)
  await click(page, zh.common.lobby)
  await click(page, zh.dialog.records)
  await expect(page.locator('.record')).toHaveCount(2)
})

test('restores the last result once after disconnecting at settlement', async ({
  browser,
  page,
  baseURL,
}) => {
  const guest = await browser.newPage({ locale, baseURL })
  await observe(guest)
  try {
    await click(page, zh.dialog.create)
    await click(page, t('room.preset', { rounds: 1 }))
    await click(page, zh.room.create)
    const code = await page.getByTestId('room-code').innerText()
    await guest.goto('/?room=' + code)
    await register(guest, 'Hill')
    await guest.locator('dialog .game-btn').click()
    await expect(page.locator('.seats')).toContainText('Hill')
    await click(page, zh.lobby.addBot)
    await click(page, zh.lobby.start)
    await click(guest, zh.action.auto)
    await expect(button(guest, zh.action.stop)).toBeVisible()
    await guest.context().setOffline(true)
    await expect(guest.locator('.connecting')).toBeVisible()
    await click(page, zh.action.auto)
    await expect(page.locator('.final-screen')).toBeVisible({ timeout: 125000 })
    const guestScore = await page
      .locator('.standings>div')
      .filter({ hasText: 'Hill' })
      .locator('b')
      .innerText()
    await guest.context().setOffline(false)
    await expect(guest.locator('.final-screen')).toContainText(t('score.complete', { round: 1, total: 1 }), {
      timeout: 15000,
    })
    await expect(guest.locator('.standings .is-me b')).toHaveText(guestScore)
    await guest.reload()
    await expect(guest.locator('.standings .is-me b')).toHaveText(guestScore)
    await click(guest, zh.common.lobby)
    await click(guest, zh.dialog.records)
    await expect(guest.locator('.totals b').first()).toHaveText('1')
    await expect(guest.locator('.record b')).toHaveText(guestScore)
  } finally {
    await guest.close()
  }
})

test('separates account history and a local archive across logins', async ({ page, browser, baseURL }) => {
  const username = await page.locator('.identity strong').innerText()
  await click(page, zh.lobby.account)
  await click(page, zh.auth.signOut)
  await expect(page.locator('.auth-form input')).toHaveCount(2)
  await login(page, username, '2')
  await expect(page.getByRole('alert')).toContainText(zh.message.wrongCredentials)
  await login(page, username, '1')
  await expect(page.locator('.identity strong')).toHaveText(username)
  await page.evaluate(
    (role) =>
      localStorage.setItem(
        'orange.stats',
        JSON.stringify({
          games: 36,
          wins: 19,
          points: 5,
          recent: [{ id: 'old', time: Date.now(), solo: false, code: '648921', role, round: 3, points: 2 }],
        }),
      ),
    zh.common.farmer,
  )
  await click(page, zh.dialog.records)
  await expect(page.locator('.totals b').first()).toHaveText('0')
  await click(page, zh.records.archive)
  await expect(page.locator('.totals b').first()).toHaveText('36')
  await expect(page.locator('.record')).toContainText('648921')
  await expect(page.locator('.record')).toContainText(zh.common.farmer)
  await click(page, zh.common.close)
  await click(page, zh.lobby.play)
  await click(page, zh.action.auto)
  await expect(page.locator('.scoreboard')).toBeVisible({ timeout: 125000 })
  const points = await page.locator('.scoreboard .is-me b').innerText()
  const fresh = await browser.newPage({ locale, baseURL })
  try {
    await observe(fresh)
    await fresh.goto('/')
    await login(fresh, username, '1')
    await expect(fresh.locator('.network')).toHaveText(zh.common.connected)
    await click(fresh, zh.dialog.records)
    await expect(fresh.locator('.record')).toHaveCount(1)
    await expect(fresh.locator('.record b')).toHaveText(points)
    await expect(button(fresh, zh.records.archive)).toHaveCount(0)
    await expect(fresh.locator('.totals b').first()).toHaveText('1')
    await click(fresh, zh.common.close)
    await click(fresh, zh.lobby.account)
    await click(fresh, zh.auth.signOut)
    await register(fresh, 'Other', ' ')
    await click(fresh, zh.dialog.records)
    await expect(fresh.locator('.no-record')).toBeVisible()
  } finally {
    await fresh.close()
  }
})

test('syncs room rules, waits for a manual double and times out only on play', async ({
  page,
  browser,
  baseURL,
}) => {
  const guests = await Promise.all([
    browser.newPage({ locale, baseURL }),
    browser.newPage({ locale, baseURL }),
  ])
  const players = [page, ...guests]
  try {
    await click(page, zh.dialog.create)
    const sheet = page.getByRole('dialog')
    await expect(sheet.getByRole('checkbox')).toHaveCount(2)
    await expect(button(page, zh.room.free)).toHaveAttribute('aria-pressed', 'true')
    await expect(sheet.locator('select')).toHaveCount(0)
    const limit = sheet.getByRole('spinbutton', { name: zh.room.turnTime })
    await expect(limit).toHaveValue('20')
    for (const invalid of ['', '4', '5.5', '21']) {
      await limit.fill(invalid)
      await expect(button(page, zh.room.create)).toBeDisabled()
      await expect(sheet.locator('.hint.invalid')).toHaveText(t('room.invalidTime', { min: 5, max: 20 }))
    }
    await limit.fill('5')
    await expect(sheet.locator('.hint.invalid')).toHaveCount(0)
    await click(page, zh.room.forcedThree)
    await page.getByLabel(zh.room.mustBid).check()
    await click(page, zh.room.create)
    const code = await page.getByTestId('room-code').innerText()
    for (const [i, p] of guests.entries()) {
      await observe(p)
      await p.goto('/?room=' + code)
      await register(p, zh.common.app.repeat(2) + i)
      await p.locator('dialog .game-btn').click()
      await expect(p.locator('.room-rules')).toContainText(zh.lobby.mustBid)
      await expect(p.locator('.room-rules')).toContainText(t('lobby.turnTime', { seconds: 5 }))
      await expect(p.locator('.room-rules')).toContainText(zh.lobby.forcedThree)
    }
    await click(page, zh.lobby.start)
    const table = page.locator('main.table')
    await table.waitFor()
    const first = Number(await table.getAttribute('data-current'))
    const starter = players[first]
    const hand = await starter.locator('.hand button').evaluateAll((els) => els.map((x) => x.ariaLabel))
    if (
      (hand.includes(zh.cards.high) && hand.includes(zh.cards.low)) ||
      hand.filter((n) => n?.endsWith('2')).length === 4
    )
      await expect(button(starter, zh.action.skipCall)).toBeDisabled()
    else await expect(button(starter, zh.action.skipCall)).toBeEnabled()
    await expect(button(starter, bid(1))).toBeDisabled()
    await expect(button(starter, bid(2))).toBeDisabled()
    await click(starter, bid(3))
    await expect(table).toHaveAttribute('data-step', '1')
    await expect(starter.locator('.factor strong')).toHaveText('3')
    await expect(button(starter, zh.action.skipDouble)).toBeDisabled()
    await expect(button(starter, zh.action.double)).toBeEnabled()
    await expect(starter.locator('.clock')).toHaveCount(0)
    await starter.reload()
    await expect(button(starter, zh.action.skipDouble)).toBeDisabled()
    const watcher = players[(first + 1) % 3]
    await expect(watcher.locator('.turn-label')).toBeVisible()
    await Promise.all([
      starter.waitForTimeout(12500),
      (async () => {
        for (const [width, height] of [
          [568, 320],
          [320, 568],
          [740, 360],
          [1024, 600],
          [1920, 1080],
          [2560, 1440],
          [3840, 2160],
          [1366, 768],
        ]) {
          await watcher.setViewportSize({ width, height })
          await assertBounds(watcher)
        }
      })(),
    ])
    for (const i of [0, 1, 2]) {
      const p = players[(first + i) % 3]
      await expect(button(p, zh.action.skipDouble)).toBeDisabled()
      await click(p, zh.action.double)
    }
    await expect(starter.locator('.clock')).toHaveText(/^[45]$/)
    await expect(button(starter, zh.action.stop)).toBeVisible({ timeout: 7500 })
    await click(starter, zh.dialog.dissolve)
    await click(starter, zh.vote.start)
    await click(players[(first + 1) % 3], zh.vote.agree)
    await expect(page.locator('.final-screen')).toContainText(t('score.complete', { round: 0, total: 8 }))
  } finally {
    await Promise.all(guests.map((p) => p.close()))
  }
})

test('scales the lobby and room form and propagates sign-out to another tab', async ({ page }) => {
  const another = await page.context().newPage()
  await observe(another)
  try {
    await another.goto('/')
    await expect(another.locator('.network')).toHaveText(zh.common.connected)
    await expect(another.locator('.identity strong')).toHaveText(
      await page.locator('.identity strong').innerText(),
    )
    const sizes: { width: number; button: number; sheet: number }[] = []
    for (const [width, height] of [
      [960, 540],
      [1366, 768],
      [1920, 1080],
      [2560, 1440],
      [3840, 2160],
    ]) {
      await page.setViewportSize({ width, height })
      await assertBounds(page)
      expect(
        await page.locator('.lobby').evaluate((el) => el.scrollHeight - el.clientHeight),
      ).toBeLessThanOrEqual(1)
      const button = (await page.locator('.quick').boundingBox())!.width
      await click(page, zh.dialog.create)
      const sheet = page.locator('dialog')
      const sheetWidth = (await sheet.boundingBox())!.width
      const last = sizes.at(-1)
      if (last && last.width >= 1366) {
        expect(button).toBeGreaterThan(last.button)
        expect(sheetWidth).toBeGreaterThan(last.sheet)
      }
      sizes.push({ width, button, sheet: sheetWidth })
      await click(page, zh.common.close)
    }
    await click(page, zh.lobby.account)
    await click(page, zh.auth.signOut)
    await expect(another.locator('.auth-form')).toBeVisible()
    await another.reload()
    await expect(another.locator('.auth-form')).toBeVisible()
  } finally {
    await another.close()
  }
})

test('keeps play history available without the counter and restores all seats after reconnect', async ({
  page,
  browser,
  baseURL,
}) => {
  const guests = await Promise.all([
    browser.newPage({ locale, baseURL }),
    browser.newPage({ locale, baseURL }),
  ])
  const players = [page, ...guests]
  try {
    await click(page, zh.dialog.create)
    await page.getByLabel(zh.common.counter).uncheck()
    await click(page, zh.room.create)
    const code = await page.getByTestId('room-code').innerText()
    for (const [i, p] of guests.entries()) {
      await observe(p)
      await p.goto('/?room=' + code)
      await register(p, 'P' + i)
      await p.locator('dialog .game-btn').click()
      await p.getByTestId('room-code').waitFor()
    }
    await click(page, zh.lobby.start)
    const table = page.locator('main.table')
    await table.waitFor()
    const first = Number(await table.getAttribute('data-current'))
    const seats = [first, (first + 1) % 3, (first + 2) % 3]
    const [owner, lower, upper] = seats.map((i) => players[i])
    const key = button(owner, zh.history.button)
    await key.focus()
    for (const shortcut of ['Enter', 'Space']) {
      await owner.keyboard.down(shortcut)
      await expect(owner.locator('.history-empty')).toHaveText(zh.history.pending)
      await owner.keyboard.up(shortcut)
      await expect(owner.locator('.kitty')).toBeVisible()
    }
    await click(owner, bid(1))
    await click(lower, zh.action.skipCall)
    await click(upper, zh.action.skipCall)
    for (const p of [owner, lower, upper]) await click(p, zh.action.skipDouble)
    await expect(button(owner, zh.action.hint)).toBeEnabled()
    const hand = owner.locator('.hand button')
    const firstCard = await hand.first().boundingBox()
    const lastCard = await hand.last().boundingBox()
    if (!firstCard || !lastCard) throw Error('Missing landlord hand')
    const ranks = await hand.evaluateAll(
      (cards, labels) => cards.map((c) => labels.findIndex((l) => c.ariaLabel?.endsWith(l))),
      ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2', zh.cards.low, zh.cards.high],
    )
    const unique = [...new Set(ranks)].filter((r) => r >= 0 && r < 12)
    const run = unique.find((r, i) => r - unique[i + 4] === 4)
    if (run !== undefined) {
      const from = await hand.nth(ranks.indexOf(run)).boundingBox()
      const to = await hand.nth(ranks.lastIndexOf(run - 4)).boundingBox()
      if (!from || !to) throw Error('Missing selected cards')
      await owner.mouse.move(from.x + 8, from.y + 26)
      await owner.mouse.down()
      await owner.mouse.move(to.x + 8, to.y + 26, { steps: 10 })
      await owner.mouse.up()
      const chosen = await owner
        .locator('.hand .selected')
        .evaluateAll((cards) => cards.map((el) => Number(el.getAttribute('data-at'))))
      const shape = chosen.map((idx) => ranks[idx])
      expect([...new Set(shape)]).toEqual([run, run - 1, run - 2, run - 3, run - 4])
      await expect(button(owner, zh.action.play)).toBeEnabled()
      await owner.mouse.dblclick(683, 280)
      await expect(owner.locator('.hand .selected')).toHaveCount(0)
    }
    await owner.keyboard.down('h')
    await expect(owner.locator('.history-player span')).toHaveText([
      zh.history.landlord,
      zh.history.next,
      zh.history.previous,
    ])
    await expect(owner.locator('.history-empty')).toHaveText(zh.history.empty)
    await expect(owner.locator('.play-history')).not.toContainText(
      new RegExp([bid(1), zh.action.skipDouble, zh.action.skipCall].join('|')),
    )
    const cards: string[] = []
    for (let i = 0; i < 14; i++) {
      const last = owner.locator('.hand button').last()
      await expect(button(owner, zh.action.hint)).toBeEnabled()
      cards.push((await last.getAttribute('aria-label'))!)
      await last.click()
      await click(owner, zh.action.play)
      const pass = new RegExp('^(' + zh.action.pass + '|' + zh.action.cantBeat + ')$')
      await lower.getByRole('button', { name: pass }).click()
      await upper.getByRole('button', { name: pass }).click()
      if (i === 0) {
        await expect(owner.locator('.history-hand')).toHaveCount(1)
        await expect(owner.locator('.history-pass')).toHaveCount(2)
        await owner.keyboard.up('h')
        await expect(owner.locator('.counter')).toHaveCount(0)
        await expect(owner.locator('.kitty')).toBeVisible()
      }
    }
    await upper.addInitScript(() => {
      const observer = new MutationObserver(() => {
        if (!document.querySelector('.history-key')) return
        observer.disconnect()
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'h' }))
      })
      observer.observe(document, { childList: true, subtree: true })
    })
    await upper.reload()
    await expect(upper.locator('main.table')).toHaveAttribute('data-phase', 'play')
    await expect(upper.locator('.play-history tr')).toHaveCount(3)
    await upper.keyboard.up('h')
    await expect(upper.locator('.kitty')).toBeVisible()
    for (const p of players) {
      await p.keyboard.down('h')
      const rows = p.locator('.play-history tr')
      await expect(rows).toHaveCount(3)
      expect(await rows.evaluateAll((els) => els.map((el) => Number(el.getAttribute('data-seat'))))).toEqual(
        seats,
      )
      await expect(rows.nth(seats.indexOf(players.indexOf(p))).locator('em')).toHaveText(zh.common.me)
      expect(
        await rows
          .locator('.history-player bdi')
          .evaluateAll((els) => els.every((el) => el.scrollWidth <= el.clientWidth + 1)),
      ).toBe(true)
      expect(
        await rows
          .first()
          .locator('.history-hand b')
          .evaluateAll((els) => els.map((e) => e.ariaLabel)),
      ).toEqual(cards)
      for (const row of [1, 2]) await expect(rows.nth(row).locator('.history-pass')).toHaveCount(14)
      await p.keyboard.up('h')
      await expect(p.locator('.counter,.play-history')).toHaveCount(0)
    }
    await owner.setViewportSize({ width: 360, height: 740 })
    await key.hover()
    await owner.mouse.down()
    const scroller = owner.locator('.play-history')
    await expect(scroller).toBeVisible()
    const position = () => scroller.evaluate((el) => el.scrollLeft)
    const newest = await position()
    expect(newest).toBeGreaterThan(0)
    const fixed = await scroller.locator('th').first().boundingBox()
    await owner.mouse.move(3, 40, { steps: 12 })
    expect(await position()).toBeLessThan(newest)
    await owner.keyboard.press('ArrowLeft')
    await expect.poll(position).toBe(0)
    expect(await scroller.locator('th').first().boundingBox()).toEqual(fixed)
    await owner.keyboard.press('ArrowRight')
    expect(await position()).toBeGreaterThan(0)
    await owner.mouse.up()
    await expect(owner.locator('.kitty')).toBeVisible()
    await owner.keyboard.down('h')
    await expect(scroller).toBeVisible()
    await owner.evaluate(() => window.dispatchEvent(new Event('blur')))
    await expect(scroller).toHaveCount(0)
    await owner.keyboard.up('h')
    await click(owner, zh.dialog.dissolve)
    await click(owner, zh.vote.start)
    await click(lower, zh.vote.agree)
    await expect(owner.locator('.final-screen')).toBeVisible()
  } finally {
    await Promise.all(guests.map((p) => p.close()))
  }
})
