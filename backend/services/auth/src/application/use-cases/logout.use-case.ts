import { CLOCK, Clock } from '@shared/application/ports';
import {
  REFRESH_TOKEN_REPOSITORY,
  RefreshTokenRepository,
} from '../ports/refresh-token.repository';
import { TOKEN_GENERATOR, TokenGenerator } from '../ports/token-generator.port';

/**
 * Encerra a sessão do cookie: revoga o refresh token apresentado. Não depende do token de acesso
 * (que pode já ter vencido): quem tem o refresh token é o dono da sessão.
 */
export class LogoutUseCase {
  static readonly inject = [REFRESH_TOKEN_REPOSITORY, TOKEN_GENERATOR, CLOCK] as const;

  constructor(
    private readonly refreshTokens: RefreshTokenRepository,
    private readonly tokens: TokenGenerator,
    private readonly clock: Clock,
  ) {}

  async execute(refreshToken: string | undefined): Promise<void> {
    if (!refreshToken) return;
    await this.refreshTokens.revokeByHash(this.tokens.hash(refreshToken), this.clock.now());
  }
}
