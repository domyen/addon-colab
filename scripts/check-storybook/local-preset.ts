// Loads the addon from src/ (no tsup build), so the checks test the source as it is.
import { fileURLToPath } from 'node:url';
import { guidanceEnabled } from '../../src/server/mcp/dev-server';

export function previewAnnotations(entry: string[] = []) {
  return [...entry, fileURLToPath(import.meta.resolve('../../src/preview.ts'))];
}

export function managerEntries(entry: string[] = [], options: Parameters<typeof guidanceEnabled>[0]) {
  const entries = [...entry, fileURLToPath(import.meta.resolve('../../src/manager.tsx'))];
  if (guidanceEnabled(options)) entries.push(fileURLToPath(import.meta.resolve('../../src/guide-manager.ts')));
  return entries;
}

export * from '../../src/preset.ts';
