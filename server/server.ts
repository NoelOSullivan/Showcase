import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { WebSocket, WebSocketServer, type RawData } from 'ws';
import {
  DEFAULT_ACCOUNT_PLAN,
  normalizeAccountPlan,
  normalizePlayerKind,
  type AccountPlan,
  type PlayerKind,
  type UserRole,
} from '../shared/huddle-contracts';
import { handleAuthRoutes } from './authRoutes';
import { createMySqlPoolFromEnv, RepositoryError, UserRepository } from './db/userRepository';
import { canCreateHuddleWithVisibility, canJoinHuddle } from './huddleAccess';
import {
  HuddleStore,
  normalizeAlias,
  normalizeHuddleCode,
  normalizeHuddleName,
  normalizeUserId,
  normalizeVisibility,
  toHuddleSummary,
} from './huddleStore';

interface StoredAccount {
  id: number;
  username: string;
  displayAlias: string;
  passwordHash: string;
  role: UserRole;
  plan: AccountPlan;
}

interface ClientSessionMeta {
  ws: WebSocket;
  alias?: string;
  kind?: PlayerKind;
  userId?: number;
  role?: UserRole;
  plan?: AccountPlan;
}

interface WsIncomingMessage {
  type?: string;
  alias?: unknown;
  kind?: unknown;
  userId?: unknown;
  role?: unknown;
  plan?: unknown;
  code?: unknown;
  name?: unknown;
  visibility?: unknown;
}

const PORT = Number(process.env['PORT'] ?? 3000);
const MAX_BODY_BYTES = 100_000;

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
  '.map': 'application/json; charset=utf-8',
};

function resolveClientDistDir(): string | null {
  const repoRoot = path.resolve(__dirname, '../../..');
  const clientDistRoot = path.join(repoRoot, 'client', 'dist');
  if (!fs.existsSync(clientDistRoot)) {
    return null;
  }

  const candidates: string[] = [];
  for (const entry of fs.readdirSync(clientDistRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) {
      continue;
    }
    const projectDir = path.join(clientDistRoot, entry.name);
    candidates.push(path.join(projectDir, 'browser'));
    candidates.push(projectDir);
  }

  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'index.html'))) {
      return dir;
    }
  }

  return null;
}

const clientDistDir = resolveClientDistDir();

function tryServeStaticFile(reqPath: string, res: http.ServerResponse): boolean {
  if (!clientDistDir) {
    return false;
  }

  let decodedPath = '';
  try {
    decodedPath = decodeURIComponent(reqPath);
  } catch {
    return false;
  }

  const safeRelPath = decodedPath.replace(/^\/+/, '');
  const resolvedRoot = path.resolve(clientDistDir);
  const candidatePath = path.resolve(resolvedRoot, safeRelPath);

  if (!candidatePath.startsWith(resolvedRoot + path.sep) && candidatePath !== resolvedRoot) {
    return false;
  }

  let fileToServe = '';
  if (safeRelPath === '' && fs.existsSync(path.join(resolvedRoot, 'index.html'))) {
    fileToServe = path.join(resolvedRoot, 'index.html');
  } else if (fs.existsSync(candidatePath) && fs.statSync(candidatePath).isFile()) {
    fileToServe = candidatePath;
  } else if (!path.extname(safeRelPath)) {
    const indexHtml = path.join(resolvedRoot, 'index.html');
    if (fs.existsSync(indexHtml)) {
      fileToServe = indexHtml;
    }
  }

  if (!fileToServe) {
    return false;
  }

  const ext = path.extname(fileToServe).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream',
  });
  if (res.req?.method === 'HEAD') {
    res.end();
  } else {
    fs.createReadStream(fileToServe).pipe(res);
  }
  return true;
}

function normalizeRole(raw: unknown): UserRole {
  if (raw === 'admin' || raw === 'superAdmin' || raw === 'player') {
    return raw;
  }
  return 'player';
}

const store = new HuddleStore<WebSocket>();
const clientMeta = new Map<WebSocket, ClientSessionMeta>();
const accountsByUsername = new Map<string, StoredAccount>();
const accountsById = new Map<number, StoredAccount>();

