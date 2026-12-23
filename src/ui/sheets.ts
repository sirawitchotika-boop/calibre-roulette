import { type AppStore } from '../state/store.ts';
import { type AppState } from '../types.ts';

export type SheetType = 'edit' | 'history' | null;

function formatTime(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export class CalibreSheets {
  private readonly backdrop: HTMLDivElement;
  private readonly panel: HTMLElement;
  private readonly titleEl: HTMLDivElement;
  private readonly bodyEl: HTMLDivElement;
  private readonly store: AppStore;
  private activeSheet: SheetType = null;
  private showingSaveInput = false;
  private labelDebounce: number | null = null;
  private readonly onVisibilityChange?: (open: boolean) => void;

  constructor(
    container: HTMLElement,
    store: AppStore,
    onVisibilityChange?: (open: boolean) => void
  ) {
    this.store = store;
    this.onVisibilityChange = onVisibilityChange;

    this.backdrop = document.createElement('div');
    this.backdrop.className = 'sheet-backdrop';
    this.backdrop.addEventListener('click', () => this.close());

    this.panel = document.createElement('section');
    this.panel.className = 'sheet-panel';
    this.panel.setAttribute('role', 'dialog');
    this.panel.setAttribute('aria-modal', 'true');

    const handle = document.createElement('div');
    handle.className = 'sheet-handle';

    const header = document.createElement('div');
    header.className = 'sheet-header';

    this.titleEl = document.createElement('div');
    this.titleEl.className = 'sheet-title';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'sheet-close';
    closeBtn.setAttribute('aria-label', 'Close sheet');
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => this.close());

    header.append(this.titleEl, closeBtn);

    this.bodyEl = document.createElement('div');
    this.bodyEl.className = 'sheet-body';

    this.panel.append(handle, header, this.bodyEl);
    container.append(this.backdrop, this.panel);
  }

  public isOpen(): boolean {
    return this.activeSheet !== null;
  }

  public open(type: Exclude<SheetType, null>): void {
    this.activeSheet = type;
    this.showingSaveInput = false;
    this.render();
    this.backdrop.classList.add('is-open');
    this.panel.classList.add('is-open');
    this.onVisibilityChange?.(true);
  }

  public close(): void {
    if (this.activeSheet === null) return;
    this.activeSheet = null;
    this.showingSaveInput = false;
    this.backdrop.classList.remove('is-open');
    this.panel.classList.remove('is-open');
    this.onVisibilityChange?.(false);
  }

  public refreshIfOpen(): void {
    if (!this.activeSheet) return;
    // Do not clobber active text input focus while editing labels
    if (
      this.activeSheet === 'edit' &&
      document.activeElement instanceof HTMLInputElement &&
      this.bodyEl.contains(document.activeElement)
    ) {
      return;
    }
    this.render();
  }

  private render(): void {
    const state = this.store.getState();
    if (this.activeSheet === 'edit') {
      this.titleEl.textContent = 'Dial & Presets';
      this.renderEditSheet(state);
    } else if (this.activeSheet === 'history') {
      this.titleEl.textContent = 'Roll History';
      this.renderHistorySheet(state);
    }
  }

  private renderEditSheet(state: AppState): void {
    this.bodyEl.innerHTML = '';

    // ── Presets Bar ──
    const presetWrap = document.createElement('div');
    const presetLabel = document.createElement('div');
    presetLabel.className = 'section-label';
    presetLabel.textContent = 'Presets';

    const presetRow = document.createElement('div');
    presetRow.className = 'preset-row';

    for (const preset of state.presets) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `preset-chip${state.activePresetId === preset.id ? ' is-active' : ''}`;
      chip.textContent = preset.name;
      chip.addEventListener('click', () => {
        this.store.selectPreset(preset.id);
        this.render();
      });

      if (!preset.builtIn) {
        const del = document.createElement('span');
        del.className = 'preset-del';
        del.textContent = '×';
        del.setAttribute('role', 'button');
        del.setAttribute('aria-label', `Delete ${preset.name}`);
        del.addEventListener('click', (ev) => {
          ev.stopPropagation();
          this.store.deletePreset(preset.id);
          this.render();
        });
        chip.appendChild(del);
      }

      presetRow.appendChild(chip);
    }

    const saveChip = document.createElement('button');
    saveChip.type = 'button';
    saveChip.className = 'preset-chip is-save';
    saveChip.textContent = '+ Save Current';
    saveChip.addEventListener('click', () => {
      this.showingSaveInput = !this.showingSaveInput;
      this.render();
    });
    presetRow.appendChild(saveChip);
    presetWrap.append(presetLabel, presetRow);

    if (this.showingSaveInput) {
      const bar = document.createElement('div');
      bar.className = 'save-preset-bar';
      const nameInput = document.createElement('input');
      nameInput.type = 'text';
      nameInput.maxLength = 24;
      nameInput.placeholder = 'Preset name…';
      nameInput.className = 'sheet-input';

      const confirm = document.createElement('button');
      confirm.type = 'button';
      confirm.className = 'ghost-btn is-gold';
      confirm.style.flex = '0 0 84px';
      confirm.textContent = 'Save';

      const commit = (): void => {
        if (this.store.saveCurrentPreset(nameInput.value)) {
          this.showingSaveInput = false;
          this.render();
        }
      };
      confirm.addEventListener('click', commit);
      nameInput.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') commit();
      });

      bar.append(nameInput, confirm);
      presetWrap.appendChild(bar);
      queueMicrotask(() => nameInput.focus());
    }

    // ── Slot Count Stepper (2–8) ──
    const stepper = document.createElement('div');
    stepper.className = 'stepper-row';
    const stepText = document.createElement('span');
    stepText.style.fontSize = '13px';
    stepText.textContent = 'Sector Count';

    const controls = document.createElement('div');
    controls.className = 'stepper-controls';

    const decBtn = document.createElement('button');
    decBtn.type = 'button';
    decBtn.className = 'stepper-btn';
    decBtn.textContent = '−';
    decBtn.disabled = state.slots.length <= 2;
    decBtn.addEventListener('click', () => {
      this.store.setSlotCount(state.slots.length - 1);
      this.render();
    });

    const val = document.createElement('span');
    val.className = 'stepper-val';
    val.textContent = String(state.slots.length);

    const incBtn = document.createElement('button');
    incBtn.type = 'button';
    incBtn.className = 'stepper-btn';
    incBtn.textContent = '+';
    incBtn.disabled = state.slots.length >= 8;
    incBtn.addEventListener('click', () => {
      this.store.setSlotCount(state.slots.length + 1);
      this.render();
    });

    controls.append(decBtn, val, incBtn);
    stepper.append(stepText, controls);

    // ── Slot Label List ──
    const listWrap = document.createElement('div');
    const listLabel = document.createElement('div');
    listLabel.className = 'section-label';
    listLabel.textContent = 'Sectors (14 chars shown on dial)';

    const list = document.createElement('div');
    list.className = 'slot-list';

    state.slots.forEach((slot, idx) => {
      const row = document.createElement('div');
      row.className = 'slot-row';

      const swatch = document.createElement('span');
      swatch.className = 'swatch';
      swatch.style.background = slot.color;

      const input = document.createElement('input');
      input.type = 'text';
      input.maxLength = 18;
      input.className = 'sheet-input';
      input.value = slot.label;
      input.placeholder = `Sector ${idx + 1}`;
      input.setAttribute('aria-label', `Sector ${idx + 1} label`);

      input.addEventListener('input', () => {
        if (this.labelDebounce !== null) {
          window.clearTimeout(this.labelDebounce);
        }
        const nextVal = input.value;
        this.labelDebounce = window.setTimeout(() => {
          this.store.updateSlotLabel(idx, nextVal);
          this.labelDebounce = null;
        }, 140);
      });

      input.addEventListener('blur', () => {
        if (this.labelDebounce !== null) {
          window.clearTimeout(this.labelDebounce);
          this.labelDebounce = null;
        }
        this.store.updateSlotLabel(idx, input.value);
      });

      row.append(swatch, input);
      list.appendChild(row);
    });

    listWrap.append(listLabel, list);

    // ── Quick Actions ──
    const actions = document.createElement('div');
    actions.className = 'sheet-actions';

    const shuffleBtn = document.createElement('button');
    shuffleBtn.type = 'button';
    shuffleBtn.className = 'ghost-btn';
    shuffleBtn.textContent = 'Shuffle Slots';
    shuffleBtn.addEventListener('click', () => {
      this.store.shuffleSlots();
      this.render();
    });

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'ghost-btn';
    resetBtn.textContent = 'Reset 1-2-3';
    resetBtn.addEventListener('click', () => {
      this.store.resetSlots();
      this.render();
    });

    actions.append(shuffleBtn, resetBtn);
    this.bodyEl.append(presetWrap, stepper, listWrap, actions);
  }

  private renderHistorySheet(state: AppState): void {
    this.bodyEl.innerHTML = '';

    if (state.history.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'No rolls recorded yet. Flick the wheel or press SPIN.';
      this.bodyEl.appendChild(empty);
      return;
    }

    // ── Distribution Bars ──
    const distWrap = document.createElement('div');
    const distTitle = document.createElement('div');
    distTitle.className = 'section-label';
    distTitle.textContent = `Distribution (${state.history.length} recent)`;

    const distList = document.createElement('div');
    distList.className = 'dist-list';
    for (const row of this.store.getDistribution()) {
      const item = document.createElement('div');
      item.className = 'dist-row';

      const meta = document.createElement('div');
      meta.className = 'dist-meta';

      const left = document.createElement('div');
      left.className = 'dist-left';
      const sw = document.createElement('span');
      sw.className = 'swatch';
      sw.style.background = row.color;
      const lbl = document.createElement('span');
      lbl.textContent = row.label;
      left.append(sw, lbl);

      const right = document.createElement('span');
      right.className = 'dist-right';
      right.textContent = `${row.count} · ${row.pct}%`;

      meta.append(left, right);

      const track = document.createElement('div');
      track.className = 'dist-track';
      const fill = document.createElement('div');
      fill.className = 'dist-fill';
      fill.style.width = `${row.pct}%`;
      fill.style.background = row.color;
      track.appendChild(fill);

      item.append(meta, track);
      distList.appendChild(item);
    }
    distWrap.append(distTitle, distList);

    // ── Recent 30 List ──
    const listWrap = document.createElement('div');
    const listTitle = document.createElement('div');
    listTitle.className = 'section-label';
    listTitle.textContent = 'Recent Rolls (Last 30)';

    const list = document.createElement('div');
    list.className = 'history-list';
    for (const rec of state.history) {
      const row = document.createElement('div');
      row.className = 'history-item';

      const left = document.createElement('div');
      left.className = 'dist-left';
      const sw = document.createElement('span');
      sw.className = 'swatch';
      sw.style.background = rec.slotColor;
      const lbl = document.createElement('span');
      lbl.textContent = rec.slotLabel;
      left.append(sw, lbl);

      const time = document.createElement('span');
      time.className = 'history-time';
      time.textContent = formatTime(rec.timestamp);

      row.append(left, time);
      list.appendChild(row);
    }
    listWrap.append(listTitle, list);

    const actions = document.createElement('div');
    actions.className = 'sheet-actions';
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'ghost-btn';
    clearBtn.textContent = 'Clear History';
    clearBtn.addEventListener('click', () => {
      this.store.clearHistory();
      this.render();
    });
    actions.appendChild(clearBtn);

    this.bodyEl.append(distWrap, listWrap, actions);
  }
}
