import { Router } from 'express';
import { desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { decks, pomodoroSessions } from '../db/schema.ts';
import { requireAuth, type AuthRequest } from '../middlewares/auth.ts';
import { getOrCreateUser, recordLearningEvent } from '../repositories/user.repository.ts';
import { escapeHtml, formatDateTimePt } from '../shared/html.ts';
import { clampInt, parsePositiveInt } from '../shared/validation.ts';
import { pageMetaMarker, renderAlertBanner } from '../views/components.ts';

export const pomodoroRouter = Router();

pomodoroRouter.get('/app/pomodoro', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');

    const [userDecks, recentPomos] = await Promise.all([
      db.select().from(decks).where(eq(decks.userId, userRow.id)),
      db
        .select()
        .from(pomodoroSessions)
        .where(eq(pomodoroSessions.userId, userRow.id))
        .orderBy(desc(pomodoroSessions.endedAt))
        .limit(12),
    ]);

    const deckMap = new Map(userDecks.map((d) => [d.id, d.name]));
    const deckOptions = userDecks
      .map((d) => `<option value="${d.id}">${escapeHtml(d.name)}</option>`)
      .join('');

    const historyRows =
      recentPomos.length > 0
        ? recentPomos
            .map(
              (p) => `
          <div class="py-3 border-t border-[#202B32] first:border-t-0 flex items-center justify-between gap-4">
            <div class="min-w-0">
              <p class="text-sm font-medium text-[#F1F5F4]">
                ${p.phase === 'focus' ? 'Foco' : p.phase === 'short_break' ? 'Pausa Curta' : 'Pausa Longa'}
                ${p.deckId && deckMap.get(p.deckId) ? ` · ${escapeHtml(deckMap.get(p.deckId))}` : ''}
              </p>
              <p class="text-xs text-[#A8B3B0]">Ciclo ${p.cycleNumber} · ${formatDateTimePt(p.endedAt)}</p>
            </div>
            <span class="font-mono text-xs text-[#19C98B] tabular-nums shrink-0">${p.completedMinutes} min</span>
          </div>
        `,
            )
            .join('')
        : `<p class="text-sm text-[#A8B3B0] py-4">Conclua seu primeiro ciclo para integrar o tempo ao seu histórico de estudos.</p>`;

    res.send(`
      ${pageMetaMarker('pomodoro', 'Temporizador Pomodoro', 'Gestão de Foco e Ciclos')}

      <div
        id="pomodoro-workspace"
        data-default-focus="${userRow.pomodoroFocusMin}"
        data-default-short="${userRow.pomodoroShortBreakMin}"
        data-default-long="${userRow.pomodoroLongBreakMin}"
        data-default-cycles="${userRow.pomodoroCyclesBeforeLong}"
        class="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start"
      >
        <div class="lg:col-span-2 lh-card p-6 sm:p-8">
          <div class="flex flex-wrap items-center justify-between gap-3 mb-6">
            <div class="inline-flex items-center gap-1 p-1 rounded-lg bg-[#080D12] border border-[#202B32]">
              <button type="button" data-pomo-mode="focus" class="pomo-mode-btn px-3.5 py-1.5 rounded-md text-xs font-medium bg-[#141E25] text-[#F1F5F4]">
                Foco
              </button>
              <button type="button" data-pomo-mode="short_break" class="pomo-mode-btn px-3.5 py-1.5 rounded-md text-xs font-medium text-[#A8B3B0] hover:text-[#F1F5F4]">
                Pausa Curta
              </button>
              <button type="button" data-pomo-mode="long_break" class="pomo-mode-btn px-3.5 py-1.5 rounded-md text-xs font-medium text-[#A8B3B0] hover:text-[#F1F5F4]">
                Pausa Longa
              </button>
            </div>

            <span id="pomo-cycle-label" class="font-mono text-xs text-[#A8B3B0] tabular-nums">
              Ciclo 1 de ${userRow.pomodoroCyclesBeforeLong}
            </span>
          </div>

          <div class="py-8 flex flex-col items-center text-center">
            <p id="pomo-phase-caption" class="text-xs text-[#19C98B] font-medium">Concentração Ativa</p>
            <div id="pomo-clock-display" class="mt-3 font-mono text-6xl sm:text-7xl font-semibold tracking-tight text-[#F1F5F4] tabular-nums">
              ${String(userRow.pomodoroFocusMin).padStart(2, '0')}:00
            </div>

            <div class="mt-7 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                id="pomo-toggle-btn"
                class="px-7 py-2.5 rounded-lg bg-[#19C98B] text-[#080D12] text-sm font-semibold hover:bg-[#18B6A4] transition-colors"
              >
                Iniciar
              </button>
              <button
                type="button"
                id="pomo-reset-btn"
                class="px-4 py-2.5 rounded-lg border border-[#202B32] text-xs font-medium text-[#A8B3B0] hover:text-[#F1F5F4] hover:bg-[#141E25] transition-colors"
              >
                Reiniciar
              </button>
              <button
                type="button"
                id="pomo-complete-now-btn"
                class="px-4 py-2.5 rounded-lg border border-[#202B32] text-xs font-medium text-[#F1F5F4] hover:bg-[#141E25] transition-colors"
              >
                Registrar Ciclo
              </button>
            </div>
          </div>

          <div class="mt-6 pt-6 border-t border-[#202B32] grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div>
              <label class="block text-xs text-[#A8B3B0] mb-1">Foco (min)</label>
              <input id="pomo-cfg-focus" type="number" min="1" max="90" value="${userRow.pomodoroFocusMin}" class="lh-input w-full px-3 py-1.5 text-xs font-mono tabular-nums" />
            </div>
            <div>
              <label class="block text-xs text-[#A8B3B0] mb-1">Curta (min)</label>
              <input id="pomo-cfg-short" type="number" min="1" max="30" value="${userRow.pomodoroShortBreakMin}" class="lh-input w-full px-3 py-1.5 text-xs font-mono tabular-nums" />
            </div>
            <div>
              <label class="block text-xs text-[#A8B3B0] mb-1">Longa (min)</label>
              <input id="pomo-cfg-long" type="number" min="1" max="60" value="${userRow.pomodoroLongBreakMin}" class="lh-input w-full px-3 py-1.5 text-xs font-mono tabular-nums" />
            </div>
            <div>
              <label class="block text-xs text-[#A8B3B0] mb-1">Ciclos</label>
              <input id="pomo-cfg-cycles" type="number" min="2" max="8" value="${userRow.pomodoroCyclesBeforeLong}" class="lh-input w-full px-3 py-1.5 text-xs font-mono tabular-nums" />
            </div>
            <div class="col-span-2 sm:col-span-1">
              <label class="block text-xs text-[#A8B3B0] mb-1">Baralho</label>
              <select id="pomo-deck-select" class="lh-input w-full px-2.5 py-1.5 text-xs">
                <option value="">Geral</option>
                ${deckOptions}
              </select>
            </div>
          </div>
        </div>

        <div class="lh-card p-5">
          <h2 class="font-serif text-base font-semibold text-[#F1F5F4] mb-3">Sessões Recentes</h2>
          <div id="pomo-history-list">
            ${historyRows}
          </div>
        </div>
      </div>
    `);
  } catch (error) {
    console.error('Failed to load Pomodoro workspace:', error);
    res.status(500).send(renderAlertBanner('error', 'Erro ao carregar Pomodoro.'));
  }
});

