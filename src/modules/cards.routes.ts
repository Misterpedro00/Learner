import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { cards, decks, subjects } from '../db/schema.ts';
import { requireAuth, type AuthRequest } from '../middlewares/auth.ts';
import { getOrCreateUser, recordLearningEvent } from '../repositories/user.repository.ts';
import { parseBulkCardsInput } from '../services/import.service.ts';
import { escapeHtml, formatDatePt, stateLabelPt } from '../shared/html.ts';
import { clampInt, clampString, parsePositiveInt } from '../shared/validation.ts';
import { pageMetaMarker, renderAlertBanner, renderEmptyState } from '../views/components.ts';
import { renderDeckDetailView } from './subjects.routes.ts';

export const cardsRouter = Router();

async function renderCardsCreatorView(options: {
  userId: number;
  selectedDeckId?: number | null;
  activeTab?: 'single' | 'import';
  bannerHtml?: string;
  previewHtml?: string;
  rawImportText?: string;
}): Promise<string> {
  const [userSubjects, userDecks, recentCards] = await Promise.all([
    db.select().from(subjects).where(eq(subjects.userId, options.userId)),
    db
      .select()
      .from(decks)
      .where(eq(decks.userId, options.userId))
      .orderBy(desc(decks.createdAt)),
    db
      .select()
      .from(cards)
      .where(eq(cards.userId, options.userId))
      .orderBy(desc(cards.createdAt))
      .limit(8),
  ]);

  if (userDecks.length === 0) {
    return `
      ${pageMetaMarker('create-cards', 'Criar e Importar Cartões', 'Criação Rápida')}
      ${options.bannerHtml ?? ''}
      ${renderEmptyState({
        title: 'Crie um baralho antes de adicionar cartões',
        description:
          'Cada cartão precisa pertencer a um baralho. Vá até Matérias e Baralhos para criar seu primeiro baralho em segundos.',
        actionLabel: 'Criar Matéria e Baralho',
        actionUrl: '/app/subjects',
      })}
    `;
  }

  const subjectMap = new Map(userSubjects.map((s) => [s.id, s.name]));
  const deckMap = new Map(userDecks.map((d) => [d.id, d.name]));
  const selectedDeckId =
    options.selectedDeckId && deckMap.has(options.selectedDeckId)
      ? options.selectedDeckId
      : userDecks[0].id;

  const deckOptionsHtml = userDecks
    .map((d) => {
      const subjName = subjectMap.get(d.subjectId);
      const label = subjName ? `${subjName} — ${d.name}` : d.name;
      return `<option value="${d.id}" ${d.id === selectedDeckId ? 'selected' : ''}>${escapeHtml(label)}</option>`;
    })
    .join('');

  const activeTab = options.activeTab ?? 'single';

  const recentCardsHtml =
    recentCards.length > 0
      ? recentCards
          .map(
            (c) => `
        <div class="py-3 border-t border-[#202B32] first:border-t-0 flex items-start justify-between gap-3">
          <div class="min-w-0">
            <p class="text-sm text-[#F1F5F4] truncate">${escapeHtml(c.front)}</p>
            <p class="text-xs text-[#A8B3B0] truncate mt-0.5">${escapeHtml(c.back)}</p>
            <p class="text-xs text-[#6E7D7B] mt-1">${escapeHtml(deckMap.get(c.deckId) ?? 'Baralho')}</p>
          </div>
          <button
            type="button"
            hx-get="/app/decks/${c.deckId}"
            hx-target="#main-viewport"
            hx-swap="innerHTML"
            class="text-xs text-[#19C98B] hover:underline shrink-0"
          >
            Ver
          </button>
        </div>
      `,
          )
          .join('')
      : `<p class="text-sm text-[#A8B3B0]">Os cartões que você salvar aparecerão aqui imediatamente.</p>`;

  return `
    ${pageMetaMarker('create-cards', 'Criar e Importar Cartões', 'Fluxo Rápido de Captura')}
    ${options.bannerHtml ?? ''}

    <div class="flex flex-wrap items-center justify-between gap-4 mb-6">
      <div class="inline-flex items-center gap-1 p-1 rounded-lg bg-[#0E151B] border border-[#202B32]">
        <button
          type="button"
          hx-get="/app/cards/new?tab=single&deckId=${selectedDeckId}"
          hx-target="#main-viewport"
          hx-swap="innerHTML"
          class="px-4 py-1.5 rounded-md text-xs font-medium transition-colors ${activeTab === 'single' ? 'bg-[#141E25] text-[#F1F5F4]' : 'text-[#A8B3B0] hover:text-[#F1F5F4]'}"
        >
          Criação Contínua
        </button>
        <button
          type="button"
          hx-get="/app/cards/new?tab=import&deckId=${selectedDeckId}"
          hx-target="#main-viewport"
          hx-swap="innerHTML"
          class="px-4 py-1.5 rounded-md text-xs font-medium transition-colors ${activeTab === 'import' ? 'bg-[#141E25] text-[#F1F5F4]' : 'text-[#A8B3B0] hover:text-[#F1F5F4]'}"
        >
          Importar CSV / Texto
        </button>
      </div>

      <button
        type="button"
        hx-get="/app/study?deckId=${selectedDeckId}"
        hx-target="#main-viewport"
        hx-swap="innerHTML"
        class="px-3.5 py-2 rounded-lg border border-[#19C98B]/40 bg-[#19C98B]/10 text-xs font-medium text-[#19C98B] hover:bg-[#19C98B]/20 transition-colors"
      >
        Estudar Baralho Selecionado
      </button>
    </div>

    <div class="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
      <div class="lg:col-span-2 space-y-6">
        ${
          activeTab === 'single'
            ? `
          <div class="lh-card p-6">
            <h2 class="font-serif text-lg font-semibold text-[#F1F5F4]">Criação Rápida e Contínua</h2>
            <p class="mt-1 text-sm text-[#A8B3B0]">
              Salve um cartão e o formulário é limpo automaticamente para o próximo, mantendo o baralho selecionado.
            </p>

            <form hx-post="/app/cards" hx-target="#main-viewport" hx-swap="innerHTML" class="mt-5 space-y-4">
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label for="deckId" class="block text-xs font-medium text-[#A8B3B0] mb-1.5">Baralho</label>
                  <select id="deckId" name="deckId" required class="lh-input w-full px-3.5 py-2.5 text-sm">
                    ${deckOptionsHtml}
                  </select>
                </div>
                <div>
                  <label for="subtopic" class="block text-xs font-medium text-[#A8B3B0] mb-1.5">Subassunto (opcional)</label>
                  <input id="subtopic" name="subtopic" type="text" maxlength="80" placeholder="Ex.: Termodinâmica" class="lh-input w-full px-3.5 py-2.5 text-sm" />
                </div>
              </div>

              <div>
                <label for="front" class="block text-xs font-medium text-[#A8B3B0] mb-1.5">Pergunta (Frente do Cartão)</label>
                <textarea
                  id="front"
                  name="front"
                  required
                  rows="3"
                  maxlength="2000"
                  autofocus
                  placeholder="Formule uma pergunta objetiva para estimular a recuperação ativa..."
                  class="lh-input w-full px-3.5 py-2.5 text-sm"
                ></textarea>
              </div>

              <div>
                <label for="back" class="block text-xs font-medium text-[#A8B3B0] mb-1.5">Resposta (Verso do Cartão)</label>
                <textarea
                  id="back"
                  name="back"
                  required
                  rows="3"
                  maxlength="4000"
                  placeholder="Resposta clara e direta..."
                  class="lh-input w-full px-3.5 py-2.5 text-sm"
                ></textarea>
              </div>

              <div>
                <label for="notes" class="block text-xs font-medium text-[#A8B3B0] mb-1.5">Informações complementares / Dica (opcional)</label>
                <input
                  id="notes"
                  name="notes"
                  type="text"
                  maxlength="600"
                  placeholder="Exemplo, fórmula ou contexto adicional exibido após revelar"
                  class="lh-input w-full px-3.5 py-2.5 text-sm"
                />
              </div>

              <div class="pt-2 flex flex-wrap items-center justify-between gap-3">
                <span class="text-xs text-[#6E7D7B]">Você já pode começar a estudar a qualquer momento, mesmo com poucos cartões.</span>
                <button
                  type="submit"
                  class="px-5 py-2.5 rounded-lg bg-[#19C98B] text-[#080D12] text-sm font-semibold hover:bg-[#18B6A4] transition-colors"
                >
                  Salvar e Criar Próximo
                </button>
              </div>
            </form>
          </div>
        `
            : `
          <div class="lh-card p-6">
            <h2 class="font-serif text-lg font-semibold text-[#F1F5F4]">Importação em Massa (CSV ou Texto Estruturado)</h2>
            <p class="mt-1 text-sm text-[#A8B3B0]">
              Cole pares separados por vírgula, ponto e vírgula, tabulação, <span class="font-mono text-[#F1F5F4]">::</span> ou blocos <span class="font-mono text-[#F1F5F4]">P:</span> / <span class="font-mono text-[#F1F5F4]">R:</span>. Nada será salvo sem sua revisão.
            </p>

            <form hx-post="/app/cards/import/preview" hx-target="#main-viewport" hx-swap="innerHTML" class="mt-5 space-y-4">
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                <div>
                  <label for="importDeckId" class="block text-xs font-medium text-[#A8B3B0] mb-1.5">Baralho de destino</label>
                  <select id="importDeckId" name="deckId" required class="lh-input w-full px-3.5 py-2.5 text-sm">
                    ${deckOptionsHtml}
                  </select>
                </div>
                <div>
                  <label for="csv-file-input" class="block text-xs font-medium text-[#A8B3B0] mb-1.5">Ou carregar arquivo (.csv / .txt)</label>
                  <input
                    id="csv-file-input"
                    type="file"
                    accept=".csv,.txt,text/csv,text/plain"
                    class="block w-full text-xs text-[#A8B3B0] file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border file:border-[#202B32] file:bg-[#141E25] file:text-xs file:font-medium file:text-[#F1F5F4] hover:file:bg-[#1B2831]"
                  />
                </div>
              </div>

              <div>
                <label for="rawText" class="block text-xs font-medium text-[#A8B3B0] mb-1.5">Conteúdo para pré-visualização</label>
                <textarea
                  id="rawText"
                  name="rawText"
                  required
                  rows="7"
                  maxlength="80000"
                  placeholder="Exemplo CSV:&#10;O que mede a 1ª Lei de Newton?;Inércia dos corpos&#10;Qual a fórmula da velocidade média?;v = Δs / Δt&#10;&#10;Ou formato P:/R::&#10;P: O que é mitose?&#10;R: Divisão celular que gera duas células idênticas."
                  class="lh-input w-full px-3.5 py-2.5 text-sm font-mono"
                >${escapeHtml(options.rawImportText ?? '')}</textarea>
              </div>

              <div class="flex justify-end">
                <button
                  type="submit"
                  class="px-5 py-2.5 rounded-lg bg-[#19C98B] text-[#080D12] text-sm font-semibold hover:bg-[#18B6A4] transition-colors"
                >
                  Pré-visualizar Cartões
                </button>
              </div>
            </form>
          </div>
          ${options.previewHtml ?? ''}
        `
        }
      </div>

      <div class="lh-card p-5">
        <h3 class="font-serif text-base font-semibold text-[#F1F5F4] mb-3">Salvos Recentemente</h3>
        ${recentCardsHtml}
      </div>
    </div>
  `;
}

