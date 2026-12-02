const mongoose = require('mongoose');
const Roteiro = require('../models/Roteiro');
const Sessao = require('../models/Sessao');

const FUSO_HORARIO = 'America/Sao_Paulo';
const UM_DIA_MS = 24 * 60 * 60 * 1000;
const DURACAO_MAXIMA_MS = 24 * 60 * 60 * 1000;

const camposPermitidos = [
  'apresentacaoId',
  'roteiroId',
  'iniciadaEm',
  'finalizadaEm',
  'usouVoz',
  'simulada',
  'concluida',
  'progressoFinal',
  'intervencoesManuais',
  'latenciaMediaMs',
  'amostrasLatencia'
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function inteiroEntre(valor, minimo, maximo) {
  return Number.isInteger(valor) && valor >= minimo && valor <= maximo;
}

function lerData(valor) {
  if (typeof valor !== 'string') return null;
  const data = new Date(valor);
  return Number.isNaN(data.getTime()) ? null : data;
}

// Valida o corpo e devolve { erro } ou { dados }.
function validarCorpo(corpo) {
  if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) {
    return { erro: 'Corpo da requisição inválido.' };
  }

  const invalidos = Object.keys(corpo).filter(
    campo => !camposPermitidos.includes(campo)
  );
  if (invalidos.length > 0) {
    return { erro: 'Existem campos não permitidos.', detalhes: invalidos };
  }

  if (typeof corpo.apresentacaoId !== 'string' || !UUID.test(corpo.apresentacaoId)) {
    return { erro: 'apresentacaoId deve ser um UUID.' };
  }

  if (!mongoose.isValidObjectId(corpo.roteiroId)) {
    return { erro: 'roteiroId inválido.' };
  }

  const iniciadaEm = lerData(corpo.iniciadaEm);
  const finalizadaEm = lerData(corpo.finalizadaEm);
  if (!iniciadaEm || !finalizadaEm) {
    return { erro: 'iniciadaEm e finalizadaEm devem ser datas ISO válidas.' };
  }

  const duracao = finalizadaEm.getTime() - iniciadaEm.getTime();
  if (duracao < 0 || duracao > DURACAO_MAXIMA_MS) {
    return { erro: 'Intervalo da sessão inválido.' };
  }

  // Tolerância de 5 minutos para relógios de cliente levemente adiantados.
  if (finalizadaEm.getTime() > Date.now() + 5 * 60 * 1000) {
    return { erro: 'finalizadaEm não pode estar no futuro.' };
  }

  for (const campo of ['usouVoz', 'concluida']) {
    if (typeof corpo[campo] !== 'boolean') {
      return { erro: `${campo} deve ser booleano.` };
    }
  }

  if ('simulada' in corpo && typeof corpo.simulada !== 'boolean') {
    return { erro: 'simulada deve ser booleano.' };
  }

  if (!inteiroEntre(corpo.progressoFinal, 0, 100)) {
    return { erro: 'progressoFinal deve ser inteiro entre 0 e 100.' };
  }

  if (!inteiroEntre(corpo.intervencoesManuais, 0, 100000)) {
    return { erro: 'intervencoesManuais deve ser inteiro não negativo.' };
  }

  if (!inteiroEntre(corpo.amostrasLatencia, 0, 1000000)) {
    return { erro: 'amostrasLatencia deve ser inteiro não negativo.' };
  }

  const latencia = corpo.latenciaMediaMs;
  if (latencia !== null && latencia !== undefined) {
    if (typeof latencia !== 'number' || !Number.isFinite(latencia) || latencia < 0 || latencia > 60000) {
      return { erro: 'latenciaMediaMs deve estar entre 0 e 60000.' };
    }
  }
  if (corpo.amostrasLatencia === 0 && latencia !== null && latencia !== undefined) {
    return { erro: 'latenciaMediaMs exige ao menos uma amostra.' };
  }

  return {
    dados: {
      apresentacaoId: corpo.apresentacaoId.toLowerCase(),
      roteiroId: corpo.roteiroId,
      iniciadaEm,
      finalizadaEm,
      usouVoz: corpo.usouVoz,
      simulada: corpo.simulada === true,
      concluida: corpo.concluida,
      progressoFinal: corpo.progressoFinal,
      intervencoesManuais: corpo.intervencoesManuais,
      latenciaMediaMs:
        corpo.amostrasLatencia > 0 && typeof latencia === 'number'
          ? Math.round(latencia)
          : null,
      amostrasLatencia: corpo.amostrasLatencia
    }
  };
}