const useMySql = Boolean(process.env['MYSQL_HOST'] || process.env['MYSQL_DATABASE']);
const userRepo = useMySql ? new UserRepository(createMySqlPoolFromEnv()) : null;

let nextAccountId = 1;

const ACTIVE_EVENT_CODES = new Set<string>(['HUDDLE2026', 'HEXBOX-VIP', 'TEAMCRAFT']);

function hashPassword(password: string): string {
  return crypto.createHash('sha256').update(password).digest('hex');
}

function getReservedAccountUsernames(): Set<string> {
  return new Set(accountsByUsername.keys());
}

function seedInitialData(): void {
  const hostAccount: StoredAccount = {
    id: nextAccountId++,
    username: 'hostone',
    displayAlias: 'HostOne',
    passwordHash: hashPassword('huddle123'),
    role: 'player',
    plan: 'corporate',
  };
  accountsByUsername.set(hostAccount.username, hostAccount);
  accountsById.set(hostAccount.id, hostAccount);

  store.createHuddle({
    code: 'TC-DEMO-2026',
    name: 'Huddle Warmup',
    visibility: 'public',
    alias: 'HostOne',
    kind: 'known',
    userId: hostAccount.id,
  });
}

function sendJson(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function sendError(ws: WebSocket, message: string): void {
  sendJson(ws, { type: 'error', message });
}

function broadcastLobby(payload: unknown): void {
  for (const [ws] of clientMeta) {
    sendJson(ws, payload);
  }
}

function broadcastHuddleList(): void {
  broadcastLobby({ type: 'huddles:list', huddles: store.toPublicHuddleList() });
}

function broadcastToHuddle(huddleCode: string, payload: unknown): void {
  const huddle = store.huddles.get(huddleCode);
  if (!huddle) {
    return;
  }

  const summary = toHuddleSummary(huddle);
  const memberKeys = new Set<string>();
  for (const player of summary.players) {
    if (player.kind === 'known' && typeof player.userId === 'number') {
      memberKeys.add(`known:${player.userId}`);
    } else {
      memberKeys.add(`guest:${player.alias.trim().toLowerCase()}`);
    }
  }

  for (const [ws, meta] of clientMeta) {
    const metaKey =
      meta.kind === 'known' && typeof meta.userId === 'number'
        ? `known:${meta.userId}`
        : meta.alias
          ? `guest:${meta.alias.trim().toLowerCase()}`
          : '';
    if (metaKey && memberKeys.has(metaKey)) {
      sendJson(ws, payload);
    }
  }
}

function releaseClientSession(ws: WebSocket): void {
  const meta = clientMeta.get(ws);
  if (!meta) {
    return;
  }

  store.releaseSession(ws, meta);

  if (meta.alias) {
    const { leftHuddleCode, updatedHuddle, closedHuddleCode } = store.removePlayer(
      meta.alias,
      meta.kind ?? 'guest',
      meta.userId
    );

    if (closedHuddleCode) {
      broadcastLobby({
        type: 'huddle:closed',
        code: closedHuddleCode,
        message: `Huddle ${closedHuddleCode} closed because all players left.`,
      });
      broadcastHuddleList();
    } else if (updatedHuddle) {
      const updatedSummary = toHuddleSummary(updatedHuddle);
      broadcastToHuddle(updatedSummary.code, {
        type: 'huddle:updated',
        huddle: updatedSummary,
      });
      if (updatedSummary.visibility === 'public') {
        broadcastHuddleList();
      }
    } else if (leftHuddleCode) {
      broadcastHuddleList();
    }
  }

  clientMeta.delete(ws);
}

function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let bytes = 0;
    const chunks: Buffer[] = [];

    req.on('data', (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > MAX_BODY_BYTES) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(raw) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          resolve(parsed as Record<string, unknown>);
        } else {
          reject(new Error('INVALID_JSON'));
        }
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });

    req.on('error', (err) => reject(err));
  });
}

function sendHttpJson(res: http.ServerResponse, statusCode: number, body: unknown): void {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end(JSON.stringify(body));
}

