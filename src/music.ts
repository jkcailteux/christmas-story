/**
 * Background music with crossfades between tracks.
 * Must be started from a user gesture (browsers block autoplay with sound).
 */
const TARGET_VOLUME = 0.6
const FADE_MS = 1500

export class MusicPlayer {
  private current: HTMLAudioElement | null = null
  private currentSrc = ''
  private muted = false

  setMuted(muted: boolean) {
    this.muted = muted
    if (this.current) this.current.muted = muted
  }

  /** Crossfade to `src`. Empty string fades out. Same src is a no-op. */
  play(src: string) {
    if (src === this.currentSrc) return
    this.currentSrc = src
    const old = this.current
    if (old) fade(old, 0, () => old.pause())

    if (!src) {
      this.current = null
      return
    }
    const next = new Audio(src)
    next.loop = true
    next.volume = 0
    next.muted = this.muted
    this.current = next
    next.play().then(
      () => fade(next, TARGET_VOLUME),
      (err) => console.warn('Music failed to play:', src, err),
    )
  }

  stop() {
    this.play('')
  }
}

function fade(el: HTMLAudioElement, to: number, done?: () => void) {
  const from = el.volume
  const start = performance.now()
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / FADE_MS)
    el.volume = from + (to - from) * t
    if (t < 1) requestAnimationFrame(step)
    else done?.()
  }
  requestAnimationFrame(step)
}
