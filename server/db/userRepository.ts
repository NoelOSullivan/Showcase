import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { createPool, type Pool, type RowDataPacket } from 'mysql2/promise';

export type UserRole = 'player' | 'admin' | 'superAdmin';
export type AccountPlan = 'tier1' | 'teamcraft';

export interface UserRecord {
  id: number;
  username: string;
  displayAlias: string;
  role: UserRole;
  plan: AccountPlan;
  createdAt: Date;
}

interface UserRow extends RowDataPacket {
  id: number;
  username: string;
  display_alias: string;
  password_hash: string;
  role: UserRole;
  plan: AccountPlan;
  created_at: Date;
}

export class RepositoryError extends Error {
  readonly code: 'INVALID_INPUT' | 'USERNAME_TAKEN' | 'INVALID_CREDENTIALS' | 'NOT_FOUND';
  readonly statusCode: number;

  constructor(
    code: RepositoryError['code'],
    message: string,
    statusCode: number
  ) {
    super(message);
    this.name = 'RepositoryError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export function createMySqlPoolFromEnv(): Pool {
  return createPool({
    host: process.env.MYSQL_HOST || '127.0.0.1',
    port: Number(process.env.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER || 'root',
    password: process.env.MYSQL_PASSWORD || '',
    database: process.env.MYSQL_DATABASE || 'huddle',
    waitForConnections: true,
    connectionLimit: Number(process.env.MYSQL_POOL_LIMIT || 10),
    queueLimit: 0,
    charset: 'utf8mb4',
  });
}

function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) {
    return false;
  }
  const [salt, expectedHex] = parts;
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const actualBuf = scryptSync(password, salt, 64);
  if (expectedBuf.length !== actualBuf.length) {
    return false;
  }
  return timingSafeEqual(expectedBuf, actualBuf);
}

function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

function sanitizeAlias(raw: string | undefined, fallbackUsername: string): string {
  const candidate = (raw ?? '').trim();
  return (candidate || fallbackUsername).slice(0, 24);
}

function mapUserRow(row: UserRow): UserRecord {
  return {
    id: Number(row.id),
    username: row.username,
    displayAlias: row.display_alias,
    role: row.role,
    plan: row.plan,
    createdAt: row.created_at,
  };
}

export class UserRepository {
  constructor(private readonly pool: Pool) { }

