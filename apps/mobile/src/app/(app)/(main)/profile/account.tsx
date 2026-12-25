import { router } from 'expo-router';
import { View } from 'react-native';
import { useProfile, useUpdateProfile } from '../../../../features/profile/data';
import { AboutYouFields, BasicsFields, useAboutYouForm, useBasicsForm } from '../../../../features/profile/forms';
import { useTheme } from '../../../../theme/ThemeProvider';
import { PrimaryButton } from '../../../../ui/Button';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';

/**
 * Who you are: display name, date of birth and sex (editable), username and email (locked). Weight and height
 * are body measurements (Lifestyle, Body). Saves optimistically and goes back at once.
 */
export default function AccountScreen() {
  const t = useTheme();
  const { me, profile } = useProfile();
  const basics = useBasicsForm(profile);
  const you = useAboutYouForm(profile);
  const update = useUpdateProfile();
  const displayName = basics.displayName.trim();
  const renamed = displayName !== (profile.displayName ?? '');

  const save = () => {
    basics.touch();
    you.submit();
    if (!basics.valid || !you.values) return;
    update.mutate({ patch: { ...(renamed ? { displayName } : {}), ...(you.dirty ? you.values : {}) } });
    router.back();
  };

  return (
    <Screen footer={renamed || you.dirty ? <PrimaryButton label="Save" onPress={save} /> : null}>
      <PageHeader eyebrow="Profile" title="Account" />
      <View style={{ gap: t.space.lg }}>
        <BasicsFields form={basics} email={me.email} avatar={false} />
        <AboutYouFields form={you} />
      </View>
    </Screen>
  );
}
