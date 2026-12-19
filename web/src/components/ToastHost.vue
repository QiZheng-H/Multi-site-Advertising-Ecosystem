<script setup lang="ts">
import { dismissToast, toasts } from '../lib/toast';
</script>

<template>
  <Teleport to="body">
    <div class="toast-host" aria-live="polite" aria-atomic="true">
      <TransitionGroup name="toast">
        <button
          v-for="item in toasts"
          :key="item.id"
          type="button"
          class="toast-item"
          :class="`toast-${item.tone}`"
          @click="dismissToast(item.id)"
        >
          <span class="toast-dot" />
          <span>{{ item.message }}</span>
        </button>
      </TransitionGroup>
    </div>
  </Teleport>
</template>

<style scoped>
.toast-host {
  position: fixed;
  right: 22px;
  bottom: 24px;
  z-index: 300;
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-width: min(380px, calc(100vw - 32px));
  pointer-events: none;
}

.toast-item {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  width: 100%;
  padding: 13px 16px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: 14px;
  background: rgba(21, 28, 26, 0.94);
  color: #f7f5ee;
  font-size: 13px;
  line-height: 1.55;
  text-align: left;
  box-shadow: 0 20px 48px -20px rgba(0, 0, 0, 0.65);
  backdrop-filter: blur(14px);
  pointer-events: auto;
  cursor: pointer;
}

.toast-dot {
  flex: 0 0 auto;
  width: 7px;
  height: 7px;
  margin-top: 6px;
  border-radius: 50%;
  background: #8fb9ff;
}

.toast-success .toast-dot {
  background: #5fdc9e;
}

.toast-error .toast-dot {
  background: #ff8c7a;
}

.toast-enter-active,
.toast-leave-active {
  transition: opacity 0.22s ease, transform 0.22s ease;
}

.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateY(10px);
}

@media (max-width: 640px) {
  .toast-host {
    right: 16px;
    left: 16px;
    bottom: 16px;
    max-width: none;
  }
}
</style>
