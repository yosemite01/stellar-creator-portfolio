import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@/lib/generated/prisma/client';
import { Client } from 'pg';

const baseDatabaseUrl =
  process.env.TEST_DATABASE_URL ||
  'postgresql://postgres:postgres@localhost:5433/test_db';

// global-setup.ts runs `prisma migrate deploy` against the public schema and
// suites run one file at a time, so every suite uses that migrated schema. A
// per-worker schema would be empty: nothing migrates it.
const schemaName = 'public';

let testPrisma: PrismaClient | null = null;

/** Checks the test database is reachable; returns the schema in use. */
export async function initTestSchema(): Promise<string> {
  const client = new Client({ connectionString: baseDatabaseUrl });
  try {
    await client.connect();
    await client.query('SELECT 1');
    return schemaName;
  } finally {
    try {
      await client.end();
    } catch {
      // ignore
    }
  }
}

export function getTestPrismaClient(): PrismaClient {
  if (!testPrisma) {
    // Prisma 7: connect through the pg driver adapter.
    testPrisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: baseDatabaseUrl }),
    });
  }
  return testPrisma;
}

export async function truncateAllTables(prisma: PrismaClient) {
  try {
    const tablenames = await prisma.$queryRaw<Array<{ tablename: string }>>`
      SELECT tablename FROM pg_tables WHERE schemaname = ${schemaName};
    `;

    const tables = tablenames
      .map(({ tablename }) => tablename)
      .filter((name) => name !== '_prisma_migrations');

    for (const table of tables) {
      await prisma.$executeRawUnsafe(`TRUNCATE TABLE "${table}" CASCADE;`);
    }
  } catch (err: any) {
    // If running in environment without live db, warn gently
    console.warn(`[test-db] Truncate skipped: ${err.message}`);
  }
}

export async function disconnectTestDatabase() {
  if (testPrisma) {
    await testPrisma.$disconnect();
    testPrisma = null;
  }
}