cardsRouter.get('/app/cards/new', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    const selectedDeckId = parsePositiveInt(req.query?.deckId);
    const activeTab = req.query?.tab === 'import' ? 'import' : 'single';
    res.send(
      await renderCardsCreatorView({
        userId: userRow.id,
        selectedDeckId,
        activeTab,
      }),
    );
  } catch (error) {
    console.error('Failed to render card creator:', error);
    res.status(500).send(renderAlertBanner('error', 'Erro ao abrir criação de cartões.'));
  }
});

cardsRouter.post('/app/cards', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    const deckId = parsePositiveInt(req.body?.deckId);
    const front = clampString(req.body?.front, 2000);
    const back = clampString(req.body?.back, 4000);
    const notes = clampString(req.body?.notes, 600);
    const subtopic = clampString(req.body?.subtopic, 80);

    if (!deckId || !front || !back) {
      res.status(400).send(
        await renderCardsCreatorView({
          userId: userRow.id,
          selectedDeckId: deckId,
          bannerHtml: renderAlertBanner('error', 'Preencha baralho, pergunta e resposta.'),
        }),
      );
      return;
    }

    const ownedDeck = await db
      .select()
      .from(decks)
      .where(and(eq(decks.id, deckId), eq(decks.userId, userRow.id)))
      .limit(1);
    if (ownedDeck.length === 0) {
      res.status(403).send(renderAlertBanner('error', 'Baralho não encontrado.'));
      return;
    }

    const inserted = await db
      .insert(cards)
      .values({
        userId: userRow.id,
        deckId,
        front,
        back,
        notes,
        subtopic,
      })
      .returning();

    await recordLearningEvent(userRow.id, 'card_created', inserted[0].id, { deckId });

    res.send(
      await renderCardsCreatorView({
        userId: userRow.id,
        selectedDeckId: deckId,
        activeTab: 'single',
        bannerHtml: renderAlertBanner(
          'success',
          `Cartão salvo em "${ownedDeck[0].name}". Pronto para o próximo.`,
        ),
      }),
    );
  } catch (error) {
    console.error('Failed to create card:', error);
    res.status(500).send(renderAlertBanner('error', 'Erro ao salvar cartão.'));
  }
});

