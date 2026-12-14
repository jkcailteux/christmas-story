#!/usr/bin/env node
/**
 * Generate story illustrations with Google's Gemini image models ("Nano Banana").
 *
 * Runs locally only — the API key never ships to the website.
 *
 *   npm run images                      # generate missing / changed images
 *   npm run images -- --only p01,p03    # just these pages
 *   npm run images -- --force           # regenerate everything (or with --only)
 *   npm run images -- --dry-run         # print prompts, call nothing
 *   npm run images -- --list-models     # list image-capable models for your key
 *
 * Reads GEMINI_API_KEY (and optional GEMINI_IMAGE_MODEL) from .env.
 * Writes public/images/<id>.<ext> and records them in src/story/images.json.
 */
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const STORY_PATH = path.join(ROOT, 'src/story/story.json')
const MANIFEST_PATH = path.join(ROOT, 'src/story/images.json')
const OUT_DIR = path.join(ROOT, 'public/images')
const API = 'https://generativelanguage.googleapis.com/v1beta'
const DEFAULT_MODEL = 'gemini-3-pro-image-preview'

const args = process.argv.slice(2)
const flag = (name) => args.includes(`--${name}`)
const option = (name) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : undefined
}

const apiKey = process.env.GEMINI_API_KEY?.trim()
const model = process.env.GEMINI_IMAGE_MODEL?.trim() || DEFAULT_MODEL

async function main() {
  if (flag('list-models')) return listModels()

  const story = JSON.parse(await readFile(STORY_PATH, 'utf8'))
  const manifest = existsSync(MANIFEST_PATH)
    ? JSON.parse(await readFile(MANIFEST_PATH, 'utf8'))
    : {}

  const only = option('only')?.split(',').map((s) => s.trim())
  const force = flag('force')
  const dryRun = flag('dry-run')
  const pages = story.pages.filter((p) => !only || only.includes(p.id))

  if (only) {
    const missing = only.filter((id) => !story.pages.some((p) => p.id === id))
    if (missing.length) fail(`Unknown page id(s): ${missing.join(', ')}`)
  }
  if (!dryRun && !apiKey) fail('GEMINI_API_KEY is not set. Add it to .env (see .env.example).')

  await mkdir(OUT_DIR, { recursive: true })
  console.log(`Model: ${model}${dryRun ? '  (dry run)' : ''}\n`)

  let made = 0
  for (const page of pages) {
    const prompt = buildPrompt(story, page)
    const refs = page.refs ?? []
    const hash = sha1(JSON.stringify({ prompt, refs, model, aspect: story.art.aspectRatio }))
    const existing = manifest[page.id]
    const upToDate =
      existing && existing.hash === hash && existsSync(path.join(OUT_DIR, existing.file))

    if (upToDate && !force) {
      console.log(`✓ ${page.id}  up to date`)
      continue
    }
    if (dryRun) {
      console.log(`— ${page.id}  would generate${refs.length ? ` (refs: ${refs.join(', ')})` : ''}\n${indent(prompt)}\n`)
      continue
    }

    process.stdout.write(`… ${page.id}  generating`)
    const refParts = await loadRefs(refs, manifest)
    const { data, mimeType } = await generate(prompt, refParts, story.art)
    const ext = mimeType.split('/')[1]?.replace('jpeg', 'jpg') || 'png'
    const file = `${page.id}.${ext}`

    if (existing?.file && existing.file !== file) {
      await unlink(path.join(OUT_DIR, existing.file)).catch(() => {})
    }
    await writeFile(path.join(OUT_DIR, file), Buffer.from(data, 'base64'))
    manifest[page.id] = { file, model, hash }
    // Save after every image so progress survives a crash or Ctrl-C.
    await writeFile(MANIFEST_PATH, JSON.stringify(sortKeys(manifest), null, 2) + '\n')
    made++
    console.log(`\r✓ ${page.id}  saved public/images/${file}`)
  }

  // Drop manifest entries for pages that no longer exist.
  if (!only && !dryRun) {
    const ids = new Set(story.pages.map((p) => p.id))
    for (const id of Object.keys(manifest)) if (!ids.has(id)) delete manifest[id]
    await writeFile(MANIFEST_PATH, JSON.stringify(sortKeys(manifest), null, 2) + '\n')
  }

  console.log(`\nDone. ${made} image(s) generated.`)
}

function buildPrompt(story, page) {
  const lines = [story.art.style.trim(), '', `Scene: ${page.prompt.trim()}`]
  const chars = (page.characters ?? [])
    .map((name) => [name, story.art.characters?.[name]])
    .filter(([, desc]) => desc)
  if (chars.length) {
    lines.push('', 'Characters in this scene:')
    for (const [name, desc] of chars) lines.push(`- ${name}: ${desc}`)
  }
  if (page.refs?.length) {
    lines.push(
      '',
      'Use the attached reference image(s) to keep characters, art style and color palette consistent.',
    )
  }
  lines.push('', 'Do not include any text, letters, captions, signatures or watermarks in the image.')
  return lines.join('\n')
}

async function loadRefs(refs, manifest) {
  const parts = []
  for (const ref of refs) {
    const rel = ref.includes('/') ? ref : manifest[ref] && `public/images/${manifest[ref].file}`
    const abs = rel && path.join(ROOT, rel)
    if (!abs || !existsSync(abs)) {
      console.warn(`\n  ⚠ reference "${ref}" not found yet — generate it first; skipping.`)
      continue
    }
    const ext = path.extname(abs).slice(1).toLowerCase()
    const mimeType = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : `image/${ext}`
    parts.push({ inlineData: { mimeType, data: (await readFile(abs)).toString('base64') } })
  }
  return parts
}

async function generate(prompt, refParts, art) {
  const body = {
    contents: [{ role: 'user', parts: [{ text: prompt }, ...refParts] }],
    generationConfig: {
      responseModalities: ['TEXT', 'IMAGE'],
      imageConfig: {
        ...(art.aspectRatio && { aspectRatio: art.aspectRatio }),
        ...(art.imageSize && { imageSize: art.imageSize }),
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
      fail(`\nNo image returned${reason ? ` (${reason})` : ''}.${text ? ` Model said: ${text}` : ''}`)
    }

    const errText = await res.text()
    if ((res.status === 429 || res.status >= 500) && attempt < 4) {
      const wait = 2 ** attempt * 5
      process.stdout.write(`\n  ${res.status} — retrying in ${wait}s`)
      await new Promise((r) => setTimeout(r, wait * 1000))
      continue
    }
    if (res.status === 404) {
      fail(`\nModel "${model}" not found. Run: npm run images -- --list-models\n${errText}`)
    }
    fail(`\nGemini API error ${res.status}:\n${errText}`)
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

const sha1 = (s) => createHash('sha1').update(s).digest('hex').slice(0, 12)
const indent = (s) => s.replace(/^/gm, '    ')
const sortKeys = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)))
function fail(msg) {
  console.error(msg)
  process.exit(1)
}

main()
