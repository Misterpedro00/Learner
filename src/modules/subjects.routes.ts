import { Router } from 'express';
import { and, asc, desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { cards, decks, subjects, topics } from '../db/schema.ts';
import { requireAuth, type AuthRequest } from '../middlewares/auth.ts';
import { getOrCreateUser, recordLearningEvent } from '../repositories/user.repository.ts';
import { escapeHtml, formatDatePt, stateLabelPt } from '../shared/html.ts';
import {
  clampString,
  parsePositiveInt,
  sanitizeSubjectColor,
} from '../shared/validation.ts';
import { pageMetaMarker, renderAlertBanner, renderEmptyState } from '../views/components.ts';

export const subjectsRouter = Router();

async function renderLibraryView(userId: number, bannerHtml = ''): Promise<string> {
  const [userSubjects, userTopics, userDecks, userCards] = await Promise.all([
    db
      .select()
      .from(subjects)
      .where(eq(subjects.userId, userId))
      .orderBy(asc(subjects.name)),
    db
      .select()
      .from(topics)
      .where(eq(topics.userId, userId))
      .orderBy(asc(topics.name)),
    db
      .select()
      .from(decks)
      .where(eq(decks.userId, userId))
      .orderBy(desc(decks.createdAt)),
    db.select().from(cards).where(eq(cards.userId, userId)),
  ]);

  const now = new Date();

  const subjectOptions = userSubjects
    .map(
      (s) => `<option value="${s.id}">${escapeHtml(s.name)}</option>`,
    )
    .join('');

  const topicOptions = userTopics
    .map((t) => {
      const subj = userSubjects.find((s) => s.id === t.subjectId);
      return `<option value="${t.id}">${escapeHtml(subj ? `${subj.name} / ${t.name}` : t.name)}</option>`;
    })
    .join('');

  const subjectsHtml =
    userSubjects.length > 0
      ? userSubjects
          .map((subj) => {
            const subjTopics = userTopics.filter((t) => t.subjectId === subj.id);
            const subjDecks = userDecks.filter((d) => d.subjectId === subj.id);

            const topicsChips =
              subjTopics.length > 0
                ? subjTopics
                    .map(
                      (t) => `
                  <span class="inline-flex items-center gap-1.5 text-xs text-[#A8B3B0] border border-[#202B32] rounded-md px-2 py-1">
                    <span>${escapeHtml(t.name)}</span>
                    <button
                      type="button"
                      hx-delete="/app/topics/${t.id}"
                      hx-target="#main-viewport"
                      hx-swap="innerHTML"
                      hx-confirm="Excluir o assunto '${escapeHtml(t.name)}'?"
                      class="text-[#6E7D7B] hover:text-[#FCA5A5]"
                      title="Excluir assunto"
                    >&times;</button>
                  </span>
                `,
                    )
                    .join('')
                : '<span class="text-xs text-[#6E7D7B]">Nenhum assunto cadastrado</span>';

            const decksCards =
              subjDecks.length > 0
                ? subjDecks
                    .map((deck) => {
                      const dCards = userCards.filter((c) => c.deckId === deck.id);
                      const dDue = dCards.filter((c) => new Date(c.due) <= now).length;
                      const topicObj = subjTopics.find((t) => t.id === deck.topicId);
                      const metaLine = [
                        topicObj ? topicObj.name : null,
                        deck.category || null,
                        `${dCards.length} ${dCards.length === 1 ? 'cartão' : 'cartões'}`,
                      ]
                        .filter(Boolean)
                        .join(' · ');

                      return `
                    <div class="rounded-lg border border-[#202B32] bg-[#080D12] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div class="min-w-0">
                        <div class="flex items-center gap-2.5">
                          <h4 class="text-sm font-semibold text-[#F1F5F4] truncate">${escapeHtml(deck.name)}</h4>
                          ${dDue > 0 ? `<span class="font-mono text-xs text-[#19C98B] tabular-nums">${dDue} pendentes</span>` : ''}
                        </div>
                        <p class="mt-1 text-xs text-[#A8B3B0] truncate">${escapeHtml(metaLine)}</p>
                      </div>
                      <div class="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          hx-get="/app/decks/${deck.id}"
                          hx-target="#main-viewport"
                          hx-swap="innerHTML"
                          class="px-3 py-1.5 rounded-lg border border-[#202B32] text-xs text-[#F1F5F4] hover:bg-[#141E25] transition-colors"
                        >
                          Gerenciar Cartões
                        </button>
                        <button
                          type="button"
                          hx-get="/app/study?deckId=${deck.id}"
                          hx-target="#main-viewport"
                          hx-swap="innerHTML"
                          class="px-3 py-1.5 rounded-lg bg-[#19C98B] text-[#080D12] text-xs font-semibold hover:bg-[#18B6A4] transition-colors"
                        >
                          Estudar
                        </button>
                        <button
                          type="button"
                          hx-delete="/app/decks/${deck.id}"
                          hx-target="#main-viewport"
                          hx-swap="innerHTML"
                          hx-confirm="Excluir o baralho '${escapeHtml(deck.name)}' e todos os seus cartões?"
                          class="px-2.5 py-1.5 rounded-lg border border-[#202B32] text-xs text-[#A8B3B0] hover:text-[#FCA5A5] transition-colors"
                          title="Excluir baralho"
                        >
                          Excluir
                        </button>
                      </div>
                    </div>
                  `;
                    })
                    .join('')
                : '<p class="text-xs text-[#6E7D7B]">Nenhum baralho nesta matéria ainda.</p>';

            return `
          <div class="lh-card p-6">
            <div class="flex items-start justify-between gap-4">
              <div class="min-w-0">
                <div class="flex items-center gap-2.5">
                  <span class="w-2.5 h-2.5 rounded-sm shrink-0" style="background-color: ${escapeHtml(subj.color)}"></span>
                  <h3 class="font-serif text-lg font-semibold text-[#F1F5F4] truncate">${escapeHtml(subj.name)}</h3>
                </div>
                ${subj.description ? `<p class="mt-1 text-sm text-[#A8B3B0]">${escapeHtml(subj.description)}</p>` : ''}
              </div>
              <button
                type="button"
                hx-delete="/app/subjects/${subj.id}"
                hx-target="#main-viewport"
                hx-swap="innerHTML"
                hx-confirm="Excluir a matéria '${escapeHtml(subj.name)}' e todos os seus baralhos?"
                class="text-xs text-[#A8B3B0] hover:text-[#FCA5A5] shrink-0"
              >
                Excluir matéria
              </button>
            </div>

            <div class="mt-4 flex flex-wrap items-center gap-2">
              <span class="text-xs text-[#A8B3B0]">Assuntos:</span>
              ${topicsChips}
            </div>

            <div class="mt-5 space-y-2.5">
              ${decksCards}
            </div>
          </div>
        `;
          })
          .join('')
      : renderEmptyState({
          title: 'Comece organizando suas matérias',
          description:
            'Crie uma matéria ao lado (por exemplo: Biologia, Cálculo I, Direito Constitucional) e depois adicione baralhos para começar a estudar.',
        });

  return `
    ${pageMetaMarker('library', 'Matérias e Baralhos', 'Organização de Conteúdo')}
    ${bannerHtml}

    <div class="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
      <!-- Left Creation Forms -->
      <div class="space-y-5">
        <div class="lh-card p-5">
          <h2 class="font-serif text-base font-semibold text-[#F1F5F4]">Nova Matéria</h2>
          <form hx-post="/app/subjects" hx-target="#main-viewport" hx-swap="innerHTML" class="mt-4 space-y-3">
            <div>
              <label class="block text-xs text-[#A8B3B0] mb-1">Nome da matéria</label>
              <input name="name" type="text" required maxlength="80" placeholder="Ex.: Anatomia Humana" class="lh-input w-full px-3 py-2 text-sm" />
            </div>
            <div>
              <label class="block text-xs text-[#A8B3B0] mb-1">Descrição curta</label>
              <input name="description" type="text" maxlength="160" placeholder="Opcional" class="lh-input w-full px-3 py-2 text-sm" />
            </div>
            <div>
              <label class="block text-xs text-[#A8B3B0] mb-1">Cor identificadora</label>
              <select name="color" class="lh-input w-full px-3 py-2 text-sm">
                <option value="#19C98B">Esmeralda (#19C98B)</option>
                <option value="#18B6A4">Teal (#18B6A4)</option>
                <option value="#38BDF8">Azul Claro (#38BDF8)</option>
                <option value="#818CF8">Índigo (#818CF8)</option>
                <option value="#F59E0B">Âmbar (#F59E0B)</option>
              </select>
            </div>
            <button type="submit" class="w-full py-2 rounded-lg bg-[#19C98B] text-[#080D12] text-xs font-semibold hover:bg-[#18B6A4] transition-colors">
              Criar Matéria
            </button>
          </form>
        </div>

        ${
          userSubjects.length > 0
            ? `
          <div class="lh-card p-5">
            <h2 class="font-serif text-base font-semibold text-[#F1F5F4]">Novo Assunto (Tópico)</h2>
            <form hx-post="/app/topics" hx-target="#main-viewport" hx-swap="innerHTML" class="mt-4 space-y-3">
              <div>
                <label class="block text-xs text-[#A8B3B0] mb-1">Matéria</label>
                <select name="subjectId" required class="lh-input w-full px-3 py-2 text-sm">${subjectOptions}</select>
              </div>
              <div>
                <label class="block text-xs text-[#A8B3B0] mb-1">Nome do assunto</label>
                <input name="name" type="text" required maxlength="80" placeholder="Ex.: Sistema Cardiovascular" class="lh-input w-full px-3 py-2 text-sm" />
              </div>
              <button type="submit" class="w-full py-2 rounded-lg border border-[#202B32] bg-[#141E25] text-[#F1F5F4] text-xs font-medium hover:border-[#2E3C45] transition-colors">
                Adicionar Assunto
              </button>
            </form>
          </div>

          <div class="lh-card p-5">
            <h2 class="font-serif text-base font-semibold text-[#F1F5F4]">Novo Baralho</h2>
            <form hx-post="/app/decks" hx-target="#main-viewport" hx-swap="innerHTML" class="mt-4 space-y-3">
              <div>
                <label class="block text-xs text-[#A8B3B0] mb-1">Matéria</label>
                <select name="subjectId" required class="lh-input w-full px-3 py-2 text-sm">${subjectOptions}</select>
              </div>
              ${
                userTopics.length > 0
                  ? `<div>
                      <label class="block text-xs text-[#A8B3B0] mb-1">Assunto (opcional)</label>
                      <select name="topicId" class="lh-input w-full px-3 py-2 text-sm">
                        <option value="">Sem assunto específico</option>
                        ${topicOptions}
                      </select>
                    </div>`
                  : ''
              }
              <div>
                <label class="block text-xs text-[#A8B3B0] mb-1">Nome do baralho</label>
                <input name="name" type="text" required maxlength="90" placeholder="Ex.: Artérias e Veias Principais" class="lh-input w-full px-3 py-2 text-sm" />
              </div>
              <div>
                <label class="block text-xs text-[#A8B3B0] mb-1">Categoria / Exame (opcional)</label>
                <input name="category" type="text" maxlength="60" placeholder="Ex.: ENEM, Prova P1, Revisão" class="lh-input w-full px-3 py-2 text-sm" />
              </div>
              <button type="submit" class="w-full py-2 rounded-lg bg-[#19C98B] text-[#080D12] text-xs font-semibold hover:bg-[#18B6A4] transition-colors">
                Criar Baralho
              </button>
            </form>
          </div>
        `
            : ''
        }
      </div>

      <!-- Right Hierarchy List -->
      <div class="lg:col-span-2 space-y-5">
        ${subjectsHtml}
      </div>
    </div>
  `;
}

subjectsRouter.get('/app/subjects', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    res.send(await renderLibraryView(userRow.id));
  } catch (error) {
    console.error('Failed to list subjects:', error);
    res.status(500).send(renderAlertBanner('error', 'Erro ao carregar matérias.'));
  }
});

