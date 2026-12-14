#!/usr/bin/env node
/**
 * Generate story art with Google's Gemini image models ("Nano Banana").
 *
 * Runs locally only — the API key never ships to the website.
 *
 * Two sets of images:
 *   - sheets: character model sheets and location keys (art/bible.json -> art/sheets/)
 *             used as visual references so every page stays on-model. Not shipped.
 *   - pages:  story illustrations (src/story/story.json -> public/images/). Shipped.
 *
 * A page automatically gets the sheets of its `characters` and `location` as references.
 *
 *   npm run images                      # sheets, then pages: missing or changed only
 *   npm run images -- --sheets          # only sheets
 *   npm run images -- --pages           # only pages
 *   npm run images -- --only p01,tommy  # just these ids
 *   npm run images -- --force           # regenerate (combine with --only)
 *   npm run images -- --parallel 4     # concurrent requests (default 3)
 *   npm run images -- --dry-run         # print prompts, call nothing
 *   npm run images -- --list-models     # list image-capable models for your key
 *
 * Reads GEMINI_API_KEY (and optional GEMINI_IMAGE_MODEL) from .env.
 */
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const STORY_PATH = path.join(ROOT, 'src/story/story.json')
const BIBLE_PATH = path.join(ROOT, 'art/bible.json')
const API = 'https://generativelanguage.googleapis.com/v1beta'
const DEFAULT_MODEL = 'gemini-nano-banana-3'

const SETS = {
  sheets: { dir: 'art/sheets', manifest: 'art/sheets.json' },
  pages: { dir: 'public/images', manifest: 'src/story/images.json' },
}

const args = process.argv.slice(2)
const flag = (name) => args.includes(`--${name}`)
const option = (name) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : undefined
}

const apiKey = process.env.GEMINI_API_KEY?.trim()
const model = process.env.GEMINI_IMAGE_MODEL?.trim() || DEFAULT_MODEL
const NO_TEXT = 'Do not include any text, letters, labels, captions, signatures or watermarks in the image.'

async function main() {
  if (flag('list-models')) return listModels()

  const story = await readJson(STORY_PATH, null)
  const bible = await readJson(BIBLE_PATH, { sheets: [] })
  const manifests = {
    sheets: await readJson(path.join(ROOT, SETS.sheets.manifest), {}),
    pages: await readJson(path.join(ROOT, SETS.pages.manifest), {}),
  }

  const only = option('only')?.split(',').map((s) => s.trim())
  const force = flag('force')
  const dryRun = flag('dry-run')
  const parallel = Math.max(1, Number(option('parallel') ?? 3))
  const doSheets = !flag('pages')
  const doPages = !flag('sheets')

  if (only) {
    const known = new Set([...bible.sheets.map((s) => s.id), ...story.pages.map((p) => p.id)])
    const missing = only.filter((id) => !known.has(id))
    if (missing.length) fail(`Unknown id(s): ${missing.join(', ')}`)
  }
  if (!dryRun && !apiKey) fail('GEMINI_API_KEY is not set. Add it to .env (see .env.example).')
  console.log(`Model: ${model}${dryRun ? '  (dry run)' : ''}`)

  const ctx = { story, bible, manifests, force, dryRun, parallel }
  let made = 0
  if (doSheets) {
    const items = bible.sheets.filter((s) => !only || only.includes(s.id))
    made += await runSet('sheets', items, (s) => sheetJob(ctx, s), ctx)
  }
  if (doPages) {
    const items = story.pages.filter((p) => !only || only.includes(p.id))
    made += await runSet('pages', items, (p) => pageJob(ctx, p), ctx)
  }

  // Drop manifest entries whose items no longer exist.
  if (!only && !dryRun) {
    await pruneManifest('sheets', manifests.sheets, bible.sheets)
    await pruneManifest('pages', manifests.pages, story.pages)
  }
  console.log(`\nDone. ${made} image(s) generated.`)
}

