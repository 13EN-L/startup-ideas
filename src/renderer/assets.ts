// Every image points at a placeholder PNG under public/assets/; drop final art
// in at the same paths to replace it.
import { GROWTH_STAGES } from '../shared/constants';
import type { AnimalId, PlantId, Trophy } from '../shared/types';

export const CLOUD_IMAGE = 'assets/clouds/cloud.png';
export const SUN_IMAGE = 'assets/scenery/sun.png';

/**
 * Pixel-art tiles the stylesheet draws as backgrounds (scripts/generate-scenery.mjs).
 * They reach the CSS as --art-<name> custom properties; see installSceneryArt.
 */
export const SCENERY_TILES = {
  grass: 'assets/scenery/grass.png',
  dirt: 'assets/scenery/dirt.png',
  soil: 'assets/scenery/soil.png',
  fence: 'assets/scenery/fence.png',
  gate: 'assets/scenery/gate.png',
} as const;

/**
 * Makes the scenery tiles available to the stylesheet as --art-grass etc.
 * Absolute URLs, so they resolve the same in development and from the
 * installed app's files, wherever the bundled CSS ends up.
 */
export function installSceneryArt(doc: Document = document): void {
  for (const [name, path] of Object.entries(SCENERY_TILES)) {
    doc.documentElement.style.setProperty(`--art-${name}`, `url("${new URL(path, doc.baseURI).href}")`);
  }
}

export function animalImage(animal: AnimalId): string {
  return `assets/animals/${animal}.png`;
}

export function plantImage(plant: PlantId, stage: number): string {
  return `assets/plants/${plant}/stage-${stage}.png`;
}

/** The fully grown plant, used to show what a category will grow. */
export function plantPreviewImage(plant: PlantId): string {
  return plantImage(plant, GROWTH_STAGES);
}

export function trophyImage(trophy: Trophy): string {
  return `assets/trophies/${trophy}.png`;
}