subjectsRouter.post('/app/subjects', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    const name = clampString(req.body?.name, 80);
    const description = clampString(req.body?.description, 160);
    const color = sanitizeSubjectColor(req.body?.color);

    if (!name) {
      res.status(400).send(await renderLibraryView(userRow.id, renderAlertBanner('error', 'Informe o nome da matéria.')));
      return;
    }

    const inserted = await db
      .insert(subjects)
      .values({ userId: userRow.id, name, description, color })
      .returning();

    await recordLearningEvent(userRow.id, 'subject_created', inserted[0].id, { name });
    res.send(await renderLibraryView(userRow.id, renderAlertBanner('success', `Matéria "${name}" criada.`)));
  } catch (error) {
    console.error('Failed to create subject:', error);
    res.status(500).send(renderAlertBanner('error', 'Erro ao criar matéria.'));
  }
});

subjectsRouter.delete('/app/subjects/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    const subjectId = parsePositiveInt(req.params.id);
    if (!subjectId) {
      res.status(400).send(await renderLibraryView(userRow.id, renderAlertBanner('error', 'ID inválido.')));
      return;
    }
    await db
      .delete(subjects)
      .where(and(eq(subjects.id, subjectId), eq(subjects.userId, userRow.id)));
    res.send(await renderLibraryView(userRow.id, renderAlertBanner('info', 'Matéria removida.')));
  } catch (error) {
    console.error('Failed to delete subject:', error);
    res.status(500).send(renderAlertBanner('error', 'Erro ao remover matéria.'));
  }
});

