import { Router } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';
import { requireAuth, type AuthRequest } from '../middlewares/auth.ts';
import { getOrCreateUser } from '../repositories/user.repository.ts';
import { escapeHtml } from '../shared/html.ts';
import { clampInt, clampNumber, clampString } from '../shared/validation.ts';
import { pageMetaMarker, renderAlertBanner } from '../views/components.ts';

export const authRouter = Router();

function renderProfileView(
  userRow: typeof users.$inferSelect,
  bannerHtml = '',
): string {
  const retentionPct = Math.round(userRow.desiredRetention * 100);
  return `
    ${pageMetaMarker('profile', 'Perfil e Parâmetros FSRS', 'Configurações de Aprendizagem')}
    ${bannerHtml}

    <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <div class="lg:col-span-2 lh-card p-6">
        <h2 class="font-serif text-lg font-semibold text-[#F1F5F4]">Identidade e Algoritmo de Repetição</h2>
        <p class="mt-1 text-sm text-[#A8B3B0]">
          Ajuste a retenção desejada pelo FSRS, sua meta diária e os parâmetros padrão do Pomodoro.
        </p>

        <form
          hx-patch="/app/profile"
          hx-target="#main-viewport"
          hx-swap="innerHTML"
          class="mt-6 space-y-5"
        >
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label for="displayName" class="block text-xs font-medium text-[#A8B3B0] mb-1.5">Nome de exibição</label>
              <input
                id="displayName"
                name="displayName"
                type="text"
                maxlength="80"
                required
                value="${escapeHtml(userRow.displayName)}"
                class="lh-input w-full px-3.5 py-2.5 text-sm"
              />
            </div>
            <div>
              <label class="block text-xs font-medium text-[#A8B3B0] mb-1.5">E-mail da conta</label>
              <input
                type="text"
                disabled
                value="${escapeHtml(userRow.email)}"
                class="lh-input w-full px-3.5 py-2.5 text-sm opacity-60 cursor-not-allowed"
              />
            </div>
          </div>

          <div class="border-t border-[#202B32] pt-5 grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label for="desiredRetentionPct" class="block text-xs font-medium text-[#A8B3B0] mb-1.5">
                Retenção FSRS desejada (%)
              </label>
              <input
                id="desiredRetentionPct"
                name="desiredRetentionPct"
                type="number"
                min="75"
                max="97"
                step="1"
                value="${retentionPct}"
                class="lh-input w-full px-3.5 py-2.5 text-sm font-mono tabular-nums"
              />
              <p class="mt-1 text-xs text-[#6E7D7B]">Recomendado: 88% a 92%</p>
            </div>

            <div>
              <label for="dailyGoalCards" class="block text-xs font-medium text-[#A8B3B0] mb-1.5">
                Meta diária (cartões)
              </label>
              <input
                id="dailyGoalCards"
                name="dailyGoalCards"
                type="number"
                min="5"
                max="300"
                value="${userRow.dailyGoalCards}"
                class="lh-input w-full px-3.5 py-2.5 text-sm font-mono tabular-nums"
              />
            </div>

            <div>
              <label for="minSessionCards" class="block text-xs font-medium text-[#A8B3B0] mb-1.5">
                Mínimo para sessão válida
              </label>
              <input
                id="minSessionCards"
                name="minSessionCards"
                type="number"
                min="1"
                max="20"
                value="${userRow.minSessionCards}"
                class="lh-input w-full px-3.5 py-2.5 text-sm font-mono tabular-nums"
              />
            </div>
          </div>

          <div class="border-t border-[#202B32] pt-5 grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div>
              <label for="pomodoroFocusMin" class="block text-xs font-medium text-[#A8B3B0] mb-1.5">Foco (min)</label>
              <input
                id="pomodoroFocusMin"
                name="pomodoroFocusMin"
                type="number"
                min="5"
                max="90"
                value="${userRow.pomodoroFocusMin}"
                class="lh-input w-full px-3.5 py-2.5 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label for="pomodoroShortBreakMin" class="block text-xs font-medium text-[#A8B3B0] mb-1.5">Pausa curta (min)</label>
              <input
                id="pomodoroShortBreakMin"
                name="pomodoroShortBreakMin"
                type="number"
                min="1"
                max="30"
                value="${userRow.pomodoroShortBreakMin}"
                class="lh-input w-full px-3.5 py-2.5 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label for="pomodoroLongBreakMin" class="block text-xs font-medium text-[#A8B3B0] mb-1.5">Pausa longa (min)</label>
              <input
                id="pomodoroLongBreakMin"
                name="pomodoroLongBreakMin"
                type="number"
                min="5"
                max="60"
                value="${userRow.pomodoroLongBreakMin}"
                class="lh-input w-full px-3.5 py-2.5 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label for="pomodoroCyclesBeforeLong" class="block text-xs font-medium text-[#A8B3B0] mb-1.5">Ciclos/pausa longa</label>
              <input
                id="pomodoroCyclesBeforeLong"
                name="pomodoroCyclesBeforeLong"
                type="number"
                min="2"
                max="8"
                value="${userRow.pomodoroCyclesBeforeLong}"
                class="lh-input w-full px-3.5 py-2.5 text-sm font-mono tabular-nums"
              />
            </div>
          </div>

          <div class="pt-2 flex items-center justify-end gap-3">
            <button
              type="submit"
              class="px-5 py-2.5 rounded-lg bg-[#19C98B] text-[#080D12] text-sm font-semibold hover:bg-[#18B6A4] transition-colors"
            >
              Salvar Preferências
            </button>
          </div>
        </form>
      </div>

      <div class="lh-card p-6 flex flex-col justify-between gap-6">
        <div>
          <h3 class="font-serif text-base font-semibold text-[#F1F5F4]">Isolamento e Workspace</h3>
          <p class="mt-2 text-sm text-[#A8B3B0] leading-relaxed">
            Seus baralhos, métricas e histórico de revisões estão isolados no seu workspace pessoal (<span class="font-mono text-[#F1F5F4]">${escapeHtml(userRow.workspaceType)}</span>).
          </p>
        </div>
        <div class="border-t border-[#202B32] pt-4 text-xs text-[#A8B3B0] space-y-2">
          <div class="flex justify-between">
            <span>Algoritmo ativo</span>
            <span class="font-mono text-[#19C98B]">FSRS v6</span>
          </div>
          <div class="flex justify-between">
            <span>Retenção configurada</span>
            <span class="font-mono text-[#F1F5F4] tabular-nums">${retentionPct}%</span>
          </div>
        </div>
      </div>
    </div>
  `;
}

