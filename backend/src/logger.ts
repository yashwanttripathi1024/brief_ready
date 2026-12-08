import pino, { type LoggerOptions } from 'pino';
import { randomUUID } from 'node:crypto';

/**
 * Pino logger with aggressive redaction. Per spec we must never log
 * user messages, replies, quotes, prompts, or any text-like payload.
 */
const redactPaths: string[] = [
  'req.body',
  'req.body.original',
  'req.body.text',
  'req.body.reply',
  'req.body.replies',
  'req.body.findings',
  'req.body.prompt',
  'req.body.messages',
  'res.body',
  'authorization',
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  'message',
  'reply',
  'original',
  'text',
  'quote',
  'quotes',
  'prompt',
  'prompts',
  'userText',
  'clientText',
  'input',
  'output',
  '*.text',
  '*.original',
  '*.reply',
  '*.quote',
  '*.prompt',
];

export function buildLoggerOptions(level: pino.LevelWithSilent = 'info'): LoggerOptions {
  return {
    level,
    redact: {
      paths: redactPaths,
      censor: '[redacted]',
    },
    base: { app: 'briefready' },
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: {
      level(label) {
        return { level: label };
      },
    },
  };
}

export function createLogger(level: pino.LevelWithSilent = 'info') {
  return pino(buildLoggerOptions(level));
}

export function newRequestId(): string {
  return randomUUID();
}

/**
 * Strip control characters from any user text. We treat user text as
 * plain text and never as a control sequence.
 */
export function sanitizeText(s: string, max: number): string {
  // eslint-disable-next-line no-control-regex
  const stripped = s.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '');
  return stripped.length > max ? stripped.slice(0, max) : stripped;
}
