// Este programa é um software livre (Licença AGPLv3)
import type { Block, BlockType } from '@/app/enviar/schema';

/**
 * Canais suportados nas sugestões pedagógicas do `/enviar`.
 * Os canais ativos na UI do `/enviar` são `'fluxo'` e `'arte'` (`'logs'` é mantido por retrocompatibilidade).
 */
export type StudioHubChannel = 'fluxo' | 'arte' | 'logs';

export interface PedagogicalSuggestionItem {
  blockType: BlockType;
  title: string;
  promptQuestion: string;
  whyItMatters: string;
  icon: string;
  channelRelevance: 'high' | 'medium' | 'optional';
  defaultContent: Record<string, unknown>;
}

const BLUEPRINTS: readonly PedagogicalSuggestionItem[] = [
  {
    blockType: 'reflection',
    title: 'Balão de Reflexão',
    promptQuestion: 'Que pergunta aberta faz o leitor conectar o tema com a própria vida?',
    whyItMatters: 'Convida o público a participar ativamente em vez de apenas ler passivamente.',
    icon: 'psychology',
    channelRelevance: 'high',
    defaultContent: { question: '', questionType: 'discursive', options: [] },
  },
  {
    blockType: 'context_social',
    title: 'Contexto Social',
    promptQuestion: 'Como este tema aparece no cotidiano e impacta pessoas reais hoje?',
    whyItMatters: 'Mostra relevância concreta e aproxima ciência e sociedade.',
    icon: 'groups',
    channelRelevance: 'high',
    defaultContent: { text: '' },
  },
  {
    blockType: 'context_history',
    title: 'Contexto Histórico',
    promptQuestion: 'Que descoberta, época ou cientista ajuda a contar a origem deste tema?',
    whyItMatters: 'Desmistifica a ciência como algo pronto e mostra sua construção humana.',
    icon: 'history_edu',
    channelRelevance: 'high',
    defaultContent: { text: '' },
  },
  {
    blockType: 'context_object_world',
    title: 'Objeto → Mundo',
    promptQuestion: 'Como descobertas sobre este tema transformam tecnologias ou nossa visão de mundo?',
    whyItMatters: 'Ajuda o leitor a perceber o alcance prático e conceitual da descoberta.',
    icon: 'public',
    channelRelevance: 'high',
    defaultContent: { text: '' },
  },
  {
    blockType: 'context_world_object',
    title: 'Mundo → Objeto',
    promptQuestion: 'Como o ambiente ou restrições reais moldam este fenômeno ou experimento?',
    whyItMatters: 'Explica por que o fenômeno funciona assim no mundo real, fora do caso idealizado.',
    icon: 'travel_explore',
    channelRelevance: 'medium',
    defaultContent: { text: '' },
  },
  {
    blockType: 'context_political',
    title: 'Contexto Político',
    promptQuestion: 'Há políticas públicas, ética ou financiamento científico ligados a este assunto?',
    whyItMatters: 'Estimula pensamento crítico sobre o papel público da ciência.',
    icon: 'gavel',
    channelRelevance: 'medium',
    defaultContent: { text: '' },
  },
  {
    blockType: 'quiz',
    title: 'Quiz Rápido',
    promptQuestion: 'Consegue criar 1 pergunta de múltipla escolha para testar a intuição do leitor?',
    whyItMatters: 'Aumenta o engajamento e consolida o conceito principal em segundos.',
    icon: 'quiz',
    channelRelevance: 'high',
    defaultContent: {
      question: '',
      questionType: 'multiple_choice',
      options: ['', ''],
      correctAnswer: 0,
    },
  },
  {
    blockType: 'glossary',
    title: 'Glossário de Termos',
    promptQuestion: 'Existe algum termo técnico que valha explicar em 1 frase simples?',
    whyItMatters: 'Remove barreiras de vocabulário para leitores leigos sem perder precisão.',
    icon: 'dictionary',
    channelRelevance: 'medium',
    defaultContent: { terms: [{ term: '', definition: '' }] },
  },
  {
    blockType: 'reference',
    title: 'Referências Científicas',
    promptQuestion: 'Quais artigos, livros ou links confiáveis sustentam esta publicação?',
    whyItMatters: 'Garante verificabilidade e oferece caminhos de aprofundamento.',
    icon: 'menu_book',
    channelRelevance: 'high',
    defaultContent: { text: '' },
  },
];

function isBlockContentFilled(block: Block): boolean {
  const c = (block.content || {}) as Record<string, unknown>;
  switch (block.type) {
    case 'text':
    case 'notes':
    case 'reference':
    case 'context_history':
    case 'context_social':
    case 'context_political':
    case 'context_world_object':
    case 'context_object_world':
      return String(c.text || '').trim().length > 0;
    case 'reflection':
    case 'quiz':
      return String(c.question || '').trim().length > 0;
    case 'glossary':
      return (
        Array.isArray(c.terms) &&
        c.terms.some((t) => t && String((t as Record<string, unknown>).term || '').trim().length > 0)
      );
    default:
      return true;
  }
}

/**
 * Espelho da gaveta "Sugestões pedagógicas" do Studio (`hub-methodology-kit.ts`)
 * para uso direto no `/enviar` do HUB LabDiv.
 */
export function getEnviarPedagogicalSuggestions(
  blocks: readonly Block[],
  channel: StudioHubChannel = 'fluxo'
): PedagogicalSuggestionItem[] {
  const filledTypes = new Set<BlockType>();
  for (const b of blocks) {
    if (isBlockContentFilled(b)) {
      filledTypes.add(b.type);
    }
  }

  return BLUEPRINTS.filter((bp) => !filledTypes.has(bp.blockType)).map((bp) => {
    if (channel === 'arte' && (bp.blockType === 'quiz' || bp.blockType === 'glossary')) {
      return { ...bp, channelRelevance: 'optional' as const };
    }
    if (channel === 'logs' && bp.blockType === 'context_history') {
      return { ...bp, channelRelevance: 'optional' as const };
    }
    // Canal 'fluxo' (padrão) mantém as relevâncias pedagógicas originais de cada blueprint
    return bp;
  });
}
