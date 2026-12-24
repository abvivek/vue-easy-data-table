import {
  ref, computed, watch, onMounted, onBeforeUnmount,
  type Ref, type ComputedRef,
} from 'vue';
import type { Item } from '../types/main';

export type VirtualRowEntry = {
  item: Item
  /** Index within `pageItems` (not the full dataset). */
  index: number
};

/**
 * Window `pageItems` for tbody virtualization.
 * Scroll container is `.vue3-easy-data-table__main` (overflow: auto).
 * Uses fixed row height + top/bottom spacer rows (no external deps).
 */
export default function useVirtualRows(
  enabled: ComputedRef<boolean>,
  pageItems: Ref<Item[]> | ComputedRef<Item[]>,
  rowHeight: Ref<number | null | undefined>,
  overscan: Ref<number>,
  scrollContainer: Ref<HTMLElement | undefined>,
  /** Fallback when `clientHeight` is 0 (common in jsdom/happy-dom). */
  fallbackViewport: Ref<number | null | undefined>,
) {
  const scrollTop = ref(0);
  const viewportHeight = ref(fallbackViewport.value ?? 0);
  const headerOffset = ref(0);

  // Browsers clamp tall tables (about 33.5M CSS pixels in Chromium).
  // Measure once for large pages, leaving room for headers and the footer.
  const heightLimit = ref(32_000_000);
  let measuredLimit = false;

  const updateMetrics = () => {
    const el = scrollContainer.value;
    if (!el) return;
    if (!measuredLimit && enabled.value && pageItems.value.length * (rowHeight.value ?? 0) > 16_000_000) {
      const probe = el.ownerDocument.createElement('div');
      probe.style.cssText = 'position:fixed;visibility:hidden;width:1px;height:34000000px';
      el.ownerDocument.body.appendChild(probe);
      const limit = probe.offsetHeight;
      probe.remove();
      if (limit > 0) heightLimit.value = Math.min(heightLimit.value, Math.floor(limit * 0.96));
      measuredLimit = true;
    }
    scrollTop.value = el.scrollTop;
    const measured = el.clientHeight;
    viewportHeight.value = measured > 0
      ? measured
      : Math.max(0, fallbackViewport.value ?? 0);
    const thead = el.querySelector('thead');
    headerOffset.value = thead ? (thead as HTMLElement).offsetHeight : 0;
  };

  const onScroll = () => {
    if (!enabled.value) return;
    const el = scrollContainer.value;
    if (!el) return;
    scrollTop.value = el.scrollTop;
    const measured = el.clientHeight;
    if (measured > 0) {
      viewportHeight.value = measured;
    }
  };

  let resizeObserver: ResizeObserver | null = null;

  onMounted(() => {
    const el = scrollContainer.value;
    if (!el) return;
    el.addEventListener('scroll', onScroll, { passive: true });
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        if (enabled.value) updateMetrics();
      });
      resizeObserver.observe(el);
    }
    updateMetrics();
  });

  onBeforeUnmount(() => {
    const el = scrollContainer.value;
    if (el) el.removeEventListener('scroll', onScroll);
    resizeObserver?.disconnect();
    resizeObserver = null;
  });

  watch(enabled, (on) => {
    if (on) updateMetrics();
  });

  watch(pageItems, () => {
    if (enabled.value) updateMetrics();
  });

  watch([fallbackViewport, rowHeight], () => {
    if (enabled.value) updateMetrics();
  });

  const range = computed(() => {
    const count = pageItems.value.length;
    const h = Math.max(0, rowHeight.value || 0);
    if (!enabled.value || h <= 0 || count === 0) {
      return {
        start: 0, end: count, offsetTop: 0, offsetBottom: 0,
      };
    }
    // Bound the first render even when the container can only be measured after mount.
    const height = viewportHeight.value > 0 ? viewportHeight.value : h * 10;
    const over = Math.max(0, overscan.value);
    const contentScroll = Math.max(0, scrollTop.value - headerOffset.value);
    // Map physical scroll travel to logical row travel. Only the spacers
    // are compressed, so each rendered row keeps its configured height.
    const extent = Math.min(count * h, heightLimit.value);
    const travel = Math.max(1, extent - height);
    const extra = count * h - extent;
    const shift = Math.round(extra * Math.min(1, contentScroll / travel));
    const visible = Math.ceil(height / h) + 1;
    const size = visible + over * 2;
    // A stale scrollTop can outlive the previous result set.
    const start = Math.min(
      Math.max(0, count - size),
      Math.max(0, Math.floor((contentScroll + shift) / h) - over),
    );
    const end = Math.min(count, start + size);
    const remaining = Math.max(0, extent - (end - start) * h);
    const offsetTop = Math.max(0, Math.min(remaining, start * h - shift));
    return {
      start,
      end,
      offsetTop,
      offsetBottom: remaining - offsetTop,
    };
  });

  const virtualRows = computed((): VirtualRowEntry[] => {
    const { start, end } = range.value;
    const items = pageItems.value;
    const rows: VirtualRowEntry[] = [];
    for (let i = start; i < end; i += 1) {
      rows.push({ item: items[i], index: i });
    }
    return rows;
  });

  return {
    virtualRows,
    offsetTop: computed(() => range.value.offsetTop),
    offsetBottom: computed(() => range.value.offsetBottom),
    updateMetrics,
  };
}