const server = http.createServer(async (req, res) => {
  if (!req.url) {
    sendHttpJson(res, 400, { error: 'Missing URL.' });
    return;
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    res.end();
    return;
  }

  const urlObj = new URL(req.url, `http://${req.headers.host ?? `localhost:${PORT}`}`);

  if (userRepo && (await handleAuthRoutes(req, res, userRepo, urlObj.pathname))) {
    return;
  }

  if (req.method === 'GET' && urlObj.pathname === '/check-alias') {
    const candidate = normalizeAlias(urlObj.searchParams.get('alias'));
    if (!candidate) {
      sendHttpJson(res, 400, { available: false, error: 'Please enter a pseudo.' });
      return;
    }

    if (store.isGuestAliasInUse(candidate, getReservedAccountUsernames())) {
      sendHttpJson(res, 200, {
        available: false,
        alias: candidate,
        error: 'That pseudo is already in use.',
      });
      return;
    }

    sendHttpJson(res, 200, { available: true, alias: candidate });
    return;
  }

  if (!userRepo && req.method === 'POST' && urlObj.pathname === '/auth/register') {
    try {
      const body = await readJsonBody(req);
      const username = String(body['username'] ?? '').trim().toLowerCase();
      const password = String(body['password'] ?? '');
      const displayAlias =
        normalizeAlias(body['displayAlias']) || String(body['username'] ?? '').trim().slice(0, 24);
      const plan: AccountPlan = normalizeAccountPlan(body['plan'], DEFAULT_ACCOUNT_PLAN);

      if (!username || !password) {
        sendHttpJson(res, 400, { ok: false, error: 'Username and password are required.' });
        return;
      }
      if (password.length < 6) {
        sendHttpJson(res, 400, { ok: false, error: 'Password must be at least 6 characters.' });
        return;
      }
      if (accountsByUsername.has(username)) {
        sendHttpJson(res, 409, { ok: false, error: 'That username is already registered.' });
        return;
      }

      const account: StoredAccount = {
        id: nextAccountId++,
        username,
        displayAlias,
        passwordHash: hashPassword(password),
        role: 'player',
        plan,
      };
      accountsByUsername.set(username, account);
      accountsById.set(account.id, account);

      sendHttpJson(res, 201, {
        ok: true,
        user: {
          id: account.id,
          username: account.username,
          displayAlias: account.displayAlias,
          role: account.role,
          plan: account.plan,
        },
      });
    } catch (err) {
      if (err instanceof RepositoryError) {
        sendHttpJson(res, err.statusCode, { ok: false, error: err.message });
        return;
      }
      const msg =
        err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE'
          ? 'Request body too large.'
          : 'Invalid request payload.';
      sendHttpJson(res, 400, { ok: false, error: msg });
    }
    return;
  }

  if (!userRepo && req.method === 'POST' && urlObj.pathname === '/auth/login') {
    try {
      const body = await readJsonBody(req);
      const username = String(body['username'] ?? '').trim().toLowerCase();
      const password = String(body['password'] ?? '');

      const account = accountsByUsername.get(username);
      if (!account || account.passwordHash !== hashPassword(password)) {
        sendHttpJson(res, 401, { ok: false, error: 'Invalid username or password.' });
        return;
      }

      const existingSocket = store.activeKnownUsers.get(account.id);
      if (existingSocket && existingSocket.readyState === WebSocket.OPEN) {
        sendHttpJson(res, 409, {
          ok: false,
          error: 'This account is already active in another session.',
        });
        return;
      }

      sendHttpJson(res, 200, {
        ok: true,
        user: {
          id: account.id,
          username: account.username,
          displayAlias: account.displayAlias,
          role: account.role,
          plan: account.plan,
        },
      });
    } catch {
      sendHttpJson(res, 400, { ok: false, error: 'Invalid login payload.' });
    }
    return;
  }

  if (req.method === 'POST' && urlObj.pathname === '/events/validate') {
    try {
      const body = await readJsonBody(req);
      const code = String(body['code'] ?? '').trim().toUpperCase();
      const participantName = normalizeAlias(body['participantName']);

      if (!code || !ACTIVE_EVENT_CODES.has(code)) {
        sendHttpJson(res, 404, { valid: false, error: 'Event code not found or inactive.' });
        return;
      }

      const alias = participantName || `Guest-${code.slice(0, 6)}`;
      sendHttpJson(res, 200, { valid: true, alias, code, kind: 'code_guest' as PlayerKind });
    } catch {
      sendHttpJson(res, 400, { valid: false, error: 'Invalid event code request.' });
    }
    return;
  }

  if ((req.method === 'GET' || req.method === 'HEAD') && tryServeStaticFile(urlObj.pathname, res)) {
    return;
  }

  sendHttpJson(res, 404, { error: 'Not found.' });
});

