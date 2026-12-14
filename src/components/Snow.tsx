import { onSettled } from 'solid-js'

interface Flake {
  x: number
  y: number
  r: number
  speed: number
  drift: number
  phase: number
}

/** Gentle falling snow on a full-screen canvas. Disabled for reduced motion. */
export default function Snow() {
  let canvas!: HTMLCanvasElement

  onSettled(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let w = 0
    let h = 0
    let flakes: Flake[] = []
    let raf = 0

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      w = window.innerWidth
      h = window.innerHeight
      canvas.width = w * dpr
      canvas.height = h * dpr
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const count = Math.round((w * h) / 9000)
      flakes = Array.from({ length: count }, () => makeFlake(w, h, true))
    }

    const makeFlake = (w: number, h: number, anywhere: boolean): Flake => ({
      x: Math.random() * w,
      y: anywhere ? Math.random() * h : -5,
      r: 0.6 + Math.random() * 2.2,
      speed: 0.25 + Math.random() * 0.8,
      drift: 0.3 + Math.random() * 0.7,
      phase: Math.random() * Math.PI * 2,
    })

    const tick = (t: number) => {
      ctx.clearRect(0, 0, w, h)
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)'
      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i]
        f.y += f.speed * (0.6 + f.r * 0.25)
        f.x += Math.sin(t / 1600 + f.phase) * f.drift * 0.4
        if (f.y > h + 5) flakes[i] = makeFlake(w, h, false)
        ctx.globalAlpha = 0.35 + f.r * 0.2
        ctx.beginPath()
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2)
        ctx.fill()
      }
      raf = requestAnimationFrame(tick)
    }

    resize()
    window.addEventListener('resize', resize)
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
    }
  })

  return <canvas ref={canvas} class="snow" aria-hidden="true" />
}
