import { Router } from 'express';
import { and, asc, eq, lte } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { cards, decks, reviews, studySessions } from '../db/schema.ts';
import { requireAuth, type AuthRequest } from '../middlewares/auth.ts';
import { getOrCreateUser, recordLearningEvent } from '../repositories/user.repository.ts';
import {
  previewCardIntervals,
  scheduleCardReview,
} from '../services/fsrs.service.ts';
import { escapeHtml, formatDurationCompact, stateLabelPt } from '../shared/html.ts';
import { clampInt, parsePositiveInt } from '../shared/validation.ts';
import { pageMetaMarker, renderAlertBanner, renderEmptyState } from '../views/components.ts';

export const studyRouter = Router();

function perceivedDifficultyFromRating(rating: number): string {
  switch (rating) {
    case 1:
      return 'forgot';
    case 2:
      return 'hard';
    case 3:
      return 'medium';
    case 4:
      return 'easy';
    default:
      return 'medium';
  }
}

async function findNextDueCard(userId: number, deckId: number | null) {
  const now = new Date();
  const baseCond = deckId
    ? and(eq(cards.userId, userId), eq(cards.deckId, deckId), lte(cards.due, now))
    : and(eq(cards.userId, userId), lte(cards.due, now));

  const dueCards = await db
    .select()
    .from(cards)
    .where(baseCond)
    .orderBy(asc(cards.due), asc(cards.id));

  return { nextCard: dueCards[0] ?? null, remainingCount: dueCards.length };
}

