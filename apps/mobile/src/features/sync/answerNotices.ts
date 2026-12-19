/**
 * What the server's answer to a pushed command says that the user should hear (build spec §5.6):
 * `overwrote` ("Your change replaced Claude's edit to Bench press weight", tap to undo it through
 * undo_change) and `renamed` (a template made on two phones became "Push 2"). Posted as in-app notices
 * the moment the answer comes. RN-free: the engine, the notice queue and the screen-reader
 * announcement come in.
 */
import { METRICS, exerciseOwner, type Notice, type Rec } from '@swole/shared';
import type { Engine } from '../../data/engine';
import { FK_GRAPH } from '../../data/mirror.gen';
import { keyColumns } from '../../data/rows';
import type { createNotices } from '../../ui/notice/notices';

type Notices = Pick<ReturnType<typeof createNotices>, 'show'>;

/** A column in the user's words: a set value by its metric's label, anything else by its name. */
export function columnWords(column: string): string {
  const m = METRICS.find((x) => `m_${x.id}` === column);
  if (m) return m.label.toLowerCase();
  return column.replace(/_s$/, '').replace(/_id$/, '').replace(/_/g, ' ');
}

/**
 * What a row is about, in the user's words: its exercise's name or its own name, else its parent's
 * (through the foreign key its rows are deleted with), up to the aggregate's root. Null when the row
 * is gone or nothing on the way has a name.
 */
export function rowSubject(engine: Engine, table: string, key: Rec): string | null {
  let tbl = table;
  let row: Rec | undefined = engine.read(tbl, withoutOwner(key))[0];
  while (row) {
    if (typeof row.exercise_id === 'string') return (engine.read('exercises', { id: row.exercise_id, ...ownerOf(row.exercise_id) })[0]?.name as string | undefined) ?? null;
    if (typeof row.name === 'string' && row.name) return row.name;
    const up = FK_GRAPH.find((f) => f.table === tbl && !f.catalogueRef && f.onDelete === 'cascade');
    if (!up) return null;
    const parent: Rec = Object.fromEntries(up.refColumns.map((c, i) => [c, row![up.columns[i]!]]));
    tbl = up.refTable;
    row = engine.read(tbl, withoutOwner(Object.fromEntries(keyColumns(tbl).map((c) => [c, parent[c]]))))[0];
  }
  return null;
}

const withoutOwner = (key: Rec) => Object.fromEntries(Object.entries(key).filter(([c]) => c !== 'owner_id')) as Record<string, string>;
const ownerOf = (exerciseId: string) => {
  const o = exerciseOwner(exerciseId).owner;
  return o ? { owner_id: o } : {};
};

/** The notice for one answer notice the user should hear, or null. */
export function answerNotice(engine: Engine, changeId: string, n: Notice): { key: string; title: string; body: string; undo: boolean } | null {
  if (n.code === 'overwrote') {
    const d = n.detail as { table: string; key: Rec; column: string; by: string } | undefined;
    if (!d) throw new Error('An overwrote notice came without its detail');
    // A name is said as the thing's name ("template name"); any other column with what the row is about ("Bench press weight").
    const what = d.column === 'name' ? `${d.table.replace(/s$/, '').replace(/_/g, ' ')} name` : [rowSubject(engine, d.table, d.key), columnWords(d.column)].filter(Boolean).join(' ');
    return { key: `overwrote:${changeId}:${d.table}:${d.column}`, title: `Your change replaced ${d.by}'s edit`, body: `to ${what} · Tap to undo`, undo: true };
  }
  if (n.code === 'renamed') return { key: `renamed:${changeId}`, title: 'Renamed', body: n.message, undo: false };
  return null;
}

/** Posts the notices of every pushed command's answer. Returns stop. */
export function postAnswerNotices(engine: Engine, notices: Notices, announce: (text: string) => void): () => void {
  return engine.onAnswer((changeId, answer) => {
    for (const n of answer.notices) {
      const shown = answerNotice(engine, changeId, n);
      if (!shown) continue;
      notices.show({
        key: shown.key,
        title: shown.title,
        body: shown.body,
        ...(shown.undo ? { onPress: () => void engine.undo(changeId).catch((e: unknown) => console.warn('[sync] undo failed:', e)) } : {}),
      });
      announce(`${shown.title} ${shown.body}`);
    }
  });
}
