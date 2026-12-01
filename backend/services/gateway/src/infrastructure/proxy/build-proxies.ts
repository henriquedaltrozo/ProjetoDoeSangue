import { ConfigService } from '@nestjs/config';
import { INestApplication } from '@nestjs/common';
import { createProxyMiddleware } from 'http-proxy-middleware';
import { blockInternalRoutes } from './internal-routes';
import { PROXY_ROUTES } from './proxy-routes';

/** Tempo máximo de espera pela resposta do serviço de destino (e pelo envio do corpo do cliente). */
export const PROXY_TIMEOUT_MS = 30_000;

/**
 * Adaptador de saída do gateway: monta um reverse proxy (http-proxy-middleware) para cada rota
 * da tabela de roteamento (ver proxy-routes.ts).
 */
export function buildProxies(app: INestApplication, config: ConfigService): void {
  app.use(blockInternalRoutes);
  for (const route of PROXY_ROUTES) {
    const target = config.getOrThrow<string>(route.targetEnvVar);
    app.use(
      route.prefix,
      createProxyMiddleware({
        target,
        changeOrigin: true,
        xfwd: true,
        proxyTimeout: PROXY_TIMEOUT_MS,
        timeout: PROXY_TIMEOUT_MS,
        pathRewrite: (path) => `${route.prefix}${path}`,
      }),
    );
  }
}
