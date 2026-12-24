import { posix } from 'node:path'
import type { Page } from './schema.ts'

export const theme = `:root {
  --paper: #f5f3ec;
  --ink: #173b35;
  --accent: #ec6b46;
  --gutter: clamp(24px, 7vw, 88px);
  --font: system-ui, "PingFang SC", sans-serif;
  --text-small: 13px;
  --text-body: 16px;
  --text-title: 24px;
  --text-display: clamp(36px, 12vmin, 104px);
  --weight-strong: 600;
  --space-xs: 4px;
  --space-sm: 8px;
  --space-md: 16px;
  --space-lg: 24px;
  --space-xl: 32px;
  --radius-control: 8px;
  --radius-panel: 16px;
  --icon-size: 20px;
  --shadow-overlay: 0 8px 32px rgb(23 59 53 / 12%);
  --motion-fast: 160ms;
  --ease-out: cubic-bezier(.2, 0, 0, 1);
}
`

const escape = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

// The starter is self-contained even when the existing project has no theme.
export function starter(project: { name: string; tokens?: string }, page: Page) {
  const title = escape(page.name)
  const name = escape(project.name)
  const stylesheet = project.tokens
    ? `
    <link rel="stylesheet" href="${escape(posix.relative(posix.dirname(page.src), project.tokens))}">`
    : ''
  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${title} · ${name}</title>${stylesheet}
    <style>
      body { margin: 0; background: var(--paper, #f5f3ec); color: var(--ink, #173b35); font-family: var(--font, system-ui); }
      main { display: flex; min-height: 100vh; flex-direction: column; }
      header, h1 { padding: var(--gutter, 24px); overflow-wrap: anywhere; }
      header { display: flex; align-items: center; gap: var(--space-sm, 8px); font-size: var(--text-body, 16px); font-weight: var(--weight-strong, 600); }
      header::before { content: ""; width: 14px; height: 14px; border-radius: 50%; flex: none; background: var(--accent, #ec6b46); }
      h1 { margin: auto 0 0; font-size: var(--text-display, clamp(36px, 12vmin, 104px)); letter-spacing: -.04em; line-height: 1.1; }
      svg { display: block; width: 100%; height: 48vh; }
    </style>
  </head>
  <body>
    <main data-page="${page.id}">
      <header>${name}</header>
      <h1>${title}</h1>
      <svg aria-hidden="true" viewBox="0 0 400 400" preserveAspectRatio="xMidYMax slice">
        <circle cx="277" cy="142" r="90" fill="var(--accent, #ec6b46)"/>
        <path d="M0 95 Q160 106 240 272 T400 340 V400 H0Z" fill="currentColor" opacity=".24"/>
        <path d="M0 303 Q114 281 232 194 T400 136 V400 H0Z" fill="currentColor" opacity=".55"/>
        <path d="M0 260 Q110 170 253 304 T400 334 V400 H0Z" fill="currentColor"/>
      </svg>
    </main>
  </body>
</html>
`
}
