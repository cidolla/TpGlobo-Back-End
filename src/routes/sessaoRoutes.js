const express = require('express');
const { rateLimit } = require('express-rate-limit');

const {
  registrarSessao,
  resumoSessoes
} = require('../controllers/sessaoController');

const {
  autenticar,
  autorizarPerfis
} = require('../middlewares/authMiddleware');

const router = express.Router();

const limitarRegistro = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    mensagem: 'Muitas requisições. Tente novamente em instantes.'
  }
});

/**
 * @swagger
 * tags:
 *   - name: Sessões
 *     description: Telemetria das apresentações, usada pelo Painel da Gestão
 */

/**
 * @swagger
 * /api/sessoes:
 *   post:
 *     summary: Registrar uma apresentação encerrada
 *     description: >
 *       Chamado pelo front-end quando o operador encerra a apresentação.
 *       É idempotente por apresentacaoId (reenvio retorna 409).
 *     tags: [Sessões]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - apresentacaoId
 *               - roteiroId
 *               - iniciadaEm
 *               - finalizadaEm
 *               - usouVoz
 *               - concluida
 *               - progressoFinal
 *               - intervencoesManuais
 *               - amostrasLatencia
 *             properties:
 *               apresentacaoId:
 *                 type: string
 *                 format: uuid
 *               roteiroId:
 *                 type: string
 *                 example: 6ae3e2bb620fc9a9addaae81
 *               iniciadaEm:
 *                 type: string
 *                 format: date-time
 *               finalizadaEm:
 *                 type: string
 *                 format: date-time
 *               usouVoz:
 *                 type: boolean
 *               simulada:
 *                 type: boolean
 *               concluida:
 *                 type: boolean
 *               progressoFinal:
 *                 type: integer
 *                 minimum: 0
 *                 maximum: 100
 *               intervencoesManuais:
 *                 type: integer
 *                 minimum: 0
 *               latenciaMediaMs:
 *                 type: number
 *                 nullable: true
 *               amostrasLatencia:
 *                 type: integer
 *                 minimum: 0
 *     responses:
 *       201:
 *         description: Sessão registrada com sucesso.
 *       400:
 *         description: Dados inválidos.
 *       401:
 *         description: Token não informado ou inválido.
 *       403:
 *         description: Perfil sem permissão.
 *       404:
 *         description: Roteiro não encontrado.
 *       409:
 *         description: Apresentação já registrada.
 *       429:
 *         description: Limite de requisições excedido.
 *       500:
 *         description: Erro interno do servidor.
 */

router.post(
  '/',
  limitarRegistro,
  autenticar,
  autorizarPerfis('admin', 'editor', 'operador'),
  registrarSessao
);

/**
 * @swagger
 * /api/sessoes/resumo:
 *   get:
 *     summary: Resumo diário das apresentações
 *     description: >
 *       Agrega as sessões por dia (fuso America/Sao_Paulo): jornais com
 *       rolagem automática, intervenções manuais e latência média.
 *     tags: [Sessões]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: dias
 *         schema:
 *           type: integer
 *           minimum: 1
 *           maximum: 90
 *           default: 7
 *       - in: query
 *         name: simuladas
 *         description: Inclui sessões do simulador de fala (padrão false).
 *         schema:
 *           type: boolean
 *           default: false
 *     responses:
 *       200:
 *         description: Resumo gerado com sucesso.
 *       400:
 *         description: Parâmetros inválidos.
 *       401:
 *         description: Token não informado ou inválido.
 *       403:
 *         description: Perfil sem permissão.
 *       500:
 *         description: Erro interno do servidor.
 */

router.get(
  '/resumo',
  autenticar,
  autorizarPerfis('admin'),
  resumoSessoes
);

module.exports = router;
