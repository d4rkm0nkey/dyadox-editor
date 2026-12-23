// Name and mark of the "…" button, for both menus with actions of the embedding page (PageMenu.vue, MarkdownEditor.vue).
import { computed } from 'vue';
import { host } from './host';
import { t } from '../core/i18n';

const marked = computed(() => host.pageActions.find((a) => a.mark));
export const pageMenuMarked = computed(() => !!marked.value);
/** The mark in words, for those who do not see the dot. */
export const pageMenuTitle = computed(() => (marked.value ? t('ui.pageActionsMark', { title: marked.value.title }) : t('ui.pageActions')));
