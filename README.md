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
| `pages[].characters` | Which characters appear (keys of `art.characters`) |
| `pages[].refs` | Page ids whose images are sent as references (keeps characters consistent) |
| `pages[].music` | Optional per-page track; crossfades when it changes |

Pages without an image show a placeholder with their prompt.

## Generating illustrations

The API key is used **only on your machine**. It is never bundled into the site.

1. Put your key in `.env` (git-ignored): `GEMINI_API_KEY=...`
2. Run:

```bash
npm run images                     # generate missing or changed images
npm run images -- --dry-run        # preview prompts, no API calls
npm run images -- --only p02       # one page
npm run images -- --only p02 --force   # re-roll a page you don't like
npm run images -- --list-models    # see image models your key can use
```

Images go to `public/images/` and are tracked in `src/story/images.json`. A page is only
regenerated when its prompt, refs, style or model changes (or with `--force`). Commit the images.

Pick the model with `GEMINI_IMAGE_MODEL` in `.env`.

## Music

Drop audio files in `public/music/` and reference them from `story.json`. Music starts when
the reader clicks **Begin** (browsers block autoplay). `M` toggles mute.

## Controls

← / → keys, space, swipe, or the on-screen buttons. Each page has a URL (`#/3`).

## Deploy

Pushing to `main` builds and deploys to GitHub Pages via
[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml).
