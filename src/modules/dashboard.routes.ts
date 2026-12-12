import { Router } from 'express';
import { desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { cards, decks, pomodoroSessions, reviews, studySessions, subjects } from '../db/schema.ts';
import { requireAuth, type AuthRequest } from '../middlewares/auth.ts';
import { getOrCreateUser } from '../repositories/user.repository.ts';
import { computeDashboardMetrics } from '../services/metrics.service.ts';
import {
  escapeHtml,
  formatDateTimePt,
  formatDurationCompact,
  ratingLabelPt,
} from '../shared/html.ts';
import { pageMetaMarker, renderAlertBanner, renderEmptyState } from '../views/components.ts';

export const dashboardRouter = Router();

dashboardRouter.get('/app/dashboard', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(
      req.user!.uid,
      req.user!.email ?? '',
      typeof req.user!.name === 'string' ? req.user!.name : undefined,
    );

    const [metrics, userDecks, userCards] = await Promise.all([
      computeDashboardMetrics(
        userRow.id,
        userRow.desiredRetention,
        userRow.dailyGoalCards,
        userRow.minSessionCards,
      ),
      db.select().from(decks).where(eq(decks.userId, userRow.id)),
      db.select().from(cards).where(eq(cards.userId, userRow.id)),
    ]);

    const now = new Date();
    const goalProgressPct = Math.min(
      100,
      Math.round((metrics.studiedTodayCards / Math.max(1, metrics.dailyGoalCards)) * 100),
    );

    const maxForecast = Math.max(
      1,
      ...metrics.upcomingForecast.map((f) => f.count),
    );

    const forecastBarsHtml = metrics.upcomingForecast
      .map((item, idx) => {
        const heightPct = Math.max(8, Math.round((item.count / maxForecast) * 100));
        const barColor = idx === 0 ? 'bg-[#19C98B]' : 'bg-[#18B6A4]/50';
        return `
          <div class="flex-1 flex flex-col items-center gap-2">
            <span class="font-mono text-xs text-[#A8B3B0] tabular-nums">${item.count}</span>
            <div class="w-full h-24 rounded-md bg-[#080D12] border border-[#202B32] flex items-end p-1">
              <div class="w-full rounded-sm ${barColor}" style="height: ${heightPct}%"></div>
            </div>
            <span class="text-xs text-[#A8B3B0] capitalize">${escapeHtml(item.label)}</span>
          </div>
        `;
      })
      .join('');

    const subjectsRowsHtml =
      metrics.subjectBreakdown.length > 0
        ? metrics.subjectBreakdown
            .map(
              (s) => `
          <tr class="border-t border-[#202B32] hover:bg-[#141E25]/60 transition-colors">
            <td class="py-3 pr-4 text-sm font-medium text-[#F1F5F4]">
              <span class="inline-block w-2 h-2 rounded-sm mr-2.5 align-middle" style="background-color: ${escapeHtml(s.color)}"></span>
              ${escapeHtml(s.subjectName)}
            </td>
            <td class="py-3 px-3 text-right font-mono text-xs text-[#A8B3B0] tabular-nums">${s.totalCards}</td>
            <td class="py-3 px-3 text-right font-mono text-xs ${s.dueCards > 0 ? 'text-[#19C98B] font-semibold' : 'text-[#A8B3B0]'} tabular-nums">${s.dueCards}</td>
            <td class="py-3 pl-3 text-right font-mono text-xs text-[#F1F5F4] tabular-nums">${s.reviewsCount > 0 ? `${s.accuracyRate}%` : '—'}</td>
          </tr>
        `,
            )
            .join('')
        : `<tr><td colspan="4" class="py-6 text-center text-sm text-[#A8B3B0]">Nenhuma matéria cadastrada ainda.</td></tr>`;

    const quickDecksHtml =
      userDecks.length > 0
        ? userDecks
            .slice(0, 4)
            .map((deck) => {
              const dCards = userCards.filter((c) => c.deckId === deck.id);
              const dDue = dCards.filter((c) => new Date(c.due) <= now).length;
              return `
            <div class="lh-card p-4 flex items-center justify-between gap-4">
              <div class="min-w-0">
                <p class="text-sm font-medium text-[#F1F5F4] truncate">${escapeHtml(deck.name)}</p>
                <p class="mt-1 text-xs text-[#A8B3B0] tabular-nums">
                  ${dCards.length} ${dCards.length === 1 ? 'cartão' : 'cartões'} ·
                  <span class="${dDue > 0 ? 'text-[#19C98B]' : 'text-[#A8B3B0]'}">${dDue} para revisar</span>
                </p>
              </div>
              <div class="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  hx-get="/app/decks/${deck.id}"
                  hx-target="#main-viewport"
                  hx-swap="innerHTML"
                  class="px-3 py-1.5 rounded-lg border border-[#202B32] text-xs text-[#A8B3B0] hover:text-[#F1F5F4] hover:bg-[#141E25] transition-colors"
                >
                  Abrir
                </button>
                <button
                  type="button"
                  hx-get="/app/study?deckId=${deck.id}"
                  hx-target="#main-viewport"
                  hx-swap="innerHTML"
                  class="px-3 py-1.5 rounded-lg bg-[#19C98B]/15 border border-[#19C98B]/40 text-xs font-medium text-[#19C98B] hover:bg-[#19C98B]/25 transition-colors"
                >
                  Estudar
                </button>
              </div>
            </div>
          `;
            })
            .join('')
        : renderEmptyState({
            title: 'Crie sua primeira matéria e baralho',
            description:
              'Organize seus conteúdos em matérias, tópicos e baralhos para iniciar suas revisões espaçadas com o FSRS.',
            actionLabel: 'Ir para Matérias e Baralhos',
            actionUrl: '/app/subjects',
          });

    const recommendationAction =
      metrics.recommendations.weakestDeckId !== null
        ? `<button
            type="button"
            hx-get="/app/study?deckId=${metrics.recommendations.weakestDeckId}"
            hx-target="#main-viewport"
            hx-swap="innerHTML"
            class="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#19C98B] text-[#080D12] text-xs font-semibold hover:bg-[#18B6A4] transition-colors"
          >
            Estudar Baralho Recomendado
          </button>`
        : `<button
            type="button"
            hx-get="/app/cards/new"
            hx-target="#main-viewport"
            hx-swap="innerHTML"
            class="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#19C98B] text-[#080D12] text-xs font-semibold hover:bg-[#18B6A4] transition-colors"
          >
            Criar Primeiros Cartões
          </button>`;

    res.send(`
      ${pageMetaMarker('dashboard', `Olá, ${userRow.displayName}`, 'Painel de Aprendizagem')}

      <!-- KPI Strip -->
      <section class="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <div class="lh-card p-5">
          <p class="text-xs text-[#A8B3B0]">Revisões Pendentes</p>
          <p class="mt-2 font-mono text-2xl font-semibold text-[#19C98B] tabular-nums">${metrics.dueNowCount}</p>
          <p class="mt-1 text-xs text-[#6E7D7B] tabular-nums">${metrics.totalCards} cartões no total</p>
        </div>

        <div class="lh-card p-5">
          <p class="text-xs text-[#A8B3B0]">Sequência de Estudos</p>
          <p class="mt-2 font-mono text-2xl font-semibold text-[#F1F5F4] tabular-nums">${metrics.streakDays} ${metrics.streakDays === 1 ? 'dia' : 'dias'}</p>
          <p class="mt-1 text-xs text-[#6E7D7B] tabular-nums">${metrics.meaningfulSessionsCount} sessões válidas</p>
        </div>

        <div class="lh-card p-5">
          <p class="text-xs text-[#A8B3B0]">Retenção Estimada</p>
          <p class="mt-2 font-mono text-2xl font-semibold text-[#F1F5F4] tabular-nums">${metrics.estimatedRetention}%</p>
          <p class="mt-1 text-xs text-[#6E7D7B] tabular-nums">Acerto histórico: ${metrics.totalReviews > 0 ? `${metrics.accuracyRate}%` : '—'}</p>
        </div>

        <div class="lh-card p-5">
          <p class="text-xs text-[#A8B3B0]">Tempo de Estudo</p>
          <p class="mt-2 font-mono text-2xl font-semibold text-[#F1F5F4] tabular-nums">${formatDurationCompact(metrics.totalStudySeconds)}</p>
          <p class="mt-1 text-xs text-[#6E7D7B] tabular-nums">${metrics.pomodoroCyclesCompleted} ciclos Pomodoro</p>
        </div>
      </section>

      <!-- Daily Goal + Adaptive Recommendation -->
      <section class="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
        <div class="lg:col-span-2 lh-card p-6 flex flex-col justify-between">
          <div>
            <div class="flex items-center justify-between gap-4">
              <h2 class="font-serif text-lg font-semibold text-[#F1F5F4]">Recomendação Adaptativa</h2>
              <span class="text-xs text-[#18B6A4] font-mono tabular-nums">
                Meta diária: ${metrics.studiedTodayCards}/${metrics.dailyGoalCards}
              </span>
            </div>
            <p class="mt-3 text-sm text-[#F1F5F4] leading-relaxed">${escapeHtml(metrics.recommendations.focusMessage)}</p>
          </div>

          <div class="mt-5 pt-5 border-t border-[#202B32]">
            <div class="grid grid-cols-3 gap-4 mb-4">
              <div>
                <p class="text-xs text-[#A8B3B0]">Tempo mínimo</p>
                <p class="mt-1 font-mono text-sm font-medium text-[#F1F5F4] tabular-nums">${metrics.recommendations.minMinutes} min</p>
              </div>
              <div>
                <p class="text-xs text-[#A8B3B0]">Tempo ideal</p>
                <p class="mt-1 font-mono text-sm font-semibold text-[#19C98B] tabular-nums">${metrics.recommendations.idealMinutes} min</p>
              </div>
              <div>
                <p class="text-xs text-[#A8B3B0]">Limite sugerido</p>
                <p class="mt-1 font-mono text-sm font-medium text-[#F1F5F4] tabular-nums">${metrics.recommendations.maxMinutes} min</p>
              </div>
            </div>

            <div class="w-full h-2 rounded-full bg-[#080D12] border border-[#202B32] overflow-hidden">
              <div class="h-full bg-[#19C98B] transition-all" style="width: ${goalProgressPct}%"></div>
            </div>

            ${recommendationAction}
          </div>
        </div>

        <div class="lh-card p-6 flex flex-col justify-between">
          <div>
            <h2 class="font-serif text-lg font-semibold text-[#F1F5F4]">Previsão FSRS (7 dias)</h2>
            <p class="mt-1 text-xs text-[#A8B3B0]">Volume de revisões programadas</p>
          </div>
          <div class="mt-5 flex items-end gap-2">
            ${forecastBarsHtml}
          </div>
        </div>
      </section>

      <!-- Subject Performance + Quick Decks -->
      <section class="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div class="lh-card p-6">
          <div class="flex items-center justify-between gap-4 mb-4">
            <h2 class="font-serif text-lg font-semibold text-[#F1F5F4]">Progresso por Matéria</h2>
            <button
              type="button"
              hx-get="/app/subjects"
              hx-target="#main-viewport"
              hx-swap="innerHTML"
              class="text-xs text-[#19C98B] hover:underline"
            >
              Gerenciar
            </button>
          </div>
          <div class="overflow-x-auto">
            <table class="w-full text-left border-collapse">
              <thead>
                <tr class="text-xs text-[#A8B3B0] border-b border-[#202B32]">
                  <th class="pb-2.5 font-medium">Matéria</th>
                  <th class="pb-2.5 text-right font-medium">Cartões</th>
                  <th class="pb-2.5 text-right font-medium">Pendentes</th>
                  <th class="pb-2.5 text-right font-medium">Acerto</th>
                </tr>
              </thead>
              <tbody>
                ${subjectsRowsHtml}
              </tbody>
            </table>
          </div>
        </div>

        <div class="space-y-3">
          <div class="flex items-center justify-between gap-4 px-1">
            <h2 class="font-serif text-lg font-semibold text-[#F1F5F4]">Acesso Rápido aos Baralhos</h2>
            <button
              type="button"
              hx-get="/app/cards/new"
              hx-target="#main-viewport"
              hx-swap="innerHTML"
              class="text-xs text-[#19C98B] hover:underline"
            >
              + Criar Cartões
            </button>
          </div>
          ${quickDecksHtml}
        </div>
      </section>
    `);
  } catch (error) {
    console.error('Failed to render dashboard:', error);
    res.status(500).send(renderAlertBanner('error', 'Não foi possível carregar o painel.'));
  }
});

