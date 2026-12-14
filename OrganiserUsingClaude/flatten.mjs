// Deterministic pre-step: move every file from nested subdirectories to the
// root (renaming on name clashes), then delete the emptied subdirectories.
// Symlinks/junctions are never followed or moved; a folder holding one stays.
import { lstat, readdir, rmdir } from 'node:fs/promises';
import { extname, join, basename, relative } from 'node:path';
import { exists, moveNoOverwrite } from './file-tools.mjs';

async function uniqueRootName(root, name) {
  const ext = extname(name);
  const stem = basename(name, ext);
  let candidate = name;
  for (let n = 1; await exists(join(root, candidate)); n++) candidate = `${stem} (${n})${ext}`;
  return candidate;
}

export async function flatten(root, emit, signal) {
  const directories = [];
  const files = [];
  const skipped = [];
  async function walk(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isSymbolicLink()) { skipped.push(path); continue; }
      if (entry.isDirectory()) { directories.push(path); await walk(path); }
      else if (dir !== root) files.push(path);
    }
  }
  await walk(root);

  let moved = 0;
  for (const file of files) {
    signal.throwIfAborted();
    const from = relative(root, file);
    try {
      if (!(await lstat(file)).isFile()) { skipped.push(file); continue; }
      const name = await uniqueRootName(root, basename(file));
      await moveNoOverwrite(file, join(root, name));
      moved++;
      emit({ type: 'flatten-move', from, to: name });
    } catch (error) {
      emit({ type: 'flatten-error', path: from, message: error.message });
    }
  }

  // Deepest first, so parents are empty by the time we reach them.
  let removed = 0;
  for (const dir of directories.sort((a, b) => b.length - a.length)) {
    try {
      await rmdir(dir);
      removed++;
      emit({ type: 'flatten-rmdir', path: relative(root, dir) });
    } catch (error) {
      emit({ type: 'flatten-error', path: relative(root, dir), message: `not removed: ${error.code ?? error.message}` });
    }
  }
  for (const path of skipped) emit({ type: 'flatten-error', path: relative(root, path), message: 'skipped (symlink or special file)' });
  return { moved, removed, skipped: skipped.length };
}
