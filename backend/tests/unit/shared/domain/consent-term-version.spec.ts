import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONSENT_TERM_VERSION } from '@shared/domain/consent/consent-term';

/**
 * O frontend envia a versão do termo que exibe, e o backend só aceita a vigente: se as duas
 * constantes divergirem, nenhum cadastro passa. Este teste lê a constante do frontend (sem importar
 * o pacote dele) e falha se alguém mudar só um dos lados.
 */
describe('versão do termo de consentimento', () => {
  it('é a mesma no backend e no frontend', () => {
    const arquivo = join(__dirname, '../../../../../frontend/src/shared/lib/consent.ts');
    const match = /CONSENT_TERM_VERSION\s*=\s*'([^']+)'/.exec(readFileSync(arquivo, 'utf8'));
    expect(match?.[1]).toBe(CONSENT_TERM_VERSION);
  });
});