cardsRouter.post('/app/cards/import/preview', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    const deckId = parsePositiveInt(req.body?.deckId);
    const rawText = typeof req.body?.rawText === 'string' ? req.body.rawText.slice(0, 80000) : '';

    if (!deckId || !rawText.trim()) {
      res.status(400).send(
        await renderCardsCreatorView({
          userId: userRow.id,
          selectedDeckId: deckId,
          activeTab: 'import',
          rawImportText: rawText,
          bannerHtml: renderAlertBanner('error', 'Selecione um baralho e cole ou envie o conteúdo.'),
        }),
      );
      return;
    }

    const ownedDeck = await db
      .select()
      .from(decks)
      .where(and(eq(decks.id, deckId), eq(decks.userId, userRow.id)))
      .limit(1);
    if (ownedDeck.length === 0) {
      res.status(403).send(renderAlertBanner('error', 'Baralho inválido.'));
      return;
    }

    const existingCards = await db
      .select({ front: cards.front })
      .from(cards)
      .where(and(eq(cards.deckId, deckId), eq(cards.userId, userRow.id)));

    const existingFronts = new Set(
      existingCards.map((c) => c.front.trim().toLowerCase().replace(/\s+/g, ' ')),
    );

    await recordLearningEvent(userRow.id, 'import_started', deckId, {
      chars: rawText.length,
    });

    const parsed = parseBulkCardsInput(rawText, existingFronts);

    const previewRows = parsed.items
      .slice(0, 200)
      .map((item, idx) => {
        const isValid = item.status === 'valid';
        const statusColor =
          item.status === 'valid'
            ? 'text-[#19C98B]'
            : item.status === 'duplicate'
              ? 'text-[#F59E0B]'
              : 'text-[#FCA5A5]';
        const statusLabel =
          item.status === 'valid'
            ? 'Pronto'
            : item.status === 'duplicate'
              ? item.reason ?? 'Duplicado'
              : item.reason ?? 'Erro';

        return `
          <tr class="border-t border-[#202B32] align-top">
            <td class="py-3 pr-2">
              <input
                type="checkbox"
                name="include_${idx}"
                value="1"
                ${isValid ? 'checked' : ''}
                class="w-4 h-4 accent-[#19C98B]"
              />
            </td>
            <td class="py-2.5 pr-3 font-mono text-xs text-[#6E7D7B] tabular-nums">${item.lineNumber}</td>
            <td class="py-2.5 pr-3">
              <input
                type="text"
                name="front_${idx}"
                value="${escapeHtml(item.front)}"
                maxlength="2000"
                class="lh-input w-full px-2.5 py-1.5 text-xs"
              />
            </td>
            <td class="py-2.5 pr-3">
              <input
                type="text"
                name="back_${idx}"
                value="${escapeHtml(item.back)}"
                maxlength="4000"
                class="lh-input w-full px-2.5 py-1.5 text-xs"
              />
              <input type="hidden" name="notes_${idx}" value="${escapeHtml(item.notes)}" />
              <input type="hidden" name="subtopic_${idx}" value="${escapeHtml(item.subtopic)}" />
            </td>
            <td class="py-2.5 text-xs font-medium ${statusColor}">${escapeHtml(statusLabel)}</td>
          </tr>
        `;
      })
      .join('');

    const previewHtml = `
      <div class="lh-card p-6">
        <div class="flex flex-wrap items-center justify-between gap-4 mb-4">
          <div>
            <h3 class="font-serif text-base font-semibold text-[#F1F5F4]">Pré-visualização da Importação</h3>
            <p class="text-xs text-[#A8B3B0] mt-0.5 tabular-nums">
              ${parsed.validCount} válidos · ${parsed.duplicateCount} duplicados · ${parsed.errorCount} com erro de formato
            </p>
          </div>
        </div>

        <form hx-post="/app/cards/import/confirm" hx-target="#main-viewport" hx-swap="innerHTML">
          <input type="hidden" name="deckId" value="${deckId}" />
          <input type="hidden" name="rowCount" value="${Math.min(200, parsed.items.length)}" />
          <div class="overflow-x-auto max-h-96 overflow-y-auto border border-[#202B32] rounded-lg px-3">
            <table class="w-full text-left border-collapse">
              <thead>
                <tr class="text-xs text-[#A8B3B0] border-b border-[#202B32]">
                  <th class="py-2.5 pr-2 font-medium">Usar</th>
                  <th class="py-2.5 pr-3 font-medium">Lin.</th>
                  <th class="py-2.5 pr-3 font-medium">Pergunta</th>
                  <th class="py-2.5 pr-3 font-medium">Resposta</th>
                  <th class="py-2.5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                ${previewRows || '<tr><td colspan="5" class="py-6 text-center text-sm text-[#A8B3B0]">Nenhum item identificado.</td></tr>'}
              </tbody>
            </table>
          </div>

          <div class="mt-4 flex items-center justify-between gap-3">
            <span class="text-xs text-[#A8B3B0]">Você pode editar os textos ou desmarcar itens antes de confirmar.</span>
            <button
              type="submit"
              class="px-5 py-2.5 rounded-lg bg-[#19C98B] text-[#080D12] text-xs font-semibold hover:bg-[#18B6A4] transition-colors"
            >
              Confirmar Importação
            </button>
          </div>
        </form>
      </div>
    `;

    res.send(
      await renderCardsCreatorView({
        userId: userRow.id,
        selectedDeckId: deckId,
        activeTab: 'import',
        rawImportText: rawText,
        previewHtml,
      }),
    );
  } catch (error) {
    console.error('Failed to preview import:', error);
    res.status(500).send(renderAlertBanner('error', 'Erro ao analisar arquivo ou texto.'));
  }
});