dashboardRouter.get('/app/history', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');

    const [metrics, recentReviews, recentSessions, recentPomodoros, userDecks, userCards] =
      await Promise.all([
        computeDashboardMetrics(
          userRow.id,
          userRow.desiredRetention,
          userRow.dailyGoalCards,
          userRow.minSessionCards,
        ),
        db
          .select()
          .from(reviews)
          .where(eq(reviews.userId, userRow.id))
          .orderBy(desc(reviews.reviewedAt))
          .limit(25),
        db
          .select()
          .from(studySessions)
          .where(eq(studySessions.userId, userRow.id))
          .orderBy(desc(studySessions.startedAt))
          .limit(12),
        db
          .select()
          .from(pomodoroSessions)
          .where(eq(pomodoroSessions.userId, userRow.id))
          .orderBy(desc(pomodoroSessions.endedAt))
          .limit(12),
        db.select().from(decks).where(eq(decks.userId, userRow.id)),
        db.select().from(cards).where(eq(cards.userId, userRow.id)),
      ]);

    const deckMap = new Map(userDecks.map((d) => [d.id, d.name]));
    const cardMap = new Map(userCards.map((c) => [c.id, c.front]));

    const reviewRowsHtml =
      recentReviews.length > 0
        ? recentReviews
            .map(
              (r) => `
          <tr class="border-t border-[#202B32]">
            <td class="py-3 pr-4 text-sm text-[#F1F5F4] max-w-xs truncate">${escapeHtml(cardMap.get(r.cardId) ?? 'Cartão removido')}</td>
            <td class="py-3 px-3 text-xs text-[#A8B3B0]">${escapeHtml(deckMap.get(r.deckId) ?? '—')}</td>
            <td class="py-3 px-3 text-xs font-medium ${r.rating >= 3 ? 'text-[#19C98B]' : r.rating === 2 ? 'text-[#F59E0B]' : 'text-[#FCA5A5]'}">${ratingLabelPt(r.rating)}</td>
            <td class="py-3 px-3 text-right font-mono text-xs text-[#A8B3B0] tabular-nums">${r.scheduledDays}d</td>
            <td class="py-3 pl-3 text-right text-xs text-[#A8B3B0] tabular-nums">${formatDateTimePt(r.reviewedAt)}</td>
          </tr>
        `,
            )
            .join('')
        : `<tr><td colspan="5" class="py-6 text-center text-sm text-[#A8B3B0]">Nenhuma revisão registrada até o momento.</td></tr>`;

    const sessionRowsHtml =
      recentSessions.length > 0
        ? recentSessions
            .map(
              (s) => `
          <div class="flex items-center justify-between gap-4 py-3 border-t border-[#202B32] first:border-t-0">
            <div class="min-w-0">
              <p class="text-sm font-medium text-[#F1F5F4] truncate">${escapeHtml(s.deckId ? (deckMap.get(s.deckId) ?? 'Baralho') : 'Todos os baralhos')}</p>
              <p class="text-xs text-[#A8B3B0]">${formatDateTimePt(s.startedAt)} · ${s.isMeaningful ? 'Sessão válida' : 'Sessão rápida'}</p>
            </div>
            <div class="text-right shrink-0 font-mono text-xs tabular-nums">
              <span class="text-[#19C98B]">${s.cardsCorrect}/${s.cardsReviewed} acertos</span>
              <span class="block text-[#A8B3B0]">${formatDurationCompact(s.durationSeconds)}</span>
            </div>
          </div>
        `,
            )
            .join('')
        : `<p class="text-sm text-[#A8B3B0] py-4">Nenhuma sessão concluída ainda.</p>`;

    const pomoRowsHtml =
      recentPomodoros.length > 0
        ? recentPomodoros
            .map(
              (p) => `
          <div class="flex items-center justify-between gap-4 py-3 border-t border-[#202B32] first:border-t-0">
            <div>
              <p class="text-sm font-medium text-[#F1F5F4]">
                ${p.phase === 'focus' ? 'Ciclo de Foco' : p.phase === 'short_break' ? 'Pausa Curta' : 'Pausa Longa'}
              </p>
              <p class="text-xs text-[#A8B3B0]">${formatDateTimePt(p.endedAt)}</p>
            </div>
            <span class="font-mono text-xs text-[#19C98B] tabular-nums">${p.completedMinutes} min</span>
          </div>
        `,
            )
            .join('')
        : `<p class="text-sm text-[#A8B3B0] py-4">Nenhum ciclo Pomodoro registrado ainda.</p>`;

    // unused import guard
    void subjects;

    res.send(`
      ${pageMetaMarker('history', 'Histórico e Métricas', 'Acompanhamento de Desempenho')}

      <section class="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <div class="lh-card p-5">
          <p class="text-xs text-[#A8B3B0]">Total de Revisões</p>
          <p class="mt-2 font-mono text-2xl font-semibold text-[#F1F5F4] tabular-nums">${metrics.totalReviews}</p>
        </div>
        <div class="lh-card p-5">
          <p class="text-xs text-[#A8B3B0]">Taxa de Acertos</p>
          <p class="mt-2 font-mono text-2xl font-semibold text-[#19C98B] tabular-nums">${metrics.accuracyRate}%</p>
        </div>
        <div class="lh-card p-5">
          <p class="text-xs text-[#A8B3B0]">Taxa de Erros</p>
          <p class="mt-2 font-mono text-2xl font-semibold text-[#F1F5F4] tabular-nums">${metrics.errorRate}%</p>
        </div>
        <div class="lh-card p-5">
          <p class="text-xs text-[#A8B3B0]">Cartões por Estado</p>
          <p class="mt-2 font-mono text-xs text-[#A8B3B0] tabular-nums">
            Novos ${metrics.newCardsCount} · Aprend. ${metrics.learningCardsCount} · Rev. ${metrics.reviewCardsCount}
          </p>
        </div>
      </section>

      <section class="lh-card p-6 mb-6">
        <h2 class="font-serif text-lg font-semibold text-[#F1F5F4] mb-4">Últimas Revisões Registradas</h2>
        <div class="overflow-x-auto">
          <table class="w-full text-left border-collapse">
            <thead>
              <tr class="text-xs text-[#A8B3B0] border-b border-[#202B32]">
                <th class="pb-2.5 font-medium">Cartão</th>
                <th class="pb-2.5 font-medium">Baralho</th>
                <th class="pb-2.5 font-medium">Avaliação</th>
                <th class="pb-2.5 text-right font-medium">Intervalo</th>
                <th class="pb-2.5 text-right font-medium">Data</th>
              </tr>
            </thead>
            <tbody>
              ${reviewRowsHtml}
            </tbody>
          </table>
        </div>
      </section>

      <section class="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div class="lh-card p-6">
          <h2 class="font-serif text-lg font-semibold text-[#F1F5F4] mb-2">Sessões de Estudo</h2>
          ${sessionRowsHtml}
        </div>
        <div class="lh-card p-6">
          <h2 class="font-serif text-lg font-semibold text-[#F1F5F4] mb-2">Histórico de Pomodoro</h2>
          ${pomoRowsHtml}
        </div>
      </section>
    `);
  } catch (error) {
    console.error('Failed to render history:', error);
    res.status(500).send(renderAlertBanner('error', 'Não foi possível carregar o histórico.'));
  }
});
