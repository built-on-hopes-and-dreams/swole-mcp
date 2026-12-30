import { AgentRow } from '../live/AgentRow';
import { NavList, NavRow } from '../../ui/NavRow';
import { openPreview } from '../workout/preview';
import { planSummary } from './format';
import type { TemplateRow } from './hooks';

/** The user's own templates, each opening its page; `more` adds to what its line says. */
export function TemplateRows({ rows, more }: { rows: readonly TemplateRow[]; more?: (row: TemplateRow) => string }) {
  return (
    <NavList>
      {rows.map((row) => (
        <AgentRow key={row.template.id} root="templates" id={row.template.id}>
          <NavRow
            badge="template"
            detail={[planSummary(row.template.exercises), more?.(row)].filter(Boolean).join(' · ')}
            title={row.template.name}
            onPress={() => openPreview(row.template.id)}
          />
        </AgentRow>
      ))}
    </NavList>
  );
}