cardsRouter.post('/app/cards/import/confirm', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    const deckId = parsePositiveInt(req.body?.deckId);
    const rowCount = clampInt(req.body?.rowCount, 0, 200, 0);

    if (!deckId) {
      res.status(400).send(renderAlertBanner('error', 'Baralho inválido.'));
      return;
    }

    const ownedDeck = await db
      .select()
      .from(decks)
      .where(and(eq(decks.id, deckId), eq(decks.userId, userRow.id)))
      .limit(1);
    if (ownedDeck.length === 0) {
      res.status(403).send(renderAlertBanner('error', 'Baralho não encontrado.'));
      return;
    }

    const existingCards = await db
      .select({ front: cards.front })
      .from(cards)
      .where(and(eq(cards.deckId, deckId), eq(cards.userId, userRow.id)));
    const existingSet = new Set(
      existingCards.map((c) => c.front.trim().toLowerCase().replace(/\s+/g, ' ')),
    );

    const toInsert: Array<{
      userId: number;
      deckId: number;
      front: string;
      back: string;
      notes: string;
      subtopic: string;
    }> = [];

    for (let i = 0; i < rowCount; i += 1) {
      const included = req.body?.[`include_${i}`] === '1';
      if (!included) continue;
      const front = clampString(req.body?.[`front_${i}`], 2000);
      const back = clampString(req.body?.[`back_${i}`], 4000);
      const notes = clampString(req.body?.[`notes_${i}`], 600);
      const subtopic = clampString(req.body?.[`subtopic_${i}`], 80);
      if (!front || !back) continue;

      const norm = front.toLowerCase().replace(/\s+/g, ' ');
      if (existingSet.has(norm)) continue;
      existingSet.add(norm);

      toInsert.push({
        userId: userRow.id,
        deckId,
        front,
        back,
        notes,
        subtopic,
      });
    }

    if (toInsert.length === 0) {
      res.send(
        await renderCardsCreatorView({
          userId: userRow.id,
          selectedDeckId: deckId,
          activeTab: 'import',
          bannerHtml: renderAlertBanner(
            'info',
            'Nenhum cartão novo válido foi selecionado para importação.',
          ),
        }),
      );
      return;
    }

    await db.insert(cards).values(toInsert);
    await recordLearningEvent(userRow.id, 'import_completed', deckId, {
      importedCount: toInsert.length,
    });

    res.send(
      await renderCardsCreatorView({
        userId: userRow.id,
        selectedDeckId: deckId,
        activeTab: 'import',
        bannerHtml: renderAlertBanner(
          'success',
          `${toInsert.length} ${toInsert.length === 1 ? 'cartão importado' : 'cartões importados'} para "${ownedDeck[0].name}".`,
        ),
      }),
    );
  } catch (error) {
    console.error('Failed to confirm bulk import:', error);
    res.status(500).send(renderAlertBanner('error', 'Erro ao salvar importação.'));
  }
});