async function registrarSessao(req, res) {
  try {
    const { erro, detalhes, dados } = validarCorpo(req.body);

    if (erro) {
      return res.status(400).json({ mensagem: erro, ...(detalhes ? { detalhes } : {}) });
    }

    // O título vem do banco, não do cliente.
    const roteiro = await Roteiro.findById(dados.roteiroId).select('titulo');
    if (!roteiro) {
      return res.status(404).json({ mensagem: 'Roteiro não encontrado.' });
    }

    const { roteiroId, ...resto } = dados;

    const sessao = await Sessao.create({
      ...resto,
      roteiro: roteiro._id,
      roteiroTitulo: roteiro.titulo,
      registradaPor: req.usuario._id
    });

    return res.status(201).json({
      mensagem: 'Sessão registrada com sucesso.',
      sessao
    });
  } catch (erro) {
    if (erro && erro.code === 11000) {
      return res.status(409).json({
        mensagem: 'Esta apresentação já foi registrada.'
      });
    }

    if (erro.name === 'ValidationError' || erro.name === 'CastError') {
      return res.status(400).json({
        mensagem: 'Os dados da sessão são inválidos.',
        detalhes: Object.values(erro.errors || {}).map(item => item.message)
      });
    }

    console.error('Erro ao registrar sessão:', erro.message);

    return res.status(500).json({
      mensagem: 'Erro interno ao registrar a sessão.'
    });
  }
}

// YYYY-MM-DD no fuso de São Paulo.
function chaveDoDia(data) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: FUSO_HORARIO,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(data);
}

async function resumoSessoes(req, res) {
  try {
    const bruto = req.query.dias === undefined ? 7 : Number(req.query.dias);

    if (!Number.isInteger(bruto) || bruto < 1 || bruto > 90) {
      return res.status(400).json({
        mensagem: 'O parâmetro dias deve ser um inteiro entre 1 e 90.'
      });
    }

    const dias = bruto;
    const incluirSimuladas = req.query.simuladas === 'true';
    const agora = Date.now();

    // Rótulos dos dias do período, do mais antigo ao de hoje.
    const chaves = [];
    for (let i = dias - 1; i >= 0; i--) {
      chaves.push(chaveDoDia(new Date(agora - i * UM_DIA_MS)));
    }

    // Margem de um dia; o corte exato é feito pelas chaves acima.
    const filtro = {
      iniciadaEm: { $gte: new Date(agora - (dias + 1) * UM_DIA_MS) }
    };
    if (!incluirSimuladas) filtro.simulada = { $ne: true };

    const grupos = await Sessao.aggregate([
      { $match: filtro },
      {
        $group: {
          _id: {
            $dateToString: {
              format: '%Y-%m-%d',
              date: '$iniciadaEm',
              timezone: FUSO_HORARIO
            }
          },
          sessoes: { $sum: 1 },
          jornaisAutomaticos: { $sum: { $cond: ['$usouVoz', 1, 0] } },
          intervencoesManuais: { $sum: '$intervencoesManuais' },
          amostras: { $sum: '$amostrasLatencia' },
          somaLatencia: {
            $sum: {
              $multiply: [{ $ifNull: ['$latenciaMediaMs', 0] }, '$amostrasLatencia']
            }
          }
        }
      }
    ]);

    const porDia = new Map(grupos.map(grupo => [grupo._id, grupo]));

    const lista = chaves.map(data => {
      const g = porDia.get(data);
      return {
        data,
        sessoes: g ? g.sessoes : 0,
        jornaisAutomaticos: g ? g.jornaisAutomaticos : 0,
        intervencoesManuais: g ? g.intervencoesManuais : 0,
        amostrasLatencia: g ? g.amostras : 0,
        latenciaMediaMs:
          g && g.amostras > 0 ? Math.round(g.somaLatencia / g.amostras) : null
      };
    });

    const soma = (campo) => lista.reduce((total, dia) => total + dia[campo], 0);
    const amostrasPeriodo = soma('amostrasLatencia');
    const somaLatenciaPeriodo = lista.reduce(
      (total, dia) => total + (dia.latenciaMediaMs ?? 0) * dia.amostrasLatencia,
      0
    );

    return res.status(200).json({
      mensagem: 'Resumo gerado com sucesso.',
      fusoHorario: FUSO_HORARIO,
      dias,
      incluiSimuladas: incluirSimuladas,
      hoje: lista[lista.length - 1],
      periodo: {
        sessoes: soma('sessoes'),
        jornaisAutomaticos: soma('jornaisAutomaticos'),
        intervencoesManuais: soma('intervencoesManuais'),
        latenciaMediaMs:
          amostrasPeriodo > 0 ? Math.round(somaLatenciaPeriodo / amostrasPeriodo) : null
      },
      porDia: lista
    });
  } catch (erro) {
    console.error('Erro ao gerar resumo de sessões:', erro.message);

    return res.status(500).json({
      mensagem: 'Erro interno ao gerar o resumo.'
    });
  }
}

module.exports = {
  registrarSessao,
  resumoSessoes,
  validarCorpo
};
