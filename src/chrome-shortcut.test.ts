import { describe, expect, it } from 'vitest';

import { isChromeShortcut } from './chrome-shortcut';

describe('the Storybook chrome shortcut', () => {
  const event = (overrides: Partial<KeyboardEvent> = {}) =>
    ({ altKey: true, key: '≥', code: 'Period', ...overrides }) as KeyboardEvent;

  it('recognises the physical Period key, including the macOS Option glyph', () => {
    expect(isChromeShortcut(event())).toBe(true);
    expect(isChromeShortcut(event({ key: '.' }))).toBe(true);
    expect(isChromeShortcut(event({ key: '.', code: '' }))).toBe(true);
  });

  it('only listens for Alt+Period, not an editing or alternative chord', () => {
    expect(isChromeShortcut(event({ code: 'Slash', key: '/' }))).toBe(false);
    expect(isChromeShortcut(event({ altKey: false }))).toBe(false);
    expect(isChromeShortcut(event({ ctrlKey: true }))).toBe(false);
    expect(isChromeShortcut(event({ metaKey: true }))).toBe(false);
    expect(isChromeShortcut(event({ shiftKey: true }))).toBe(false);
    expect(isChromeShortcut(event({ isComposing: true }))).toBe(false);
  });
});
