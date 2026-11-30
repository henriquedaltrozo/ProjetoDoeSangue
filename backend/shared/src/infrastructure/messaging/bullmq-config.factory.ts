import { ConfigService } from '@nestjs/config';
import { redisConnection } from '../config/redis-connection';

/**
 * Opções de conexão Redis para @nestjs/bullmq (usado tanto pelos produtores
 * de job - scheduling-service - quanto pelo worker consumidor -
 * notification-service).
 */
export function buildBullConnectionOptions(config: ConfigService) {
  return {
    connection: redisConnection(config),
  };
}
