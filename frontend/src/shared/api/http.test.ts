import axios from 'axios'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { extractErrorMessage, renewSession, withSessionLock } from './http'

function fakeAxiosError(data: unknown, status = 400) {
  return { isAxiosError: true, response: { status, data } }
}

describe('extractErrorMessage', () => {
  it('retorna a mensagem quando é uma string', () => {
    const error = fakeAxiosError({ message: 'CPF já cadastrado.' })
    expect(extractErrorMessage(error)).toBe('CPF já cadastrado.')
  })

  it('junta as mensagens quando é um array (erros de validação do class-validator)', () => {
    const error = fakeAxiosError({ message: ['Campo obrigatório.', 'CPF inválido.'] })
    expect(extractErrorMessage(error)).toBe('Campo obrigatório. CPF inválido.')
  })

  it('retorna o fallback quando não é um erro do axios', () => {
    expect(extractErrorMessage(new Error('erro genérico'))).toBe('Algo deu errado. Tente novamente.')
  })

  it('aceita um fallback customizado', () => {
    expect(extractErrorMessage(new Error('x'), 'Não foi possível salvar.')).toBe('Não foi possível salvar.')
  })

  it('retorna o fallback quando a resposta não tem uma mensagem utilizável', () => {
    const error = fakeAxiosError({})
    expect(extractErrorMessage(error)).toBe('Algo deu errado. Tente novamente.')
  })

  it('erro interno (5xx) nunca mostra o texto do servidor', () => {
    const error = fakeAxiosError({ message: 'Internal server error' }, 500)
    expect(extractErrorMessage(error, 'Não foi possível agendar.')).toBe('Não foi possível agendar.')
  })

  it('excesso de tentativas (429) vira uma mensagem em português', () => {
    const error = fakeAxiosError({ message: 'ThrottlerException: Too Many Requests' }, 429)
    expect(extractErrorMessage(error)).toMatch(/Muitas tentativas/)
  })

  it('sem resposta do servidor, avisa sobre a conexão', () => {
    expect(extractErrorMessage({ isAxiosError: true })).toMatch(/conectar ao servidor/)
  })

  it('mensagens padrão do framework (em inglês) não chegam ao usuário', () => {
    expect(extractErrorMessage(fakeAxiosError({ message: 'Unauthorized' }, 401))).toBe(
      'Sua sessão expirou. Entre de novo.',
    )
    expect(extractErrorMessage(fakeAxiosError({ message: 'Forbidden resource' }, 403))).toBe(
      'Você não tem permissão para fazer isso.',
    )
    expect(extractErrorMessage(fakeAxiosError({ message: ['property x should not exist'] }), 'Dados inválidos.')).toBe(
      'Dados inválidos.',
    )
  })
})

describe('renovação da sessão entre abas', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  /** Trava exclusiva como a do navegador: uma operação por vez, na ordem de chegada. */
  function fakeLocks() {
    let last: Promise<unknown> = Promise.resolve()
    return {
      request: vi.fn((_name: string, operation: () => Promise<unknown>) => {
        const run = last.then(operation)
        last = run.catch(() => undefined)
        return run
      }),
    }
  }

  it('executa uma operação por vez com a trava do navegador', async () => {
    const locks = fakeLocks()
    vi.stubGlobal('navigator', { locks })
    const order: string[] = []
    const operation = (name: string) => async () => {
      order.push(`${name} começa`)
      await new Promise((resolve) => setTimeout(resolve, 5))
      order.push(`${name} termina`)
    }

    await Promise.all([withSessionLock(operation('aba 1')), withSessionLock(operation('aba 2'))])

    expect(order).toEqual(['aba 1 começa', 'aba 1 termina', 'aba 2 começa', 'aba 2 termina'])
  })

  it('sem suporte à trava, executa direto', async () => {
    vi.stubGlobal('navigator', {})
    await expect(withSessionLock(async () => 'ok')).resolves.toBe('ok')
  })

  it('renewSession usa a trava', async () => {
    const locks = fakeLocks()
    vi.stubGlobal('navigator', { locks })
    vi.spyOn(axios, 'post').mockResolvedValue({ data: { accessToken: 'novo', user: null } })

    await expect(renewSession()).resolves.toBe('novo')
    expect(locks.request).toHaveBeenCalledTimes(1)
  })
})
