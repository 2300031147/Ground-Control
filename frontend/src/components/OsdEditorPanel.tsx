import React, { useMemo, useState } from 'react';
import {
  OSD_DEFAULT_GRID,
  annotateScreenModel,
  buildOsdScreenModels,
  computeOsdParamChanges,
  moveOsdItem,
  nudgeOsdItem,
  setOsdItemVisible,
  type OsdGridItem,
  type OsdGridSize,
  type OsdPositionCodec,
  type OsdScreenModel,
  type ParamValues,
} from '../planning/osdLayout';

export interface OsdEditorPanelProps {
  params: ParamValues;
  onSave?: (values: Record<string, number>) => void;
  codecs?: Readonly<Record<string, OsdPositionCodec>>;
  decodedPositions?: Readonly<Record<string, { x: number; y: number }>>;
  grid?: OsdGridSize;
}

/**
 * Interactive OSD screen editor (task 041).
 *
 * Safety/honesty rule: elements are placed onto the interactive cell grid ONLY
 * when the caller or firmware supplies verified decoded (x, y) coordinates (via
 * `decodedPositions` or `codecs`). Undocumented firmware coordinate packing is
 * never invented — unpositioned elements remain in the explicit unpositioned
 * list while operators can still toggle visibility and edit raw reported
 * parameters through the existing save/confirm/readback flow.
 */
