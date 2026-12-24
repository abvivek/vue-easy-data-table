import type { Header, Item } from './types/main';
import { findLeafHeader } from './headerTree';
import { compareValues, createItemReader } from './utils';

function sortColumn(headers: Header[], field: string, descending: boolean) {
  const custom = findLeafHeader(headers, field)?.sort;
  const direction = descending ? -1 : 1;
  const read = createItemReader(field);
  const compare = typeof custom === 'function'
    ? (a: Item, b: Item) => {
      const result = custom(a, b);
      return Number.isFinite(result) ? direction * result : 0;
    }
    : (a: Item, b: Item) => direction * compareValues(read(a), read(b));
  return { read, compare, descending, custom: typeof custom === 'function' };
}

type SortColumn = ReturnType<typeof sortColumn>;

// Two stable 16-bit counting passes per signed integer column. Work on row
// indices so a late non-integer can fall back without changing input order.
function sortIntegers(rows: Item[], columns: SortColumn[]): Item[] | null {
  const size = rows.length;
  const keys = new Uint32Array(size);
  let order = new Uint32Array(size);
  let scratch = new Uint32Array(size);
  const offsets = new Uint32Array(65536);
  for (let i = 0; i < size; i += 1) order[i] = i;

  // Least significant column first preserves priority and source order on ties.
  for (let c = columns.length - 1; c >= 0; c -= 1) {
    const { read, descending } = columns[c];
    // Flip the sign bit to give unsigned keys signed ordering. Complement
    // the other bits instead for descending order without reversing ties.
    const mask = descending ? 0x7fffffff : 0x80000000;
    let varying = 0;
    for (let i = 0; i < size; i += 1) {
      const value = read(rows[i]);
      if (typeof value !== 'number' || (value | 0) !== value) return null;
      keys[i] = value ^ mask;
      varying |= keys[i] ^ keys[0];
    }
    for (const shift of [0, 16]) {
      if (((varying >>> shift) & 0xffff) === 0) continue;
      offsets.fill(0);
      for (let i = 0; i < size; i += 1) offsets[(keys[i] >>> shift) & 0xffff] += 1;
      let start = 0;
      for (let i = 0; i < offsets.length; i += 1) {
        const count = offsets[i];
        offsets[i] = start;
        start += count;
      }
      for (let i = 0; i < size; i += 1) {
        const index = order[i];
        const bucket = (keys[index] >>> shift) & 0xffff;
        scratch[offsets[bucket]] = index;
        offsets[bucket] += 1;
      }
      [order, scratch] = [scratch, order];
    }
  }
  const sorted = new Array<Item>(size);
  for (let i = 0; i < size; i += 1) sorted[i] = rows[order[i]];
  return sorted;
}

export function sortItems(items: Item[], headers: Header[], fields: string[], descending: boolean[]): Item[] {
  const rows = [...items];
  if (rows.length < 2 || !fields.length) return rows;
  const columns = fields.map((field, index) => sortColumn(headers, field, descending[index]));
  // Amortize the fixed bucket cost only on large, built-in numeric sorts.
  if (rows.length >= 65536 && columns.every(col => !col.custom && Number.isInteger(col.read(rows[0])))) {
    const sorted = sortIntegers(rows, columns);
    if (sorted) return sorted;
  }
  if (columns.length === 1) return rows.sort(columns[0].compare);
  return rows.sort((a, b) => {
    for (const column of columns) {
      const order = column.compare(a, b);
      if (order) return order;
    }
    return 0;
  });
}
