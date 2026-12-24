import type { Item } from './types/main';

/** Resolve a field path once per operation while retaining Vue's reactive property reads. */
export function createItemReader(column: string) {
  if (!column.includes('.')) return (item: Item) => item[column] ?? '';
  const keys = column.split('.');
  return (item: Item) => readPath(keys, item);
}

function readPath(keys: string[], item: Item) {
  let value = item[keys[0]];
  for (let i = 1; i < keys.length; i += 1) {
    if (!value || typeof value !== 'object') return '';
    value = value[keys[i]];
  }
  return value ?? '';
}

export function getItemValue(column: string, item: Item) {
  if (column.includes('.')) return readPath(column.split('.'), item);
  return item[column] ?? '';
}

export function generateColumnContent(column: string, item: Item) {
  const content = getItemValue(column, item);
  return Array.isArray(content) ? content.join(',') : content;
}

/** Escape RegExp metacharacters so search treats input as a literal substring. */
export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Coerce a cell value into a safe searchable string (null/undefined → ''). */
export function toSearchString(value: unknown): string {
  if (value == null) return '';
  if (Array.isArray(value)) return value.map(toSearchString).join(' ');
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return '';
    }
  }
  return String(value);
}

/** Parse finite numbers and numeric strings (including decimals); otherwise null. */
export function toComparableNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const num = Number(value);
    if (Number.isFinite(num)) return num;
  }
  return null;
}

/**
 * Compare two cell values for client-side sorting.
 * Uses numeric order when both sides are numbers or numeric strings; otherwise lexicographic.
 */
export function compareValues(a: unknown, b: unknown): number {
  if (a == null && b == null) return 0;
  if (a == null) return -1;
  if (b == null) return 1;

  const aNum = toComparableNumber(a);
  const bNum = toComparableNumber(b);
  if (aNum !== null && bNum !== null) {
    return aNum - bNum;
  }

  const aStr = String(a);
  const bStr = String(b);
  if (aStr < bStr) return -1;
  if (aStr > bStr) return 1;
  return 0;
}

export function itemsEqual(a: Item, b: Item): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Ephemeral fields attached to page rows — strip before stringify identity. */
const EPHEMERAL_ITEM_FIELDS = ['checkbox', 'index', 'expandLoading'] as const;

export function stripEphemeralFields(item: Item): Item {
  const cloned = { ...item };
  EPHEMERAL_ITEM_FIELDS.forEach((field) => {
    delete cloned[field];
  });
  return cloned;
}

/**
 * Stable row identity when `itemKey` is set (field path, supports nested `a.b`).
 * Returns `undefined` when the key path is empty/unset.
 */
export function getItemIdentity(item: Item, itemKey?: string | null): string | number | undefined {
  if (!itemKey) return undefined;
  const value = getItemValue(itemKey, item);
  if (value === '' || value == null) return undefined;
  if (typeof value === 'string' || typeof value === 'number') return value;
  return String(value);
}

/**
 * Compare two items for select/expand identity.
 * With `itemKey`: compare key values. Without: legacy `JSON.stringify` equality.
 */
export function itemsMatch(a: Item, b: Item, itemKey?: string | null): boolean {
  if (itemKey) {
    const aId = getItemIdentity(a, itemKey);
    const bId = getItemIdentity(b, itemKey);
    if (aId === undefined || bId === undefined) return false;
    return aId === bId;
  }
  return itemsEqual(stripEphemeralFields(a), stripEphemeralFields(b));
}

/** Build a Set of identities for O(1) membership checks when `itemKey` is set. */
export function buildIdentitySet(items: Item[], itemKey: string): Set<string | number> {
  const set = new Set<string | number>();
  items.forEach((item) => {
    const id = getItemIdentity(item, itemKey);
    if (id !== undefined) set.add(id);
  });
  return set;
}
