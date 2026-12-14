import { createEffect, createMemo, createSignal, For, onSettled, Show } from 'solid-js'
import Snow from './components/Snow.tsx'
import { MusicPlayer } from './music.ts'
import { assetUrl, imageUrl, paragraphs, story } from './story/index.ts'

const PAGE_COUNT = story.pages.length
/** Index 0 = cover, 1..PAGE_COUNT = story pages, PAGE_COUNT + 1 = the end. */
const LAST = PAGE_COUNT + 1

function indexFromHash(): number {
  const m = location.hash.match(/^#\/(\d+)$/)
  const n = m ? Number(m[1]) : 0
  return Math.max(0, Math.min(LAST, n))
}

const music = new MusicPlayer()

export default function App() {
  const [index, setIndex] = createSignal(indexFromHash())
  const [started, setStarted] = createSignal(false)
  const [muted, setMuted] = createSignal(localStorage.getItem('muted') === '1')

  const go = (i: number) => {
    const next = Math.max(0, Math.min(LAST, i))
    if (next === 0) {
      history.replaceState(null, '', location.pathname + location.search)
      setIndex(0)
    } else {
      // Update state right away so rapid key presses don't read a stale index
      // while the hashchange event is still pending.
      setIndex(next)
      location.hash = `#/${next}`
    }
  }
  const nextPage = () => {
    if (!started()) setStarted(true)
    go(index() + 1)
  }
  const prevPage = () => go(index() - 1)

  const toggleMute = () => {
    const m = !muted()
    setMuted(m)
    localStorage.setItem('muted', m ? '1' : '0')
  }

  // Global listeners: hash routing, keyboard, swipe.
  onSettled(() => {
    const onHash = () => setIndex(indexFromHash())
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') {
        e.preventDefault()
        nextPage()
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault()
        prevPage()
      } else if (e.key === 'm') {
        toggleMute()
      }
    }
    let startX = 0
    let startY = 0
    const onTouchStart = (e: TouchEvent) => {
      startX = e.touches[0].clientX
      startY = e.touches[0].clientY
    }
    const onTouchEnd = (e: TouchEvent) => {
      const dx = e.changedTouches[0].clientX - startX
      const dy = e.changedTouches[0].clientY - startY
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        if (dx < 0) nextPage()
        else prevPage()
      }
    }
    window.addEventListener('hashchange', onHash)
    window.addEventListener('keydown', onKey)
    window.addEventListener('touchstart', onTouchStart, { passive: true })
    window.addEventListener('touchend', onTouchEnd, { passive: true })
    return () => {
      window.removeEventListener('hashchange', onHash)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('touchstart', onTouchStart)
      window.removeEventListener('touchend', onTouchEnd)
    }
  })

  // Music: page track if set, else default. Only after the reader has interacted.
  const track = createMemo(() => {
    const i = index()
    const page = i >= 1 && i <= PAGE_COUNT ? story.pages[i - 1] : undefined
    return assetUrl(page?.music || story.music?.default) ?? ''
  })
  createEffect(
    () => (started() ? track() : ''),
    (src) => music.play(src),
  )
  createEffect(
    () => muted(),
    (m) => music.setMuted(m),
  )

  // Preload the next page's illustration.
  createEffect(
    () => index(),
    (i) => {
      const next = story.pages[i]
      const url = next && imageUrl(next.id)
      if (url) new Image().src = url
    },
  )

  const hasMusic = () => Boolean(track()) || story.pages.some((p) => p.music)

  return (
    <div class="app">
      <Snow />

      <main class="stage">
        {/* Keyed by index: each page change remounts the view so it animates in. */}
        <For each={[index()]}>
          {(i) => (
            <Show
              when={i === 0}
              fallback={
                <Show when={i <= PAGE_COUNT} fallback={<TheEnd onRestart={() => go(0)} />}>
                  <PageView pageIndex={i - 1} />
                </Show>
              }
            >
              <Cover onBegin={nextPage} />
            </Show>
          )}
        </For>
      </main>

      <Show when={index() > 0}>
        <nav class="controls" aria-label="Story navigation">
          <button class="nav-btn" onClick={prevPage} aria-label="Previous page">
            ‹
          </button>
          <div class="dots" role="tablist">
            <For each={story.pages}>
              {(p, i) => (
                <button
                  class={['dot', { active: index() === i() + 1 }]}
                  aria-label={`Go to page ${i() + 1}`}
                  aria-current={index() === i() + 1 ? 'page' : undefined}
                  onClick={() => go(i() + 1)}
                  title={p.id}
                />
              )}
            </For>
          </div>
          <button
            class="nav-btn"
            onClick={nextPage}
            disabled={index() >= LAST}
            aria-label="Next page"
          >
            ›
          </button>
        </nav>
      </Show>

      <Show when={hasMusic()}>
        <button
          class="mute-btn"
          onClick={toggleMute}
          aria-label={muted() ? 'Unmute music' : 'Mute music'}
          title="Toggle music (M)"
        >
          {muted() ? '🔇' : '🔊'}
        </button>
      </Show>
    </div>
  )
}

function Cover(props: { onBegin: () => void }) {
  return (
    <section class="cover page-enter">
      <p class="cover-kicker">✦ A Christmas Tale ✦</p>
      <h1 class="cover-title">{story.title}</h1>
      <Show when={story.subtitle}>
        <p class="cover-subtitle">{story.subtitle}</p>
      </Show>
      <Show when={story.author}>
        <p class="cover-author">by {story.author}</p>
      </Show>
      <button class="begin-btn" onClick={() => props.onBegin()}>
        Begin the story
      </button>
      <p class="hint">Use ← → keys, swipe, or the buttons to turn pages</p>
    </section>
  )
}

function PageView(props: { pageIndex: number }) {
  const page = () => story.pages[props.pageIndex]
  const src = () => imageUrl(page().id)

  return (
    <article class="page page-enter">
      <figure class="illustration" style={{ 'aspect-ratio': aspect() }}>
        <Show when={src()} fallback={<Placeholder prompt={page().prompt} id={page().id} />}>
          {(url) => <img src={url()} alt={page().prompt} />}
        </Show>
      </figure>
      <div class="text">
        <For each={paragraphs(page().text)}>{(p) => <p>{p}</p>}</For>
      </div>
      <p class="page-number">
        {props.pageIndex + 1} / {PAGE_COUNT}
      </p>
    </article>
  )
}

function Placeholder(props: { prompt: string; id: string }) {
  return (
    <div class="placeholder">
      <div class="placeholder-star">✦</div>
      <p class="placeholder-label">Illustration not generated yet ({props.id})</p>
      <p class="placeholder-prompt">{props.prompt}</p>
    </div>
  )
}

function TheEnd(props: { onRestart: () => void }) {
  return (
    <section class="cover page-enter">
      <h1 class="cover-title">The End</h1>
      <p class="cover-subtitle">Merry Christmas</p>
      <button class="begin-btn" onClick={() => props.onRestart()}>
        Read again
      </button>
    </section>
  )
}

function aspect(): string {
  const [w, h] = (story.art.aspectRatio ?? '16:9').split(':')
  return `${w} / ${h}`
}