const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws: WebSocket) => {
  clientMeta.set(ws, { ws });

  ws.on('message', (rawData: RawData) => {
    let payload: WsIncomingMessage;
    try {
      payload = JSON.parse(String(rawData)) as WsIncomingMessage;
    } catch {
      sendError(ws, 'Malformed JSON message.');
      return;
    }

    const type = typeof payload.type === 'string' ? payload.type : '';
    const alias = normalizeAlias(payload.alias);
    const kind = normalizePlayerKind(payload.kind);
    const userId = normalizeUserId(payload.userId);
    const role = normalizeRole(payload.role);
    const plan = normalizeAccountPlan(payload.plan, DEFAULT_ACCOUNT_PLAN);
    const prevMeta = clientMeta.get(ws);

    switch (type) {
      case 'session:register': {
        if (!alias) {
          releaseClientSession(ws);
          clientMeta.set(ws, { ws });
          sendJson(ws, { type: 'huddles:list', huddles: store.toPublicHuddleList() });
          break;
        }

        const effectiveKind: PlayerKind = kind === 'code_guest' ? 'guest' : kind;
        const bound = store.bindSession(
          ws,
          { alias, kind: effectiveKind, userId },
          prevMeta,
          getReservedAccountUsernames()
        );
        if (!bound.ok) {
          sendError(ws, bound.error ?? 'Unable to register session.');
          return;
        }

        clientMeta.set(ws, {
          ws,
          alias,
          kind: effectiveKind,
          ...(effectiveKind === 'known' && typeof userId === 'number' ? { userId, role, plan } : {}),
        });
        sendJson(ws, { type: 'huddles:list', huddles: store.toPublicHuddleList() });
        break;
      }

      case 'huddle:create': {
        if (!alias) {
          sendError(ws, 'Missing display name.');
          return;
        }

        const effectiveKind: PlayerKind = kind === 'known' ? 'known' : 'guest';
        const visibility = normalizeVisibility(payload.visibility);
        const access = canCreateHuddleWithVisibility(
          { kind: effectiveKind, role, plan },
          visibility
        );
        if (!access.allowed) {
          sendError(
            ws,
            access.reason ?? 'You do not have permission to create this huddle.'
          );
          return;
        }

        const created = store.createHuddle({
          alias,
          kind: effectiveKind,
          userId,
          visibility,
          name: normalizeHuddleName(payload.name),
        });
        if (!created.ok) {
          sendError(ws, created.error);
          return;
        }

        const summary = toHuddleSummary(created.huddle);
        const bound = store.bindSession(
          ws,
          { alias, kind: effectiveKind, userId },
          prevMeta,
          getReservedAccountUsernames()
        );
        if (!bound.ok) {
          store.huddles.delete(summary.code);
          sendError(ws, bound.error ?? 'Unable to bind session.');
          return;
        }

        clientMeta.set(ws, {
          ws,
          alias,
          kind: effectiveKind,
          ...(effectiveKind === 'known' && typeof userId === 'number' ? { userId, role, plan } : {}),
        });

        sendJson(ws, { type: 'huddle:joined', huddle: summary, kind: effectiveKind });
        broadcastToHuddle(summary.code, { type: 'huddle:updated', huddle: summary });
        if (summary.visibility === 'public') {
          broadcastHuddleList();
        }
        break;
      }

      case 'huddle:join': {
        const targetCode = normalizeHuddleCode(payload.code);
        if (!targetCode || !alias) {
          sendError(ws, 'Huddle code and display name are required.');
          return;
        }

        const targetHuddle = store.huddles.get(targetCode);
        if (!targetHuddle) {
          sendError(ws, `Huddle ${targetCode} was not found.`);
          return;
        }

        const targetSummary = toHuddleSummary(targetHuddle);
        const effectiveKind: PlayerKind = kind === 'known' ? 'known' : 'code_guest';

        const joinAccess = canJoinHuddle(
          { kind: effectiveKind, role, plan },
          { visibility: targetSummary.visibility, code: targetCode },
          { hasHuddleCode: true }
        );
        if (!joinAccess.allowed) {
          sendError(ws, joinAccess.reason ?? 'You cannot join this huddle.');
          return;
        }

        const bound = store.bindSession(
          ws,
          { alias, kind: effectiveKind, userId },
          prevMeta,
          getReservedAccountUsernames()
        );
        if (!bound.ok) {
          sendError(ws, bound.error ?? 'Unable to bind session.');
          return;
        }

        const joined = store.joinHuddle({ code: targetCode, alias, kind: effectiveKind, userId });
        if (!joined.ok) {
          sendError(ws, joined.error);
          return;
        }

        clientMeta.set(ws, {
          ws,
          alias,
          kind: effectiveKind,
          ...(effectiveKind === 'known' && typeof userId === 'number' ? { userId, role, plan } : {}),
        });

        const summary = toHuddleSummary(joined.huddle);
        sendJson(ws, { type: 'huddle:joined', huddle: summary, kind: effectiveKind });
        broadcastToHuddle(summary.code, { type: 'huddle:updated', huddle: summary });
        if (summary.visibility === 'public') {
          broadcastHuddleList();
        }
        break;
      }

      case 'huddle:leave': {
        const targetCode = normalizeHuddleCode(payload.code);
        const effectiveAlias = alias || prevMeta?.alias || '';
        const effectiveKind = payload.kind ? kind : (prevMeta?.kind ?? 'guest');
        const effectiveUserId = userId ?? prevMeta?.userId;

        if (!effectiveAlias) {
          return;
        }

        const { leftHuddleCode, updatedHuddle, closedHuddleCode } = store.removePlayer(
          effectiveAlias,
          effectiveKind,
          effectiveUserId,
          targetCode || undefined
        );

        sendJson(ws, { type: 'huddle:left', code: leftHuddleCode ?? targetCode });

        if (closedHuddleCode) {
          broadcastLobby({
            type: 'huddle:closed',
            code: closedHuddleCode,
            message: `Huddle ${closedHuddleCode} closed because all players left.`,
          });
          broadcastHuddleList();
        } else if (updatedHuddle) {
          const updatedSummary = toHuddleSummary(updatedHuddle);
          broadcastToHuddle(updatedSummary.code, {
            type: 'huddle:updated',
            huddle: updatedSummary,
          });
          if (updatedSummary.visibility === 'public') {
            broadcastHuddleList();
          }
        } else if (leftHuddleCode) {
          broadcastHuddleList();
        }
        break;
      }

      case 'session:logout': {
        releaseClientSession(ws);
        break;
      }

      default:
        sendError(ws, `Unknown WebSocket message type: ${type || '(empty)'}`);
        break;
    }
  });

  ws.on('close', () => {
    releaseClientSession(ws);
  });

  ws.on('error', () => {
    releaseClientSession(ws);
  });
});

async function start(): Promise<void> {
  if (userRepo) {
    await userRepo.ensureSchema();
    await userRepo.seedSuperAdminFromEnv();
  }
  seedInitialData();

  server.listen(PORT, () => {
    const staticStatus = clientDistDir
      ? `serving ${clientDistDir}`
      : 'no client build found (API + WS only)';
    console.log(`[Huddle] Server listening on http://localhost:${PORT} (WS at /ws, ${staticStatus})`);
  });
}

void start();