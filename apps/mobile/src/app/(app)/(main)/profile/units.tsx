import { router } from 'expo-router';
import { useProfile, useUpdateProfile } from '../../../../features/profile/data';
import { UnitsFields, useUnitsForm } from '../../../../features/profile/forms';
import { PrimaryButton } from '../../../../ui/Button';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';

/** Display units only: stored values are SI, so switching never changes your data. */
export default function UnitsScreen() {
  const { profile } = useProfile();
  const form = useUnitsForm(profile);
  const update = useUpdateProfile();
  const dirty = JSON.stringify(form.prefs) !== JSON.stringify(profile.units);

  const save = () => {
    update.mutate({ patch: form.patch, optimistic: { units: form.prefs } });
    router.back();
  };

  return (
    <Screen footer={dirty ? <PrimaryButton label="Save" onPress={save} /> : null}>
      <PageHeader eyebrow="Profile" title="Units" sub="Only changes how numbers are shown. Your data stays the same." />
      <UnitsFields form={form} />
    </Screen>
  );
}
