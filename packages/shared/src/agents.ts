/**
 * Connected agents (ADR 0026): the consent page's approve call and the app's Connected agents
 * screen. An agent is an OAuth client the user approved; what it may do is ours (`agent_access`).
 */
import { z } from 'zod';
import { AGENT_SCOPES, agentScopeSchema } from './commands/define.ts';
import { changeSummarySchema } from './commands/account.ts';

/** `read` is always granted; the rest are the user's choice. Order and duplicates don't matter. */
export const agentScopesSchema = z
  .array(agentScopeSchema)
  .max(AGENT_SCOPES.length)
  .transform((s) => AGENT_SCOPES.filter((a) => a === 'read' || s.includes(a)));

/** POST /oauth/approve, from the consent page. */
export const consentRequestSchema = z.strictObject({
  authorizationId: z.string().min(1).max(200),
  action: z.enum(['approve', 'deny']),
  scopes: agentScopesSchema.default(['read']),
});
export type ConsentRequest = z.input<typeof consentRequestSchema>;
export const consentResponseSchema = z.object({ redirectUrl: z.url() });

export const connectedAgentSchema = z.object({
  clientId: z.string(),
  name: z.string(),
  /** The agent's website, when it registered one. */
  uri: z.string().nullable(),
  logoUri: z.string().nullable(),
  scopes: z.array(agentScopeSchema),
  connectedAt: z.string(),
  lastUsedAt: z.string().nullable(),
  /** Its newest changes, newest first. */
  recentChanges: z.array(changeSummarySchema),
});
export type ConnectedAgent = z.infer<typeof connectedAgentSchema>;

export const AGENT_RECENT_CHANGES = 10;

/** GET /v1/agents */
export const agentsResponseSchema = z.object({ agents: z.array(connectedAgentSchema) });

/** PATCH /v1/agents/:clientId */
export const agentUpdateSchema = z.strictObject({ scopes: agentScopesSchema });
