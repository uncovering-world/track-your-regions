// model-files.mjs: the model as the file set it is (#2634, R14-23). model.sql is a driver whose \ir lines name the files of
// schema/ in load order, as psql reads them (a path is relative to the file that names it); every tool that reads the
// model reads it through here, so a monolith (no \ir line) and a split model read alike.
//   readModel(dir)  dir holds model.sql (a path to the file itself is taken too)
//     -> { text, files, locate }
//   text    every file's text in load order, an \ir line replaced by the text of the file it names: what psql executes
//   files   [{ path (relative to dir), text, startLine }]: the files in load order, startLine the 1-based line of text
//           where the file's first line lies; the driver's own lines are files too, one piece before and between and
//           after its \ir lines
//   locate(line)  a 1-based line of text -> 'path:line' in the file that holds it
// No dependencies.
import { readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const IR = /^\\ir\s+(\S+)\s*$/;

export function readModel(where) {
  const entry = statSync(where).isDirectory() ? join(where, 'model.sql') : where;
  const root = dirname(resolve(entry));
  const files = [];
  const seen = [];
  let line = 1;
  const push = (path, lines) => {
    if (!lines.length) return;
    const text = lines.join('\n') + '\n';
    files.push({ path: relative(root, path), text, startLine: line });
    line += lines.length;
  };
  const walk = (path) => {
    const abs = resolve(path);
    if (seen.includes(abs)) throw new Error('model-files: ' + relative(root, abs) + ' includes itself through ' + seen.map((s) => relative(root, s)).join(' -> '));
    const src = readFileSync(abs, 'utf8');
    seen.push(abs);
    const own = src.replace(/\n$/, '').split('\n');
    let piece = [];
    for (const l of own) {
      const m = IR.exec(l);
      if (!m) { piece.push(l); continue; }
      push(abs, piece);
      piece = [];
      walk(join(dirname(abs), m[1]));
    }
    push(abs, piece);
    seen.pop();
  };
  walk(entry);
  const text = files.map((f) => f.text).join('');
  const locate = (n) => {
    let hit = files[0];
    for (const f of files) if (f.startLine <= n) hit = f; else break;
    return hit.path + ':' + (n - hit.startLine + 1);
  };
  return { text, files, locate };
}
