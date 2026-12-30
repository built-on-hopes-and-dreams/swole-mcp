import { useLocalSearchParams } from 'expo-router';
import { BODY_FAT_METHODS, type BodyFatMethod } from '@swole/shared';
import { useAggregate } from '../../../../data/hooks';
import { METHOD_LABEL } from '../../../../features/body/format';
import { ReadingDrawer, ReadingEditor } from '../../../../features/body/ReadingEditor';
import { Chip } from '../../../../ui/Chip';
import { ChipWrap } from '../../../../ui/ChipWrap';
import { CellField } from '../../../../ui/CellField';
import { NumberCell } from '../../../../ui/NumberCell';
import { useUserScope } from '../../../../user/UserScope';

/**
 * Body fat (lifestyle B-3, 2.10): the value and the method it came from (scale, BIA, DEXA,
 * calipers, an estimate), since methods disagree by several points and the charts keep them apart.
 * With `id` it changes that reading, live like every editor, and can delete it with Undo.
 */
export default function BodyFatSheet() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { engine } = useUserScope();
  const saved = useAggregate(engine, 'body_fat_reading', id ? { id } : null, ['body_fat_readings']);
  return (
    <ReadingDrawer size="md" title="Body fat" id={id} ready={!!saved}>
      <ReadingEditor
        root="body_fat_readings"
        what="body-fat reading"
        called="reading"
        saved={saved ? { value: saved.value, version: String(saved.root.version) } : null}
        read={{ percent: saved ? Math.round(saved.value.fraction * 1000) / 10 : null, method: (saved?.value.methodId ?? 'scale') as BodyFatMethod }}
        missing={(f) => f.percent == null}
        update={{ command: 'update_body_fat', input: ({ percent, method }) => ({ ...(percent != null ? { fraction: percent / 100 } : {}), ...(method ? { method } : {}) }) }}
        create={{ command: 'log_body_fat', input: (f) => ({ fraction: f.percent! / 100, method: f.method }) }}
        remove="delete_body_fat"
      >
        {(form, set) => (
          <>
            <CellField label="Body fat (%)" about="Methods disagree by several points, so each is charted on its own.">
              <NumberCell si={form.percent ?? undefined} unit={null} fraction locked={false} label="Body fat percent" group="fat" order={0} onCommit={(v) => set('percent', v != null && v > 0 ? v : null)} />
            </CellField>
            <ChipWrap label="Method">
              {BODY_FAT_METHODS.map((m) => (
                <Chip key={m} label={METHOD_LABEL[m] ?? m} active={form.method === m} onPress={() => set('method', m)} />
              ))}
            </ChipWrap>
          </>
        )}
      </ReadingEditor>
    </ReadingDrawer>
  );
}
