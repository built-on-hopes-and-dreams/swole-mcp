// Whether the app that calls and this server can work together (ADR 0085): one number, SYNC_PROTOCOL.
import type { FastifyReply, FastifyRequest } from 'fastify';
import { PROTOCOL_HEADER, SERVER_BEHIND, SYNC_PROTOCOL, UPGRADE_REQUIRED, type ApiError } from '@swole/shared';

/**
 * Answers a caller on another protocol. An older app gets 426, which only an update ends. A newer one gets 503: this server is
 * about to be updated (the pipeline deploys it before the app), so the app keeps its changes and tries again.
 */
export function refuseProtocol(said: unknown, reply: FastifyReply): FastifyReply | undefined {
  const protocol = Number(said);
  if (protocol === SYNC_PROTOCOL) return undefined;
  if (protocol > SYNC_PROTOCOL)
    return reply.code(503).header('retry-after', '30').send({ error: 'unavailable', code: SERVER_BEHIND, message: "Swole's server is being updated. Your changes are kept and go once it is done." } satisfies ApiError);
  return reply.code(426).send({ error: UPGRADE_REQUIRED, code: UPGRADE_REQUIRED, message: 'This version of Swole is too old for the server. Update it to go on syncing.' } satisfies ApiError);
}

/** Every call of the app names its protocol. A caller that names none isn't the app: an agent, a browser, or a build from before the header. */
export async function sameProtocol(req: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | undefined> {
  const said = req.headers[PROTOCOL_HEADER.toLowerCase()];
  return said === undefined ? undefined : refuseProtocol(said, reply);
}
