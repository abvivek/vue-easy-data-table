import { Ref, computed } from 'vue';
import type { SortType, ServerOptions } from '../types/main';
import type { ServerOptionsComputed, EmitsEventName } from '../types/internal';

export default function useServerOptions(
  serverOptions: Ref<ServerOptions | null>,
  multiSort: Ref<Boolean>,
  emits: (event: EmitsEventName, ...args: any[]) => void,
) {
  const serverOptionsComputed = computed({
    get: (): ServerOptionsComputed | null => {
      if (serverOptions.value) {
        const {
          page, rowsPerPage, sortBy, sortType,
        } = serverOptions.value;
        return {
          page,
          rowsPerPage,
          sortBy: sortBy ?? null,
          sortType: sortType ?? null,
        };
      }
      return null;
    },
    set: (value) => {
      // Preserve unknown/custom keys from the previous serverOptions (#388).
      emits('update:serverOptions', {
        ...(serverOptions.value ?? {}),
        ...value,
      });
    },
  });

  const updateServerOptionsPage = (page: number) => {
    if (serverOptionsComputed.value) {
      serverOptionsComputed.value = {
        ...serverOptionsComputed.value,
        page,
      };
    }
  };

  const updateServerOptionsRowsPerPage = (rowsPerPage: number) => {
    if (serverOptionsComputed.value) {
      serverOptionsComputed.value = {
        ...serverOptionsComputed.value,
        page: 1,
        rowsPerPage,
      };
    }
  };

  const updateServerOptionsSort = (newSortBy: string, newSortType: SortType | null) => {
    if (serverOptionsComputed.value) {
      if (multiSort.value && Array.isArray(serverOptionsComputed.value.sortBy)
      && Array.isArray(serverOptionsComputed.value.sortType)) {
        const sortBy = [...serverOptionsComputed.value.sortBy];
        const sortType = [...serverOptionsComputed.value.sortType];
        const index = sortBy.indexOf(newSortBy);
        if (newSortType === null) {
          if (index < 0) return;
          sortBy.splice(index, 1);
          sortType.splice(index, 1);
        } else if (index < 0) {
          sortBy.push(newSortBy);
          sortType.push(newSortType);
        } else {
          sortType[index] = newSortType;
        }
        serverOptionsComputed.value = { ...serverOptionsComputed.value, sortBy, sortType };
      } else {
        serverOptionsComputed.value = {
          ...serverOptionsComputed.value,
          sortBy: newSortType !== null ? newSortBy : null,
          sortType: newSortType,
        };
      }
    }
  };

  return {
    serverOptionsComputed,
    updateServerOptionsPage,
    updateServerOptionsSort,
    updateServerOptionsRowsPerPage,
  };
}
