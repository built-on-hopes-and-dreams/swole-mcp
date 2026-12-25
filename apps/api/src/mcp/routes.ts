import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { McpServer, createMcpHandler, type AuthInfo, type StandardSchemaWithJSON } from '@modelcontextprotocol/server';
import { AGENT_COMMANDS, SET_TYPES, agentOutputSchema, type ApiError } from '@swole/shared';
import { bearer, isAgentToken, unchecked } from '../auth/plugin.js';
import type { TokenVerifier } from '../auth/verify.js';
import type { ResolvePrincipal } from '../commands/principal.js';
import { runCommand, type Principal } from '../commands/runner.js';
import type { Db } from '../db/client.js';

/** What every agent is told when it connects (MCP server instructions). */
export const MCP_INSTRUCTIONS = `Swole holds the user's strength and cardio training: logged workouts, workout templates, routines (multi-week plans) and exercises (a shared catalogue plus the user's own). With the user's permission it also holds their diet (food entries, their foods, recipes and supplements, saved meals, daily stacks, water, targets), body (measurements: weight, height and tape sites; body fat) and sleep (nights, naps, morning check-ins).

You make every training, diet and sleep decision (exercises, sets, weights, reps, rests, progression, warm-ups, deloads, what to eat, targets). Swole makes none, except the progression rules the user or you set on an exercise: it records and explains, storing all of what you send, or nothing, and telling you why. Its figures (weight trend and rate, expenditure, sleep metrics, how this week compares with the user's normal) are descriptive.

Targets: set_nutrition_plan below the energy floor or losing faster than 1% of body weight a week saves a proposed plan; it takes effect only when the user confirms it in the Swole app. Tell the user so. Users under 18 get no cut and no loss targets.

Foods: refer to them by id (find_foods, get_food). An amount is in the food's basis unit (grams for most foods, ml for drinks, units for tablets), or use one of its portions. Always show the source attribution of a food to the user; Open Food Facts data must be attributed. Progress photos and cycle markers are never available to agents.

Dates and times: Swole keeps no time zone. Every dated write takes the time it happened with the user's UTC offset (\`at\`, e.g. 2026-12-19T08:30:00+05:30; set_day_status takes \`day\` and \`utcOffsetMin\`), and that offset decides its day and meal slot; there is no default "now". Reads by day take the user's local date. Ask the user where they are if you don't know their offset.

Body weight and height are body measurements like the tape sites (log_weight, log_measurements), not profile fields: get_profile gives the latest of each, a workout takes the latest weigh-in at or before its start, and targets use both.

Units: every value is SI, except nutrient masses, whose unit is in their key (protein_g, iron_mg, vitamin_b12_ug), and food amounts, in the food's basis unit. Load and body mass in kg, distance and body measurements in m, duration, rest and sleep in s, height in m, energy in J (1 kcal = 4184 J), water in m³ (250 ml = 0.00025). Convert from and to the user's own units (get_profile gives them) when you talk to them.

Exercises: refer to them by id (find_exercises, get_exercise). Each exercise has metric columns (e.g. load and reps); a set gives a value for its columns only. get_reference lists muscles, equipment, movement patterns, set types and metrics.

Set types: each set has one, from the exercise's own setTypes. ${SET_TYPES.map((t) => `${t.id} (${t.label.toLowerCase()}: ${t.choice ? `${t.counts ? 'counts' : 'does not count'} toward sets, volume and records unless the user chose otherwise` : 'counts toward sets, volume and records'}${'needs' in t ? `; offered only where the exercise records ${t.needs.map((n) => n.replace('|', ' or ')).join(' and ')}` : ''})`).join('; ')}. get_reference and get_profile say what this user counts. A left and a right set are one set done one side at a time, and each trains its own side.

Supersets: exercises of a plan that carry the same \`superset\` label are done together, in the order of their sets' \`turn\`; left out, they go round by round. A set in the middle of a round has no rest.

Progression: the user can give an exercise a rule (set_exercise_preference \`progression\`), and every workout started on the phone then begins with that exercise's targets from what was done last time, whatever the template's numbers are. Deciding on a rule is yours and the user's; Swole only applies it. get_exercise shows what the rule would give next (\`next\`).

Timers: create_timer makes a stopwatch or countdown that says the time aloud on the phone; set_exercise_preference \`timerId\` times an exercise's sets with it.

Versions: everything you read has a version, a change number (a string of digits that only grows). Send it back when you change or delete that thing. If it changed since (the user on their phone, or another agent), the call fails with "stale" (with the current version when one thing is named); read it again, check what changed, and retry.

Names: template names are unique. Creating, renaming or copying a template to a name already in use numbers it ("Push 2"), and the result carries a "renamed" notice: tell the user the name it got.

Retries: every write requires an idempotencyKey. Use a new key per intended change; retrying with the same key returns the first result and never writes twice.

Errors: invalid (the input breaks a rule; detail.path says where), not_found, stale, conflict, forbidden (you weren't given that permission; the user can grant it in the app under Profile, Connected agents), in_progress (a workout running on the phone can't be changed until it's finished), internal (Swole failed: the write may or may not have been kept, so retry with the same idempotencyKey or read the document). With every other error nothing is written.

What was saved: every write answers with the documents it changed as they are stored now, read from the database after the write: in "saved", or as the workout, template, routine or exercise itself. Swole doesn't judge whether that is what you meant: check it, and fix it with another call if it isn't.

Notices: a result may carry notices, things worth telling the user that didn't stop the call.

Undo: list_changes shows every change agents made in the last 2 years (older ones are not kept); undo_change puts one back if nothing changed since.`;

