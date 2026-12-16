// @vitest-environment happy-dom
import React from 'react';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PARKED_ATTRIBUTE, parkKeptPage, showKeptPage } from './keep-alive';
import { isCollectionParked, onCollectionShown } from './parked';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let mounts = 0;
function Page({ label }: { label: string }) {
  const [id] = React.useState(() => ++mounts);
  return React.createElement('p', { 'data-page': label, 'data-mount': id }, label);
}

const kept = () => document.querySelector<HTMLElement>('[data-colab-kept]');
const shown = () => kept()?.querySelector('p');

const show = (key: string, label = key) => act(() => showKeptPage(key, React.createElement(Page, { label })));
const park = (key: string) => act(() => parkKeptPage(key));

afterEach(() => {
  park('a');
  park('b');
});

describe('keep-alive', () => {
  it('shows the page in a container of its own on the body', async () => {
    await show('a');
    expect(kept()?.parentElement).toBe(document.body);
    expect(shown()?.textContent).toBe('a');
    expect(kept()?.hasAttribute(PARKED_ATTRIBUTE)).toBe(false);
    expect(isCollectionParked()).toBe(false);
  });

  it('parks the page hidden and inert, without unmounting it', async () => {
    await show('a');
    const mount = shown()?.getAttribute('data-mount');
    await park('a');
    const container = kept()!;
    expect(container.hasAttribute(PARKED_ATTRIBUTE)).toBe(true);
    expect(container.hasAttribute('inert')).toBe(true);
    expect(container.getAttribute('aria-hidden')).toBe('true');
    expect(container.style.visibility).toBe('hidden');
    expect(isCollectionParked()).toBe(true);
    expect(shown()?.getAttribute('data-mount')).toBe(mount);

    // Coming back: the same page, visible again, with its new props.
    await show('a', 'a again');
    expect(shown()?.getAttribute('data-mount')).toBe(mount);
    expect(shown()?.textContent).toBe('a again');
    expect(container.hasAttribute(PARKED_ATTRIBUTE)).toBe(false);
    expect(container.hasAttribute('inert')).toBe(false);
    expect(container.style.visibility).toBe('');
    expect(isCollectionParked()).toBe(false);
  });

  it('replaces the kept page with another collection, and ignores parking the replaced one', async () => {
    await show('a');
    const mount = shown()?.getAttribute('data-mount');
    await show('b');
    expect(isCollectionParked('a')).toBe(true);
    expect(isCollectionParked('b')).toBe(false);
    expect(document.querySelectorAll('[data-colab-kept] p')).toHaveLength(1);
    expect(shown()?.textContent).toBe('b');
    expect(shown()?.getAttribute('data-mount')).not.toBe(mount);

    // Storybook may unmount the old entry after mounting the new one.
    await park('a');
    expect(kept()?.hasAttribute(PARKED_ATTRIBUTE)).toBe(false);
    expect(isCollectionParked()).toBe(false);
  });

  it('uses one container however many times pages are shown', async () => {
    await show('a');
    await show('b');
    await show('a');
    expect(document.querySelectorAll('[data-colab-kept]')).toHaveLength(1);
  });

  it('tells the page when it is shown again, but not when another page replaces it', async () => {
    // A page the earlier tests did not leave kept.
    await show('b');
    await show('a');
    const shown = vi.fn();
    const off = onCollectionShown(shown);
    await park('a');
    await show('a');
    expect(shown).toHaveBeenCalledTimes(1);
    await park('a');
    await show('b');
    expect(shown).toHaveBeenCalledTimes(1);
    off();
  });
});
