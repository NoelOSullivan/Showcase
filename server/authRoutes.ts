import type { IncomingMessage, ServerResponse } from 'node:http';
import { RepositoryError, UserRepository } from './db/userRepository';

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) {
    return {};
  }
  return JSON.parse(raw) as Record<string, unknown>;
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

export async function handleAuthRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  repo: UserRepository,
  pathname: string
): Promise<boolean> {
  if (req.method === 'POST' && pathname === '/auth/register') {
    try {
      const body = await readJsonBody(req);
      const user = await repo.registerUser({
        username: String(body.username ?? ''),
        password: String(body.password ?? ''),
        displayAlias: typeof body.displayAlias === 'string' ? body.displayAlias : undefined,
      });
      sendJson(res, 201, { ok: true, user });
    } catch (err) {
      if (err instanceof RepositoryError) {
        sendJson(res, err.statusCode, { ok: false, error: err.message, code: err.code });
      } else {
        sendJson(res, 500, { ok: false, error: 'Registration failed.' });
      }
    }
    return true;
  }

  if (req.method === 'POST' && pathname === '/auth/login') {
    try {
      const body = await readJsonBody(req);
      const user = await repo.authenticateUser(
        String(body.username ?? ''),
        String(body.password ?? '')
      );
      sendJson(res, 200, { ok: true, user });
    } catch (err) {
      if (err instanceof RepositoryError) {
        sendJson(res, err.statusCode, { ok: false, error: err.message, code: err.code });
      } else {
        sendJson(res, 500, { ok: false, error: 'Login failed.' });
      }
    }
    return true;
  }

  return false;
}