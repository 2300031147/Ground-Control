import pino, { type Logger } from 'pino';

export interface LoggerOptions {
  level?: 'trace' | 'debug' | 'info' | 'warn' | 'error' | 'fatal' | 'silent';
  name?: string;
}

export function createLogger(options: LoggerOptions = {}): Logger {
  return pino({
    name: options.name ?? 'gcs-engine',
    level: options.level ?? 'info',
    redact: {
      paths: ['signingKey', '*.signingKey', 'secret', '*.secret', 'token', '*.token'],
      censor: '[REDACTED]',
    },
  });
}
