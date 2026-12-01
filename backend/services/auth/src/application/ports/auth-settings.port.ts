export const AUTH_SETTINGS = Symbol('AuthSettings');

export interface AuthSettings {
  /** Validade do refresh token, em sufixo simples (30s, 15m, 1h, 7d). */
  readonly refreshTokenExpiresAt: string;
  /** URL base do frontend, usada no link do e-mail de redefinição. */
  readonly frontendUrl: string;
  /** Há provedor SMTP real configurado? */
  readonly smtpConfigured: boolean;
  /** Rodando em produção (NODE_ENV=production)? Em produção o token de reset nunca volta na resposta. */
  readonly production: boolean;
  /**
   * Só para testes e demonstrações sem e-mail (EXPOSE_RESET_TOKEN=true): sem SMTP e fora de produção,
   * o token de reset volta na resposta da API. Desligado por padrão: quem souber um e-mail não pode
   * trocar a senha da conta só porque o serviço subiu sem NODE_ENV ou sem SMTP.
   */
  readonly exposeResetToken: boolean;
}
