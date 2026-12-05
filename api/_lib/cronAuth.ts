/**
 * Authorize platform / external cron callers.
 * Accepts Authorization: Bearer <CRON_SECRET>.
 * Never log the secret value.
 */

export function cronSecretConfigured(): boolean {
  return Boolean((process.env.CRON_SECRET ?? '').trim())
}

export function authorizeCron(request: Request): boolean {
  const secret = (process.env.CRON_SECRET ?? '').trim()
  if (!secret) return false
  const auth = request.headers.get('authorization') ?? ''
  return auth === `Bearer ${secret}`
}
