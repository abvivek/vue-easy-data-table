import { test, expect, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { nextTick, createApp, reactive } from 'vue';
import Table from '../src/components/DataTable.vue';

const createTableApp = options => createApp(Table, options);
const items = Array.from({ length: 500 }, (_, id) => ({ id }));
const props = { items, headers: [{ text: 'ID', value: 'id', sortable: true }], itemKey: 'id', rowsPerPage: 10 };
const virtual = { ...props, virtual: true, virtualRowHeight: 36, tableHeight: 180, rowsPerPage: 500 };

test.each([180, undefined])('bounds virtual work before mount with tableHeight %s', async (tableHeight) => {
  const bodyRowClassName = vi.fn(() => '');
  const w = mount(Table, { props: { ...virtual, tableHeight, bodyRowClassName } });
  await nextTick();
  expect(bodyRowClassName.mock.calls.length).toBeGreaterThan(0);
  expect(bodyRowClassName.mock.calls.length).toBeLessThan(50);
  w.unmount();
});

test('shrinking virtual results keeps the remaining rows visible', async () => {
  const w = mount(Table, { props: virtual, attachTo: document.body });
  await nextTick();
  const main = w.get('.vue3-easy-data-table__main');
  main.element.scrollTop = 10800;
  await main.trigger('scroll');
  expect(w.findAll('.vue3-easy-data-table__virtual-spacer')).toHaveLength(2);
  await w.setProps({ items: items.slice(0, 5) });
  expect(w.findAll('tbody tr').map(row => row.text())).toEqual(['0', '1', '2', '3', '4']);
  w.unmount();
});

test('parent server page and size sync without a second request', async () => {
  const w = mount(Table, { props: { ...props, items: items.slice(0, 10), serverItemsLength: 100,
    serverOptions: { page: 1, rowsPerPage: 10 } } });
  await w.setProps({ items: items.slice(25, 50), serverOptions: { page: 2, rowsPerPage: 25 } });
  expect([w.vm.currentPageFirstIndex, w.vm.currentPageLastIndex, w.vm.maxPaginationNumber]).toEqual([26, 50, 4]);
  expect(w.emitted('update:serverOptions')).toBeUndefined();
  w.unmount();
});

test('client page size follows prop updates', async () => {
  const w = mount(Table, { props });
  await w.setProps({ rowsPerPage: 25 });
  expect(w.vm.currentPageLastIndex).toBe(25);
  w.unmount();
});

test('selection preserves frozen models and original user fields', async () => {
  const selected = Object.freeze([]);
  const row = Object.freeze({ id: 1, index: 42, checkbox: 'business value' });
  const w = mount(Table, { props: { ...props, items: [row], itemsSelected: selected, showIndex: true } });
  await w.get('tbody [role=checkbox]').trigger('click');
  const next = w.emitted('update:itemsSelected')[0][0];
  expect(next).toEqual([row]);
  expect(selected).toHaveLength(0);
  await w.setProps({ itemsSelected: next });
  await w.get('tbody [role=checkbox]').trigger('click');
  expect(w.emitted('update:itemsSelected')[1][0]).toEqual([]);
  expect(next).toEqual([row]);
  w.unmount();
});

test('server multi-sort emits immutable add, change and removal with custom fields', async () => {
  const initial = { page: 2, rowsPerPage: 10, locale: 'en', sortBy: ['name'], sortType: ['asc'] };
  const w = mount(Table, { props: { ...props, multiSort: true, serverOptions: initial, serverItemsLength: 500 } });
  let previous = initial;
  for (const direction of ['asc', 'desc', null]) {
    Object.freeze(previous.sortBy);
    Object.freeze(previous.sortType);
    await w.get('th').trigger('click');
    const next = w.emitted('update:serverOptions').at(-1)[0];
    expect(next).toEqual({ ...initial, sortBy: direction ? ['name', 'id'] : ['name'],
      sortType: direction ? ['asc', direction] : ['asc'] });
    await w.setProps({ serverOptions: next });
    previous = next;
  }
  expect(w.emitted('update:serverOptions')).toHaveLength(3);
  w.unmount();
});

test('unsubscribed pagination does not traverse off-page fields', () => {
  const read = vi.fn(() => 1);
  const data = items.map(({ id }) => Object.defineProperty({ id }, 'extra', { get: read, enumerable: true }));
  const app = createTableApp({ ...props, items: data });
  app.mount(document.createElement('div'));
  expect(read.mock.calls.length).toBeLessThan(100);
  app.unmount();
});

test('subscribed events retain nested changes and initial filter notification', async () => {
  const data = reactive([{ id: 1, meta: { count: 0 } }]);
  const onUpdateTotalItems = vi.fn();
  const onUpdatePageItems = vi.fn();
  const onUpdateFilter = vi.fn();
  const w = mount(Table, { props: { ...props, items: data, filterOptions: [],
    onUpdateTotalItems, onUpdatePageItems, onUpdateFilter } });
  expect(onUpdateFilter).toHaveBeenCalledTimes(1);
  data[0].meta.count++;
  await nextTick();
  expect(onUpdateTotalItems).toHaveBeenCalledTimes(1);
  expect(onUpdatePageItems).toHaveBeenCalledTimes(1);
  expect(onUpdateFilter).toHaveBeenCalledTimes(2);
  w.unmount();
});

test('a controlled parent can reject a selection without changing row state', async () => {
  const onUpdate = vi.fn();
  const w = mount(Table, { props: { ...props, itemsSelected: [], 'onUpdate:itemsSelected': onUpdate } });
  const boxes = w.findAll('tbody [role=checkbox]');
  await boxes[0].trigger('click');
  await boxes[1].trigger('click');
  expect(onUpdate.mock.calls).toEqual([[[items[0]]], [[items[1]]]]);
  expect(boxes[0].attributes('aria-checked')).toBe('false');
  w.unmount();
});

test('one-way selection accumulates until the parent replaces it', async () => {
  const w = mount(Table, { props: { ...props, itemsSelected: Object.freeze([]) } });
  const boxes = w.findAll('tbody [role=checkbox]');
  await boxes[0].trigger('click');
  await boxes[1].trigger('click');
  expect(w.emitted('update:itemsSelected')).toEqual([[[items[0]]], [[items[1], items[0]]]]);
  await w.setProps({ itemsSelected: [] });
  expect(boxes[0].attributes('aria-checked')).toBe('false');
  w.unmount();
});

test('oversized virtual pages reach the final record within browser scroll limits', async () => {
  const data = Array.from({ length: 1000000 }, (_, id) => ({ id }));
  const root = document.createElement('div');
  document.body.appendChild(root);
  const app = createTableApp({ ...virtual, items: data, rowsPerPage: data.length, virtualRowHeight: 48 });
  try {
    app.mount(root);
    await nextTick();
    const main = root.querySelector('.vue3-easy-data-table__main');
    const spacer = root.querySelector('.vue3-easy-data-table__virtual-spacer td');
    const cells = () => [...root.querySelectorAll('tbody tr:not([aria-hidden]) td')];
    const extent = parseFloat(spacer.style.height) + cells().length * 48;
    expect(extent).toBeLessThan(33554432);
    for (const fraction of [0.5, 1, 0]) {
      main.scrollTop = fraction * ((main.scrollHeight || extent) - 180);
      main.dispatchEvent(new Event('scroll'));
      await nextTick();
      const ids = cells().map(td => Number(td.textContent));
      expect(ids).toContain(Math.floor(fraction * (data.length - 1)));
      expect(ids.length).toBeLessThan(40);
    }
  } finally {
    app.unmount();
    root.remove();
  }
});