/** Build the prompt and reference list for a model sheet / location key. */
function sheetJob({ story }, sheet) {
  const lines = [story.art.style.trim(), '']
  if (sheet.character) {
    const desc = story.art.characters?.[sheet.character]
    if (!desc) fail(`Sheet "${sheet.id}": no art.characters entry for "${sheet.character}"`)
    lines.push(
      `Character model sheet for an animated feature film, for the character ${sheet.character}.`,
      `${sheet.character}: ${desc}`,
      '',
      sheet.prompt?.trim() ||
        'Show the same character four times in a row, full body, standing: front view, three-quarter view, side view, back view. Below them, three head close-ups with different expressions. Plain warm off-white paper background, soft even light, clean consistent design.',
    )
  } else if (sheet.location) {
    const desc = story.art.locations?.[sheet.location]
    if (!desc) fail(`Sheet "${sheet.id}": no art.locations entry for "${sheet.location}"`)
    lines.push(
      'Establishing background painting (location key art) for an animated feature film. No people.',
      `Location: ${desc}`,
      ...(sheet.prompt ? ['', sheet.prompt.trim()] : []),
    )
  } else {
    lines.push(sheet.prompt.trim())
  }
  const refs = sheet.refs ?? []
  if (refs.length) lines.push('', 'Match the attached reference image(s) exactly for design, proportions and colors.')
  lines.push('', NO_TEXT)
  return { prompt: lines.join('\n'), refs, aspectRatio: sheet.aspectRatio ?? story.art.aspectRatio }
}

/** Build the prompt and reference list for a story page. */
function pageJob({ story, bible }, page) {
  const lines = [story.art.style.trim(), '', `Scene: ${page.prompt.trim()}`]
  const chars = page.characters ?? []
  const described = chars.map((n) => [n, story.art.characters?.[n]]).filter(([, d]) => d)
  if (described.length) {
    lines.push('', 'Characters in this scene:')
    for (const [name, desc] of described) lines.push(`- ${name}: ${desc}`)
  }
  if (page.location && story.art.locations?.[page.location]) {
    lines.push('', `Setting: ${story.art.locations[page.location]}`)
  }

  // Auto-attach model sheets for the characters and location in this scene.
  const auto = bible.sheets
    .filter((s) => (s.character && chars.includes(s.character)) || (s.location && s.location === page.location))
    .map((s) => `sheet:${s.id}`)
  const refs = [...new Set([...auto, ...(page.refs ?? [])])]
  if (refs.length) {
    lines.push(
      '',
      'The attached images are the official model sheets and location art. Keep every character exactly on-model (face, hair, clothing, colors, proportions) and match the art style. Draw them naturally within the scene; do not copy the model sheet layout.',
    )
  }
  lines.push('', NO_TEXT)
  return { prompt: lines.join('\n'), refs, aspectRatio: page.aspectRatio ?? story.art.aspectRatio }
}

async function runSet(setName, items, buildJob, ctx) {
  if (!items.length) return 0
  const set = SETS[setName]
  const manifest = ctx.manifests[setName]
  const outDir = path.join(ROOT, set.dir)
  await mkdir(outDir, { recursive: true })
  console.log(`\n${setName}:`)

  let made = 0
  let saving = Promise.resolve()
  const save = () =>
    (saving = saving.then(() =>
      writeFile(path.join(ROOT, set.manifest), JSON.stringify(sortKeys(manifest), null, 2) + '\n'),
    ))

  const work = async (item) => {
    const job = buildJob(item)
    const hash = sha1(JSON.stringify({ prompt: job.prompt, refs: job.refs, model, aspect: job.aspectRatio }))
    const existing = manifest[item.id]
    const upToDate = existing && existing.hash === hash && existsSync(path.join(outDir, existing.file))
    if (upToDate && !ctx.force) {
      console.log(`  ✓ ${item.id}  up to date`)
      return
    }
    if (ctx.dryRun) {
      const r = job.refs.length ? ` (refs: ${job.refs.join(', ')})` : ''
      console.log(`  — ${item.id}  would generate${r}\n${indent(job.prompt)}\n`)
      return
    }
    const refParts = await loadRefs(job.refs, ctx.manifests)
    const started = Date.now()
    const { data, mimeType } = await generate(job.prompt, refParts, {
      aspectRatio: job.aspectRatio,
      imageSize: ctx.story.art.imageSize,
    })
    const ext = mimeType.split('/')[1]?.replace('jpeg', 'jpg') || 'png'
    const file = `${item.id}.${ext}`
    if (existing?.file && existing.file !== file) {
      await unlink(path.join(outDir, existing.file)).catch(() => {})
    }
    await writeFile(path.join(outDir, file), Buffer.from(data, 'base64'))
    manifest[item.id] = { file, model, hash }
    await save()
    made++
    console.log(`  ✓ ${item.id}  saved ${set.dir}/${file}  (${((Date.now() - started) / 1000).toFixed(0)}s)`)
  }

  // Simple worker pool.
  const queue = [...items]
  const workers = Array.from({ length: Math.min(ctx.parallel, queue.length) }, async () => {
    while (queue.length) await work(queue.shift())
  })
  await Promise.all(workers)
  await saving
  return made
}

