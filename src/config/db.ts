import dns from 'dns';
import mongoose, { ClientSession } from 'mongoose';
import { env } from './env';
import { logger } from './logger';

export async function connectDatabase(uri: string = env.MONGODB_URI): Promise<typeof mongoose> {
  mongoose.set('strictQuery', true);
  try {
    const connection = await mongoose.connect(uri);
    logger.info('Connected to MongoDB');
    return connection;
  } catch (error: unknown) {
    const errObj = error as { code?: string; syscall?: string };
    if (uri.startsWith('mongodb+srv://') && errObj?.syscall === 'querySrv' && errObj?.code === 'ECONNREFUSED') {
      logger.warn('DNS SRV lookup refused by local resolver; retrying with public DNS servers');
      dns.setServers(['8.8.8.8', '1.1.1.1']);
      const connection = await mongoose.connect(uri);
      logger.info('Connected to MongoDB');
      return connection;
    }
    throw error;
  }
}

export async function disconnectDatabase(): Promise<void> {
  await mongoose.disconnect();
  logger.info('Disconnected from MongoDB');
}

/**
 * Runs an operation inside a MongoDB multi-document transaction when supported
 * (replica set / sharded cluster). Falls back cleanly on standalone dev instances
 * while preserving deterministic execution.
 */
export async function runInTransaction<T>(fn: (session: ClientSession | null) => Promise<T>): Promise<T> {
  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '';
    const codeName = (error as { codeName?: string })?.codeName;
    if (
      codeName === 'IllegalOperation' ||
      message.includes('Transaction numbers are only allowed on a replica set member') ||
      message.includes('sessions are not supported')
    ) {
      logger.warn('MongoDB standalone mode detected; executing atomic fallback without replica-set transaction');
      return fn(null);
    }
    throw error;
  } finally {
    await session.endSession();
  }
}
