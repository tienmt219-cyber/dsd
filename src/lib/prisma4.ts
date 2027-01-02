import { PrismaClient } from "@/generated/prisma/client";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import path from "path";

const globalForPrisma = globalThis as unknown as { prisma4: InstanceType<typeof PrismaClient> };

function createPrismaClient() {
  const dbPath = path.join(process.cwd(), "dev4.db");
  const adapter = new PrismaBetterSqlite3({ url: dbPath });
  return new PrismaClient({ adapter });
}

export const prisma4 = globalForPrisma.prisma4 || createPrismaClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma4 = prisma4;
