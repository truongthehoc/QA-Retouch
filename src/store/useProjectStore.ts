import { create } from "zustand";
import type { ImageEntry } from "../schemas/editState";

export type ProxyMaxEdge = 1280 | 1600;

interface ProjectStore {
  images: ImageEntry[];
  activeId: string | null;
  selectedIds: string[];
  proxyMaxEdge: ProxyMaxEdge;
  isImporting: boolean;
  statusMessage: string;
  errorMessage: string | null;

  addImages: (entries: ImageEntry[], selectFirst?: boolean) => void;
  upsertImage: (entry: ImageEntry) => void;
  setActiveId: (id: string | null) => void;
  toggleSelectId: (id: string, multi: boolean) => void;
  setProxyMaxEdge: (edge: ProxyMaxEdge) => void;
  setImporting: (val: boolean) => void;
  setStatus: (msg: string) => void;
  setError: (msg: string | null) => void;
  clearImages: () => void;
}

export const useProjectStore = create<ProjectStore>((set) => ({
  images: [],
  activeId: null,
  selectedIds: [],
  proxyMaxEdge: 1280,
  isImporting: false,
  statusMessage: "Sẵn sàng — Mở 1 ảnh hoặc thư mục ảnh JPEG/PNG",
  errorMessage: null,

  addImages: (entries, selectFirst = true) =>
    set((state) => {
      const existingPaths = new Set(state.images.map((i) => i.absolutePath));
      const newEntries = entries.filter((e) => !existingPaths.has(e.absolutePath));
      const merged = [...state.images, ...newEntries];
      const nextActive =
        state.activeId ?? (selectFirst && merged.length > 0 ? merged[0].id : null);
      return {
        images: merged,
        activeId: nextActive,
        selectedIds: nextActive ? [nextActive] : state.selectedIds,
        statusMessage: `Đã nạp ${merged.length} ảnh`,
        errorMessage: null,
      };
    }),

  upsertImage: (entry) =>
    set((state) => ({
      images: state.images.map((img) => (img.id === entry.id ? entry : img)),
    })),

  setActiveId: (id) =>
    set({
      activeId: id,
      selectedIds: id ? [id] : [],
    }),

  toggleSelectId: (id, multi) =>
    set((state) => {
      if (!multi) {
        return { activeId: id, selectedIds: [id] };
      }
      const exists = state.selectedIds.includes(id);
      const next = exists
        ? state.selectedIds.filter((x) => x !== id)
        : [...state.selectedIds, id];
      const keepActive = state.activeId ?? id;
      return {
        activeId: keepActive,
        selectedIds: next.length > 0 ? next : [keepActive],
      };
    }),

  setProxyMaxEdge: (edge) => set({ proxyMaxEdge: edge }),
  setImporting: (val) => set({ isImporting: val }),
  setStatus: (msg) => set({ statusMessage: msg }),
  setError: (msg) => set({ errorMessage: msg }),
  clearImages: () =>
    set({
      images: [],
      activeId: null,
      selectedIds: [],
      statusMessage: "Đã xóa danh sách hiển thị (ảnh gốc không bị ảnh hưởng)",
    }),
}));
