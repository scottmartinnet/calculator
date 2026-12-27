// The list of sheets, and the sidebar it is in.
import { toast, el, copy, openMenu, onlyCloses, icon, type MenuItems } from '../menu.ts';
import { confirmThen, ask } from './dialogs.ts';
import { apply } from './settings.ts';
import { stateOf, asText, sendItems, copyLines } from './share.ts';
import { open, save, leave, openFirst, create, duplicate, showTitle, newMenu, nearbyMenu } from './sheets.ts';
import { $, MOD, app, several, touch, narrow } from './state.ts';
import * as store from '../store.ts';
import { settings, DEFINITIONS, type Settings, type Sheet } from '../store.ts';

const ORDERS: Record<Settings['sort'], (a: Sheet, b: Sheet) => number> = {
  modified: (a, b) => b.modified - a.modified,
  created: (a, b) => b.created - a.created,
  title: (a, b) => store.titleOf(a).localeCompare(store.titleOf(b), undefined, { numeric: true }),
};
export const listOrder = (a: Sheet, b: Sheet) =>
  Number(b.pinned || 0) - Number(a.pinned || 0) || (ORDERS[settings.sort] || ORDERS.modified)(a, b) || b.modified - a.modified;
const when = (t: number) => {
  const d = new Date(t),
    today = new Date().toDateString() === d.toDateString();
  return d.toLocaleString(
    undefined,
    today
      ? { hour: 'numeric', minute: '2-digit' }
      : { month: 'short', day: 'numeric', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) },
  );
};
const lineCount = (s: Sheet) => {
  const n = s.text.split('\n').filter((l) => l.trim()).length;
  return n ? `${n} ${n === 1 ? 'line' : 'lines'}` : 'Empty';
};
const openGroups = new Set(['']);
// Several sheets chosen at once: with ⌘ or Shift and a click, or from a sheet's menu.
const picked = new Set<string>();
let picking = false,
  pickFrom: string | null = null;
