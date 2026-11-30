import type { ConfigService } from '@nestjs/config';

export interface RedisConnection {
  host: string;
  port: number;
  /** Só quando REDIS_PASSWORD está definida (Redis com `requirepass`/ACL). */
  password?: string;
}

/**
 * Endereço e credencial do Redis, iguais para a fila (BullMQ), o cache, a revogação de tokens e o
 * health check. Sem REDIS_PASSWORD, conecta sem senha (o Redis do docker-compose só escuta na rede
 * interna e em 127.0.0.1).
 */
export function redisConnection(config: Pick<ConfigService, 'get'>): RedisConnection {
  const password = config.get<string>('REDIS_PASSWORD');
  return {
    host: config.get<string>('REDIS_HOST', 'localhost') ?? 'localhost',
    port: Number(config.get<number>('REDIS_PORT', 6379) ?? 6379),
    ...(password ? { password } : {}),
  };
}