/** Resolve refs: "sheet:<id>", a page id, or a repo-relative path. */
async function loadRefs(refs, manifests) {
  const parts = []
  for (const ref of refs) {
    let rel
    if (ref.startsWith('sheet:')) {
      const e = manifests.sheets[ref.slice(6)]
      rel = e && `${SETS.sheets.dir}/${e.file}`
    } else if (ref.includes('/')) {
      rel = ref
    } else {
      const e = manifests.pages[ref]
      rel = e && `${SETS.pages.dir}/${e.file}`
    }
    const abs = rel && path.join(ROOT, rel)
    if (!abs || !existsSync(abs)) {
      console.warn(`  ⚠ reference "${ref}" not found yet (generate it first); skipping.`)
      continue
    }
    const ext = path.extname(abs).slice(1).toLowerCase()
    const mimeType = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : `image/${ext}`
    parts.push({ inlineData: { mimeType, data: (await readFile(abs)).toString('base64') } })
  }
  return parts
}

async function generate(prompt, refParts, { aspectRatio, imageSize }) {
  const body = {
    contents: [{ role: 'user', parts: [{ text: prompt }, ...refParts] }],
    generationConfig: {
      responseModalities: ['TEXT', 'IMAGE'],
      imageConfig: {
        ...(aspectRatio && { aspectRatio }),
        ...(imageSize && { imageSize }),
      },
    },
  }

  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`${API}/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify(body),
    })
    if (res.ok) {
      const json = await res.json()
      const parts = json.candidates?.[0]?.content?.parts ?? []
      const img = parts.map((p) => p.inlineData ?? p.inline_data).find(Boolean)
      if (img?.data) return { data: img.data, mimeType: img.mimeType ?? img.mime_type ?? 'image/png' }
      const reason = json.candidates?.[0]?.finishReason ?? json.promptFeedback?.blockReason
      const text = parts.map((p) => p.text).filter(Boolean).join(' ')
      if (attempt < 3) {
        console.warn(`  ⚠ no image returned${reason ? ` (${reason})` : ''}; retrying`)
        continue
      }
      fail(`\nNo image returned${reason ? ` (${reason})` : ''}.${text ? ` Model said: ${text}` : ''}`)
    }

    const errText = await res.text()
    if ((res.status === 429 || res.status >= 500) && attempt < 5) {
      const wait = 2 ** attempt * 5
      console.warn(`  ${res.status}, retrying in ${wait}s`)
      await new Promise((r) => setTimeout(r, wait * 1000))
      continue
    }
    if (res.status === 404) {
      fail(`\nModel "${model}" not found. Run: npm run images -- --list-models\n${errText}`)
    }
    fail(`\nGemini API error ${res.status}:\n${errText}`)
  }
}

async function pruneManifest(setName, manifest, items) {
  const ids = new Set(items.map((i) => i.id))
  let changed = false
  for (const id of Object.keys(manifest)) {
    if (!ids.has(id)) {
      delete manifest[id]
      changed = true
    }
  }
  if (changed) {
    await writeFile(path.join(ROOT, SETS[setName].manifest), JSON.stringify(sortKeys(manifest), null, 2) + '\n')
  }
}

async function listModels() {
  if (!apiKey) fail('GEMINI_API_KEY is not set. Add it to .env (see .env.example).')
  const found = []
  let pageToken = ''
  do {
    const url = `${API}/models?pageSize=200${pageToken ? `&pageToken=${pageToken}` : ''}`
    const res = await fetch(url, { headers: { 'x-goog-api-key': apiKey } })
    if (!res.ok) fail(`Gemini API error ${res.status}:\n${await res.text()}`)
    const json = await res.json()
    found.push(...(json.models ?? []))
    pageToken = json.nextPageToken ?? ''
  } while (pageToken)

  const image = found.filter((m) => /image|banana/i.test(`${m.name} ${m.displayName}`))
  console.log('Image-capable models for this key:\n')
  for (const m of image) {
    const id = m.name.replace(/^models\//, '')
    console.log(`  ${id.padEnd(40)} ${m.displayName ?? ''}${id === model ? '   ← current' : ''}`)
  }
  console.log('\nSet GEMINI_IMAGE_MODEL in .env to choose one.')
}

async function readJson(file, fallback) {
  if (!existsSync(file)) {
    if (fallback === null) fail(`Missing ${path.relative(ROOT, file)}`)
    return fallback
  }
  return JSON.parse(await readFile(file, 'utf8'))
}

const sha1 = (s) => createHash('sha1').update(s).digest('hex').slice(0, 12)
const indent = (s) => s.replace(/^/gm, '    ')
const sortKeys = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)))
function fail(msg) {
  console.error(msg)
  process.exit(1)
}

main()