cardsRouter.get('/app/cards/:id/edit', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    const cardId = parsePositiveInt(req.params.id);
    if (!cardId) {
      res.status(400).send(renderAlertBanner('error', 'Cartão inválido.'));
      return;
    }

    const found = await db
      .select()
      .from(cards)
      .where(and(eq(cards.id, cardId), eq(cards.userId, userRow.id)))
      .limit(1);

    if (found.length === 0) {
      res.status(404).send(renderAlertBanner('error', 'Cartão não encontrado.'));
      return;
    }

    const c = found[0];
    res.send(`
      <form
        id="card-row-${c.id}"
        hx-patch="/app/cards/${c.id}"
        hx-target="#card-row-${c.id}"
        hx-swap="outerHTML"
        class="lh-card-elevated p-4 space-y-3"
      >
        <div>
          <label class="block text-xs text-[#A8B3B0] mb-1">Pergunta</label>
          <textarea name="front" required rows="2" maxlength="2000" class="lh-input w-full px-3 py-2 text-sm">${escapeHtml(c.front)}</textarea>
        </div>
        <div>
          <label class="block text-xs text-[#A8B3B0] mb-1">Resposta</label>
          <textarea name="back" required rows="2" maxlength="4000" class="lh-input w-full px-3 py-2 text-sm">${escapeHtml(c.back)}</textarea>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label class="block text-xs text-[#A8B3B0] mb-1">Nota complementar</label>
            <input name="notes" type="text" maxlength="600" value="${escapeHtml(c.notes)}" class="lh-input w-full px-3 py-1.5 text-xs" />
          </div>
          <div>
            <label class="block text-xs text-[#A8B3B0] mb-1">Subassunto</label>
            <input name="subtopic" type="text" maxlength="80" value="${escapeHtml(c.subtopic)}" class="lh-input w-full px-3 py-1.5 text-xs" />
          </div>
        </div>
        <div class="flex justify-end gap-2">
          <button
            type="button"
            hx-get="/app/decks/${c.deckId}"
            hx-target="#main-viewport"
            hx-swap="innerHTML"
            class="px-3 py-1.5 rounded-lg border border-[#202B32] text-xs text-[#A8B3B0] hover:text-[#F1F5F4]"
          >
            Cancelar
          </button>
          <button
            type="submit"
            class="px-4 py-1.5 rounded-lg bg-[#19C98B] text-[#080D12] text-xs font-semibold hover:bg-[#18B6A4]"
          >
            Salvar Alterações
          </button>
        </div>
      </form>
    `);
  } catch (error) {
    console.error('Failed to open card editor:', error);
    res.status(500).send(renderAlertBanner('error', 'Erro ao editar cartão.'));
  }
});

