import { useCallback } from 'react';
import { router } from 'expo-router';
import type { Template } from '@swole/shared';
import { perfLap, perfStart } from '../../lib/perf';
import { useDialog } from '../../ui/dialog/DialogHost';
import { useUserScope } from '../../user/UserScope';

/**
 * Opens the template editor (ADR 0023) on a saved template (`id`) or a new one (`null`, optionally
 * seeded: a starter, a copy). One draft at a time: unsaved changes to another template are never
 * thrown away without asking; saying no takes the user back to them.
 */
export function useOpenTemplateEditor() {
  const { templates } = useUserScope();
  const dialog = useDialog();
  return useCallback(
    async (id: string | null, from?: Pick<Template, 'name' | 'note' | 'exercises'>) => {
      const { draft, dirty } = templates.editor.getState();
      if (draft && dirty && (id === null || draft.id !== id)) {
        const name = draft.name.trim();
        const discard = await dialog.confirm({
          title: 'Unsaved changes',
          message: `${name ? `Your changes to ${name}` : 'Your new template'} are not saved yet. Opening another one throws them away.`,
          confirmLabel: 'Throw away',
          cancelLabel: 'Back to them',
          tone: 'danger',
        });
        if (!discard) {
          router.push('/workout/template/edit');
          return;
        }
      }
      perfStart('editor');
      templates.editor.actions.open(id, from);
      router.push('/workout/template/edit');
      perfLap('editor', 'editor: push called');
    },
    [templates, dialog],
  );
}
