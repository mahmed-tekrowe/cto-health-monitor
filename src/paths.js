import path from 'path'
import { fileURLToPath } from 'url'

// All relative DB_PATH/DATA_DIR values resolve against the project root, not
// process.cwd() — launching from another directory must never silently create
// a fresh empty database.
export const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export function resolveFromRoot(p) {
  return path.isAbsolute(p) ? p : path.resolve(PROJECT_ROOT, p)
}

export function dataDir() {
  return resolveFromRoot(process.env.DATA_DIR || './data')
}

export function dbPath() {
  return resolveFromRoot(process.env.DB_PATH || './data/reports.db')
}

export function reposDir() {
  return path.join(dataDir(), 'repos')
}
