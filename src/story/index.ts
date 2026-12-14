import storyJson from './story.json'
import imagesJson from './images.json'

export interface StoryPage {
  id: string
  /** Paragraphs separated by a blank line. */
  text: string
  /** Scene description sent to the image model (combined with art.style). */
  prompt: string
  /** Names from art.characters that appear in this scene. */
  characters?: string[]
  /** Key of art.locations */
  location?: string
  /** Page ids (or repo-relative image paths) passed as reference images. */
  refs?: string[]
  /** Music file (relative to public/) for this page; falls back to music.default. */
  music?: string
}

export interface Story {
  title: string
  subtitle?: string
  author?: string
  art: {
    style: string
    aspectRatio?: string
    characters?: Record<string, string>
  }
  music?: { default?: string }
  pages: StoryPage[]
}

export interface GeneratedImage {
  file: string
  model: string
  hash: string
}

export const story = storyJson as Story
export const images = imagesJson as Record<string, GeneratedImage>

const base = import.meta.env.BASE_URL

export function imageUrl(pageId: string): string | undefined {
  const img = images[pageId]
  return img ? `${base}images/${img.file}` : undefined
}

export function assetUrl(path: string | undefined): string | undefined {
  return path ? `${base}${path.replace(/^\//, '')}` : undefined
}

export function paragraphs(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
}
