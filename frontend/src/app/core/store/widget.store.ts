import { effect } from '@angular/core';
import { patchState, signalStore, withHooks, withMethods, withState } from '@ngrx/signals';
import { WidgetType } from '../config/widget.config';

interface WidgetState {
  selectedWidgets: WidgetType[];
  isSettingsOpen: boolean;
}

const STORAGE_KEY = 'mywealth_widgets_v1';

const initialState: WidgetState = {
  selectedWidgets: [],
  isSettingsOpen: false,
};

export const WidgetStore = signalStore(
  { providedIn: 'root' },
  withState(initialState),
  withMethods((store) => ({
    toggleWidget(id: WidgetType, isAvailable: boolean): void {
      if (!isAvailable) {
        patchState(store, (state) => ({
          selectedWidgets: state.selectedWidgets.filter((w) => w !== id),
        }));
        return;
      }

      const current = store.selectedWidgets();
      const newSelection = current.includes(id)
        ? current.filter((w) => w !== id)
        : [...current, id];

      patchState(store, { selectedWidgets: newSelection });
    },

    toggleSettings(): void {
      patchState(store, (state) => ({ isSettingsOpen: !state.isSettingsOpen }));
    },

    closeSettings(): void {
      patchState(store, { isSettingsOpen: false });
    },

    initSelection(defaultIds: WidgetType[]): void {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        try {
          const parsed = JSON.parse(saved) as WidgetType[];
          patchState(store, { selectedWidgets: parsed });
          return;
        } catch {
          patchState(store, { selectedWidgets: defaultIds });
          return;
        }
      }

      patchState(store, { selectedWidgets: defaultIds });
    },
  })),

  withHooks({
    onInit(store) {
      effect(() => {
        const selected = store.selectedWidgets();
        if (selected.length > 0) {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(selected));
        }
      });
    },
  }),
);
