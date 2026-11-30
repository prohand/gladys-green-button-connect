// -----------------------------------------------------------------------------
// Persistent state of the integration, in /data (the only writable volume).
//
// It remembers, per meter, the end of the last reading seen and the last day
// checked against the threshold, so a restart neither fires the scene
// triggers again nor misses the readings published while Gladys was down.
// Losing it is harmless: the next synchronization starts a new baseline.
// -----------------------------------------------------------------------------

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { createLogger } from '@gladysassistant/integration-sdk';

const logger = createLogger({ name: 'state' });

export const DEFAULT_STATE_FILE = '/data/green-button-state.json';

/**
 * @param {{ file?: string | null }} [options] `file: null` keeps the state in
 *   memory only (tests).
 */
export function createStateStore({ file = DEFAULT_STATE_FILE } = {}) {
  let meters = {};

  return {
    async load() {
      if (!file) return;
      try {
        const parsed = JSON.parse(await readFile(file, 'utf8'));
        meters = parsed && typeof parsed.meters === 'object' ? parsed.meters : {};
      } catch (err) {
        if (err.code !== 'ENOENT') {
          logger.warn(`State file unreadable, starting afresh: ${err.message}`);
        }
        meters = {};
      }
    },

    knownMeters() {
      return Object.keys(meters);
    },

    get(meterId) {
      return meters[meterId];
    },

    set(meterId, patch) {
      meters[meterId] = { ...meters[meterId], ...patch };
    },

    async save() {
      if (!file) return;
      try {
        await mkdir(dirname(file), { recursive: true });
        // Write then rename: a crash never leaves a half-written file.
        const temporary = `${file}.tmp`;
        await writeFile(temporary, JSON.stringify({ meters }, null, 2));
        await rename(temporary, file);
      } catch (err) {
        logger.warn(`State file not saved: ${err.message}`);
      }
    },
  };
}
