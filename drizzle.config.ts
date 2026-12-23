import type { Config } from 'drizzle-kit';

// Schema: src/db/schema.ts. A new migration = npm run db:generate (never edit one a phone has run).
export default {
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'sqlite',
  driver: 'expo',
} satisfies Config;
