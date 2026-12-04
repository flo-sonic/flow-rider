import { create } from 'zustand'

interface ToastState {
  toasts: { id: number; text: string; kind: 'info' | 'error' }[]
  push: (text: string, kind?: 'info' | 'error') => void
}

let nextId = 1

export const ToastStore = create<ToastState>((set) => ({
  toasts: [],
  push: (text, kind = 'info') => {
    const id = nextId++
    set((s) => ({ toasts: [...s.toasts, { id, text, kind }] }))
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), 5000)
  },
}))

export const toast = (text: string, kind: 'info' | 'error' = 'info') => ToastStore.getState().push(text, kind)
