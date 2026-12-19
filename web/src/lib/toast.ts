import { reactive } from 'vue';

export interface ToastItem {
  id: number;
  message: string;
  tone: 'info' | 'success' | 'error';
}

export const toasts = reactive<ToastItem[]>([]);
let nextId = 1;

export function toast(message: string, tone: ToastItem['tone'] = 'info', duration = 3600): void {
  const id = nextId++;
  toasts.push({ id, message, tone });
  window.setTimeout(() => {
    const index = toasts.findIndex((item) => item.id === id);
    if (index >= 0) toasts.splice(index, 1);
  }, duration);
}

export function dismissToast(id: number): void {
  const index = toasts.findIndex((item) => item.id === id);
  if (index >= 0) toasts.splice(index, 1);
}