subjectsRouter.post('/app/topics', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    const subjectId = parsePositiveInt(req.body?.subjectId);
    const name = clampString(req.body?.name, 80);
    if (!subjectId || !name) {
      res.status(400).send(await renderLibraryView(userRow.id, renderAlertBanner('error', 'Matéria e nome do assunto são obrigatórios.')));
      return;
    }

    const ownedSubject = await db
      .select()
      .from(subjects)
      .where(and(eq(subjects.id, subjectId), eq(subjects.userId, userRow.id)))
      .limit(1);
    if (ownedSubject.length === 0) {
      res.status(403).send(await renderLibraryView(userRow.id, renderAlertBanner('error', 'Matéria não encontrada.')));
      return;
    }

    await db.insert(topics).values({ userId: userRow.id, subjectId, name });
    res.send(await renderLibraryView(userRow.id, renderAlertBanner('success', `Assunto "${name}" adicionado.`)));
  } catch (error) {
    console.error('Failed to create topic:', error);
    res.status(500).send(renderAlertBanner('error', 'Erro ao adicionar assunto.'));
  }
});

subjectsRouter.delete('/app/topics/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    const topicId = parsePositiveInt(req.params.id);
    if (!topicId) {
      res.status(400).send(await renderLibraryView(userRow.id, renderAlertBanner('error', 'ID inválido.')));
      return;
    }
    await db
      .delete(topics)
      .where(and(eq(topics.id, topicId), eq(topics.userId, userRow.id)));
    res.send(await renderLibraryView(userRow.id, renderAlertBanner('info', 'Assunto removido.')));
  } catch (error) {
    console.error('Failed to delete topic:', error);
    res.status(500).send(renderAlertBanner('error', 'Erro ao remover assunto.'));
  }
});