function renderActiveCardStage(options: {
  card: typeof cards.$inferSelect;
  deckName: string;
  session: typeof studySessions.$inferSelect;
  remainingCount: number;
  desiredRetention: number;
  deckFilterId: number | null;
  deckOptionsHtml: string;
  lastFeedbackHtml?: string;
}): string {
  const previews = previewCardIntervals(options.card, options.desiredRetention);
  const deckParam = options.deckFilterId ? `?deckId=${options.deckFilterId}` : '';
  void deckParam;

  const ratingButtons = previews
    .map((p) => {
      const styleMap: Record<number, string> = {
        1: 'border-[#EF4444]/40 bg-[#EF4444]/10 hover:bg-[#EF4444]/20 text-[#FCA5A5]',
        2: 'border-[#F59E0B]/40 bg-[#F59E0B]/10 hover:bg-[#F59E0B]/20 text-[#FCD34D]',
        3: 'border-[#19C98B]/50 bg-[#19C98B]/15 hover:bg-[#19C98B]/25 text-[#19C98B]',
        4: 'border-[#18B6A4]/40 bg-[#18B6A4]/10 hover:bg-[#18B6A4]/20 text-[#5EEAD4]',
      };
      return `
        <button
          type="button"
          data-study-rate="${p.rating}"
          hx-post="/app/study/answer"
          hx-target="#main-viewport"
          hx-swap="innerHTML"
          hx-vals='js:{"sessionId": ${options.session.id}, "cardId": ${options.card.id}, "rating": ${p.rating}, "deckFilterId": ${options.deckFilterId ?? 'null'}, "responseTimeMs": window.__lhGetCardElapsedMs ? window.__lhGetCardElapsedMs() : 0}'
          class="rounded-lg border px-3 py-3 text-center transition-colors ${styleMap[p.rating]}"
        >
          <span class="block text-xs font-semibold">${p.rating}. ${escapeHtml(p.label)}</span>
          <span class="block mt-1 font-mono text-xs opacity-90 tabular-nums">${escapeHtml(p.intervalText)}</span>
        </button>
      `;
    })
    .join('');

  return `
    ${pageMetaMarker('study', 'Sessão de Estudo Ativo', 'Recuperação Ativa & FSRS')}
    ${options.lastFeedbackHtml ?? ''}

    <div class="flex flex-wrap items-center justify-between gap-4 mb-6">
      <div class="flex items-center gap-3">
        <select
          aria-label="Filtrar baralho"
          onchange="htmx.ajax('GET', this.value ? '/app/study?deckId=' + this.value : '/app/study', {target: '#main-viewport', swap: 'innerHTML'})"
          class="lh-input px-3 py-1.5 text-xs"
        >
          <option value="">Todos os baralhos pendentes</option>
          ${options.deckOptionsHtml}
        </select>
        <span class="text-xs text-[#A8B3B0] tabular-nums">
          Restantes: <strong class="font-mono text-[#19C98B]">${options.remainingCount}</strong> ·
          Revisados nesta sessão: <strong class="font-mono text-[#F1F5F4]">${options.session.cardsReviewed}</strong>
        </span>
      </div>

      <button
        type="button"
        hx-post="/app/study/finish"
        hx-target="#main-viewport"
        hx-swap="innerHTML"
        hx-vals='{"sessionId": ${options.session.id}}'
        class="px-3.5 py-1.5 rounded-lg border border-[#202B32] text-xs text-[#A8B3B0] hover:text-[#F1F5F4] hover:bg-[#141E25] transition-colors"
      >
        Encerrar Sessão
      </button>
    </div>

    <div id="study-stage" data-card-loaded-at="${Date.now()}" class="max-w-3xl mx-auto">
      <div class="lh-card p-7 sm:p-10">
        <div class="flex items-center justify-between gap-4 pb-4 border-b border-[#202B32]">
          <span class="text-xs text-[#A8B3B0] truncate">
            ${escapeHtml(options.deckName)}${options.card.subtopic ? ` · ${escapeHtml(options.card.subtopic)}` : ''}
          </span>
          <span class="font-mono text-xs text-[#6E7D7B]">${stateLabelPt(options.card.fsrsState)}</span>
        </div>

        <!-- Active Recall Prompt -->
        <div class="py-8">
          <p class="text-xs text-[#A8B3B0] mb-2">Tente recordar antes de revelar a resposta:</p>
          <h2 class="font-serif text-xl sm:text-2xl font-medium text-[#F1F5F4] leading-relaxed">
            ${escapeHtml(options.card.front)}
          </h2>
        </div>

        <!-- Hidden Answer Until Student Reveals -->
        <div id="study-answer-panel" class="hidden pt-6 border-t border-[#202B32] space-y-4">
          <div>
            <p class="text-xs text-[#19C98B] font-medium mb-1.5">Resposta</p>
            <p class="text-base text-[#F1F5F4] leading-relaxed whitespace-pre-line">${escapeHtml(options.card.back)}</p>
          </div>
          ${
            options.card.notes
              ? `<div class="rounded-lg border border-[#202B32] bg-[#080D12] px-4 py-3">
                  <p class="text-xs text-[#A8B3B0]">Nota complementar</p>
                  <p class="mt-1 text-sm text-[#F1F5F4]">${escapeHtml(options.card.notes)}</p>
                </div>`
              : ''
          }
        </div>

        <!-- Controls -->
        <div class="mt-6 pt-5 border-t border-[#202B32]">
          <div id="study-reveal-controls" class="flex flex-col items-center gap-2">
            <button
              type="button"
              id="reveal-answer-btn"
              class="w-full sm:w-auto px-8 py-3 rounded-lg bg-[#19C98B] text-[#080D12] text-sm font-semibold hover:bg-[#18B6A4] transition-colors"
            >
              Mostrar Resposta (Espaço)
            </button>
          </div>

          <div id="study-rating-controls" class="hidden">
            <p class="text-xs text-[#A8B3B0] text-center mb-3">
              Como foi sua lembrança? (Teclas 1–4)
            </p>
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
              ${ratingButtons}
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderSessionSummary(
  session: typeof studySessions.$inferSelect,
  deckName: string | null,
  reason: 'finished' | 'completed_queue',
): string {
  const accuracy =
    session.cardsReviewed > 0
      ? Math.round((session.cardsCorrect / session.cardsReviewed) * 100)
      : 0;

  return `
    ${pageMetaMarker('study', 'Resumo da Sessão', 'Consolidação FSRS')}

    <div class="max-w-2xl mx-auto lh-card p-8 text-center">
      <p class="text-xs font-medium text-[#19C98B]">
        ${reason === 'completed_queue' ? 'Fila de revisões concluída' : 'Sessão encerrada'}
      </p>
      <h2 class="mt-2 font-serif text-2xl font-semibold text-[#F1F5F4]">
        ${deckName ? escapeHtml(deckName) : 'Estudo Geral'}
      </h2>
      <p class="mt-2 text-sm text-[#A8B3B0]">
        ${session.isMeaningful ? 'Sessão contabilizada como prática significativa na sua sequência de estudos.' : 'Revisão rápida registrada. Conclua o mínimo de cartões para fortalecer sua sequência diária.'}
      </p>

      <div class="mt-6 grid grid-cols-3 gap-4 border-y border-[#202B32] py-5">
        <div>
          <p class="text-xs text-[#A8B3B0]">Cartões Revisados</p>
          <p class="mt-1 font-mono text-xl font-semibold text-[#F1F5F4] tabular-nums">${session.cardsReviewed}</p>
        </div>
        <div>
          <p class="text-xs text-[#A8B3B0]">Taxa de Acertos</p>
          <p class="mt-1 font-mono text-xl font-semibold text-[#19C98B] tabular-nums">${accuracy}%</p>
        </div>
        <div>
          <p class="text-xs text-[#A8B3B0]">Duração</p>
          <p class="mt-1 font-mono text-xl font-semibold text-[#F1F5F4] tabular-nums">${formatDurationCompact(session.durationSeconds)}</p>
        </div>
      </div>

      <div class="mt-6 flex flex-wrap items-center justify-center gap-3">
        <button
          type="button"
          hx-get="/app/dashboard"
          hx-target="#main-viewport"
          hx-swap="innerHTML"
          class="px-5 py-2.5 rounded-lg bg-[#19C98B] text-[#080D12] text-xs font-semibold hover:bg-[#18B6A4] transition-colors"
        >
          Voltar ao Dashboard
        </button>
        <button
          type="button"
          hx-get="/app/cards/new"
          hx-target="#main-viewport"
          hx-swap="innerHTML"
          class="px-5 py-2.5 rounded-lg border border-[#202B32] text-xs font-medium text-[#F1F5F4] hover:bg-[#141E25] transition-colors"
        >
          Criar Mais Cartões
        </button>
      </div>
    </div>
  `;
}

studyRouter.get('/app/study', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    const deckFilterId = parsePositiveInt(req.query?.deckId);

    const userDecks = await db
      .select()
      .from(decks)
      .where(eq(decks.userId, userRow.id));

    if (userDecks.length === 0) {
      res.send(`
        ${pageMetaMarker('study', 'Sessão de Estudo', 'Recuperação Ativa')}
        ${renderEmptyState({
          title: 'Nenhum baralho disponível para estudar',
          description: 'Crie uma matéria, adicione um baralho e alguns cartões para iniciar sua sessão com FSRS.',
          actionLabel: 'Ir para Matérias e Baralhos',
          actionUrl: '/app/subjects',
        })}
      `);
      return;
    }

    const deckMap = new Map(userDecks.map((d) => [d.id, d.name]));
    const validDeckId =
      deckFilterId && deckMap.has(deckFilterId) ? deckFilterId : null;

    const { nextCard, remainingCount } = await findNextDueCard(userRow.id, validDeckId);
    if (!nextCard) {
      res.send(`
        ${pageMetaMarker('study', 'Sessão de Estudo', 'Recuperação Ativa')}
        ${renderEmptyState({
          title: 'Nenhuma revisão pendente agora',
          description:
            validDeckId
              ? 'Todos os cartões deste baralho estão em dia segundo o agendamento FSRS.'
              : 'Todos os seus cartões estão em dia segundo o agendamento FSRS. Adicione novos cartões ou use o Pomodoro.',
          actionLabel: 'Criar Novos Cartões',
          actionUrl: validDeckId ? `/app/cards/new?deckId=${validDeckId}` : '/app/cards/new',
        })}
      `);
      return;
    }

    const createdSessions = await db
      .insert(studySessions)
      .values({
        userId: userRow.id,
        deckId: validDeckId,
        status: 'active',
      })
      .returning();

    const session = createdSessions[0];
    await recordLearningEvent(userRow.id, 'study_session_started', session.id, {
      deckId: validDeckId,
    });

    const deckOptionsHtml = userDecks
      .map(
        (d) =>
          `<option value="${d.id}" ${d.id === validDeckId ? 'selected' : ''}>${escapeHtml(d.name)}</option>`,
      )
      .join('');

    res.send(
      renderActiveCardStage({
        card: nextCard,
        deckName: deckMap.get(nextCard.deckId) ?? 'Baralho',
        session,
        remainingCount,
        desiredRetention: userRow.desiredRetention,
        deckFilterId: validDeckId,
        deckOptionsHtml,
      }),
    );
  } catch (error) {
    console.error('Failed to start study session:', error);
    res.status(500).send(renderAlertBanner('error', 'Erro ao iniciar sessão de estudo.'));
  }
});

studyRouter.post('/app/study/answer', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    const sessionId = parsePositiveInt(req.body?.sessionId);
    const cardId = parsePositiveInt(req.body?.cardId);
    const deckFilterId = parsePositiveInt(req.body?.deckFilterId);
    const rating = clampInt(req.body?.rating, 1, 4, 3);
    const responseTimeMs = clampInt(req.body?.responseTimeMs, 0, 600000, 0);

    if (!sessionId || !cardId) {
      res.status(400).send(renderAlertBanner('error', 'Dados da revisão inválidos.'));
      return;
    }

    const [ownedCards, ownedSessions, userDecks] = await Promise.all([
      db
        .select()
        .from(cards)
        .where(and(eq(cards.id, cardId), eq(cards.userId, userRow.id)))
        .limit(1),
      db
        .select()
        .from(studySessions)
        .where(and(eq(studySessions.id, sessionId), eq(studySessions.userId, userRow.id)))
        .limit(1),
      db.select().from(decks).where(eq(decks.userId, userRow.id)),
    ]);

    if (ownedCards.length === 0 || ownedSessions.length === 0) {
      res.status(404).send(renderAlertBanner('error', 'Cartão ou sessão não encontrados.'));
      return;
    }

    const card = ownedCards[0];
    const session = ownedSessions[0];
    const now = new Date();
    const scheduled = scheduleCardReview(card, rating, userRow.desiredRetention, now);

    const newReviewed = session.cardsReviewed + 1;
    const newCorrect = session.cardsCorrect + (rating >= 3 ? 1 : 0);
    const durationSeconds = Math.max(
      1,
      Math.round((now.getTime() - new Date(session.startedAt).getTime()) / 1000),
    );
    const isMeaningful = newReviewed >= userRow.minSessionCards;

    await db
      .update(cards)
      .set({
        ...scheduled.updatedCard,
        updatedAt: now,
      })
      .where(and(eq(cards.id, card.id), eq(cards.userId, userRow.id)));

    await db.insert(reviews).values({
      userId: userRow.id,
      cardId: card.id,
      deckId: card.deckId,
      sessionId: session.id,
      rating,
      perceivedDifficulty: perceivedDifficultyFromRating(rating),
      responseTimeMs,
      stateBefore: scheduled.reviewLog.stateBefore,
      stateAfter: scheduled.reviewLog.stateAfter,
      stabilityBefore: scheduled.reviewLog.stabilityBefore,
      stabilityAfter: scheduled.reviewLog.stabilityAfter,
      scheduledDays: scheduled.reviewLog.scheduledDays,
      nextReviewAt: scheduled.reviewLog.nextReviewAt,
      reviewedAt: now,
    });

    const updatedSessions = await db
      .update(studySessions)
      .set({
        cardsReviewed: newReviewed,
        cardsCorrect: newCorrect,
        durationSeconds,
        isMeaningful,
      })
      .where(and(eq(studySessions.id, session.id), eq(studySessions.userId, userRow.id)))
      .returning();

    await recordLearningEvent(userRow.id, 'card_reviewed', card.id, {
      rating,
      scheduledDays: scheduled.reviewLog.scheduledDays,
    });

    const deckMap = new Map(userDecks.map((d) => [d.id, d.name]));
    const validDeckId =
      deckFilterId && deckMap.has(deckFilterId) ? deckFilterId : null;

    const { nextCard, remainingCount } = await findNextDueCard(userRow.id, validDeckId);
    if (!nextCard) {
      const finished = await db
        .update(studySessions)
        .set({ status: 'completed', endedAt: now })
        .where(eq(studySessions.id, session.id))
        .returning();

      await recordLearningEvent(userRow.id, 'study_session_completed', session.id, {
        cardsReviewed: newReviewed,
        isMeaningful,
      });

      res.send(
        renderSessionSummary(
          finished[0],
          validDeckId ? (deckMap.get(validDeckId) ?? null) : null,
          'completed_queue',
        ),
      );
      return;
    }

    const deckOptionsHtml = userDecks
      .map(
        (d) =>
          `<option value="${d.id}" ${d.id === validDeckId ? 'selected' : ''}>${escapeHtml(d.name)}</option>`,
      )
      .join('');

    res.send(
      renderActiveCardStage({
        card: nextCard,
        deckName: deckMap.get(nextCard.deckId) ?? 'Baralho',
        session: updatedSessions[0],
        remainingCount,
        desiredRetention: userRow.desiredRetention,
        deckFilterId: validDeckId,
        deckOptionsHtml,
      }),
    );
  } catch (error) {
    console.error('Failed to record card review:', error);
    res.status(500).send(renderAlertBanner('error', 'Erro ao registrar resposta.'));
  }
});

studyRouter.post('/app/study/finish', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    const sessionId = parsePositiveInt(req.body?.sessionId);
    if (!sessionId) {
      res.status(400).send(renderAlertBanner('error', 'Sessão inválida.'));
      return;
    }

    const found = await db
      .select()
      .from(studySessions)
      .where(and(eq(studySessions.id, sessionId), eq(studySessions.userId, userRow.id)))
      .limit(1);

    if (found.length === 0) {
      res.status(404).send(renderAlertBanner('error', 'Sessão não encontrada.'));
      return;
    }

    const session = found[0];
    const now = new Date();
    const durationSeconds = Math.max(
      session.durationSeconds,
      Math.round((now.getTime() - new Date(session.startedAt).getTime()) / 1000),
    );

    const updated = await db
      .update(studySessions)
      .set({
        status: 'completed',
        endedAt: now,
        durationSeconds,
      })
      .where(eq(studySessions.id, session.id))
      .returning();

    await recordLearningEvent(userRow.id, 'study_session_completed', session.id, {
      cardsReviewed: session.cardsReviewed,
      isMeaningful: session.isMeaningful,
    });

    let deckName: string | null = null;
    if (session.deckId) {
      const d = await db
        .select()
        .from(decks)
        .where(eq(decks.id, session.deckId))
        .limit(1);
      deckName = d[0]?.name ?? null;
    }

    res.send(renderSessionSummary(updated[0], deckName, 'finished'));
  } catch (error) {
    console.error('Failed to finish study session:', error);
    res.status(500).send(renderAlertBanner('error', 'Erro ao encerrar sessão.'));
  }
});
