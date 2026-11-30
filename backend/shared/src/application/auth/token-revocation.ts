export const TOKEN_REVOCATION = Symbol('TOKEN_REVOCATION');

/**
 * Segundo a partir do qual os tokens voltam a valer depois de uma revogação em `at`. O `iat` do JWT
 * só tem segundos inteiros, então o instante é arredondado para cima: um token emitido no mesmo
 * segundo da revogação (antes ou depois dela) também é recusado. O custo é que um login feito nesse
 * mesmo segundo precisa ser repetido.
 */
export const revocationSecond = (at: Date): number => Math.ceil(at.getTime() / 1000);

/**
 * Revogação dos tokens de acesso (JWT) de um usuário antes de expirarem: depois de desativar um
 * admin, excluir uma conta ou trocar a senha, os tokens emitidos até ali deixam de valer em todos os
 * serviços, sem esperar os 15 minutos de validade.
 */
export interface TokenRevocation {
  /** Invalida os tokens de acesso do usuário emitidos até `at`. */
  revokeUser(userId: string, at: Date): Promise<void>;
  /**
   * Segundo (como o `iat` do JWT) a partir do qual os tokens do usuário voltam a valer, calculado por
   * `revocationSecond` na última revogação, ou null.
   */
  revokedAtSeconds(userId: string): Promise<number | null>;
}
