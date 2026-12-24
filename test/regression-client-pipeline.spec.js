import { expect, test } from 'vitest';
import { nextTick, reactive } from 'vue';
import { mount } from '@vue/test-utils';
import Table from '../src/components/DataTable.vue';
import { sortItems } from '../src/sortItems';
import { computeSummaryValue } from '../src/summary';

const headers = [{ text: 'ID', value: 'id' }, { text: 'Score', value: 'meta.score', sortable: true }];
const ids = w => w.findAll('tbody tr').map(row => row.get('td').text());

test('compiled search paths follow field and nested value changes, including literal matches across fields', async () => {
  const items = reactive([{ id: 'a.', meta: { score: 12 } }, { id: 'AB', meta: { score: 12 } }, { id: 'none' }]);
  const w = mount(Table, { props: { headers, items, searchField: ['id', 'meta.score'], searchValue: 'A.12' } });
  expect(ids(w)).toEqual(['a.']);
  items[0].meta.score = 9;
  await nextTick();
  expect(w.vm.clientItemsLength).toBe(0);
  await w.setProps({ searchField: 'meta.score', searchValue: '12' });
  expect(ids(w)).toEqual(['AB']);
  await w.setProps({ searchField: '', searchValue: 'ab {"score":12}' });
  expect(ids(w)).toEqual(['AB']);
  w.unmount();
});

test('one stable multi-sort honors custom ties, secondary directions and reactive nested values', async () => {
  const items = reactive([
    { id: 'a', group: 2, meta: { score: 9 } },
    { id: 'b', group: 1, meta: { score: '2' } },
    { id: 'c', group: 1, meta: { score: 10 } },
    { id: 'd', group: 1, meta: { score: '10' } },
  ]);
  const group = { text: 'Group', value: 'group', sortable: true,
    sort: (a, b) => a.group === b.group ? NaN : a.group - b.group };
  const w = mount(Table, { props: { items, headers: [...headers, group],
    multiSort: true, sortBy: ['group', 'meta.score'], sortType: ['asc', 'desc'] } });
  expect(ids(w)).toEqual(['c', 'd', 'b', 'a']);
  items[1].meta.score = '20';
  await nextTick();
  expect(ids(w)).toEqual(['b', 'c', 'd', 'a']);
  expect(items.map(row => row.id)).toEqual(['a', 'b', 'c', 'd']);
  w.unmount();
});

test('streaming summaries keep numeric coercion, empty cells, tie sign and input order', () => {
  const data = [-0, 0, ' 1.5 ', 'bad', Infinity, null, [], false, ''].map(score => ({ meta: { score } }));
  const aggregate = op => computeSummaryValue(op, data, 'meta.score');
  expect(aggregate('min')).toBe(-0);
  expect(aggregate('max')).toBe(1.5);
  expect(aggregate('count')).toBe(6);
  expect(aggregate('avg')).toBe(0.5);
  expect(aggregate('sum')).toBe(1.5);
  expect(computeSummaryValue('sum', [{ n: 1e16 }, { n: 1 }, { n: -1e16 }], 'n')).toBe(0);
  expect(computeSummaryValue('avg', [{}], 'meta.score')).toBeNull();
});

test('large integer sorts agree with stable comparison across signs, ties, priorities and boundaries', () => {
  const limits = [-2147483648, 2147483647, 0, -1, 65535, -65536, 1, -0, 65536];
  const rows = Array.from({ length: 70000 }, (_, id) => ({
    id, group: id % 7, meta: { score: limits[id % limits.length] },
  }));
  for (const desc of [false, true]) {
    const actual = sortItems(rows, [], ['group', 'meta.score'], [desc, !desc]);
    const expected = [...rows].sort((a, b) => (desc ? -1 : 1)
      * (a.group - b.group || b.meta.score - a.meta.score));
    expect(actual.every((row, i) => row === expected[i])).toBe(true);
  }
  expect(rows.every((row, i) => row.id === i)).toBe(true);
});

test('late non-integer values fall back without disturbing prior ties or mutating input', () => {
  const rows = Array.from({ length: 65536 }, (_, i) => ({ a: i % 8, b: i % 5 }));
  for (const value of [0.5, '12', 2147483648]) {
    rows[rows.length - 1].a = value;
    const actual = sortItems(rows, [], ['a', 'b'], [false, true]);
    const expected = [...rows].sort((a, b) => a.a - b.a || b.b - a.b);
    expect(actual.every((row, i) => row === expected[i])).toBe(true);
  }
  const custom = [{ text: 'Custom', value: 'b', sort: (a, b) => b.b - a.b }];
  expect(sortItems(rows, custom, ['b'], [false])[0]).toBe(rows[4]);
});