authRouter.get('/api/auth/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const uid = req.user!.uid;
    const email = req.user!.email ?? '';
    const name = typeof req.user!.name === 'string' ? req.user!.name : undefined;
    const userRow = await getOrCreateUser(uid, email, name);
    res.json({
      id: userRow.id,
      displayName: userRow.displayName,
      email: userRow.email,
      desiredRetention: userRow.desiredRetention,
      pomodoroFocusMin: userRow.pomodoroFocusMin,
      pomodoroShortBreakMin: userRow.pomodoroShortBreakMin,
      pomodoroLongBreakMin: userRow.pomodoroLongBreakMin,
      pomodoroCyclesBeforeLong: userRow.pomodoroCyclesBeforeLong,
    });
  } catch (error) {
    console.error('Failed to sync user profile:', error);
    res.status(500).json({ error: 'Erro ao carregar perfil.' });
  }
});

authRouter.get('/app/profile', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(
      req.user!.uid,
      req.user!.email ?? '',
      typeof req.user!.name === 'string' ? req.user!.name : undefined,
    );
    res.send(renderProfileView(userRow));
  } catch (error) {
    console.error('Failed to render profile:', error);
    res.status(500).send(renderAlertBanner('error', 'Não foi possível carregar seu perfil.'));
  }
});

authRouter.patch('/app/profile', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    const displayName =
      clampString(req.body?.displayName, 80) || userRow.displayName;
    const retentionPct = clampNumber(req.body?.desiredRetentionPct, 75, 97, 90);
    const desiredRetention = Number((retentionPct / 100).toFixed(2));
    const dailyGoalCards = clampInt(req.body?.dailyGoalCards, 5, 300, 20);
    const minSessionCards = clampInt(req.body?.minSessionCards, 1, 20, 3);
    const pomodoroFocusMin = clampInt(req.body?.pomodoroFocusMin, 5, 90, 25);
    const pomodoroShortBreakMin = clampInt(req.body?.pomodoroShortBreakMin, 1, 30, 5);
    const pomodoroLongBreakMin = clampInt(req.body?.pomodoroLongBreakMin, 5, 60, 15);
    const pomodoroCyclesBeforeLong = clampInt(
      req.body?.pomodoroCyclesBeforeLong,
      2,
      8,
      4,
    );

    const updated = await db
      .update(users)
      .set({
        displayName,
        desiredRetention,
        dailyGoalCards,
        minSessionCards,
        pomodoroFocusMin,
        pomodoroShortBreakMin,
        pomodoroLongBreakMin,
        pomodoroCyclesBeforeLong,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userRow.id))
      .returning();

    res.send(
      renderProfileView(
        updated[0],
        renderAlertBanner('success', 'Preferências de estudo e FSRS atualizadas.'),
      ),
    );
  } catch (error) {
    console.error('Failed to update profile:', error);
    res.status(500).send(renderAlertBanner('error', 'Erro ao salvar preferências.'));
  }
});
