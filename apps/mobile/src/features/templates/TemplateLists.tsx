import * as Crypto from 'expo-crypto';
import { router } from 'expo-router';
import { AgentRow } from '../live/AgentRow';
import { NavList, NavRow } from '../../ui/NavRow';
import { planSummary } from './format';
import type { TemplateRow } from './hooks';
import { starterSeed, type Starter } from './starters';
import { useOpenTemplateEditor } from './useOpenEditor';

/** The user's own templates, each opening its page; `more` adds to what its line says. */
export function TemplateRows({ rows, more }: { rows: readonly TemplateRow[]; more?: (row: TemplateRow) => string }) {
  return (
    <NavList>
      {rows.map((row) => (
        <AgentRow key={row.template.id} root="templates" id={row.template.id}>
          <NavRow
            detail={[planSummary(row.template.exercises), more?.(row)].filter(Boolean).join(' · ')}
            title={row.template.name}
            onPress={() => router.push({ pathname: '/workout/template/[id]', params: { id: row.template.id } })}
          />
        </AgentRow>
      ))}
    </NavList>
  );
}

/** The ready-made ones: a tap opens the editor filled from it. */
export function StarterRows({ starters }: { starters: readonly Starter[] }) {
  const openEditor = useOpenTemplateEditor();
  return (
    <NavList>
      {starters.map((s) => (
        <NavRow key={s.key} detail={`${s.note} · ${planSummary(s.exercises)}`} title={s.name} onPress={() => void openEditor(null, starterSeed(s, Crypto.randomUUID))} />
      ))}
    </NavList>
  );
}
