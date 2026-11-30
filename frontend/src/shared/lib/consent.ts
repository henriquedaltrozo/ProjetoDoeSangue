/**
 * Versão do termo de consentimento exibido ao doador (a página "Como usamos seus dados"). Vai no
 * cadastro e precisa ser igual a CONSENT_TERM_VERSION do backend
 * (backend/shared/src/domain/consent/consent-term.ts): o backend recusa o cadastro sem a versão ou
 * com outra, para que o registro prove qual termo foi aceito. Ao mudar o texto do termo, mude as duas.
 */
export const CONSENT_TERM_VERSION = '2026-11-18'
