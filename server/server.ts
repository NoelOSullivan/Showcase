import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';
import { handleAuthRoutes } from './authRoutes';
import { createMySqlPoolFromEnv, RepositoryError, UserRepository } from './db/userRepository';

// Load local .env if present (Node 20.12+ / 22 / 24); hPanel env vars already populate process.env.
const envPath = resolve(process.cwd(), '.env');
if (existsSync(envPath) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envPath);
}

const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || '0.0.0.0';

// Adjust if your Angular build outputs to dist/client instead of dist/client/browser.
const angularDistDir = resolve(
  process.cwd(),
  process.env.ANGULAR_DIST_DIR || 'client/dist/client/browser'
);

interface EventSessionRecord {
  code: string;
  title: string;
  organizerAlias: string;
  active: boolean;
}

interface RoomSummary {
  roomId: string;
  code: string;
  gameName: string;
  hostAlias: string;
  status: 'waiting' | 'active';
  playerCount: number;
  maxPlayers: number;
  isCorporate: boolean;
  eventCode?: string;
}

// In-memory Teamcraft™ event codes and live rooms for immediate validation and oversight.
const activeAliases = new Set<string>();
const eventSessions = new Map<string, EventSessionRecord>([
  [
    'TC-DEMO-2026',
    {
      code: 'TC-DEMO-2026',
      title: 'Teamcraft™ Workshop Demo',
      organizerAlias: 'Facilitator',
      active: true,
    },
  ],
]);

const rooms = new Map<string, RoomSummary>([
  [
    'TC-DEMO-2026',
    {
      roomId: 'room-tc-demo',
      code: 'TC-DEMO-2026',
      gameName: 'Signal Relay',
      hostAlias: 'Facilitator',
      status: 'active',
      playerCount: 6,
      maxPlayers: 12,
      isCorporate: true,
      eventCode: 'TC-DEMO-2026',
    },
  ],
]);

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
};

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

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

function serveFile(res: ServerResponse, filePath: string): void {
  const ext = extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const stat = statSync(filePath);

  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': stat.size,
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=86400',
  });

  createReadStream(filePath).pipe(res);
}

function resolveAngularAsset(urlPathname: string): string | null {
  const safeRelative = normalize(urlPathname)
    .replace(/^(\.\.[/\\])+/, '')
    .replace(/^[/\\]+/, '');
  const candidate = resolve(angularDistDir, safeRelative);

  if (!candidate.startsWith(angularDistDir)) {
    return null;
  }

  if (existsSync(candidate) && statSync(candidate).isFile()) {
    return candidate;
  }

  const indexHtml = join(angularDistDir, 'index.html');
  if (existsSync(indexHtml) && statSync(indexHtml).isFile()) {
    return indexHtml;
  }

  return null;
}

async function start(): Promise<void> {
  const pool = createMySqlPoolFromEnv();
  const userRepo = new UserRepository(pool);

  await userRepo.ensureSchema();
  const seededSuperAdmin = await userRepo.seedSuperAdminFromEnv();
  if (seededSuperAdmin) {
    console.log(`SuperAdmin ready: ${seededSuperAdmin.username}`);
  }

  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const method = req.method || 'GET';
    const rawUrl = req.url || '/';
    const parsedUrl = new URL(rawUrl, `http://${req.headers.host || 'localhost'}`);
    const pathname = parsedUrl.pathname;

    try {
      // 1. Open pseudo availability check
      if (method === 'GET' && pathname === '/check-alias') {
        const alias = (parsedUrl.searchParams.get('alias') || '').trim().slice(0, 24);
        if (!alias) {
          sendJson(res, 400, { available: false, error: 'Pseudo is required.' });
          return;
        }
        const normalized = alias.toLowerCase();
        if (activeAliases.has(normalized)) {
          sendJson(res, 409, { available: false, error: 'That pseudo is already in use.' });
          return;
        }
        sendJson(res, 200, { available: true, alias });
        return;
      }

      // 2. Teamcraft™ event code validation
      if (method === 'POST' && pathname === '/events/validate') {
        const body = await readJsonBody(req);
        const code = String(body.code ?? '').trim().toUpperCase();
        const participantName = String(body.participantName ?? '').trim().slice(0, 24);

        const eventSession = eventSessions.get(code);
        if (!eventSession || !eventSession.active) {
          sendJson(res, 404, {
            valid: false,
            error: 'Teamcraft™ event code not found or inactive.',
          });
          return;
        }

        sendJson(res, 200, {
          valid: true,
          code: eventSession.code,
          title: eventSession.title,
          alias: participantName || `Guest-${code.slice(0, 6)}`,
        });
        return;
      }

      // 3. SuperAdmin oversight feed for ongoing Teamcraft™ games
      if (method === 'GET' && pathname === '/admin/corporate-rooms') {
        const userId = Number(parsedUrl.searchParams.get('userId') || 0);
        const requester = userId > 0 ? await userRepo.findById(userId) : null;
        if (!requester || requester.role !== 'superAdmin') {
          sendJson(res, 403, { ok: false, error: 'SuperAdmin access required.' });
          return;
        }

        const corporateRooms = Array.from(rooms.values()).filter((room) => room.isCorporate);
        sendJson(res, 200, { ok: true, rooms: corporateRooms });
        return;
      }

      // 4. MySQL auth routes (/auth/register, /auth/login)
      const handledAuth = await handleAuthRoutes(req, res, userRepo, pathname);
      if (handledAuth) {
        return;
      }

      // 5. Static Angular files & SPA fallback
      if (method === 'GET' || method === 'HEAD') {
        const assetPath = resolveAngularAsset(pathname);
        if (assetPath) {
          if (method === 'HEAD') {
            const ext = extname(assetPath).toLowerCase();
            res.writeHead(200, {
              'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
              'Content-Length': statSync(assetPath).size,
            });
            res.end();
            return;
          }
          serveFile(res, assetPath);
          return;
        }
      }

      sendJson(res, 404, { ok: false, error: 'Not found.' });
    } catch (err) {
      if (err instanceof RepositoryError) {
        sendJson(res, err.statusCode, { ok: false, error: err.message, code: err.code });
        return;
      }
      console.error('Unhandled server error:', err);
      sendJson(res, 500, { ok: false, error: 'Internal server error.' });
    }
  });

  server.listen(PORT, HOST, () => {
    console.log(`SquadUp server listening on http://${HOST}:${PORT}`);
    console.log(`Serving Angular bundle from: ${angularDistDir}`);
  });
}

start().catch((err: unknown) => {
  console.error('Failed to start SquadUp server:', err);
  process.exit(1);
});