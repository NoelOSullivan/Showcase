import crypto from 'node:crypto';
import type {
  HuddleStatus,
  HuddleSummary,
  HuddleVisibility,
  Player,
  PlayerKind,
} from '../shared/huddle-contracts';

export interface ServerHuddle extends HuddleSummary {
  visibility: HuddleVisibility;
  name: string;
}

export interface SessionIdentity {
  alias: string;
  kind: PlayerKind;
  userId?: number;
}

export interface BindSessionResult {
  ok: boolean;
  error?: string;
}

export interface LeaveHuddleResult {
  leftHuddleCode: string | null;
  updatedHuddle: ServerHuddle | null;
  closedHuddleCode: string | null;
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function normalizeAlias(raw: unknown): string {
  if (typeof raw !== 'string') {
    return '';
  }
  return raw.trim().slice(0, 24);
}

export function normalizeKind(raw: unknown): PlayerKind {
  return raw === 'known' ? 'known' : 'guest';
}

export function normalizeVisibility(raw: unknown): HuddleVisibility {
  return raw === 'private' ? 'private' : 'public';
}

export function normalizeHuddleName(raw: unknown): string | undefined {
  if (typeof raw !== 'string') {
    return undefined;
  }
  const trimmed = raw.trim().slice(0, 40);
  return trimmed.length > 0 ? trimmed : undefined;
}

export function normalizeUserId(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw > 0) {
    return raw;
  }
  if (typeof raw === 'string' && raw.trim() !== '') {
    const parsed = Number(raw);
    if (Number.isInteger(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return undefined;
}

export function normalizeHuddleCode(raw: unknown): string {
  if (typeof raw !== 'string') {
    return '';
  }
  return raw.trim().toUpperCase().slice(0, 16);
}

export function toHuddleSummary(huddle: ServerHuddle): HuddleSummary {
  return {
    code: huddle.code,
    name: huddle.name.trim() || `Huddle ${huddle.code}`,
    visibility: huddle.visibility,
    status: huddle.status,
    hostAlias: huddle.hostAlias,
    players: huddle.players.map((p) => ({ ...p })),
  };
}

export class HuddleStore<TSocket = unknown> {
  readonly huddles = new Map<string, ServerHuddle>();
  readonly activeGuestAliases = new Set<string>();
  readonly activeKnownUsers = new Map<number, TSocket>();

  generateUniqueCode(): string {
    let code = '';
    do {
      code = '';
      for (let i = 0; i < 6; i++) {
        code += CODE_CHARS[crypto.randomInt(0, CODE_CHARS.length)];
      }
    } while (this.huddles.has(code));
    return code;
  }

  toPublicHuddleList(): HuddleSummary[] {
    const list: HuddleSummary[] = [];
    for (const huddle of this.huddles.values()) {
      if (huddle.visibility === 'public') {
        list.push(toHuddleSummary(huddle));
      }
    }
    return list;
  }

  isGuestAliasInUse(
    alias: string,
    reservedUsernames?: ReadonlySet<string>,
    excludeSocket?: TSocket
  ): boolean {
    const key = alias.trim().toLowerCase();
    if (!key) {
      return false;
    }
    if (reservedUsernames?.has(key)) {
      return true;
    }
    if (this.activeGuestAliases.has(key)) {
      return true;
    }
    for (const huddle of this.huddles.values()) {
      const takenInHuddle = huddle.players.some(
        (p) =>
          p.kind === 'guest' &&
          p.connected &&
          p.alias.trim().toLowerCase() === key &&
          (!excludeSocket || p.alias.trim().toLowerCase() !== key)
      );
      if (takenInHuddle) {
        return true;
      }
    }
    return false;
  }

  bindSession(
    socket: TSocket,
    identity: SessionIdentity,
    prevIdentity?: Partial<SessionIdentity>,
    reservedUsernames?: ReadonlySet<string>
  ): BindSessionResult {
    const alias = identity.alias.trim();
    if (!alias) {
      return { ok: false, error: 'Display name is required.' };
    }

    if (identity.kind === 'known') {
      if (typeof identity.userId !== 'number') {
        return { ok: false, error: 'Account session requires a valid userId.' };
      }
      const existing = this.activeKnownUsers.get(identity.userId);
      if (existing && existing !== socket) {
        return { ok: false, error: 'This account is already connected in another session.' };
      }
      this.activeKnownUsers.set(identity.userId, socket);
      return { ok: true };
    }

    const aliasKey = alias.toLowerCase();
    const prevKey = prevIdentity?.alias?.trim().toLowerCase();
    if (prevKey && prevKey !== aliasKey) {
      this.activeGuestAliases.delete(prevKey);
    }

    if (reservedUsernames?.has(aliasKey)) {
      return { ok: false, error: 'That display name is reserved by an account.' };
    }

    if (this.activeGuestAliases.has(aliasKey)) {
      return { ok: false, error: 'That display name is already in use.' };
    }

    this.activeGuestAliases.add(aliasKey);
    return { ok: true };
  }

  releaseSession(socket: TSocket, identity?: Partial<SessionIdentity>): void {
    if (identity?.kind === 'known' && typeof identity.userId === 'number') {
      if (this.activeKnownUsers.get(identity.userId) === socket) {
        this.activeKnownUsers.delete(identity.userId);
      }
    } else if (identity?.alias) {
      this.activeGuestAliases.delete(identity.alias.trim().toLowerCase());
    }
  }

  findHuddleCodeForPlayer(alias: string, kind: PlayerKind, userId?: number): string | null {
    const aliasKey = alias.trim().toLowerCase();
    for (const huddle of this.huddles.values()) {
      const match = huddle.players.some((p) => {
        if (kind === 'known' && typeof userId === 'number' && typeof p.userId === 'number') {
          return p.userId === userId;
        }
        return p.kind === kind && p.alias.trim().toLowerCase() === aliasKey;
      });
      if (match) {
        return huddle.code;
      }
    }
    return null;
  }

  createHuddle(params: {
    alias: string;
    kind: PlayerKind;
    userId?: number;
    visibility: HuddleVisibility;
    name?: string;
    code?: string;
  }): { ok: true; huddle: ServerHuddle } | { ok: false; error: string } {
    const existingCode = this.findHuddleCodeForPlayer(params.alias, params.kind, params.userId);
    if (existingCode) {
      return {
        ok: false,
        error: `You are already in huddle ${existingCode}. Leave it before creating a new huddle.`,
      };
    }

    const code = params.code ?? this.generateUniqueCode();
    const hostPlayer: Player = {
      alias: params.alias,
      kind: params.kind,
      ...(params.kind === 'known' && typeof params.userId === 'number'
        ? { userId: params.userId }
        : {}),
      isHost: true,
      connected: true,
    };

    const huddle: ServerHuddle = {
      code,
      name: params.name?.trim() || `Huddle ${code}`,
      visibility: params.visibility,
      status: 'waiting' as HuddleStatus,
      hostAlias: params.alias,
      players: [hostPlayer],
    };

    this.huddles.set(code, huddle);
    return { ok: true, huddle };
  }

  joinHuddle(params: {
    code: string;
    alias: string;
    kind: PlayerKind;
    userId?: number;
  }): { ok: true; huddle: ServerHuddle } | { ok: false; error: string } {
    const huddle = this.huddles.get(params.code);
    if (!huddle) {
      return { ok: false, error: `Huddle ${params.code} was not found.` };
    }

    const existingCode = this.findHuddleCodeForPlayer(params.alias, params.kind, params.userId);
    if (existingCode && existingCode !== huddle.code) {
      return {
        ok: false,
        error: `You are already in huddle ${existingCode}. Leave it before joining ${huddle.code}.`,
      };
    }

    const existingPlayer = huddle.players.find((p) => {
      if (
        params.kind === 'known' &&
        typeof params.userId === 'number' &&
        typeof p.userId === 'number'
      ) {
        return p.userId === params.userId;
      }
      return (
        p.kind === params.kind && p.alias.trim().toLowerCase() === params.alias.trim().toLowerCase()
      );
    });

    if (existingPlayer) {
      existingPlayer.alias = params.alias;
      existingPlayer.connected = true;
    } else {
      huddle.players.push({
        alias: params.alias,
        kind: params.kind,
        ...(params.kind === 'known' && typeof params.userId === 'number'
          ? { userId: params.userId }
          : {}),
        isHost: huddle.players.length === 0,
        connected: true,
      });
    }

    if (!huddle.players.some((p) => p.isHost) && huddle.players.length > 0) {
      const nextHost = huddle.players.find((p) => p.connected) ?? huddle.players[0];
      nextHost.isHost = true;
    }
    const host = huddle.players.find((p) => p.isHost);
    if (host) {
      huddle.hostAlias = host.alias;
    }

    return { ok: true, huddle };
  }

  removePlayer(
    alias: string,
    kind: PlayerKind,
    userId?: number,
    preferredCode?: string
  ): LeaveHuddleResult {
    const aliasKey = alias.trim().toLowerCase();
    let leftHuddleCode: string | null = null;
    let updatedHuddle: ServerHuddle | null = null;
    let closedHuddleCode: string | null = null;

    const targetHuddles = preferredCode
      ? [this.huddles.get(preferredCode)].filter((h): h is ServerHuddle => Boolean(h))
      : Array.from(this.huddles.values());

    for (const huddle of targetHuddles) {
      const idx = huddle.players.findIndex((p) => {
        if (kind === 'known' && typeof userId === 'number' && typeof p.userId === 'number') {
          return p.userId === userId;
        }
        return p.kind === kind && p.alias.trim().toLowerCase() === aliasKey;
      });

      if (idx === -1) {
        continue;
      }

      const removed = huddle.players[idx];
      huddle.players.splice(idx, 1);
      leftHuddleCode = huddle.code;

      if (huddle.players.length === 0) {
        this.huddles.delete(huddle.code);
        closedHuddleCode = huddle.code;
        break;
      }

      if (removed?.isHost || !huddle.players.some((p) => p.isHost)) {
        for (const p of huddle.players) {
          p.isHost = false;
        }
        const nextHost = huddle.players.find((p) => p.connected) ?? huddle.players[0];
        nextHost.isHost = true;
        huddle.hostAlias = nextHost.alias;
      } else {
        const currentHost = huddle.players.find((p) => p.isHost);
        if (currentHost) {
          huddle.hostAlias = currentHost.alias;
        }
      }

      updatedHuddle = huddle;
      break;
    }

    return { leftHuddleCode, updatedHuddle, closedHuddleCode };
  }
}