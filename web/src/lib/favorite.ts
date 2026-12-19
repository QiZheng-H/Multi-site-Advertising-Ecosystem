import { computed, ref, type Ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { ContentSite } from './format';
import { SITE_CONFIG } from './siteConfig';
import { authStore, updateUserForContext } from './auth';
import { apiGet, apiPost, errorMessage, newEventId } from './api';
import { toast } from './toast';

/**
 * Shared favorite toggle for the three content sites. It keeps the local
 * content-library state in sync with the interest contribution result and
 * handles guests / stale consent cleanly.
 */
export function useFavorite(options: { site: ContentSite; contentId: string; initial: Ref<boolean> }) {
  const { site, contentId, initial } = options;
  const router = useRouter();
  const route = useRoute();
  const config = SITE_CONFIG[site];
  const user = computed(() => authStore.contexts[site].session?.user || null);
  const favorite = ref(initial.value);
  const busy = ref(false);
  const note = ref('');

  function syncFromServer(value: boolean): void {
    favorite.value = value;
  }

  async function toggle(): Promise<void> {
    if (!user.value) {
      toast('登录后才能收藏内容', 'info');
      await router.push({ path: config.loginPath, query: { redirect: route.fullPath } });
      return;
    }
    if (busy.value) return;
    busy.value = true;
    note.value = '';
    try {
      const next = !favorite.value;
      const response = await apiPost<{
        favorite: boolean;
        counted: boolean;
        amount: number;
        action: string;
        reason?: string | null;
      }>(site, '/api/favorites/toggle', {
        contentId,
        favorite: next,
        eventId: newEventId('fav'),
        consentVersion: user.value.consentVersion,
      });
      favorite.value = response.favorite;
      if (next && response.counted) {
        note.value = `已收藏，兴趣 +4 已计入你的画像`;
      } else if (next && response.reason === 'PERSONALIZATION_OFF') {
        note.value = '已收藏；个性化关闭期间不会计入兴趣';
      } else if (next) {
        note.value = '已收藏';
      } else if (response.counted) {
        note.value = '已取消收藏，并移除了对应的兴趣贡献';
      } else {
        note.value = '已取消收藏';
      }
    } catch (err) {
      const message = errorMessage(err);
      note.value = message;
      toast(message, 'error');
      if (err && typeof err === 'object' && 'code' in err && (err as any).code === 'STALE_CONSENT_VERSION') {
        const me = await apiGet<{ session: { user: any } }>(site, '/api/auth/me').catch(() => null);
        if (me?.session?.user) updateUserForContext(site, me.session.user);
      }
    } finally {
      busy.value = false;
    }
  }

  return { favorite, busy, note, toggle, syncFromServer, user };
}
