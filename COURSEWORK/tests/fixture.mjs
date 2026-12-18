import {readFile} from 'node:fs/promises';
import {loadCollection} from '../src/data.mjs';

export function readCollection() {
  return loadCollection(async (url) => JSON.parse(await readFile(url, 'utf8')));
}
