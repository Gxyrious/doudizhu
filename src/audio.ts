import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { turnName } from './labels'
import { selectVoice } from './locales'
import type { RoomView } from '../shared/protocol'
import type { Settings } from './model'

let context: AudioContext | undefined
let master: GainNode
let options: Settings
let effectsBus: GainNode
const speech = 'speechSynthesis' in window ? window.speechSynthesis : undefined
export function localVoice(language: string) {
  return selectVoice(language, speech?.getVoices() ?? [])
}

function volumes() {
  if (!context) return
  master.gain.value = options.muted || document.hidden ? 0 : 1
  effectsBus.gain.value = options.effects / 100
  if (options.muted || document.hidden || !options.voice) speech?.cancel()
}

function note(
  frequency: number,
  duration: number,
  strength: number,
  delay = 0,
  wave: OscillatorType = 'sine',
  end = frequency,
) {
  if (!context || options.muted || document.hidden || !frequency) return
  const t = context.currentTime + delay
  const osc = context.createOscillator()
  const env = context.createGain()
  osc.type = wave
  osc.frequency.setValueAtTime(frequency, t)
  osc.frequency.exponentialRampToValueAtTime(end, t + duration)
  env.gain.setValueAtTime(0.0001, t)
  env.gain.exponentialRampToValueAtTime(strength, t + 0.006)
  env.gain.exponentialRampToValueAtTime(0.0001, t + duration)
  osc.connect(env).connect(effectsBus)
  osc.start(t)
  osc.stop(t + duration + 0.02)
}

export function unlock() {
  if (!window.AudioContext) return
  if (!context) {
    context = new AudioContext()
    master = context.createGain()
    effectsBus = context.createGain()
    effectsBus.connect(master)
    master.connect(context.destination)
    volumes()
  }
  if (context.state === 'suspended') void context.resume()
}

export function sound(
  kind: 'click' | 'choose' | 'deal' | 'play' | 'pass' | 'turn' | 'win' | 'lose' | 'bomb' | 'hurry',
) {
  if (!context) return
  if (kind === 'click') note(620, 0.09, 0.22, 0, 'sine', 1090)
  if (kind === 'choose') note(870, 0.075, 0.17, 0, 'triangle', 500)
  if (kind === 'deal') {
    for (let i = 0; i < 13; i++) note(350 + i * 40, 0.065, 0.12, 0.042 * i, 'triangle', 155)
  }
  if (kind === 'play') {
    note(500, 0.16, 0.22, 0, 'triangle', 120)
    note(1750, 0.08, 0.06, 0.018, 'sine', 500)
  }
  if (kind === 'turn' || kind === 'hurry') note(kind === 'turn' ? 880 : 740, 0.32, 0.17)
  if (kind === 'pass') note(490, 0.14, 0.15, 0, 'sine', 245)
  if (kind === 'bomb') {
    note(190, 0.92, 0.5, 0, 'triangle', 31)
    note(330, 0.36, 0.19, 0.04, 'sawtooth', 40)
  }
  if (kind === 'win' || kind === 'lose') {
    const seq = kind === 'win' ? [523, 659, 784, 1046, 0, 784, 1046] : [659, 587, 523, 392]
    seq.forEach((f, i) => note(f, 0.59, 0.22, i * 0.13, 'triangle'))
  }
}

export function say(text: string, language: string) {
  const voice = localVoice(language)
  if (!voice || !speech || !options.voice || options.muted || document.hidden) return
  speech.cancel()
  const utterance = new SpeechSynthesisUtterance(text)
  utterance.voice = voice
  utterance.lang = voice.lang
  utterance.volume = options.voice / 100
  utterance.rate = 1.25
  speech.speak(utterance)
}

export function useSound(settings: Settings, view: RoomView | null) {
  const { t, i18n } = useTranslation()
  const language = i18n.language
  const last = useRef('')
  useEffect(() => {
    options = settings
    volumes()
  }, [settings])
  useEffect(() => {
    speech?.cancel()
    speech?.getVoices()
  }, [language])
  useEffect(() => {
    const gesture = (e: Event) => {
      unlock()
      if ((e.target as Element)?.closest('button:not([disabled]):not(.poker)')) sound('click')
    }
    document.addEventListener('pointerdown', gesture)
    document.addEventListener('keydown', unlock)
    document.addEventListener('visibilitychange', volumes)
    return () => {
      document.removeEventListener('pointerdown', gesture)
      document.removeEventListener('keydown', unlock)
      document.removeEventListener('visibilitychange', volumes)
      void context?.close()
      context = undefined
      speech?.cancel()
    }
  }, [])
  useEffect(() => {
    const game = view?.board
    if (!game) {
      last.current = ''
      return
    }
    const key = view.code + ':' + view.round + ':' + game.step
    if (key === last.current) return
    last.current = key
    const turn = game.history.at(-1)
    if (game.result) {
      sound(game.result.points[view.me] > 0 ? 'win' : 'lose')
      if (game.result.spring) say(t(`score.${game.result.spring}`), language)
      else if (turn) say(turnName(t, turn, true), language)
    } else {
      if (!turn) sound('deal')
      else {
        const type = turn.move?.shape
        sound(type === 'bomb' || type === 'rocket' ? 'bomb' : turn.type === 'pass' ? 'pass' : 'play')
        say(turnName(t, turn, true), language)
      }
      if (view.me === game.current && !view.seats[view.me]?.auto) sound('turn')
    }
  }, [view, language, t])
}
