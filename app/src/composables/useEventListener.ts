import { onBeforeUnmount, onMounted } from 'vue';

type Target = Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;

/**
 * Listens to `type` on `target` while the component is mounted: added once it is mounted (after the mount hooks
 * declared before this call), removed before it unmounts.
 */
export function useEventListener<K extends keyof WindowEventMap>(target: Window, type: K, fn: (e: WindowEventMap[K]) => void, opts?: boolean | AddEventListenerOptions): void;
export function useEventListener<K extends keyof DocumentEventMap>(target: Document, type: K, fn: (e: DocumentEventMap[K]) => void, opts?: boolean | AddEventListenerOptions): void;
export function useEventListener<K extends keyof MediaQueryListEventMap>(target: MediaQueryList, type: K, fn: (e: MediaQueryListEventMap[K]) => void, opts?: boolean | AddEventListenerOptions): void;
export function useEventListener(target: Target, type: string, fn: (e: Event) => void, opts?: boolean | AddEventListenerOptions): void;
export function useEventListener(target: Target, type: string, fn: (e: never) => void, opts?: boolean | AddEventListenerOptions): void {
  const listener = fn as EventListener;
  onMounted(() => target.addEventListener(type, listener, opts));
  onBeforeUnmount(() => target.removeEventListener(type, listener, opts));
}
