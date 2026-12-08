import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createLogger } from './logger.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const logger = createLogger(config.LOG_LEVEL);

  const app = await buildApp({ config, logger });

  const closeGracefully = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'shutting down');
    try {
      await app.close();
      process.exit(0);
    } catch (err) {
      logger.error({ err: String(err) }, 'shutdown error');
      process.exit(1);
    }
  };

  process.on('SIGTERM', () => void closeGracefully('SIGTERM'));
  process.on('SIGINT', () => void closeGracefully('SIGINT'));
  process.on('unhandledRejection', (reason) => {
    logger.error(
      { reasonType: reason instanceof Error ? reason.name : typeof reason },
      'unhandled rejection',
    );
  });
  process.on('uncaughtException', (err) => {
    logger.fatal({ errorType: err.name }, 'uncaught exception');
    process.exit(1);
  });

  try {
    await app.listen({ port: config.PORT, host: config.HOST });
    logger.info({ port: config.PORT, host: config.HOST }, 'listening');
  } catch (err) {
    logger.fatal({ err: String(err) }, 'failed to start');
    process.exit(1);
  }
}

void main();