export function OsdEditorPanel({
  params,
  onSave,
  codecs,
  decodedPositions,
  grid = OSD_DEFAULT_GRID,
}: OsdEditorPanelProps) {
  const initial = useMemo(
    () => buildOsdScreenModels(params, { codecs, decodedPositions, grid }),
    [params, codecs, decodedPositions, grid],
  );
  const initialKey = useMemo(
    () =>
      initial.screens
        .flatMap((s) =>
          s.items.map(
            (i) =>
              `${i.screen}:${i.element}:${i.visible ? 1 : 0}:${i.x ?? 'u'},${i.y ?? 'u'}:${Object.values(i.rawParams).join(',')}`,
          ),
        )
        .join('|'),
    [initial],
  );
  const initialPositions = useMemo(() => {
    const map: Record<string, { x: number | null; y: number | null }> = {};
    for (const s of initial.screens) {
      for (const item of s.items) {
        map[`${item.screen}:${item.element}`] = { x: item.x, y: item.y };
      }
    }
    return map;
  }, [initial]);

  const [draftState, setDraftState] = useState<{
    key: string;
    screens: OsdScreenModel[];
    rawOverrides: Record<string, string>;
  }>(() => ({ key: initialKey, screens: initial.screens, rawOverrides: {} }));

  const effectiveScreens = draftState.key === initialKey ? draftState.screens : initial.screens;
  const effectiveRawOverrides = draftState.key === initialKey ? draftState.rawOverrides : {};

  const [selectedScreenIdx, setSelectedScreenIdx] = useState<number>(
    () => initial.screens[0]?.index ?? 1,
  );
  const [selectedElement, setSelectedElement] = useState<string | null>(null);
  const [draggedElement, setDraggedElement] = useState<string | null>(null);
  const [saveNote, setSaveNote] = useState<string>('');

  const activeScreen =
    effectiveScreens.find((s) => s.index === selectedScreenIdx) ?? effectiveScreens[0] ?? null;

  const updateActiveItems = (updater: (items: OsdGridItem[]) => OsdGridItem[]) => {
    if (!activeScreen) return;
    setSaveNote('');
    const nextScreens = effectiveScreens.map((s) =>
      s.index === activeScreen.index
        ? annotateScreenModel(s.index, updater(s.items), grid)
        : s,
    );
    setDraftState({
      key: initialKey,
      screens: nextScreens,
      rawOverrides: effectiveRawOverrides,
    });
  };

  const setRawOverride = (name: string, value: string) => {
    setSaveNote('');
    setDraftState({
      key: initialKey,
      screens: effectiveScreens,
      rawOverrides: { ...effectiveRawOverrides, [name]: value },
    });
  };

  const numericRawOverrides: Record<string, number> = {};
  let rawInvalid = false;
  for (const [name, text] of Object.entries(effectiveRawOverrides)) {
    if (text.trim() === '') continue;
    const n = Number(text);
    if (!Number.isFinite(n)) rawInvalid = true;
    else numericRawOverrides[name] = n;
  }

  const diff = useMemo(
    () =>
      computeOsdParamChanges(effectiveScreens, params, {
        codecs,
        rawOverrides: numericRawOverrides,
        initialPositions,
      }),
    [effectiveScreens, params, codecs, numericRawOverrides, initialPositions],
  );

  const changeCount = Object.keys(diff.changes).length;

  const handleToggleVisible = (element: string, visible: boolean) => {
    updateActiveItems((items) => setOsdItemVisible(items, element, visible));
  };

  const handleMove = (element: string, x: number, y: number) => {
    updateActiveItems((items) => moveOsdItem(items, element, x, y, { grid, clamp: true }).items);
    setSelectedElement(element);
  };

  const handleNudge = (element: string, dx: number, dy: number) => {
    updateActiveItems((items) => nudgeOsdItem(items, element, dx, dy, grid).items);
    setSelectedElement(element);
  };

  const handleGridKeyDown = (e: React.KeyboardEvent, element: string) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      handleNudge(element, 0, -1);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      handleNudge(element, 0, 1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      handleNudge(element, -1, 0);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      handleNudge(element, 1, 0);
    }
  };

  const handleSave = () => {
    if (!onSave || rawInvalid || changeCount === 0) return;
    onSave(diff.changes);
    setSaveNote(`Submitted ${changeCount} OSD parameter change(s) for confirmation.`);
  };

  const handleReset = () => {
    setDraftState({ key: initialKey, screens: initial.screens, rawOverrides: {} });
    setSaveNote('Local OSD draft edits discarded.');
  };

  const collisionByCell = useMemo(() => {
    const map = new Map<string, { elements: string[]; visibleCount: number }>();
    if (!activeScreen) return map;
    for (const c of activeScreen.collisions) {
      map.set(`${c.x},${c.y}`, { elements: c.elements, visibleCount: c.visibleCount });
    }
    return map;
  }, [activeScreen]);

  const itemsByCell = useMemo(() => {
    const map = new Map<string, OsdGridItem[]>();
    if (!activeScreen) return map;
    for (const item of activeScreen.positioned) {
      if (item.x === null || item.y === null) continue;
      const key = `${item.x},${item.y}`;
      const list = map.get(key) ?? [];
      list.push(item);
      map.set(key, list);
    }
    return map;
  }, [activeScreen]);

  const totalElements = effectiveScreens.reduce((n, s) => n + s.items.length, 0);
  const selectedItem = activeScreen?.items.find((i) => i.element === selectedElement) ?? null;
  const hasAnyPositioned = (activeScreen?.positioned.length ?? 0) > 0;
  const preservedCount = Object.keys(initial.preservedParams).filter((n) => /^OSD/.test(n)).length;

  return (
    <div className="mt-2 rounded border border-slate-700/70 bg-slate-900/50 p-2.5 text-[11px] text-slate-300">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="font-semibold text-slate-100">OSD screen editor:</span>{' '}
          {effectiveScreens.length === 0
            ? 'no OSD element parameters reported'
            : `${effectiveScreens.length} screen(s), ${totalElements} element(s)`}
          {preservedCount > 0 ? ` · ${preservedCount} unmodelled OSD param(s) preserved verbatim` : ''}
        </div>
        {effectiveScreens.length > 0 && onSave && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              className="rounded border border-slate-600 px-2 py-0.5 text-[11px] text-slate-300 disabled:opacity-50"
              onClick={handleReset}
              disabled={changeCount === 0 && Object.keys(effectiveRawOverrides).length === 0}
            >
              Reset
            </button>
            <button
              type="button"
              className="rounded border border-emerald-600/70 bg-emerald-950/60 px-2 py-0.5 text-[11px] text-emerald-200 disabled:opacity-50"
              onClick={handleSave}
              disabled={rawInvalid || changeCount === 0}
            >
              Apply {changeCount} OSD change(s)
            </button>
          </div>
        )}
      </div>

      {initial.parseIssues.length > 0 && (
        <ul className="mt-1 space-y-0.5 text-amber-300">
          {initial.parseIssues.map((issue, idx) => (
            <li key={idx}>
              {issue.severity}: {issue.message}
            </li>
          ))}
        </ul>
      )}

      {effectiveScreens.length === 0 ? (
        <div className="mt-1 text-[11px] text-slate-500">
          No <code>OSD&lt;n&gt;_&lt;ELEMENT&gt;_EN</code> parameters were reported by the vehicle. Connect a vehicle with OSD enabled to inspect or edit screen elements.
        </div>
      ) : (
        <>
          <div className="mt-2 flex flex-wrap gap-1.5" role="tablist" aria-label="OSD screens">
            {effectiveScreens.map((screen) => {
              const isActive = activeScreen?.index === screen.index;
              const issueCount = screen.collisions.length + screen.outOfBounds.length;
              return (
                <button
                  key={screen.index}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => {
                    setSelectedScreenIdx(screen.index);
                    setSelectedElement(null);
                  }}
                  className={`rounded border px-2 py-0.5 text-[11px] ${
                    isActive
                      ? 'border-sky-500 bg-sky-950/60 text-sky-100'
                      : 'border-slate-700 bg-slate-800/60 text-slate-300 hover:border-slate-500'
                  }`}
                >
                  Screen {screen.index} ({screen.items.length})
                  {issueCount > 0 && (
                    <span className="ml-1 rounded bg-rose-900/80 px-1 text-[10px] text-rose-200">
                      {issueCount} issue{issueCount === 1 ? '' : 's'}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {activeScreen && (
            <div className="mt-2 space-y-2">
              {activeScreen.collisions.length > 0 && (
                <div className="rounded border border-rose-500/50 bg-rose-950/30 p-1.5 text-[11px] text-rose-200">
                  <strong>Collision(s) detected:</strong>{' '}
                  {activeScreen.collisions
                    .map(
                      (c) =>
                        `(${c.x},${c.y}): ${c.elements.join(' + ')}${c.visibleCount < 2 ? ' (includes hidden)' : ''}`,
                    )
                    .join(' · ')}
                </div>
              )}
              {activeScreen.outOfBounds.length > 0 && (
                <div className="rounded border border-amber-500/50 bg-amber-950/30 p-1.5 text-[11px] text-amber-200">
                  <strong>Out of bounds ({grid.width}×{grid.height}):</strong>{' '}
                  {activeScreen.outOfBounds.map((o) => (
                    <span key={o.element} className="mr-2 inline-flex items-center gap-1">
                      <span>{o.element} ({o.x},{o.y})</span>
                      {onSave && (
                        <button
                          type="button"
                          className="rounded border border-amber-400/60 px-1 text-[10px] hover:bg-amber-900/40"
                          onClick={() => handleMove(o.element, o.x, o.y)}
                        >
                          Clamp
                        </button>
                      )}
                    </span>
                  ))}
                </div>
              )}

              {hasAnyPositioned ? (
                <div>
                  <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400">
                    <span>
                      Interactive grid ({grid.width}×{grid.height}): select an element, then use arrow keys, nudge buttons, click a cell, or drag &amp; drop.
                    </span>
                    {selectedItem && selectedItem.hasDecodedPosition && (
                      <div className="flex items-center gap-1">
                        <span className="text-slate-200">
                          {selectedItem.element} @ ({selectedItem.x}, {selectedItem.y})
                        </span>
                        <button type="button" aria-label="Nudge left" className="rounded border border-slate-600 px-1" onClick={() => handleNudge(selectedItem.element, -1, 0)}>←</button>
                        <button type="button" aria-label="Nudge up" className="rounded border border-slate-600 px-1" onClick={() => handleNudge(selectedItem.element, 0, -1)}>↑</button>
                        <button type="button" aria-label="Nudge down" className="rounded border border-slate-600 px-1" onClick={() => handleNudge(selectedItem.element, 0, 1)}>↓</button>
                        <button type="button" aria-label="Nudge right" className="rounded border border-slate-600 px-1" onClick={() => handleNudge(selectedItem.element, 1, 0)}>→</button>
                      </div>
                    )}
                  </div>
                  <div
                    role="grid"
                    aria-label={`OSD screen ${activeScreen.index} layout grid`}
                    className="overflow-x-auto rounded border border-slate-700 bg-slate-950/80 p-1"
                  >
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: `repeat(${grid.width}, minmax(16px, 1fr))`,
                        gap: '1px',
                        minWidth: `${grid.width * 18}px`,
                      }}
                    >
                      {Array.from({ length: grid.height }, (_, y) =>
                        Array.from({ length: grid.width }, (_, x) => {
                          const cellKey = `${x},${y}`;
                          const cellItems = itemsByCell.get(cellKey) ?? [];
                          const collision = collisionByCell.get(cellKey);
                          const hasSelected = cellItems.some((i) => i.element === selectedElement);
                          const bgClass = collision
                            ? collision.visibleCount >= 2
                              ? 'bg-rose-900/70 border-rose-400'
                              : 'bg-amber-900/60 border-amber-400'
                            : hasSelected
                              ? 'bg-sky-900/60 border-sky-400'
                              : cellItems.length > 0
                                ? cellItems.some((i) => i.visible)
                                  ? 'bg-emerald-950/80 border-emerald-500/70'
                                  : 'bg-slate-800/80 border-slate-600'
                                : 'bg-slate-900/40 border-slate-800/60 hover:border-slate-600';
                          return (
                            <div
                              key={cellKey}
                              role="gridcell"
                              aria-label={`Cell ${x},${y}${cellItems.length ? `: ${cellItems.map((i) => i.element).join(', ')}` : ''}`}
                              className={`relative flex h-5 items-center justify-center border text-[8px] transition-colors ${bgClass}`}
                              onDragOver={(e) => {
                                e.preventDefault();
                              }}
                              onDrop={(e) => {
                                e.preventDefault();
                                const dragged = draggedElement ?? e.dataTransfer.getData('text/plain');
                                if (dragged) handleMove(dragged, x, y);
                                setDraggedElement(null);
                              }}
                              onClick={() => {
                                if (cellItems.length > 0) {
                                  setSelectedElement(cellItems[0]!.element);
                                } else if (selectedElement) {
                                  handleMove(selectedElement, x, y);
                                }
                              }}
                            >
                              {cellItems.length > 0 && (
                                <button
                                  type="button"
                                  draggable
                                  title={`${cellItems.map((i) => `${i.element} (${i.visible ? 'on' : 'off'})`).join(' | ')} @ (${x},${y})`}
                                  onDragStart={(e) => {
                                    setDraggedElement(cellItems[0]!.element);
                                    e.dataTransfer.setData('text/plain', cellItems[0]!.element);
                                  }}
                                  onDragEnd={() => setDraggedElement(null)}
                                  onKeyDown={(e) => handleGridKeyDown(e, cellItems[0]!.element)}
                                  className="h-full w-full truncate px-0.5 text-center font-mono text-[8px] text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-400"
                                >
                                  {cellItems.length > 1
                                    ? `!${cellItems.length}`
                                    : cellItems[0]!.element.slice(0, 3)}
                                </button>
                              )}
                            </div>
                          );
                        }),
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded border border-slate-700/60 bg-slate-800/30 p-2 text-[11px] text-slate-400">
                  Interactive grid unavailable for Screen {activeScreen.index}: no verified coordinate decoding was supplied for its elements. Undocumented firmware coordinate packing is never invented; toggle visibility or edit raw reported parameters below.
                </div>
              )}

              {activeScreen.positioned.length > 0 && (
                <div>
                  <div className="text-[11px] font-semibold text-slate-200">
                    Positioned elements ({activeScreen.positioned.length})
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {activeScreen.positioned.map((item) => {
                      const isSelected = selectedElement === item.element;
                      const oob = activeScreen.outOfBounds.some((o) => o.element === item.element);
                      const col = collisionByCell.has(`${item.x},${item.y}`);
                      return (
                        <div
                          key={item.enableParam}
                          className={`flex items-center gap-1 rounded border px-1.5 py-0.5 ${
                            col
                              ? 'border-rose-400 bg-rose-950/40'
                              : oob
                                ? 'border-amber-400 bg-amber-950/40'
                                : isSelected
                                  ? 'border-sky-400 bg-sky-950/50'
                                  : 'border-slate-700 bg-slate-800/40'
                          }`}
                        >
                          <button
                            type="button"
                            className="text-left text-[10px] text-slate-100"
                            onClick={() => setSelectedElement(item.element)}
                          >
                            {item.element} ({item.x},{item.y})
                          </button>
                          <label className="flex items-center gap-0.5 text-[10px] text-slate-400">
                            <input
                              type="checkbox"
                              aria-label={`Toggle ${item.enableParam}`}
                              checked={item.visible}
                              disabled={!onSave}
                              onChange={(e) => handleToggleVisible(item.element, e.target.checked)}
                            />
                            {item.visible ? 'on' : 'off'}
                          </label>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {activeScreen.unpositioned.length > 0 && (
                <div>
                  <div className="text-[11px] font-semibold text-slate-200">
                    Unpositioned elements ({activeScreen.unpositioned.length})
                  </div>
                  <div className="mt-1 space-y-1">
                    {activeScreen.unpositioned.map((item) => {
                      const rawExtraNames = Object.keys(item.rawParams)
                        .filter((n) => n !== item.enableParam)
                        .sort();
                      return (
                        <div
                          key={item.enableParam}
                          className="flex flex-wrap items-center gap-2 rounded border border-slate-700/60 bg-slate-800/30 px-2 py-1"
                        >
                          <label className="flex items-center gap-1 font-medium text-slate-200">
                            <input
                              type="checkbox"
                              aria-label={item.enableParam}
                              checked={item.visible}
                              disabled={!onSave}
                              onChange={(e) => handleToggleVisible(item.element, e.target.checked)}
                            />
                            {item.element}
                            <span className="text-[10px] font-normal text-slate-500">
                              ({item.enableParam})
                            </span>
                          </label>
                          {rawExtraNames.map((rawName) => (
                            <label key={rawName} className="text-[10px] text-slate-400">
                              {rawName}
                              <input
                                type="number"
                                step="any"
                                aria-label={rawName}
                                className="ml-1 w-20 rounded border border-slate-700 bg-slate-900 px-1 py-0.5 text-slate-200"
                                value={effectiveRawOverrides[rawName] ?? String(item.rawParams[rawName] ?? '')}
                                disabled={!onSave}
                                onChange={(e) => setRawOverride(rawName, e.target.value)}
                              />
                            </label>
                          ))}
                          {item.unpositionedReason && (
                            <span className="text-[10px] text-slate-500">{item.unpositionedReason}</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {diff.skippedPositionWrites.length > 0 && (
            <div className="mt-2 rounded border border-amber-500/40 bg-amber-950/20 p-1.5 text-[10px] text-amber-200">
              Position change(s) skipped for {diff.skippedPositionWrites.join(', ')}: no verified firmware encoder was supplied. Edit raw parameter value(s) numerically if needed.
            </div>
          )}
          {rawInvalid && (
            <div className="mt-1 text-[10px] text-rose-300">Enter valid numeric values for raw OSD parameters.</div>
          )}
          {!onSave && (
            <div className="mt-1 text-[10px] text-slate-500">
              Read-only view from reported parameters; supply a save handler or edit in the parameter workspace.
            </div>
          )}
          {saveNote && <div className="mt-1 text-[10px] text-emerald-300">{saveNote}</div>}
        </>
      )}
    </div>
  );
}
