const mongoose = require('mongoose');

/**
 * Telemetria de uma apresentação (uma "sessão" do operador).
 *
 * Uma sessão é registrada pelo front-end quando o operador encerra a
 * apresentação. Ela alimenta o Painel da Gestão:
 *  - quantos jornais rodaram com rolagem automática (voz);
 *  - latência média do reconhecimento;
 *  - quantas intervenções manuais foram necessárias (cada uma indica
 *    que o acompanhamento automático falhou ou precisou de correção).
 */
const sessaoSchema = new mongoose.Schema(
  {
    // UUID gerado pelo front-end. Torna o registro idempotente: reenviar a
    // mesma apresentação não cria uma segunda sessão.
    apresentacaoId: {
      type: String,
      required: true,
      unique: true,
      match: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    },

    roteiro: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Roteiro',
      required: true
    },

    // Cópia do título no momento da apresentação (o roteiro pode ser
    // editado ou arquivado depois).
    roteiroTitulo: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160
    },

    registradaPor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Usuario',
      required: true
    },

    iniciadaEm: {
      type: Date,
      required: true
    },

    finalizadaEm: {
      type: Date,
      required: true
    },

    // true se a leitura por voz (rolagem automática) foi usada.
    usouVoz: {
      type: Boolean,
      required: true
    },

    // true se a sessão veio do simulador de fala (demonstração).
    simulada: {
      type: Boolean,
      default: false
    },

    // true se o operador chegou ao fim do roteiro.
    concluida: {
      type: Boolean,
      required: true
    },

    progressoFinal: {
      type: Number,
      required: true,
      min: 0,
      max: 100
    },

    // Ações manuais do operador durante a apresentação
    // (palavra anterior/próxima, clique em palavra, reiniciar).
    intervencoesManuais: {
      type: Number,
      required: true,
      min: 0,
      max: 100000,
      validate: { validator: Number.isInteger, message: 'Valor inteiro obrigatório.' }
    },

    // Média das latências medidas; null se nenhuma amostra foi coletada.
    latenciaMediaMs: {
      type: Number,
      default: null,
      min: 0,
      max: 60000
    },

    amostrasLatencia: {
      type: Number,
      required: true,
      min: 0,
      max: 1000000,
      validate: { validator: Number.isInteger, message: 'Valor inteiro obrigatório.' }
    }
  },
  {
    timestamps: true
  }
);

sessaoSchema.index({ iniciadaEm: -1 });
sessaoSchema.index({ simulada: 1, iniciadaEm: -1 });

module.exports = mongoose.model('Sessao', sessaoSchema);