subjectsRouter.post('/app/decks', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    const subjectId = parsePositiveInt(req.body?.subjectId);
    const topicId = parsePositiveInt(req.body?.topicId);
    const name = clampString(req.body?.name, 90);
    const category = clampString(req.body?.category, 60);

    if (!subjectId || !name) {
      res.status(400).send(await renderLibraryView(userRow.id, renderAlertBanner('error', 'Informe matéria e nome do baralho.')));
      return;
    }

    const ownedSubject = await db
      .select()
      .from(subjects)
      .where(and(eq(subjects.id, subjectId), eq(subjects.userId, userRow.id)))
      .limit(1);
    if (ownedSubject.length === 0) {
      res.status(403).send(await renderLibraryView(userRow.id, renderAlertBanner('error', 'Matéria não encontrada.')));
      return;
    }

    let validTopicId: number | null = null;
    if (topicId) {
      const ownedTopic = await db
        .select()
        .from(topics)
        .where(and(eq(topics.id, topicId), eq(topics.userId, userRow.id)))
        .limit(1);
      if (ownedTopic.length > 0) validTopicId = ownedTopic[0].id;
    }

    const inserted = await db
      .insert(decks)
      .values({
        userId: userRow.id,
        subjectId,
        topicId: validTopicId,
        name,
        category,
      })
      .returning();

    await recordLearningEvent(userRow.id, 'deck_created', inserted[0].id, {
      subjectId,
      name,
    });
    res.send(await renderLibraryView(userRow.id, renderAlertBanner('success', `Baralho "${name}" criado.`)));
  } catch (error) {
    console.error('Failed to create deck:', error);
    res.status(500).send(renderAlertBanner('error', 'Erro ao criar baralho.'));
  }
});

subjectsRouter.delete('/app/decks/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    const deckId = parsePositiveInt(req.params.id);
    if (!deckId) {
      res.status(400).send(await renderLibraryView(userRow.id, renderAlertBanner('error', 'ID inválido.')));
      return;
    }
    await db
      .delete(decks)
      .where(and(eq(decks.id, deckId), eq(decks.userId, userRow.id)));
    res.send(await renderLibraryView(userRow.id, renderAlertBanner('info', 'Baralho excluído.')));
  } catch (error) {
    console.error('Failed to delete deck:', error);
    res.status(500).send(renderAlertBanner('error', 'Erro ao excluir baralho.'));
  }
});

