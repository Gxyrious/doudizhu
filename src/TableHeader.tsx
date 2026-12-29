import { useTranslation } from 'react-i18next'
import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { ArrowLeft, History } from 'lucide-react'
import { rankName, roundName } from './labels'
import { multiplier } from '../shared/game'
import { counterRanks } from '../shared/room-rules'
import { Spread } from './Cards'
import { Utilities, type ScreenProps } from './Lobby'
import { PlayHistory } from './PlayHistory'

function CardCounter({ counts }: { counts: number[] }) {
  const { t } = useTranslation()
  return (
    <div className="counter" role="group" aria-label={t('common.counter')}>
      <span>{t('common.counter')}</span>
      <div className="count-grid">
        {counterRanks.map((r, i) => {
          const label = rankName(t, r, true)
          return (
            <div
              key={r}
              className={counts[i] === 0 ? 'empty' : ''}
              aria-label={t('cards.remaining', { rank: rankName(t, r), amount: counts[i] })}
            >
              <span>
                {r < 16 ? (
                  label
                ) : (
                  <>
                    {label[0]}
                    <span>{label.slice(1)}</span>
                  </>
                )}
              </span>
              <b>{counts[i]}</b>
            </div>
          )
        })}
      </div>
    </div>
  )
}

type Props = Omit<ScreenProps, 'send'> & { blocked: boolean }
export function TableHeader({ view, blocked, ...controls }: Props) {
  const { t } = useTranslation()
  const g = view.board!
  const button = useRef<HTMLButtonElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const pointerX = useRef(0)
  const [held, setHeld] = useState<string | number | null>(null)
  const showing = held !== null && !blocked
  const release = (e: PointerEvent) => {
    const id = e.pointerId
    setHeld((value) => (value === id ? null : value))
  }
  useLayoutEffect(() => {
    const reset = () => setHeld(null)
    if (blocked) {
      reset()
      return
    }
    function down(e: KeyboardEvent) {
      if (e.altKey || e.ctrlKey || e.metaKey || e.isComposing) return
      if (e.key === 'Escape') return reset()
      const el = scroller.current
      if (el && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        e.preventDefault()
        el.scrollLeft += (e.key === 'ArrowLeft' ? -1 : 1) * el.clientWidth * 0.55
        return
      }
      const focused = e.target === button.current && (e.key === 'Enter' || e.key === ' ')
      if (!focused && e.key.toLowerCase() !== 'h') return
      if (
        e.target instanceof HTMLElement &&
        (e.target.isContentEditable || e.target.matches('input, textarea, select'))
      )
        return
      e.preventDefault()
      if (!e.repeat) setHeld((current) => current ?? e.key.toLowerCase())
    }
    function up(e: KeyboardEvent) {
      const key = e.key.toLowerCase()
      setHeld((value) => (value === key ? null : value))
    }
    function wheel(e: WheelEvent) {
      const el = scroller.current
      if (!el || e.ctrlKey || el.scrollWidth <= el.clientWidth) return
      e.preventDefault()
      el.scrollLeft += (e.deltaX || e.deltaY) * (e.deltaMode === 1 ? 24 : 1)
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', reset)
    window.addEventListener('wheel', wheel, { passive: false })
    document.addEventListener('visibilitychange', reset)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', reset)
      window.removeEventListener('wheel', wheel)
      document.removeEventListener('visibilitychange', reset)
    }
  }, [blocked])

  return (
    <>
      <div className="topbar">
        <div className="table-nav">
          {view.solo && (
            <button
              className="round"
              title={t('dialog.exit')}
              aria-label={t('dialog.exit')}
              onClick={() => controls.open('exit')}
            >
              <ArrowLeft />
            </button>
          )}
          <div className="room-meta">
            <strong>{view.solo ? t('common.practice') : t('table.room', { code: view.code })}</strong>
            <span>{roundName(t, view)}</span>
          </div>
        </div>
        <div className="tools">
          {!view.solo && (
            <button className="mini disband" onClick={() => controls.open('dissolve')}>
              {t('dialog.dissolve')}
            </button>
          )}
          <button
            ref={button}
            className="round history-key"
            disabled={blocked}
            title={showing ? undefined : t('history.hint')}
            aria-label={t('history.button')}
            aria-keyshortcuts="H"
            aria-pressed={showing}
            aria-controls="table-info"
            onPointerDown={(event) => {
              if (blocked || !event.isPrimary || event.button !== 0) return
              event.currentTarget.setPointerCapture(event.pointerId)
              pointerX.current = event.clientX
              setHeld(event.pointerId)
            }}
            onPointerMove={(event) => {
              const el = scroller.current
              if (!el || held !== event.pointerId) return
              const delta = event.clientX - pointerX.current
              pointerX.current = event.clientX
              el.scrollLeft += delta * Math.max(1, el.scrollWidth / innerWidth)
            }}
            onPointerUp={release}
            onPointerCancel={release}
            onLostPointerCapture={release}
            onContextMenu={(e) => e.preventDefault()}
            onBlur={() => setHeld((value) => (value === 'enter' || value === ' ' ? null : value))}
          >
            <History />
            <span>{t('history.button')}</span>
            <kbd>H</kbd>
          </button>
          <Utilities {...controls} />
        </div>
      </div>

      <section
        id="table-info"
        className="table-info"
        aria-label={showing ? t('history.region') : t('table.info')}
      >
        {showing ? (
          <PlayHistory view={view} scroller={scroller} />
        ) : (
          <div className="round-info">
            <div className="kitty">
              <Spread cards={g.bottom.length ? g.bottom : [-1, -2, -3]} backs={!g.bottom.length} />
              <div className="factor">
                <span>
                  {t('common.base')} <strong>{g.base || '–'}</strong>
                </span>
                <b>×{multiplier(g)}</b>
              </div>
            </div>
            {view.remaining && <CardCounter counts={view.remaining} />}
          </div>
        )}
      </section>
    </>
  )
}