cardsRouter.patch('/app/cards/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    const cardId = parsePositiveInt(req.params.id);
    const front = clampString(req.body?.front, 2000);
    const back = clampString(req.body?.back, 4000);
    const notes = clampString(req.body?.notes, 600);
    const subtopic = clampString(req.body?.subtopic, 80);

    if (!cardId || !front || !back) {
      res.status(400).send(renderAlertBanner('error', 'Pergunta e resposta são obrigatórias.'));
      return;
    }

    const updated = await db
      .update(cards)
      .set({ front, back, notes, subtopic, updatedAt: new Date() })
      .where(and(eq(cards.id, cardId), eq(cards.userId, userRow.id)))
      .returning();

    if (updated.length === 0) {
      res.status(404).send(renderAlertBanner('error', 'Cartão não encontrado.'));
      return;
    }

    const c = updated[0];
    res.send(`
      <div id="card-row-${c.id}" class="lh-card p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div class="min-w-0 flex-1">
          <p class="text-sm font-medium text-[#F1F5F4]">${escapeHtml(c.front)}</p>
          <p class="mt-1.5 text-sm text-[#A8B3B0]">${escapeHtml(c.back)}</p>
          ${c.notes ? `<p class="mt-1 text-xs text-[#6E7D7B]">Nota: ${escapeHtml(c.notes)}</p>` : ''}
          <p class="mt-2 text-xs text-[#6E7D7B] tabular-nums">
            ${stateLabelPt(c.fsrsState)} · Próx. revisão: ${formatDatePt(c.due)}
            ${c.subtopic ? ` · ${escapeHtml(c.subtopic)}` : ''}
          </p>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <button
            type="button"
            hx-get="/app/cards/${c.id}/edit"
            hx-target="#card-row-${c.id}"
            hx-swap="outerHTML"
            class="px-3 py-1.5 rounded-lg border border-[#202B32] text-xs text-[#F1F5F4] hover:bg-[#141E25]"
          >
            Editar
          </button>
          <button
            type="button"
            hx-delete="/app/cards/${c.id}?returnDeckId=${c.deckId}"
            hx-target="#main-viewport"
            hx-swap="innerHTML"
            hx-confirm="Excluir este cartão?"
            class="px-3 py-1.5 rounded-lg border border-[#202B32] text-xs text-[#A8B3B0] hover:text-[#FCA5A5]"
          >
            Excluir
          </button>
        </div>
      </div>
    `);
  } catch (error) {
    console.error('Failed to update card:', error);
    res.status(500).send(renderAlertBanner('error', 'Erro ao atualizar cartão.'));
  }
});

cardsRouter.delete('/app/cards/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    const cardId = parsePositiveInt(req.params.id);
    const returnDeckId = parsePositiveInt(req.query?.returnDeckId);

    if (!cardId) {
      res.status(400).send(renderAlertBanner('error', 'Cartão inválido.'));
      return;
    }

    await db
      .delete(cards)
      .where(and(eq(cards.id, cardId), eq(cards.userId, userRow.id)));

    if (returnDeckId) {
      const html = await renderDeckDetailView(
        userRow.id,
        returnDeckId,
        '',
        renderAlertBanner('info', 'Cartão removido.'),
      );
      if (html) {
        res.send(html);
        return;
      }
    }
    res.send(
      await renderCardsCreatorView({
        userId: userRow.id,
        bannerHtml: renderAlertBanner('info', 'Cartão removido.'),
      }),
    );
  } catch (error) {
    console.error('Failed to delete card:', error);
    res.status(500).send(renderAlertBanner('error', 'Erro ao remover cartão.'));
  }
});
