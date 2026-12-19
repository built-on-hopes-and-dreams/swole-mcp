import { router } from 'expo-router';
import { useProfile, useUpdateProfile } from '../../../../features/profile/data';
import { BodyFields, useBodyForm } from '../../../../features/profile/forms';
import { PrimaryButton } from '../../../../ui/Button';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';

/** Height, weight, birth date, sex — entered in the saved units, stored in SI. */
export default function BodyScreen() {
  const { profile, units } = useProfile();
  const form = useBodyForm(profile);
  const update = useUpdateProfile();
  const saved = { statureM: profile.statureM, bodyMassKg: profile.bodyMassKg, birthDate: profile.birthDate, sex: profile.sex };
  const dirty = JSON.stringify({ statureM: form.statureM, bodyMassKg: form.bodyMassKg, birthDate: form.birthDate, sex: form.sex }) !== JSON.stringify(saved);

  const save = () => {
    form.submit();
    if (!form.valid) return;
    update.mutate({ patch: form.patch });
    router.back();
  };

  return (
    <Screen footer={dirty ? <PrimaryButton label="Save" onPress={save} /> : null}>
      <PageHeader eyebrow="Profile" title="Body" sub="Units follow your Units setting." />
      <BodyFields form={form} units={units} />
    </Screen>
  );
}
