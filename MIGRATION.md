# Migration guide (vue3-easy-data-table → vue-easy-data-table)

This package is an actively maintained fork/successor of [`vue3-easy-data-table`](https://github.com/HC200ok/vue3-easy-data-table).

## Upgrading to 1.8.1

Existing `v-model:items-selected` and `v-model:server-options` bindings continue to work. Selecting a row and changing server multi-sort now emit new arrays. If your parent relied on the table mutating the arrays directly, use these bindings or assign the values from `update:itemsSelected` and `update:serverOptions`. A parent can now reject an update by keeping its previous value.

When changing server page size, set `page` and `rowsPerPage` together in the parent. The table follows both values without emitting a duplicate request. Choosing a size from the table still requests page 1.

If you are upgrading from 1.7.1, column resizing remains off by default. See the 1.8.0 section below for RTL behavior.

## Package name

| Before | After |
| --- | --- |
| `vue3-easy-data-table` | `vue-easy-data-table` |

```bash
npm uninstall vue3-easy-data-table
npm install vue-easy-data-table
```

## Imports

```js
// before
import Vue3EasyDataTable from 'vue3-easy-data-table';
import 'vue3-easy-data-table/dist/style.css';

// after
import Vue3EasyDataTable from 'vue-easy-data-table';
import 'vue-easy-data-table/dist/style.css';
```

The CSS export path string (`./dist/style.css`) is unchanged for consumers of this package.

Default export / component registration name remains `Vue3EasyDataTable`. Types (`Header`, `Item`, etc.) continue to come from the package root.

Named export is also available:

```js
import Vue3EasyDataTable, { Vue3EasyDataTable as EasyDataTable } from 'vue-easy-data-table';
```

## Vue peer dependency

Vue is no longer bundled as a dependency. Install Vue yourself:

```json
"peerDependencies": {
  "vue": "^3.4.0 || ^3.5.0"
}
```

## Public API

Props, slots, emits, and CSS class names remain compatible with upstream `vue3-easy-data-table`. Dist filenames still use the `vue3-easy-data-table.*` prefix for compatibility.

### Additive (Phase 1)

- `update:currentPage` emit supports `v-model:current-page` for client-side pagination control.
- Server-side header “select all” merges/removes the **current page** into `itemsSelected` (does not wipe prior cross-page selection). The existing `selectAll` event is still emitted when checking the header box.
- `expandable` prop (`boolean | (item) => boolean`, default `true`) gates per-row expand icon and expand clicks when using `#expand` (upstream #239).

### Additive (Phase 2) — `item-key`

Optional prop for stable row identity (recommended for large datasets):

```vue
<EasyDataTable
  :headers="headers"
  :items="items"
  item-key="id"
  v-model:items-selected="itemsSelected"
/>
```

| `item-key` | Select / expand identity | Row `v-for` key |
| --- | --- | --- |
| **set** (e.g. `"id"` or `"meta.uuid"`) | Key value via field path | Stable key |
| **omitted** (default) | Legacy `JSON.stringify` | Page-local index |

No breaking change when omitted. Prefer `item-key` at 10k+ rows so select-all stays usable (keyed path uses `Set` lookups).

### Additive (Phase 3) — tbody virtualization

Opt-in windowing over the **current page** (`pageItems`). Defaults preserve legacy DOM/behavior.

```vue
<EasyDataTable
  :headers="headers"
  :items="items"
  item-key="id"
  :rows-per-page="500"
  :table-height="480"
  virtual
  :virtual-row-height="36"
  :virtual-overscan="5"
/>
```

| Prop | Default | Notes |
| --- | --- | --- |
| `virtual` | `false` | Enable windowing |
| `virtual-row-height` | `null` | Fixed row height in px (**required** for virtual) |
| `virtual-overscan` | `5` | Extra rows above/below the viewport |

**Auto-disable (safe fallback to full page render):**

| Condition | Behavior |
| --- | --- |
| `#expand` slot present | Virtual off (variable-height expand unsupported in v1) |
| `#body-prepend` / `#body-append` | Virtual off (unknown scroll offset) |
| Missing / non-positive `virtual-row-height` | Virtual off |
| Custom `#body` slot | Virtual N/A (tbody already replaced) |

Fixed columns / sticky cells remain supported on the virtual path (same cell sticky styles). Prefer `item-key` + a real `table-height` so the scroll container has a bounded viewport.

### Pagination behavior (client mode)

| Trigger | Behavior |
| --- | --- |
| `searchValue` / `filterOptions` change | Reset to page **1** |
| `items` replaced and current page exceeds new max | **Clamp** to last valid page (does not force page 1 if still in range) |
| `currentPage` / `v-model:current-page` prop change | Sync internal page |

Server mode continues to own page via `v-model:server-options`. Footer/`currentPaginationNumber` syncs when `serverOptions.page` updates (loading edge still works).

### Additive (Phase 4) — server-side DX

#### Recommended fetch loop

Watch `serverOptions` (deep), set `loading`, fetch page data, then assign `items` / `serverItemsLength` and clear `loading`. Themes: upstream [#307](https://github.com/HC200ok/vue3-easy-data-table/issues/307), [#165](https://github.com/HC200ok/vue3-easy-data-table/issues/165).

```vue
<template>
  <EasyDataTable
    v-model:server-options="serverOptions"
    :server-items-length="serverItemsLength"
    :loading="loading"
    :headers="headers"
    :items="items"
  />
</template>

<script setup>
import { ref, watch } from 'vue';

const items = ref([]);
const loading = ref(false);
const serverItemsLength = ref(0);
const serverOptions = ref({
  page: 1,
  rowsPerPage: 25,
  sortBy: 'name',
  sortType: 'asc',
  // Custom fields are preserved on pagination/sort emits (#388):
  groupId: 42,
});

async function loadFromServer() {
  loading.value = true;
  try {
    const res = await fetchPage(serverOptions.value); // your API
    items.value = res.rows;
    serverItemsLength.value = res.total;
  } finally {
    loading.value = false;
  }
}

loadFromServer();
watch(serverOptions, () => { loadFromServer(); }, { deep: true });
</script>
```

#### Custom `serverOptions` fields (#388)

Unknown keys on `serverOptions` are **round-tripped** on `update:serverOptions` (pagination, rows-per-page, single-field sort). You can keep filters/group IDs on the same object.

#### `server-select-all`

| Value | Behavior |
| --- | --- |
| `'page'` (**default**) | Header select-all **merges/removes the current page** into `itemsSelected` (Phase 1). `@select-all` still fires on check. |
| `'all'` | Header select-all **replaces** selection with the current page and emits `@select-all` so the parent can treat it as “entire server result set”. Uncheck **clears** the whole selection. Remote rows are not loaded into `itemsSelected`. |

```vue
<EasyDataTable
  v-model:server-options="serverOptions"
  v-model:items-selected="itemsSelected"
  server-select-all="all"
  @select-all="onSelectAllServerResult"
  ...
/>
```

Omit the prop (or use `'page'`) for existing cross-page merge behavior.

### Additive (Phase 5) — accessibility

No breaking API changes. CSS class names (`sortable`, `expand-icon`, `easy-checkbox`, `previous-page__click-button`, `next-page__click-button`, `buttons-pagination`, etc.) are unchanged.

| Area | What changed |
| --- | --- |
| Sortable `<th>` | `aria-sort`, focusable when sortable, Enter/Space sorts |
| Checkboxes | Accessible name + `aria-checked` (header + rows) |
| Pagination | Native buttons + `aria-label` / `aria-current` |
| Expand | `<button type="button">` with `aria-expanded` |
| Loading | `aria-busy` on `<table>` |
| RTL | Minor logical CSS / `[dir="rtl"]` mirrors only |

Custom `#header` / `#item` / `#expand` / `#pagination` slots are unchanged — if you replace pagination or expand UI entirely, keep providing accessible names in your own markup.

Deep right-to-left layout (full mirror of sticky columns, arrow glyphs, etc.) is **not** complete in this release; set `dir="rtl"` on an ancestor for the quick wins above.

### Bugfix — sticky/fixed columns (1.6.0)

No public API change: `fixed: true` + `width` is still the documented way to pin columns.

Sticky `left` previously summed configured `header.width` only. With `table-layout: fixed` and `width: 100%`, painted columns are often wider than `width`, and content-box padding (`--easy-table-body-item-padding` / `--easy-table-header-item-padding`, default `0px 10px`) was omitted. Scrolling cells could slide over frozen ones.

**What you may notice (visual bugfix, not a breaking API):**

- Frozen columns stay aligned with their painted width (including padding and extra stretch).
- Sticky cells have an opaque background and sit above scrolling cells (z-index body `2`, sticky header `3`, frozen header corner `4`).
- Checkbox / index / expand columns that are auto-pinned with user `fixed` columns keep the same `left` chain.

Right-side frozen columns are still not implemented. Deep RTL sticky (`left` vs `right`) is still deferred.

If you overrode sticky `left` / `z-index` in app CSS, drop those workarounds — the library now measures painted widths.

### Additive (Phase 6) — customizable headers

No breaking API. New optional `Header` fields; omit them for identical single-row thead/body behavior.

| Field | Effect |
| --- | --- |
| `align` | Per-column text direction on matching `<td>` (and `<th>` unless `headerAlign` is set) |
| `headerAlign` | Header-only align (falls back to `align`, then `header-text-direction`) |
| `minWidth` / `maxWidth` | Column `<col>` min/max width in px |
| `className` | Extra class on that column’s `<th>` and `<td>` (merged with table-level class-name props) |
| `hidden` | Skip rendering the column; item data is unchanged |
| `sort` | Client-mode custom compare `(a, b) => number`; ignored in server mode |
| `children` | Nested group headers. Only leaves are body columns |

```ts
const headers: Header[] = [
  { text: 'Name', value: 'name', sortable: true },
  {
    text: 'Member info',
    value: 'member-info',
    children: [
      { text: 'Team', value: 'team' },
      { text: 'Number', value: 'number', sortable: true },
    ],
  },
];
```

**`fixed` + groups:** a group is sticky only if **all** visible leaves are `fixed: true`. Mixing fixed and unfixed children warns and treats the group as unfixed.

**`#customize-headers`** still replaces the entire `<thead>`. Prefer `children` for grouped headers. The slot binds `headers` (leaf columns for render), `headerRows`, `updateSortField`, `toggleSelectAll`, `multipleSelectStatus`, `isMultiSorting`, `getMultiSortNumber`, **`getHeaderCellFixedStyle`**, **`getFixedDistance`**, **`lastFixedColumn`**, and **`fixedHeaders`**.

Frozen custom `<th>` must apply `:style="getHeaderCellFixedStyle(header)"` and class `fixed-column` (plus `shadow` on the last fixed leaf/group). Do not reimplement the painted inline-start offset (`left` in LTR, `right` in RTL). `.fixed-header th` stays vertically sticky (`z-index` 3 / `STICKY_HEADER_Z_INDEX`); `th.fixed-column` wins at `z-index` 4 (`FIXED_COLUMN_HEADER_Z_INDEX`) with an opaque header background. Those rules pierce via `:deep()` so slotted `#customize-headers` cells match.

CSS class hooks (`vue3-easy-data-table__header`, `sortable`, `direction-*`) are unchanged. Sort still lives on sortable leaves, not group parent cells.

### Additive (Phase 7) — totals (summary) row

No breaking API. Omit new fields for identical behavior (no `<tfoot>`).

| Field / prop | Effect |
| --- | --- |
| `Header.summary` | Totals cell: `'sum' \| 'avg' \| 'min' \| 'max' \| 'count' \| 'length'` or `SummaryFn` on a **leaf** column. Renders `<tfoot>` when any visible leaf declares it. **Client mode only.** `count` = non-empty cells in that column; `length` = row count in scope (`items.length`). |
| `show-summary` | Force totals row when only `#summary*` slots fill cells (`default: false`) |
| `summary-scope` | `'all'` = filtered + sorted dataset; `'page'` = current page only (`default: 'all'`). Client/virtual: table aggregates that set. Server: ignored for a **flat** `summary-row`; nested `{ all, page }` maps honor it. |
| `summary-row` | Precomputed totals keyed by `header.value`; overrides `Header.summary`; **only** supported source in server mode. Optional nested `{ all?, page? }` when those keys are plain objects (not arrays / primitives). `{ amount: 1, all: 5 }` stays **flat**. |
| `summary-text` | Label in first empty totals cell (`default: 'Total'`; `''` = no label cell) |
| `fixed-summary` | Sticky bottom totals row (`default: true`) |

**Client / virtual:** the table aggregates. Virtual does **not** change `<tfoot>` vs client — totals use full `pageItems` / `totalItems`, not the painted window.

**Server mode:** the table never aggregates the loaded page. Pass API totals via `summary-row`. Using `Header.summary` without `summary-row` logs a one-time console warning and renders blank aggregated cells. If `summary-row` is non-null but omits a `Header.summary` key, warn once listing missing keys (`null` is a valid present empty cell). Flat `summary-row` + `summary-scope="page"` warns once (toggling page cannot change those totals).

**`hide-footer`** does not hide `<tfoot>`. Format cells with `#summary-{value}` (or `#summary`, which matches every non-synthetic column and **steals the label** — you render your own). `avg` is a raw float.

**Virtualization:** built-in `<tfoot>` does **not** disable `virtual` (unlike `#body-append` hand-rolled totals).

**Slots:** `#summary-{value}` (per column; also tries lowercase) and `#summary` (fallback for every non-synthetic column — no auto `summary-text` label). Slot props: `{ header, value, items, scope }`. In server mode `items` is `[]`. Injected checkbox / index / expand columns stay empty; a data leaf named `index` is still aggregated.

**Sticky columns:** frozen totals cells reuse header geometry (`getFixedDistance` chain, `fixed-column`, `shadow`, `FIXED_COLUMN_SUMMARY_Z_INDEX`).

**Hand-rolled totals:** `#body-append` + `@update-total-items` (recipe 10) still works as a pre-1.7 workaround.

**1.7.1 (additive):** `'length'` aggregation; named exports `computeSummaryValue`, `isSummaryAggregation`, `resolveHeaderSummary`; optional nested `summary-row` for server `summary-scope`.

### Additive (1.8.0) — column resize and RTL

No breaking API. Leave the new props off for the previous layout.

| Prop / emit | Effect |
| --- | --- |
| `column-resizable` | `false` (default). `true` shows a separator on each **leaf** `<th>` and sets `table-layout: fixed`. |
| `v-model:column-widths` | `{ [header.value]: number }` in px. `null` (default) keeps an internal map. The table never writes `Header.width`. |
| `columnResize` | `{ value, width }` after a drag ends or an arrow-key nudge. |

Drag grows the column toward the inline end (right in LTR, left in RTL). ArrowRight / ArrowLeft do the same. `Header.minWidth` and `Header.maxWidth` clamp the result. With no `minWidth`, the floor is 48px, or the column's own `width` when that is already smaller (checkbox and expand default to 36).

**RTL:** set `dir="rtl"` on the table or any ancestor. The table follows its own computed direction, so `dir="ltr"` on the table stays LTR inside an RTL page. Sticky columns use the inline start (`right` when RTL, `left` when LTR). `getHeaderCellFixedStyle(header)` already includes that side — custom thead markup should keep using it. `header-text-direction` / `body-text-direction` values `left` and `right` map to `start` and `end` (unchanged in LTR). Pagination arrows, the frozen-column shadow, and `border-cell` dividers follow that same direction. The totals-row shadow appears only after the table scrolls away from the inline start.

Exported types: `SummaryAggregation`, `SummaryScope`, `SummaryContext`, `SummaryFn`, `SummaryRow`. Aggregator helpers are also named exports from the package root.