pomodoroRouter.post('/api/pomodoro/start', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    const phase =
      req.body?.phase === 'short_break' || req.body?.phase === 'long_break'
        ? req.body.phase
        : 'focus';
    await recordLearningEvent(userRow.id, 'pomodoro_started', null, { phase });
    res.json({ ok: true });
  } catch (error) {
    console.error('Failed to log pomodoro start:', error);
    res.status(500).json({ error: 'Erro ao registrar início do Pomodoro.' });
  }
});

pomodoroRouter.post('/api/pomodoro/complete', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    const phase =
      req.body?.phase === 'short_break' || req.body?.phase === 'long_break'
        ? req.body.phase
        : 'focus';
    const plannedMinutes = clampInt(req.body?.plannedMinutes, 1, 120, 25);
    const completedMinutes = clampInt(req.body?.completedMinutes, 1, 120, plannedMinutes);
    const cycleNumber = clampInt(req.body?.cycleNumber, 1, 20, 1);
    const deckIdRaw = parsePositiveInt(req.body?.deckId);

    let validDeckId: number | null = null;
    if (deckIdRaw) {
      const owned = await db
        .select()
        .from(decks)
        .where(eq(decks.id, deckIdRaw))
        .limit(1);
      if (owned[0] && owned[0].userId === userRow.id) {
        validDeckId = owned[0].id;
      }
    }

    const now = new Date();
    const startedAt = new Date(now.getTime() - completedMinutes * 60000);

    const inserted = await db
      .insert(pomodoroSessions)
      .values({
        userId: userRow.id,
        deckId: validDeckId,
        phase,
        plannedMinutes,
        completedMinutes,
        cycleNumber,
        completed: true,
        startedAt,
        endedAt: now,
      })
      .returning();

    await recordLearningEvent(userRow.id, 'pomodoro_completed', inserted[0].id, {
      phase,
      completedMinutes,
    });

    res.json({ ok: true, id: inserted[0].id });
  } catch (error) {
    console.error('Failed to complete pomodoro session:', error);
    res.status(500).json({ error: 'Erro ao registrar ciclo Pomodoro.' });
  }
});
