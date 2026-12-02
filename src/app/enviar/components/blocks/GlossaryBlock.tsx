// Este programa é um software livre (Licença AGPLv3)
'use client';

import React from 'react';
import { Block } from '@/app/enviar/schema';
import { useSubmissionStore } from '@/store/useSubmissionStore';

interface GlossaryTerm {
  term?: string;
  definition?: string;
}

export default function GlossaryBlock({ block }: { block: Block; isActive?: boolean }) {
  const { updateBlock } = useSubmissionStore();
  const terms: GlossaryTerm[] = Array.isArray(block.content?.terms)
    ? (block.content.terms as GlossaryTerm[])
    : [{ term: '', definition: '' }];

  const setTerms = (next: GlossaryTerm[]) => {
    updateBlock(block.id, { terms: next });
  };

  return (
    <div className="space-y-3" onClick={(e) => e.stopPropagation()}>
      <div className="flex items-center gap-2 text-brand-red">
        <span className="material-symbols-outlined text-xl">dictionary</span>
        <span className="text-xs font-bukra font-bold uppercase tracking-wider">
          Glossário de Termos Científicos
        </span>
      </div>

      <div className="space-y-2">
        {terms.map((item, idx) => (
          <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
            <input
              type="text"
              value={item.term || ''}
              onChange={(e) =>
                setTerms(terms.map((t, i) => (i === idx ? { ...t, term: e.target.value } : t)))
              }
              placeholder="Termo técnico"
              className="sm:col-span-4 px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-xs font-bold text-white outline-none focus:border-brand-red"
            />
            <input
              type="text"
              value={item.definition || ''}
              onChange={(e) =>
                setTerms(
                  terms.map((t, i) => (i === idx ? { ...t, definition: e.target.value } : t))
                )
              }
              placeholder="Definição simples em 1 frase..."
              className="sm:col-span-7 px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-xs text-gray-200 outline-none focus:border-brand-red"
            />
            <button
              type="button"
              onClick={() => setTerms(terms.filter((_, i) => i !== idx))}
              className="sm:col-span-1 p-1.5 text-gray-400 hover:text-brand-red transition-colors"
              title="Remover termo"
            >
              <span className="material-symbols-outlined text-base">delete</span>
            </button>
          </div>
        ))}
      </div>

      <button
        type="button"
        onClick={() => setTerms([...terms, { term: '', definition: '' }])}
        className="text-xs font-bold text-brand-yellow hover:underline flex items-center gap-1"
      >
        <span className="material-symbols-outlined text-sm">add</span>
        <span>Adicionar termo</span>
      </button>
    </div>
  );
}
