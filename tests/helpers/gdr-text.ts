/** What the tests of every "Copy as GDR text" button read a copied text and a GDR file with. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseAllDocuments } from 'yaml';

/** The GDRs of a YAML text, as plain values. */
export const documentsOf = (text: string): unknown[] =>
  parseAllDocuments(text).map((document) => document.toJS());

/** The GDRs of a GDR file of the Game build, as plain values. */
export const authored = (path: string): unknown[] =>
  documentsOf(readFileSync(join(import.meta.dirname, '..', '..', 'content', path), 'utf8'));

/** The text of each file of a copied text, by the path its line names. */
export function filesOf(copied: string): Map<string, string> {
  const files = new Map<string, string>();
  for (const part of copied.split(/^# content\//m).slice(1)) {
    const [path = '', ...lines] = part.split('\n');
    files.set(path, lines.join('\n'));
  }
  return files;
}
