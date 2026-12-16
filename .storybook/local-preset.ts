import { fileURLToPath } from 'node:url';
import { managerEntries as withGuidance } from '../dist/preset.js';

/**
 * to load the built addon in this test Storybook
 */
export function previewAnnotations(entry = []) {
  return [...entry, fileURLToPath(import.meta.resolve('../dist/preview.js'))];
}

export function managerEntries(entry = [], options) {
  return withGuidance([...entry, fileURLToPath(import.meta.resolve('../dist/manager.js'))], options);
}

export * from '../dist/preset.js';
