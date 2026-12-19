import { onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue';

/**
 * Tracks foreground, on-screen reading time for an element. Time only accrues
 * while the element is meaningfully visible (at least 30% of the smaller of the
 * element height and the viewport height) and the page is the foreground tab.
 * That keeps a long article from never qualifying and makes a hidden tab pause.
 */
export function useReadingTracker(options: {
  active: Ref<boolean>;
  target: Ref<HTMLElement | null>;
  seconds?: number;
  onComplete: (seconds: number) => void | Promise<void>;
  onProgress?: (seconds: number) => void;
}) {
  const seconds = options.seconds ?? 20;
  const elapsed = ref(0);
  const eligible = ref(false);
  let observer: IntersectionObserver | null = null;
  let timer: number | null = null;
  let lastTick = 0;
  let fired = false;

  function isCounting(): boolean {
    return Boolean(options.active.value && options.target.value && eligible.value && document.visibilityState === 'visible' && !fired);
  }

  function tick(): void {
    const now = performance.now();
    if (lastTick === 0) lastTick = now;
    if (isCounting()) {
      const delta = Math.min((now - lastTick) / 1000, 0.6);
      elapsed.value = Math.min(seconds, elapsed.value + delta);
      options.onProgress?.(elapsed.value);
      if (elapsed.value >= seconds && !fired) {
        fired = true;
        void options.onComplete(elapsed.value);
      }
    }
    lastTick = now;
  }

  function attachObserver(element: HTMLElement | null): void {
    observer?.disconnect();
    observer = null;
    eligible.value = false;
    if (!element || typeof IntersectionObserver === 'undefined') {
      eligible.value = Boolean(element);
      return;
    }
    observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        if (!entry) return;
        const viewport = window.innerHeight || 1;
        const denominator = Math.max(1, Math.min(entry.boundingClientRect.height, viewport));
        const visibleShare = entry.intersectionRect.height / denominator;
        eligible.value = entry.isIntersecting && visibleShare >= 0.3;
      },
      { threshold: [0, 0.15, 0.3, 0.5, 0.75, 1] },
    );
    observer.observe(element);
  }

  watch(options.target, (element) => attachObserver(element), { immediate: true });
  watch(
    () => options.active.value,
    (active) => {
      lastTick = performance.now();
      if (!active) {
        // The reading session can continue from the same elapsed time once re-enabled.
        options.onProgress?.(elapsed.value);
      }
    },
  );

  function onVisibilityChange(): void {
    lastTick = performance.now();
  }

  function reset(): void {
    elapsed.value = 0;
    fired = false;
    lastTick = performance.now();
    options.onProgress?.(0);
  }

  onMounted(() => {
    lastTick = performance.now();
    timer = window.setInterval(tick, 200);
    document.addEventListener('visibilitychange', onVisibilityChange);
  });

  onBeforeUnmount(() => {
    observer?.disconnect();
    observer = null;
    if (timer !== null) window.clearInterval(timer);
    document.removeEventListener('visibilitychange', onVisibilityChange);
  });

  return { elapsed, eligible, reset, fireReset: () => { fired = false; } };
}
