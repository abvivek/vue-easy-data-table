import {
  Ref, computed, ComputedRef, getCurrentInstance, shallowRef, watch,
} from 'vue';
import type { Header, Item, FilterOption, ServerSelectAll } from '../types/main';
import type { ClientSortOptions, EmitsEventName } from '../types/internal';
import {
  createItemReader, getItemValue, escapeRegExp, toSearchString,
  itemsMatch, getItemIdentity, buildIdentitySet,
} from '../utils';
import { sortItems } from '../sortItems';

export default function useTotalItems(
  clientSortOptions: Ref<ClientSortOptions | null>,
  filterOptions: Ref<FilterOption[]>,
  isServerSideMode: ComputedRef<boolean>,
  items: Ref<Item[]>,
  itemsSelected: Ref<Item[]>,
  searchField: Ref<string | string[]>,
  searchValue: Ref<string>,
  serverItemsLength: Ref<number>,
  itemKey: Ref<string>,
  serverSelectAll: Ref<ServerSelectAll>,
  headers: Ref<Header[]>,
  emits: (event: EmitsEventName, ...args: any[]) => void,
) {
  const itemsSearching = computed((): Item[] => {
    if (isServerSideMode.value || searchValue.value === '') return items.value;
    const regex = new RegExp(escapeRegExp(searchValue.value), 'i');
    const field = searchField.value;
    if (typeof field === 'string' && field !== '') {
      const read = createItemReader(field);
      return items.value.filter(item => regex.test(toSearchString(read(item))));
    }
    if (Array.isArray(field)) {
      const readers = field.map(createItemReader);
      return items.value.filter((item) => {
        // Explicit fields historically concatenate without separators.
        let target = '';
        for (const read of readers) target += toSearchString(read(item));
        return regex.test(target);
      });
    }
    return items.value.filter((item) => {
      const values = Object.values(item);
      let target = '';
      for (let i = 0; i < values.length; i += 1) {
        if (i) target += ' ';
        target += toSearchString(values[i]);
      }
      return regex.test(target);
    });
  });

  // items filtering
  const itemsFiltering = computed((): Item[] => {
    let itemsFiltered = itemsSearching.value;
    if (filterOptions.value) {
      filterOptions.value.forEach((option: FilterOption) => {
        itemsFiltered = itemsFiltered.filter((item) => {
          const { field, comparison, criteria } = option;
          if (typeof comparison === 'function') {
            return comparison(getItemValue(String(field), item), criteria as string);
          }
          const itemValue = getItemValue(String(field), item);
          switch (comparison) {
            case '=':
              return itemValue === criteria;
            case '!=':
              return itemValue !== criteria;
            case '>':
              return itemValue > criteria;
            case '<':
              return itemValue < criteria;
            case '<=':
              return itemValue <= criteria;
            case '>=':
              return itemValue >= criteria;
            case 'between':
              return itemValue >= Math.min(...criteria) && itemValue <= Math.max(...criteria);
            case 'in':
              return (criteria as Array<string | number>).includes(itemValue);
            default:
              return itemValue === criteria;
          }
        });
      });
      return itemsFiltered;
    }
    return itemsSearching.value;
  });

  const totalItems = computed((): Item[] => {
    if (isServerSideMode.value) return items.value;
    const options = clientSortOptions.value;
    if (!options) return itemsFiltering.value;
    const { sortBy, sortDesc } = options;
    return sortItems(
      itemsFiltering.value,
      headers.value,
      Array.isArray(sortBy) ? sortBy : [sortBy],
      Array.isArray(sortDesc) ? sortDesc : [sortDesc],
    );
  });

  const totalItemsLength = computed((): number => (isServerSideMode.value ? serverItemsLength.value : totalItems.value.length));

  // One-way bindings historically accumulate clicks without a v-model handler.
  // Keep their pending selection local. Controlled parents can reject an update.
  const instance = getCurrentInstance();
  const localSelection = shallowRef<Item[]>();
  watch(itemsSelected, () => { localSelection.value = undefined; }, { flush: 'sync' });
  const selectItemsComputed = computed({
    get: () => localSelection.value ?? itemsSelected.value ?? [],
    set: (value) => {
      const props = instance?.vnode.props;
      if (!props?.['onUpdate:itemsSelected'] && !props?.['onUpdate:items-selected']) {
        localSelection.value = value;
      }
      emits('update:itemsSelected', value);
    },
  });

  const toggleSelectAll = (isChecked: boolean): void => {
    const key = itemKey.value;

    // Server-side: only the current page is in `items`/`totalItems`.
    if (isServerSideMode.value) {
      // `all`: signal full-result selection via `selectAll`. Checkbox UI uses the
      // current page only (remote rows are not loaded). Uncheck clears everything.
      if (serverSelectAll.value === 'all') {
        if (isChecked) {
          selectItemsComputed.value = [...totalItems.value];
          emits('selectAll');
        } else {
          selectItemsComputed.value = [];
        }
        return;
      }

      // `page` (default): merge/remove current page so cross-page selection works.
      if (isChecked) {
        if (key) {
          const selectedKeys = buildIdentitySet(selectItemsComputed.value, key);
          const merged = [...selectItemsComputed.value];
          totalItems.value.forEach((item) => {
            const id = getItemIdentity(item, key);
            if (id !== undefined && !selectedKeys.has(id)) {
              selectedKeys.add(id);
              merged.push(item);
            }
          });
          selectItemsComputed.value = merged;
        } else {
          const merged = [...selectItemsComputed.value];
          totalItems.value.forEach((item) => {
            if (!merged.some((selected) => itemsMatch(selected, item))) {
              merged.push(item);
            }
          });
          selectItemsComputed.value = merged;
        }
        emits('selectAll');
      } else if (key) {
        const pageKeys = buildIdentitySet(totalItems.value, key);
        selectItemsComputed.value = selectItemsComputed.value.filter((selected) => {
          const id = getItemIdentity(selected, key);
          return id === undefined || !pageKeys.has(id);
        });
      } else {
        selectItemsComputed.value = selectItemsComputed.value.filter(
          (selected) => !totalItems.value.some((item) => itemsMatch(selected, item)),
        );
      }
      return;
    }

    selectItemsComputed.value = isChecked ? [...totalItems.value] : [];
    if (isChecked) emits('selectAll');
  };

  const toggleSelectItem = (source: Item, isAlreadyChecked: boolean): void => {
    // Retain user fields (including index and checkbox) without copying table metadata.
    const item = { ...source };
    if (!isAlreadyChecked) {
      selectItemsComputed.value = [item, ...selectItemsComputed.value];
      emits('selectRow', item);
    } else {
      const key = itemKey.value;
      if (key) {
        const id = getItemIdentity(item, key);
        selectItemsComputed.value = selectItemsComputed.value.filter(
          (selectedItem) => getItemIdentity(selectedItem, key) !== id,
        );
      } else {
        // Legacy: JSON.stringify identity (preserves prior omit-key behavior).
        selectItemsComputed.value = selectItemsComputed.value.filter((selectedItem) => JSON.stringify(selectedItem)
          !== JSON.stringify(item));
      }
      emits('deselectRow', item);
    }
  };

  return {
    itemsFiltering,
    totalItems,
    selectItemsComputed,
    totalItemsLength,
    toggleSelectAll,
    toggleSelectItem,
  };
}
