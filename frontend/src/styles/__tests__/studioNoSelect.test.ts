/**
 * The studio is a canvas and its controls, not a page to read: a long press on it brought up iOS's
 * text selection and its Copy / Look Up callout, on the closed panel's «Jihozlar» heading (phone QA
 * #405 3; Android QA #396 7, the camera button's label). Its own fields stay editable.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const src = (p: string) => readFileSync(join(__dirname, '..', '..', p), 'utf8')

describe('the studio takes no text selection or callout', () => {
  it('global.css has the rule, with fields left selectable', () => {
    const css = src('styles/global.css')
    const rule = css.match(/\.studio-no-select\s*\{([^}]*)\}/)?.[1] ?? ''
    expect(rule).toMatch(/-webkit-user-select:\s*none/)
    expect(rule).toMatch(/(^|[^-])user-select:\s*none/)
    expect(rule).toMatch(/-webkit-touch-callout:\s*none/)
    expect(css).toMatch(/\.studio-no-select\s+:is\(input,\s*textarea,\s*\[contenteditable\]\)\s*\{[^}]*user-select:\s*text/)
  })

  it('the whole studio wears it, its header too: a press-and-hold on «?» there selected the "?" (iPhone QA #409)', () => {
    // The root's position changes while the estimate is open over the studio (lib/smetaOverlay).
    expect(src('pages/studio/StudioPage.tsx')).toMatch(/className=\{`studio-no-select flex flex-col h-\[100dvh\] overflow-hidden bg-paper /)
  })

  it('the 3D page wears it at its root', () => {
    expect(src('pages/studio/ThreeDPage.tsx')).toMatch(/<div className="studio-no-select flex flex-col h-full">/)
  })
})
