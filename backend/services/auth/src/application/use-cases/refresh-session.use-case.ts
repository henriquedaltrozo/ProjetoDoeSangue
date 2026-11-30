import { TOKEN_REVOCATION, type TokenRevocation } from '@shared/application/auth';
import { CLOCK, Clock, LOGGER, type LoggerPort } from '@shared/application/ports';
import { AuthResult } from '../dto/user.output';
import { NotAuthenticatedError } from '../errors/application.errors';
import {
  REFRESH_TOKEN_REPOSITORY,
  RefreshTokenRepository,
} from '../ports/refresh-token.repository';
import { TOKEN_GENERATOR, TokenGenerator } from '../ports/token-generator.port';
import { USER_REPOSITORY, UserRepository } from '../ports/user.repository';
import { SessionIssuer } from '../services/session-issuer';

const MESSAGE = 'Refresh token inválido ou expirado.';

/**
 * Rotaciona o refresh token: revoga o apresentado (de forma atômica, então só uma requisição
 * concorrente vence) e emite um novo par. Reapresentar um token já revogado indica que ele vazou:
 * todas as sessões do usuário são encerradas, sem tolerância (os tokens são apagados, então o mesmo
 * token reapresentado depois não dispara isso de novo). O frontend faz uma única renovação por vez,
 * inclusive entre abas do mesmo navegador (trava em `withSessionLock`).
 */
export class RefreshSessionUseCase {
  static readonly inject = [
    USER_REPOSITORY,
    REFRESH_TOKEN_REPOSITORY,
    TOKEN_GENERATOR,
    CLOCK,
    SessionIssuer,
    LOGGER,
    TOKEN_REVOCATION,
  ] as const;

  constructor(
    private readonly users: UserRepository,
    private readonly refreshTokens: RefreshTokenRepository,
    private readonly tokens: TokenGenerator,
    private readonly clock: Clock,
    private readonly sessions: SessionIssuer,
    private readonly logger: LoggerPort,
    private readonly revocation: TokenRevocation,
  ) {}

  async execute(refreshToken: string): Promise<AuthResult> {
    const now = this.clock.now();
    const stored = await this.refreshTokens.findByHash(this.tokens.hash(refreshToken));
    if (!stored) {
      throw new NotAuthenticatedError(MESSAGE);
    }

    if (stored.revokedAt) {
      await this.refreshTokens.deleteUserTokens(stored.userId);
      await this.revocation.revokeUser(stored.userId, now);
      this.logger.warn(
        `Reuso de refresh token revogado (usuário ${stored.userId}): todas as sessões foram encerradas.`,
      );
      throw new NotAuthenticatedError(MESSAGE);
    }

    if (!stored.isValid(now)) {
      throw new NotAuthenticatedError(MESSAGE);
    }

    const user = await this.users.findById(stored.userId);
    if (!user?.active) {
      throw new NotAuthenticatedError(MESSAGE);
    }

    if (!(await this.refreshTokens.revokeIfActive(stored.id, now))) {
      throw new NotAuthenticatedError(MESSAGE);
    }

    return this.sessions.issue(user);
  }
}
