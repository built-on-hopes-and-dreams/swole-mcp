import { useState } from 'react';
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
import { Screen } from '../../../../ui/Screen';
import { GroupRow } from '../../../../ui/FormGroup';
import { Section } from '../../../../ui/Section';
import { NavRow } from '../../../../ui/NavRow';
import { Body } from '../../../../ui/Text';
import { useDialog } from '../../../../ui/dialog/DialogHost';
import { failed } from '../../../../ui/notice/notSaved';
import { Backup } from '../../../../features/sync/Backup';

type Status = { tone: 'muted' | 'success' | 'danger'; text: string } | null;

/**
 * Your data (build spec §11): a copy of everything as files through the share sheet, and deleting
 * the account. Deleting asks for the username typed out, then once more.
 */
export default function YourData() {
  const t = useTheme();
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
    setExported({ tone: 'muted', text: 'Gathering your data…' });
    try {
      const { missingPhotos } = await shareExport(engine);
      setExported(
        missingPhotos
          ? { tone: 'danger', text: `${missingPhotos} ${missingPhotos === 1 ? 'photo' : 'photos'} couldn't be downloaded and aren't in it. Try again when you're online.` }
          : { tone: 'success', text: 'Your data is ready in the share sheet.' },
      );
    } catch (e) {
      setExported({ tone: 'danger', text: e instanceof ExportNotReady ? failed('the export', e) : `The export failed. ${failed('the export', e)}` });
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
      setDeleteError(failed('deleting the account', e));
      setDeleting(false);
    }
  };

  return (
    <Screen title="Your data">
      <View style={{ gap: t.space.xl }}>
      <Backup />
      <Section title="Export" about="A zip with every table as CSV, and your progress photos.">
        {exported ? (
          <GroupRow>
            <Body tone={exported.tone} accessibilityLiveRegion="polite">
              {exported.text}
            </Body>
          </GroupRow>
        ) : null}
        <NavRow glyph="share" title={exporting ? 'Exporting…' : 'Export my data'} tone="accent" onPress={exporting ? undefined : () => void runExport()} />
      </Section>
      <Section title="Delete account">
        <GroupRow>
          <Body tone="muted">{`Deletes your account and all your data, on every phone. Type ${expected} to confirm.`}</Body>
        </GroupRow>
        <Field
          label={profile.username ? 'Username' : 'Confirm'}
          value={confirm}
          placeholder={expected}
          onChangeText={setConfirm}
          autoCapitalize="none"
          autoCorrect={false}
          editable={!deleting}
        />
        {deleteError ? (
          <GroupRow>
            <Body tone="danger" accessibilityLiveRegion="polite">
              Your account wasn't deleted. {deleteError}
            </Body>
          </GroupRow>
        ) : null}
        </Section>
      <GhostButton label={deleting ? 'Deleting…' : 'Delete account'} tone="danger" solid disabled={!confirmed || deleting} onPress={() => void runDelete()} />
      </View>
    </Screen>
  );
}