const shownIds = () => [...$('list').querySelectorAll('li')].filter((l) => l.offsetParent).map((l) => l.dataset.id!);
function pickRow(id: string, e: MouseEvent) {
  const add = MOD === '⌘' ? e.metaKey : e.ctrlKey,
    binned = (x: string) => !!store.getSheet(x)?.trashed,
    start = pickFrom || (app.current !== DEFINITIONS && app.current),
    from = start && binned(start) === binned(id) ? start : null;
  if (!add && !e.shiftKey && !picking) {
    endPicking(false);
    return open(id);
  }
  for (const x of picked) if (binned(x) !== binned(id)) picked.delete(x); // the trash and the rest are chosen separately
  if (!picked.size && !picking && from) picked.add(from);
  if (e.shiftKey && from) {
    const ids = shownIds(),
      [a, b] = [ids.indexOf(from), ids.indexOf(id)].sort((x, y) => x - y);
    if (a >= 0) {
      if (!add && !picking) picked.clear();
      ids
        .slice(a, b + 1)
        .filter((x) => binned(x) === binned(id))
        .forEach((x) => picked.add(x));
    }
  } else {
    if (picked.has(id)) picked.delete(id);
    else picked.add(id);
    pickFrom = id;
  }
  drawList();
  $('list').querySelector<HTMLElement>(`li[data-id="${id}"] .open`)?.focus();
}
function endPicking(redraw = true) {
  picked.clear();
  picking = false;
  pickFrom = null;
  if (redraw) drawList();
}
// Changes some sheets together, with one Undo for all of them.
function changeSheets(ids: string[], patch: Partial<Sheet>, said: string) {
  save();
  const at = app.current,
    was = ids.map((id): [string, Partial<Sheet>] => {
      const s = store.getSheet(id);
      return [id, Object.fromEntries((Object.keys(patch) as (keyof Sheet)[]).map((k) => [k, s?.[k]]))];
    });
  for (const id of ids) store.saveSheet(id, patch);
  endPicking(false);
  if (ids.includes(app.current) && (patch.trashed || patch.archived)) {
    leave();
    app.current = '';
    openFirst();
  } else if (ids.includes(app.current) && ('trashed' in patch || 'archived' in patch)) open(app.current);
  drawList();
  toast(said, {
    label: 'Undo',
    run: () => {
      for (const [id, old] of was) store.saveSheet(id, old);
      if (ids.includes(at)) open(at);
      else drawList();
    },
  });
}
function pickedMenu(): MenuItems {
  const all = [...picked].map((id) => store.getSheet(id)).filter((s) => s !== null),
    live = all.filter((s) => !s.trashed),
    n = live.length,
    ids = live.map((s) => s.id);
  if (!n)
    return all.length
      ? [
          {
            label: `Restore ${several(all.length)}`,
            run: () =>
              changeSheets(
                all.map((s) => s.id),
                { trashed: false },
                `Restored ${several(all.length)}`,
              ),
          },
          {
            label: `Delete ${several(all.length)} for good…`,
            danger: true,
            run: () =>
              confirmThen(`Delete ${several(all.length)} for good?`, 'Delete', () => {
                all.forEach((s) => store.removeSheet(s.id));
                if (all.some((s) => s.id === app.current)) {
                  app.current = '';
                  app.dirty = false;
                  openFirst();
                }
                endPicking();
              }),
          },
        ]
      : [];
  const to = (f?: string) => changeSheets(ids, { folder: f }, `Moved ${several(n)} to ${f || 'Sheets'}`),
    order = shownIds(),
    states = () => [...ids].sort((a, b) => order.indexOf(a) - order.indexOf(b)).map(stateOf),
    archived = live.every((s) => s.archived);
  return [
    el('p', { class: 'fact' }, several(n)),
    {
      label: 'Copy with answers',
      run: () =>
        copy(
          states()
            .map((s) => asText(s))
            .join('\n\n'),
        ),
    },
    ...sendItems(states),
    {
      label: 'Move to',
      items: [
        { label: 'Sheets', run: () => to(undefined) },
        ...store.getFolders().map((f) => ({ label: f, run: () => to(f) })),
        '-',
        { label: 'New folder…', run: () => newFolder(to) },
      ],
    },
    {
      label: archived ? 'Unarchive' : 'Archive',
      run: () => changeSheets(ids, { archived: !archived }, `${archived ? 'Unarchived' : 'Archived'} ${several(n)}`),
    },
    '-',
    { label: 'Move to trash', danger: true, run: () => changeSheets(ids, { trashed: true }, `Moved ${several(n)} to trash`) },
  ];
}
export function drawList() {
  const all = store.allSheets().sort(listOrder),
    q = app.query.trim().toLowerCase();
  for (const id of picked) if (!all.some((s) => s.id === id)) picked.delete(id);
  const menuFor = (s: Sheet) => (picked.has(s.id) && picked.size > 1 ? pickedMenu() : sheetMenu(s));
  const more =
    picked.size > 1 || picking
      ? el(
          'button',
          {
            type: 'button',
            class: 'plain',
            'aria-label': 'Options for the chosen sheets',
            disabled: !picked.size,
            onclick: (e) => openMenu(e.currentTarget as HTMLElement, pickedMenu()),
          },
          icon('more'),
        )
      : null;
  $('picked').hidden = !more;
  if (more)
    $('picked').replaceChildren(
      el('span', {}, picked.size ? `${picked.size} selected` : 'Choose sheets'),
      more,
      el(
        'button',
        {
          type: 'button',
          onclick: () => {
            endPicking();
          },
        },
        'Done',
      ),
    );
  const item = (s: Sheet) => {
    const li = el(
      'li',
      {
        'data-id': s.id,
        class: `${s.id === app.current ? 'on' : ''}${picked.has(s.id) ? ' picked' : ''}`,
        draggable: !touch && !s.trashed && !s.archived,
      },
      el(
        'button',
        {
          type: 'button',
          class: 'open',
          'aria-pressed': picking || picked.size ? String(picked.has(s.id)) : null,
          onclick: (e) => pickRow(s.id, e),
        },
        el('span', { class: 'title' }, store.titleOf(s)),
        el('span', { class: 'when' }, s.pinned ? icon('pin') : null, `${when(s.modified)} · ${lineCount(s)}`),
      ),
    );
    const more: HTMLElement = el(
      'button',
      {
        type: 'button',
        class: 'plain more-btn',
        'aria-label': `Options for ${store.titleOf(s)}`,
        onclick: () => openMenu(more, menuFor(s)),
      },
      icon('more'),
    );
    li.append(more);
    li.oncontextmenu = (e) => {
      e.preventDefault();
      openMenu({ x: e.clientX, y: e.clientY }, menuFor(s), { held: true });
    };
    li.ondragstart = (e) => e.dataTransfer?.setData('text/calc-sheet', picked.has(s.id) ? [...picked].join(' ') : s.id);
    return li;
  };
  if (q) {
    const hits = all.filter((s) => !s.trashed && expandText(s).toLowerCase().includes(q));
    return $('list').replaceChildren(el('ul', {}, ...hits.map(item)), hits.length ? '' : el('p', { class: 'empty' }, 'No sheets match'));
  }
  const group = (name: string, sheets: Sheet[], opts: { key?: string; drop?: string; menu?: MenuItems } = {}) => {
    const key = opts.key ?? name,
      isOpen = openGroups.has(key) || sheets.some((s) => s.id === app.current);
    const head = el(
      'summary',
      {},
      el('span', {}, name, el('small', {}, String(sheets.length))),
      opts.menu
        ? (() => {
            const b: HTMLElement = el(
              'button',
              {
                type: 'button',
                class: 'plain more-btn',
                'aria-label': `Options for ${name}`,
                onclick: (e) => {
                  e.preventDefault();
                  openMenu(b, opts.menu ?? []);
                },
              },
              icon('more'),
            );
            return b;
          })()
        : null,
    );
    const d = el('details', { open: isOpen }, head, el('ul', {}, ...sheets.map(item)));
    d.ontoggle = () => (d.open ? openGroups.add(key) : openGroups.delete(key));
    if (opts.drop !== undefined) {
      d.ondragover = (e) => {
        if (e.dataTransfer?.types.includes('text/calc-sheet')) {
          e.preventDefault();
          d.classList.add('drop');
        }
      };
      d.ondragleave = () => d.classList.remove('drop');
      d.ondrop = (e) => {
        e.preventDefault();
        const ids = (e.dataTransfer?.getData('text/calc-sheet') ?? '').split(' ').filter((id) => store.getSheet(id));
        openGroups.add(key);
        if (ids.length > 1) changeSheets(ids, { folder: opts.drop || undefined }, `Moved ${several(ids.length)} to ${name}`);
        else {
          store.saveSheet(ids[0], { folder: opts.drop || undefined });
          drawList();
        }
      };
    }
    return d;
  };
  const live = all.filter((s) => !s.trashed && !s.archived),
    folders = store.getFolders(),
    archived = all.filter((s) => s.archived && !s.trashed),
    trashed = all.filter((s) => s.trashed);
  const loose = live.filter((s) => !folders.includes(s.folder ?? ''));
  $('list').replaceChildren(
    folders.length ? group('Sheets', loose, { key: '', drop: '' }) : el('ul', {}, ...loose.map(item)),
    ...folders.map((f) =>
      group(
        f,
        live.filter((s) => s.folder === f),
        {
          key: `f:${f}`,
          drop: f,
          menu: [
            { label: 'New sheet here', run: () => create({ folder: f }) },
            {
              label: 'Rename folder',
              run: () =>
                ask('Rename folder', f, (n) => {
                  if (n === f) return;
                  store.setFolders([...new Set(folders.map((x) => (x === f ? n : x)))].sort());
                  live
                    .concat(archived, trashed)
                    .filter((s) => s.folder === f)
                    .forEach((s) => store.saveSheet(s.id, { folder: n }));
                  openGroups.add(`f:${n}`);
                  drawList();
                }),
            },
            {
              label: 'Remove folder',
              run: () => {
                store.setFolders(folders.filter((x) => x !== f));
                all.filter((s) => s.folder === f).forEach((s) => store.saveSheet(s.id, { folder: undefined }));
                drawList();
                toast('Folder removed; its sheets are kept');
              },
            },
          ],
        },
      ),
    ),
    archived.length ? group('Archive', archived, { key: 'archive' }) : '',
    trashed.length
      ? group('Trash', trashed, {
          key: 'trash',
          menu: [
            {
              label: 'Empty trash…',
              danger: true,
              run: () =>
                confirmThen(`Delete ${trashed.length} ${trashed.length === 1 ? 'sheet' : 'sheets'} for good?`, 'Delete', () => {
                  trashed.forEach((s) => store.removeSheet(s.id));
                  if (trashed.some((s) => s.id === app.current)) {
                    app.current = '';
                    app.dirty = false;
                    openFirst();
                  }
                  drawList();
                }),
            },
          ],
        })
      : '',
  );
  $('definitions').classList.toggle('on', app.current === DEFINITIONS);
}
export function trash(id: string) {
  save();
  store.saveSheet(id, { trashed: true });
  if (id === app.current) {
    leave();
    app.current = '';
    openFirst();
  }
  drawList();
  toast('Moved to trash', {
    label: 'Undo',
    run: () => {
      store.saveSheet(id, { trashed: false });
      open(id);
    },
  });
}
function openTabFor(id: string) {
  save();
  window.open(`${location.pathname}${location.search}#sheet=${id}`, '_blank', 'noopener');
}
function sheetMenu(s: Sheet): MenuItems {
  const set = (patch: Partial<Sheet>) => {
    save();
    store.saveSheet(s.id, patch);
    if (s.id === app.current) {
      if (patch.trashed || patch.archived) {
        app.current = '';
        openFirst();
      } else if ('trashed' in patch || 'archived' in patch) open(s.id);
    }
    drawList();
  };
  if (s.trashed)
    return [
      { label: 'Restore', run: () => set({ trashed: false }) },
      {
        label: 'Delete for good…',
        danger: true,
        run: () =>
          confirmThen(`Delete “${store.titleOf(s)}” for good?`, 'Delete', () => {
            store.removeSheet(s.id);
            if (s.id === app.current) {
              app.current = '';
              app.dirty = false;
              openFirst();
            }
            drawList();
          }),
      },
    ];
  const folders = store.getFolders();
  return [
    { label: s.pinned ? 'Unpin' : 'Pin to top', run: () => set({ pinned: !s.pinned }) },
    { label: 'Duplicate', run: () => duplicate(s.id) },
    !touch && { label: 'Open in a new tab', run: () => openTabFor(s.id) },
    {
      label: 'Select several…',
      run: () => {
        picking = true;
        picked.add(s.id);
        pickFrom = s.id;
        drawList();
      },
    },
    { label: 'Copy with answers', run: () => copyLines(stateOf(s.id)) },
    ...sendItems(() => [stateOf(s.id)], true),
    {
      label: 'Move to',
      items: [
        { label: 'Sheets', on: !s.folder, run: () => set({ folder: undefined }) },
        ...folders.map((f) => ({ label: f, on: s.folder === f, run: () => set({ folder: f }) })),
        '-',
        { label: 'New folder…', run: () => newFolder((f) => set({ folder: f })) },
      ],
    },
    { label: s.archived ? 'Unarchive' : 'Archive', run: () => set({ archived: !s.archived }) },
    '-',
    { label: 'Move to trash', danger: true, run: () => trash(s.id) },
  ];
}
const newFolder = (then?: (name: string) => void) =>
  ask('New folder', '', (n) => {
    store.setFolders([...new Set([...store.getFolders(), n])].sort());
    openGroups.add(`f:${n}`);
    then?.(n);
    drawList();
  });
