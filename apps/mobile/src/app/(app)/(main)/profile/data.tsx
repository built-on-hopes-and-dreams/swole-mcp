import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { DELETE_ACCOUNT_WORD } from '@swole/shared';
import { useSession } from '../../../../auth/session';
import { deleteAccount } from '../../../../features/account/delete';
import { ExportNotReady } from '../../../../features/account/export';
import { shareExport } from '../../../../features/account/share';
import { useProfile } from '../../../../features/profile/data';
import { useTheme } from '../../../../theme/ThemeProvider';
import { useUserScope } from '../../../../user/UserScope';
import { GhostButton } from '../../../../ui/Button';
import { Field } from '../../../../ui/Field';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';
import { Body, Label } from '../../../../ui/Text';
import { useDialog } from '../../../../ui/dialog/DialogHost';

type Status = { tone: 'muted' | 'success' | 'danger'; text: string } | null;

/** One part of the screen, drawn like the other settings lines (title, what it does, its action). */
function Part({ title, about, children }: { title: string; about: string; children: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space.sm, paddingVertical: t.space.md, borderBottomWidth: 1, borderColor: t.colors.line }}>
      <Label>{title}</Label>
      <Body tone="muted">{about}</Body>
      {children}
    </View>
  );
}

/**
 * Your data (build spec §11): a copy of everything as files through the share sheet, and deleting
 * the account. Deleting asks for the username typed out, then once more.
 */
export default function YourData() {
  const { engine } = useUserScope();
  const userId = useSession((s) => s.user?.id ?? null);
  const { profile } = useProfile();
  const dialog = useDialog();
  const [exporting, setExporting] = useState(false);
  const [exported, setExported] = useState<Status>(null);
  const [confirm, setConfirm] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const expected = profile.username ?? DELETE_ACCOUNT_WORD;
  const confirmed = confirm.trim().toLowerCase() === expected.toLowerCase();

  const runExport = async () => {
    setExporting(true);
    setExported({ tone: 'muted', text: 'Syncing, then gathering your data…' });
    try {
      const { missingPhotos } = await shareExport(engine);
      setExported(
        missingPhotos
          ? { tone: 'danger', text: `${missingPhotos} ${missingPhotos === 1 ? 'photo' : 'photos'} couldn't be downloaded and aren't in it. Try again when you're online.` }
          : { tone: 'success', text: 'Your data is ready in the share sheet.' },
      );
    } catch (e) {
      setExported({ tone: 'danger', text: e instanceof ExportNotReady ? e.message : `The export failed. ${e instanceof Error ? e.message : ''}`.trim() });
    } finally {
      setExporting(false);
    }
  };

  const runDelete = async () => {
    if (!userId || !confirmed) return;
    const yes = await dialog.confirm({
      title: 'Delete your account?',
      message: 'Every workout, template, routine, measurement and photo is deleted for good, on every device, and your agents lose access. This cannot be undone.',
      confirmLabel: 'Delete for good',
      cancelLabel: 'Keep my account',
      tone: 'danger',
    });
    if (!yes) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteAccount(userId, confirm.trim());
    } catch (e) {
      setDeleteError(e instanceof Error ? e.message : String(e));
      setDeleting(false);
    }
  };

  return (
    <Screen>
      <PageHeader eyebrow="Profile" title="Your data" about="Take a copy of everything, or delete your account." />
      <Part title="Export" about="Every table of your data as a spreadsheet file (CSV), with your progress photos, in one zip you can save or send.">
        {exported ? (
          <Body tone={exported.tone} accessibilityLiveRegion="polite">
            {exported.text}
          </Body>
        ) : null}
        <GhostButton label={exporting ? 'Exporting…' : 'Export my data'} disabled={exporting} onPress={() => void runExport()} />
      </Part>
      <Part title="Delete account" about="Deletes your account and all your data from Swole and from every phone you're signed in on.">
        <Field
          label={profile.username ? 'Type your username to confirm' : `Type "${DELETE_ACCOUNT_WORD}" to confirm`}
          value={confirm}
          onChangeText={setConfirm}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder={expected}
          editable={!deleting}
        />
        {deleteError ? (
          <Body tone="danger" accessibilityLiveRegion="polite">
            Your account wasn't deleted. {deleteError}
          </Body>
        ) : null}
        <GhostButton label={deleting ? 'Deleting…' : 'Delete account'} tone="danger" solid disabled={!confirmed || deleting} onPress={() => void runDelete()} />
      </Part>
    </Screen>
  );
}
