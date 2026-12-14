# A Christmas Story

An illustrated Christmas storybook for the web: click through pages of text paired with
AI-generated illustrations and music.

Built with [SolidJS](https://www.solidjs.com/) + [Vite](https://vite.dev/), hosted on GitHub Pages.
Illustrations are generated with Google's Gemini image models ("Nano Banana").

## Quick start

```bash
npm install
npm run dev          # http://localhost:5173
```

## Writing the story

Everything lives in [`src/story/story.json`](src/story/story.json):

| Field | What it does |
| --- | --- |
| `title`, `subtitle`, `author` | Cover page |
| `art.style` | Art direction added to **every** image prompt, for a consistent look |
| `art.aspectRatio` | e.g. `"16:9"` |
| `art.characters` | Name → visual description, added to prompts of pages that list the character |
| `music.default` | Background track (path under `public/`, e.g. `music/theme.mp3`) |
| `pages[].id` | Stable id, also the image file name (`p01`, `p02`, …) |
| `pages[].text` | Page text. Blank line = new paragraph |
| `pages[].prompt` | Scene description for the illustration |
| `art.locations` | Name → description of recurring places |
| `pages[].characters` | Which characters appear (keys of `art.characters`) |
| `pages[].location` | Which place (key of `art.locations`) |
| `pages[].refs` | Page ids whose images are sent as references (keeps characters consistent) |
| `pages[].music` | Optional per-page track; crossfades when it changes |

Pages without an image show a placeholder with their prompt.

## Generating illustrations

The API key is used **only on your machine**. It is never bundled into the site.

1. Put your key in `.env` (git-ignored): `GEMINI_API_KEY=...`
2. Run:

```bash
npm run images                     # sheets, then pages: missing or changed only
npm run images -- --sheets         # only character/location sheets
npm run images -- --pages          # only story pages
npm run images -- --only p02       # one item
npm run images -- --only p02 --force   # re-roll one you don't like
npm run images -- --dry-run        # preview prompts, no API calls
npm run images -- --list-models    # see image models your key can use
```

**Sheets** (`art/bible.json` → `art/sheets/`) are character model sheets and location keys. They
are not shipped; they are sent as reference images so every page stays on-model. A page
automatically gets the sheets for its `characters` and `location`.

**Pages** (`src/story/story.json` → `public/images/`) are the story illustrations.

Each item is regenerated only when its prompt, references, style or model changes (or with
`--force`). Commit the images. Pick the model with `GEMINI_IMAGE_MODEL` in `.env`
(default `gemini-nano-banana-3`).

The character bible page is [`docs/character-bible.html`](docs/character-bible.html); the outline is
[`docs/story-outline.md`](docs/story-outline.md).

## Music

Drop audio files in `public/music/` and reference them from `story.json`. Music starts when
the reader clicks **Begin** (browsers block autoplay). `M` toggles mute.

## Controls

← / → keys, space, swipe, or the on-screen buttons. Each page has a URL (`#/3`).

## Deploy

Pushing to `main` builds and deploys to GitHub Pages via
[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml).
