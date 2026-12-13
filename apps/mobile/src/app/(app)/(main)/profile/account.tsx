import { router } from 'expo-router';
import { useProfile, useUpdateProfile } from '../../../../features/profile/data';
import { BasicsFields, useBasicsForm } from '../../../../features/profile/forms';
import { PrimaryButton } from '../../../../ui/Button';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';

/** Display name (editable), username + email (fixed). Saves optimistically and goes back at once. */
export default function AccountScreen() {
  const { me, profile } = useProfile();
  const form = useBasicsForm(profile);
  const update = useUpdateProfile();
  const dirty = form.displayName.trim() !== (profile.displayName ?? '');

  const save = () => {
    form.touch();
    if (!form.valid) return;
    const displayName = form.displayName.trim();
    update.mutate({ patch: { displayName }, optimistic: { displayName } });
    router.back();
  };

  return (
    <Screen footer={dirty ? <PrimaryButton label="Save" onPress={save} /> : null}>
      <PageHeader eyebrow="Profile" title="Account" />
      <BasicsFields form={form} email={me.email} avatar={false} />
    </Screen>
  );
}