export async function renderDeckDetailView(
  userId: number,
  deckId: number,
  search = '',
  bannerHtml = '',
): Promise<string | null> {
  const ownedDeck = await db
    .select()
    .from(decks)
    .where(and(eq(decks.id, deckId), eq(decks.userId, userId)))
    .limit(1);

  if (ownedDeck.length === 0) {
    return null;
  }

  const deck = ownedDeck[0];
  const deckCardsAll = await db
    .select()
    .from(cards)
    .where(and(eq(cards.deckId, deck.id), eq(cards.userId, userId)))
    .orderBy(desc(cards.createdAt));

  const deckCards = search
    ? deckCardsAll.filter(
        (c) =>
          c.front.toLowerCase().includes(search) ||
          c.back.toLowerCase().includes(search) ||
          c.subtopic.toLowerCase().includes(search),
      )
    : deckCardsAll;

  const now = new Date();
  const dueCount = deckCardsAll.filter((c) => new Date(c.due) <= now).length;

  const rowsHtml =
    deckCards.length > 0
      ? deckCards
          .map(
            (c) => `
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
              hx-delete="/app/cards/${c.id}?returnDeckId=${deck.id}"
              hx-target="#main-viewport"
              hx-swap="innerHTML"
              hx-confirm="Excluir este cartão?"
              class="px-3 py-1.5 rounded-lg border border-[#202B32] text-xs text-[#A8B3B0] hover:text-[#FCA5A5]"
            >
              Excluir
            </button>
          </div>
        </div>
      `,
          )
          .join('')
      : renderEmptyState({
          title: search ? 'Nenhum cartão corresponde à busca' : 'Este baralho ainda não possui cartões',
          description: search
            ? 'Tente outro termo ou limpe o filtro.'
            : 'Adicione cartões manualmente em fluxo contínuo ou importe vários por CSV.',
          actionLabel: 'Adicionar Cartões',
          actionUrl: `/app/cards/new?deckId=${deck.id}`,
        });

  return `
    ${pageMetaMarker('library', deck.name, 'Baralho de Estudo')}
    ${bannerHtml}

    <div class="flex flex-wrap items-center justify-between gap-4 mb-6">
      <div class="flex items-center gap-3">
        <button
          type="button"
          hx-get="/app/subjects"
          hx-target="#main-viewport"
          hx-swap="innerHTML"
          class="px-3 py-1.5 rounded-lg border border-[#202B32] text-xs text-[#A8B3B0] hover:text-[#F1F5F4]"
        >
          &larr; Matérias
        </button>
        <span class="text-xs text-[#A8B3B0] tabular-nums">
          ${deckCardsAll.length} cartões · <span class="text-[#19C98B]">${dueCount} pendentes</span>
        </span>
      </div>

      <div class="flex items-center gap-2.5">
        <button
          type="button"
          hx-get="/app/cards/new?deckId=${deck.id}"
          hx-target="#main-viewport"
          hx-swap="innerHTML"
          class="px-3.5 py-2 rounded-lg border border-[#202B32] bg-[#0E151B] text-xs font-medium text-[#F1F5F4] hover:bg-[#141E25]"
        >
          + Adicionar Cartões
        </button>
        <button
          type="button"
          hx-get="/app/study?deckId=${deck.id}"
          hx-target="#main-viewport"
          hx-swap="innerHTML"
          class="px-4 py-2 rounded-lg bg-[#19C98B] text-[#080D12] text-xs font-semibold hover:bg-[#18B6A4]"
        >
          Estudar Baralho
        </button>
      </div>
    </div>

    <form
      hx-get="/app/decks/${deck.id}"
      hx-target="#main-viewport"
      hx-swap="innerHTML"
      class="mb-5 flex gap-2"
    >
      <input
        type="search"
        name="q"
        value="${escapeHtml(search)}"
        placeholder="Buscar pergunta, resposta ou subassunto..."
        class="lh-input flex-1 px-3.5 py-2 text-sm"
      />
      <button type="submit" class="px-4 py-2 rounded-lg border border-[#202B32] bg-[#0E151B] text-xs font-medium text-[#F1F5F4] hover:bg-[#141E25]">
        Filtrar
      </button>
    </form>

    <div class="space-y-3">
      ${rowsHtml}
    </div>
  `;
}

subjectsRouter.get('/app/decks/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    const deckId = parsePositiveInt(req.params.id);
    if (!deckId) {
      res.status(400).send(renderAlertBanner('error', 'Baralho inválido.'));
      return;
    }

    const search = clampString(req.query?.q, 80).toLowerCase();
    const html = await renderDeckDetailView(userRow.id, deckId, search);
    if (!html) {
      res.status(404).send(renderAlertBanner('error', 'Baralho não encontrado.'));
      return;
    }

    res.send(html);
  } catch (error) {
    console.error('Failed to render deck details:', error);
    res.status(500).send(renderAlertBanner('error', 'Erro ao abrir baralho.'));
  }
});