const expandText = (s: Sheet) => s.text.replace(/⟦\d+⟧/g, '');
const side = $('side');
const fitSide = () => {
  if (narrow.matches) side.setAttribute('popover', 'auto');
  else side.removeAttribute('popover');
};
addEventListener(
  'pointerdown',
  (e) => {
    if (
      side.matches('[popover]:popover-open') &&
      !side.contains(e.target as Node) &&
      !document.querySelector('.menu:popover-open, dialog[open]')
    )
      onlyCloses(e, closeDrawer);
  },
  true,
);
export const closeDrawer = () => {
  if (side.hasAttribute('popover') && side.matches(':popover-open')) side.hidePopover();
};
narrow.addEventListener('change', () => {
  fitSide();
  showTitle();
});
fitSide();
$('toggle').onclick = () => {
  if (narrow.matches) {
    app.view.contentDOM.blur();
    side.togglePopover();
  } else {
    store.setSetting('sidebar', !settings.sidebar);
    apply();
    showTitle();
  }
};
$('new').onclick = $('new2').onclick = () => create();
$('new').oncontextmenu = $('new2').oncontextmenu = newMenu;
$('toggle').oncontextmenu = nearbyMenu;
$('add-folder').onclick = () => newFolder();
$('definitions').onclick = () => open(DEFINITIONS);
const search = $<HTMLInputElement>('search');
search.oninput = () => {
  app.query = search.value;
  drawList();
};
search.onkeydown = (e) => {
  // Enter opens the first sheet found, Escape goes back to the sheet
  if (e.key !== 'Enter' && e.key !== 'Escape') return;
  e.preventDefault();
  const hit = e.key === 'Enter' && app.query.trim() && $('list').querySelector<HTMLElement>('.open');
  search.value = app.query = '';
  if (hit) hit.click();
  else {
    closeDrawer();
    drawList();
    app.view.focus();
  }
};
export function searchSheets() {
  if (narrow.matches) {
    if (!side.matches(':popover-open')) side.showPopover();
  } else if (!settings.sidebar) {
    store.setSetting('sidebar', true);
    apply();
  }
  search.focus();
  search.select();
}
// In the list: Delete puts the chosen sheets in the trash, Escape lets go of them.
$('list').onkeydown = (e) => {
  if (e.key === 'Escape' && (picked.size || picking)) return endPicking();
  const li = (e.target as Element).closest('li'),
    id = li?.dataset.id;
  if ((e.key !== 'Delete' && e.key !== 'Backspace') || !id || e.metaKey || e.ctrlKey) return;
  e.preventDefault();
  const ids = (picked.has(id) ? [...picked] : [id]).filter((x) => !store.getSheet(x)?.trashed);
  if (ids.length) changeSheets(ids, { trashed: true }, `Moved ${several(ids.length)} to trash`);
};