/** RFC 9728 metadata: where agents get a token for /mcp (Supabase Auth's OAuth 2.1 server). */
export const protectedResourceMetadata = (publicUrl: string, supabaseUrl: string) => ({
  resource: `${publicUrl}/mcp`,
  authorization_servers: [`${supabaseUrl}/auth/v1`],
  bearer_methods_supported: ['header'],
  resource_name: 'Swole',
});

/**
 * The tool's schema as MCP lists it (JSON Schema from zod), but with checking left to the command
 * runner: the SDK would otherwise refuse bad input with its own plain-text message before our
 * handler runs, and agents would get two error formats. The runner parses strictly and answers
 * `invalid` with the path of each problem, like every other error (commandErrorSchema).
 */
const listedOnly = (schema: unknown): StandardSchemaWithJSON => {
  const std = (schema as StandardSchemaWithJSON)['~standard'];
  return { '~standard': { vendor: std.vendor, version: std.version, jsonSchema: std.jsonSchema, validate: (value: unknown) => ({ value }) } } as StandardSchemaWithJSON;
};

/** A fresh MCP server for one request, holding only the tools this agent may use. */
export function mcpServerFor(principal: Principal, db: () => Db, report: (e: unknown) => void = () => {}): McpServer {
  const server = new McpServer({ name: 'swole', version: '1.0.0' }, { instructions: MCP_INSTRUCTIONS });
  for (const def of AGENT_COMMANDS) {
    if (!def.scopes.some((s) => principal.scopes.includes(s))) continue;
    server.registerTool(
      def.name,
      {
        title: def.title,
        description: def.description,
        inputSchema: listedOnly(def.input),
        outputSchema: agentOutputSchema(def) as unknown as StandardSchemaWithJSON,
        annotations: { title: def.title, ...def.annotations, openWorldHint: false },
      },
      (async (args: unknown) => {
        const r = await runCommand(db(), def, principal, args, { report });
        if (!r.ok) return { isError: true, content: [{ type: 'text' as const, text: JSON.stringify(r.body) }] };
        return { content: [{ type: 'text' as const, text: JSON.stringify(r.output) }], structuredContent: r.output as Record<string, unknown> };
      }) as never,
    );
  }
  return server;
}

/** The request as a web Request (the SDK's handler is fetch-shaped). The body is passed parsed. */
function webRequest(req: FastifyRequest, publicUrl: string): Request {
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (v === undefined || k === 'content-length') continue;
    headers.set(k, Array.isArray(v) ? v.join(', ') : String(v));
  }
  const hasBody = req.method === 'POST' && req.body !== undefined;
  return new Request(`${publicUrl}${req.url}`, { method: req.method, headers, body: hasBody ? JSON.stringify(req.body) : undefined });
}

/**
 * The remote MCP endpoint (Streamable HTTP, stateless) and its sign-in metadata. Public routes:
 * this plugin checks the token itself so a missing or expired one gets the 401 challenge that
 * tells MCP clients where to sign in.
 */
export const mcpRoutes =
  (o: { verify: TokenVerifier; resolve: ResolvePrincipal; db: () => Db; publicUrl: string; supabaseUrl: string }): FastifyPluginAsync =>
  async (app) => {
    const metadataUrl = `${o.publicUrl}/.well-known/oauth-protected-resource/mcp`;
    const metadata = () => protectedResourceMetadata(o.publicUrl, o.supabaseUrl);
    app.get('/.well-known/oauth-protected-resource/mcp', async () => metadata());
    app.get('/.well-known/oauth-protected-resource', async () => metadata());

    const report = (err: unknown) => app.log.error({ err }, 'mcp command failed');
    const handler = createMcpHandler(({ authInfo }) => mcpServerFor(authInfo!.extra!.principal as Principal, o.db, report), {
      legacy: 'stateless',
      onerror: (err) => app.log.warn({ err: err.message }, 'mcp'),
    });
    app.addHook('onClose', async () => handler.close());

    const challenge = (reply: FastifyReply, error?: string, description?: string) =>
      reply
        .code(401)
        .header(
          'www-authenticate',
          `Bearer resource_metadata="${metadataUrl}"${error ? `, error="${error}", error_description="${description ?? ''}"` : ''}`,
        )
        .send({ error: 'unauthorized', message: description ?? 'Sign in to use Swole' } satisfies ApiError);

    const serve = async (req: FastifyRequest, reply: FastifyReply) => {
      const b = await bearer(o.verify, req);
      if ('error' in b && b.unchecked) return unchecked(reply);
      if ('error' in b) return b.missing ? challenge(reply) : challenge(reply, 'invalid_token', b.error);
      if (!isAgentToken(b.claims))
        return reply.code(403).send({ error: 'forbidden', code: 'not_an_agent', message: 'The MCP endpoint takes tokens issued to agents through sign-in, not the app session.' } satisfies ApiError);
      const principal = await o.resolve(b.claims);
      if (!principal) return challenge(reply, 'invalid_token', 'This agent is no longer connected. Sign in again.');
      const authInfo: AuthInfo = { token: b.token, clientId: principal.clientId!, scopes: [...principal.scopes], extra: { principal } };
      const res = await handler.fetch(webRequest(req, o.publicUrl), { authInfo, parsedBody: req.body });
      reply.code(res.status);
      return reply.send(res);
    };
    app.route({ method: ['GET', 'POST', 'DELETE'], url: '/mcp', handler: serve });
  };
