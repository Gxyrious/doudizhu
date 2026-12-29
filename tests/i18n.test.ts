import { createInstance } from 'i18next'
import { describe, expect, it } from 'vitest'
import { deck, identify } from '../shared/cards'
import { cardName, displayName, turnName } from '../src/labels'
import { locales, preferredLocale, resources, selectVoice } from '../src/locales'

const instance = createInstance()
void instance.init({ resources, initAsync: false, fallbackLng: false })

function signature(dictionary: typeof resources.en.translation) {
  return Object.fromEntries(
    Object.entries(dictionary).flatMap(([group, entries]) =>
      Object.entries(entries).map(([key, text]) => {
        expect(text.trim(), group + '.' + key).not.toBe('')
        return [group + '.' + key, (text.match(/{{[^{}]+}}|<[^<>]+>/g) ?? []).sort()]
      }),
    ),
  )
}

describe.each(locales)('%s', (language) => {
  const t = instance.getFixedT(language)
  const labels = resources[language].translation

  it('provides the complete set of labels, variables and inline tags', () => {
    expect(signature(labels)).toEqual(signature(resources.en.translation))
  })

  it('names every card and announces decisions, ranks and combinations', () => {
    const names = deck().map((card) => cardName(t, card))
    expect(new Set(names).size).toBe(54)
    expect(names.slice(52)).toEqual([labels.cards.low, labels.cards.high])
    expect(turnName(t, { seat: 1, type: 'bid', score: 0 })).toBe(labels.action.skipCall)
    expect(turnName(t, { seat: 1, type: 'bid', score: 3 }, true)).toBe(
      labels.action.bid.replace('{{score}}', '3'),
    )
    const pair = { seat: 0, type: 'play', move: identify([44, 45])! } as const
    expect(turnName(t, pair)).toBe(labels.shape.pair)
    expect(turnName(t, pair, true)).toBe(labels.voice.pair.replace('{{rank}}', labels.voice.A))
    expect(turnName(t, { seat: 2, type: 'play', move: identify([52, 53])! }, true)).toBe(labels.shape.rocket)
  })

  it('translates bots while keeping player names intact', () => {
    const person = { avatar: 1, name: 'spade', bot: false }
    expect(displayName(t, person)).toBe(person.name)
    expect(displayName(t, { ...person, bot: true })).toBe(labels.avatar.spade)
  })
})

it('prefers a valid saved choice, then the first supported browser language', () => {
  expect(preferredLocale('ja', ['en-US'])).toBe('ja')
  expect(preferredLocale('constructor', ['es', 'zh-Hant', 'en'])).toBe('zh-TW')
  expect(preferredLocale(null, ['zh-Hans-HK'])).toBe('zh-CN')
  expect(preferredLocale(null, ['zh_HK'])).toBe('zh-TW')
  expect(preferredLocale(null, ['zh-SG'])).toBe('zh-CN')
  expect(preferredLocale(false, ['fr-CA', 'JA-jp'])).toBe('ja')
  expect(preferredLocale(null, ['en-GB', 'ja'])).toBe('en')
  expect(preferredLocale(null, [])).toBe('en')
})

it('only selects installed voices, preferring the selected regional variant', () => {
  const local = (lang: string) => ({ lang, localService: true })
  const voices = [local('fr-FR'), local('zh-CN'), local('cmn-Hant-TW'), { lang: 'ja', localService: false }]
  expect(selectVoice('zh-TW', voices)).toEqual(voices[2])
  expect(selectVoice('zh-CN', voices)).toEqual(voices[1])
  expect(selectVoice('zh-TW', voices.slice(0, 2))).toEqual(voices[1])
  expect(selectVoice('en', voices)).toBeUndefined()
  expect(selectVoice('ja', voices)).toBeUndefined()
  expect(selectVoice('en', [local('en-GB')])?.lang).toBe('en-GB')
})

it('distinguishes singular and plural card and round counts in English', () => {
  const t = instance.getFixedT('en')
  for (const count of [0, 1, 2]) {
    const form = count === 1 ? 'one' : 'other'
    const { cards, lobby } = resources.en.translation
    expect(t('cards.count', { count })).toBe(cards[`count_${form}`].replace('{{count}}', String(count)))
    expect(t('lobby.rounds', { count })).toBe(lobby[`rounds_${form}`].replace('{{count}}', String(count)))
  }
})
