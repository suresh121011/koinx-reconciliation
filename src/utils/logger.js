const pino = require('pino');

const isDev = (process.env.NODE_ENV || 'development') !== 'production';
const level = process.env.LOG_LEVEL || (isDev ? 'info' : 'info');

const logger = pino({
  level,
  base: undefined,
  timestamp: pino.stdTimeFunctions.isoTime,
  ...(isDev && {
    transport: {
      target: 'pino-pretty',
      options: { colorize: true, translateTime: 'SYS:HH:MM:ss.l', ignore: 'pid,hostname' },
    },
  }),
});

module.exports = logger;
