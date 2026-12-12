import type { FastifyPluginAsync } from 'fastify';
import type { HealthResponse } from '@swole/shared';

export const healthRoutes: FastifyPluginAsync = async (app) => {
  app.get('/health', async (): Promise<HealthResponse> => ({ status: 'ok', time: new Date().toISOString() }));
};
