const fs = require('node:fs');
const path = require('node:path');
const { gravar } = require('./lib-norma');

const abrir = (nome) => {
  const arquivo = path.join(__dirname, nome);
  return fs.existsSync(arquivo) ? JSON.parse(fs.readFileSync(arquivo, 'utf8')) : null;
};

const status = (criterios) => {
  const atendidos = criterios.filter((c) => c.ok).length;
  if (atendidos === criterios.length) return 'sustentada';
  return atendidos > 0 ? 'parcialmente sustentada' : 'não sustentada';
};

function avaliarH4(execucoes, capacidade) {
  const simultaneas = execucoes.filter((e) => e.mode === 'simultaneo');
  const soma = (f) => simultaneas.reduce((t, e) => t + f(e), 0);
  const solicitados = soma((e) => e.n);
  const confirmados = soma((e) => e.eligConfirmed);
  const esperadas = 2 * solicitados;
  const duplicadas = soma((e) => e.dup);
  const recebidas = soma((e) => e.totalMails) - duplicadas;
  const perdidas = esperadas - recebidas;
  return {
    criterios: [
      { nome: 'todos os agendamentos simultâneos confirmados', valor: `${confirmados} de ${solicitados} (${simultaneas.length} execuções)`, ok: confirmados === solicitados },
      { nome: 'capacidade da unidade nunca excedida', valor: `${capacidade.aceitas} aceitas e ${capacidade.recusadas} recusadas para ${capacidade.capacidade} vagas`, ok: capacidade.sustentado },
      { nome: 'nenhuma mensagem perdida ou duplicada', valor: `${recebidas} de ${esperadas}; ${perdidas} perdas, ${duplicadas} duplicadas`, ok: perdidas === 0 && duplicadas === 0 },
    ],
    detalhe: { execucoes: simultaneas.length, solicitados, confirmados, mensagensEsperadas: esperadas, mensagensRecebidas: recebidas, duplicadas, perdidas },
  };
}

function main() {
  const h1 = abrir('resultados-h1.json');
  const h2 = abrir('resultados-h2.json');
  const h3 = abrir('resultados-h3.json');
  const padrao = abrir('resultados-h4-limite-padrao.json');
  const capacidade = abrir('resultados-capacidade.json');
  const h5 = abrir('resultados-h5.json');
  const faltando = Object.entries({ h1, h2, h3, 'h4-limite-padrao': padrao, capacidade, h5 })
    .filter(([, v]) => !v)
    .map(([k]) => k);
  if (faltando.length) {
    console.error(`Faltam resultados: ${faltando.join(', ')}. Veja o README.md desta pasta.`);
    process.exit(2);
  }

  const hipoteses = [];

  hipoteses.push({
    id: 'H1',
    criterios: [{ nome: `cobertura da norma >= ${h1.limiarPercentual}%`, valor: `${h1.implementados} de ${h1.requisitos} (${h1.coberturaPercentual}%); ${h1.parciais} parcial`, ok: h1.sustentada }],
  });
  hipoteses.push({
    id: 'H2',
    criterios: [{ nome: '100% de classificações corretas nos casos da norma', valor: `${h2.aprovados} de ${h2.casos} (${h2.execucoes.length} execuções)`, ok: h2.sustentada }],
  });
  hipoteses.push({
    id: 'H3',
    criterios: [
      { nome: 'menos etapas manuais antes da coleta', valor: `${h3.manuaisProcessoAtual} para ${h3.manuaisComSistema}`, ok: h3.menosEtapasManuais },
      { nome: 'verificações implementadas de H1 antes da ida ao hemocentro', valor: h3.verificacoesH1AntesDaIda ? 'todas' : `faltam ${h3.requisitosH1SemEtapa.join(', ')}`, ok: h3.verificacoesH1AntesDaIda },
    ],
  });

  hipoteses.push({ id: 'H4', ...avaliarH4(padrao, capacidade) });

  const limitacoes = h5.filter((i) => /limitação declarada/i.test(i.item));
  const reprovados = h5.filter((i) => !i.ok);
  hipoteses.push({
    id: 'H5',
    criterios: [
      { nome: 'todos os itens da lista de verificação executados com o resultado esperado', valor: `${h5.length - reprovados.length} de ${h5.length}`, ok: reprovados.length === 0 },
      { nome: 'nenhuma limitação conhecida confirmada pelos itens', valor: limitacoes.length ? limitacoes.map((l) => l.item).join('; ') : 'nenhuma', ok: limitacoes.length === 0 },
    ],
  });

  const saida = hipoteses.map((h) => ({ ...h, situacao: status(h.criterios) }));
  gravar('resultados-sintese.json', { geradoEm: new Date().toISOString(), hipoteses: saida });

  for (const h of saida) {
    console.log(`\n${h.id}: ${h.situacao.toUpperCase()}`);
    for (const c of h.criterios) console.log(`  [${c.ok ? 'x' : ' '}] ${c.nome}: ${c.valor}`);
  }
}

main();
