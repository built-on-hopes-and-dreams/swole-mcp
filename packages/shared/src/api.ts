/** Response of GET /health on the API. */
export interface HealthResponse {
  status: 'ok';
  time: string;
}