  async ensureSchema(): Promise<void> {
    await this.pool.execute(`
      CREATE TABLE IF NOT EXISTS users (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        username VARCHAR(32) NOT NULL,
        display_alias VARCHAR(24) NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        role ENUM('player', 'admin', 'superAdmin') NOT NULL DEFAULT 'player',
        plan ENUM('tier1', 'teamcraft') NOT NULL DEFAULT 'tier1',
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uq_users_username (username)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
  }

  async seedSuperAdminFromEnv(): Promise<UserRecord | null> {
    const rawUser = process.env.SUPERADMIN_USERNAME;
    const rawPass = process.env.SUPERADMIN_PASSWORD;
    const rawAlias = process.env.SUPERADMIN_ALIAS;

    const [existing] = await this.pool.execute<UserRow[]>(
      `SELECT id, username, display_alias, password_hash, role, plan, created_at
       FROM users
       WHERE role = 'superAdmin'
       LIMIT 1`
    );

    if (existing.length > 0) {
      return mapUserRow(existing[0]);
    }

    if (!rawUser?.trim() || !rawPass) {
      return null;
    }

    const username = normalizeUsername(rawUser);
    const displayAlias = sanitizeAlias(rawAlias, username);
    const passwordHash = hashPassword(rawPass);

    await this.pool.execute(
      `INSERT INTO users (username, display_alias, password_hash, role, plan)
       VALUES (?, ?, ?, 'superAdmin', 'teamcraft')
       ON DUPLICATE KEY UPDATE
         role = 'superAdmin',
         plan = 'teamcraft',
         password_hash = VALUES(password_hash)`,
      [username, displayAlias, passwordHash]
    );

    const [rows] = await this.pool.execute<UserRow[]>(
      `SELECT id, username, display_alias, password_hash, role, plan, created_at
       FROM users
       WHERE username = ?
       LIMIT 1`,
      [username]
    );

    return rows[0] ? mapUserRow(rows[0]) : null;
  }

  async seedTestAccountsIfMissing(): Promise<void> {
    const accounts: Array<{
      username: string;
      displayAlias: string;
      password: string;
      role: UserRole;
      plan: AccountPlan;
    }> = [
        {
          username: process.env.SEED_TIER1_USERNAME || 'tier1_host',
          displayAlias: 'Tier 1 Host',
          password: process.env.SEED_TIER1_PASSWORD || 'Tier1Pass!',
          role: 'player',
          plan: 'tier1',
        },
        {
          username: process.env.SEED_TEAMCRAFT_USERNAME || 'teamcraft_org',
          displayAlias: 'Teamcraft Org',
          password: process.env.SEED_TEAMCRAFT_PASSWORD || 'TeamcraftPass!',
          role: 'admin',
          plan: 'teamcraft',
        },
      ];

    for (const acc of accounts) {
      const username = normalizeUsername(acc.username);
      const [existing] = await this.pool.execute<UserRow[]>(
        `SELECT id FROM users WHERE username = ? LIMIT 1`,
        [username]
      );
      if (existing.length > 0) {
        continue;
      }

      const passwordHash = hashPassword(acc.password);
      await this.pool.execute(
        `INSERT INTO users (username, display_alias, password_hash, role, plan)
         VALUES (?, ?, ?, ?, ?)`,
        [username, sanitizeAlias(acc.displayAlias, username), passwordHash, acc.role, acc.plan]
      );
    }
  }

  async registerUser(input: {
    username: string;
    password: string;
    displayAlias?: string;
  }): Promise<UserRecord> {
    const username = normalizeUsername(input.username);
    const password = input.password;

    if (!/^[a-z0-9_.-]{3,32}$/.test(username)) {
      throw new RepositoryError(
        'INVALID_INPUT',
        'Username must be 3-32 characters (letters, numbers, ., _, -).',
        400
      );
    }

    if (typeof password !== 'string' || password.length < 6) {
      throw new RepositoryError(
        'INVALID_INPUT',
        'Password must be at least 6 characters.',
        400
      );
    }

    const displayAlias = sanitizeAlias(input.displayAlias, username);
    const passwordHash = hashPassword(password);

    try {
      const [result] = await this.pool.execute(
        `INSERT INTO users (username, display_alias, password_hash, role, plan)
         VALUES (?, ?, ?, 'player', 'tier1')`,
        [username, displayAlias, passwordHash]
      );

      const insertId = Number((result as { insertId: number }).insertId);
      const created = await this.findById(insertId);
      if (!created) {
        throw new RepositoryError('NOT_FOUND', 'Account created but could not be loaded.', 500);
      }
      return created;
    } catch (err: unknown) {
      const mysqlCode = (err as { code?: string })?.code;
      if (mysqlCode === 'ER_DUP_ENTRY') {
        throw new RepositoryError('USERNAME_TAKEN', 'That username is already taken.', 409);
      }
      throw err;
    }
  }

  async authenticateUser(usernameInput: string, passwordInput: string): Promise<UserRecord> {
    const username = normalizeUsername(usernameInput);
    if (!username || !passwordInput) {
      throw new RepositoryError('INVALID_CREDENTIALS', 'Invalid username or password.', 401);
    }

    const [rows] = await this.pool.execute<UserRow[]>(
      `SELECT id, username, display_alias, password_hash, role, plan, created_at
       FROM users
       WHERE username = ?
       LIMIT 1`,
      [username]
    );

    const row = rows[0];
    if (!row || !verifyPassword(passwordInput, row.password_hash)) {
      throw new RepositoryError('INVALID_CREDENTIALS', 'Invalid username or password.', 401);
    }

    return mapUserRow(row);
  }

  async findById(id: number): Promise<UserRecord | null> {
    const [rows] = await this.pool.execute<UserRow[]>(
      `SELECT id, username, display_alias, password_hash, role, plan, created_at
       FROM users
       WHERE id = ?
       LIMIT 1`,
      [id]
    );
    return rows[0] ? mapUserRow(rows[0]) : null;
  }
}