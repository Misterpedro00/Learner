import { and, desc, eq, gte } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  cards,
  decks,
  pomodoroSessions,
  reviews,
  studySessions,
  subjects,
} from '../db/schema.ts';
import { estimateCardRetrievability } from './fsrs.service.ts';

export interface SubjectPerformance {
  subjectId: number;
  subjectName: string;
  color: string;
  totalCards: number;
  dueCards: number;
  accuracyRate: number;
  reviewsCount: number;
}

export interface StudyRecommendations {
  minMinutes: number;
  idealMinutes: number;
  maxMinutes: number;
  focusMessage: string;
  weakestSubjectName: string | null;
  weakestDeckName: string | null;
  weakestDeckId: number | null;
}

export interface DashboardMetrics {
  totalSubjects: number;
  totalDecks: number;
  totalCards: number;
  dueNowCount: number;
  newCardsCount: number;
  learningCardsCount: number;
  reviewCardsCount: number;
  totalReviews: number;
  accuracyRate: number;
  errorRate: number;
  estimatedRetention: number;
  totalStudySeconds: number;
  pomodoroFocusMinutes: number;
  pomodoroCyclesCompleted: number;
  streakDays: number;
  studiedTodayCards: number;
  dailyGoalCards: number;
  meaningfulSessionsCount: number;
  subjectBreakdown: SubjectPerformance[];
  upcomingForecast: Array<{ label: string; count: number }>;
  recommendations: StudyRecommendations;
}

function dayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export async function computeDashboardMetrics(
  userId: number,
  desiredRetention: number,
  dailyGoalCards: number,
  minSessionCards: number,
): Promise<DashboardMetrics> {
  const now = new Date();
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);

  const [userSubjects, userDecks, userCards, userReviews, userSessions, userPomodoros] =
    await Promise.all([
      db.select().from(subjects).where(eq(subjects.userId, userId)),
      db.select().from(decks).where(eq(decks.userId, userId)),
      db.select().from(cards).where(eq(cards.userId, userId)),
      db
        .select()
        .from(reviews)
        .where(eq(reviews.userId, userId))
        .orderBy(desc(reviews.reviewedAt)),
      db
        .select()
        .from(studySessions)
        .where(eq(studySessions.userId, userId))
        .orderBy(desc(studySessions.startedAt)),
      db
        .select()
        .from(pomodoroSessions)
        .where(
          and(
            eq(pomodoroSessions.userId, userId),
            eq(pomodoroSessions.completed, true),
          ),
        ),
    ]);

  const dueNowCount = userCards.filter((c) => new Date(c.due) <= now).length;
  const newCardsCount = userCards.filter((c) => c.fsrsState === 0).length;
  const learningCardsCount = userCards.filter(
    (c) => c.fsrsState === 1 || c.fsrsState === 3,
  ).length;
  const reviewCardsCount = userCards.filter((c) => c.fsrsState === 2).length;

  const totalReviews = userReviews.length;
  const correctReviews = userReviews.filter((r) => r.rating >= 3).length;
  const accuracyRate =
    totalReviews > 0 ? Math.round((correctReviews / totalReviews) * 100) : 0;
  const errorRate = totalReviews > 0 ? 100 - accuracyRate : 0;

  // Estimated retention across reviewed cards
  const retrievabilities = userCards
    .map((c) => estimateCardRetrievability(c, desiredRetention, now))
    .filter((v): v is number => v !== null);
  const estimatedRetention =
    retrievabilities.length > 0
      ? Math.round(
          (retrievabilities.reduce((sum, v) => sum + v, 0) / retrievabilities.length) *
            100,
        )
      : Math.round(desiredRetention * 100);

  // Study time from sessions + Pomodoro focus cycles
  const sessionSeconds = userSessions.reduce(
    (sum, s) => sum + Math.max(0, s.durationSeconds),
    0,
  );
  const focusPomodoros = userPomodoros.filter((p) => p.phase === 'focus');
  const pomodoroFocusMinutes = focusPomodoros.reduce(
    (sum, p) => sum + Math.max(0, p.completedMinutes),
    0,
  );
  const totalStudySeconds = sessionSeconds + pomodoroFocusMinutes * 60;

  // Meaningful sessions & streak calculation (PRD §7.1 & §22.1)
  const meaningfulSessionsCount = userSessions.filter(
    (s) => s.cardsReviewed >= minSessionCards || s.isMeaningful,
  ).length;

  const reviewsPerDay = new Map<string, number>();
  for (const r of userReviews) {
    const key = dayKey(new Date(r.reviewedAt));
    reviewsPerDay.set(key, (reviewsPerDay.get(key) ?? 0) + 1);
  }
  const pomodoroDays = new Set<string>(
    focusPomodoros.map((p) => dayKey(new Date(p.endedAt))),
  );

  // A day counts toward the streak if the student completed >= minSessionCards reviews or at least 1 focus Pomodoro
  const validDays = new Set<string>();
  for (const [day, count] of reviewsPerDay.entries()) {
    if (count >= minSessionCards) validDays.add(day);
  }
  for (const day of pomodoroDays) {
    validDays.add(day);
  }

  let streakDays = 0;
  const cursor = new Date(now);
  if (!validDays.has(dayKey(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (validDays.has(dayKey(cursor))) {
    streakDays += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  const studiedTodayCards = userReviews.filter(
    (r) => new Date(r.reviewedAt) >= startOfToday,
  ).length;

  // Subject breakdown
  const deckById = new Map(userDecks.map((d) => [d.id, d]));
  const subjectBreakdown: SubjectPerformance[] = userSubjects.map((subj) => {
    const subjDecks = userDecks.filter((d) => d.subjectId === subj.id);
    const subjDeckIds = new Set(subjDecks.map((d) => d.id));
    const subjCards = userCards.filter((c) => subjDeckIds.has(c.deckId));
    const subjReviews = userReviews.filter((r) => subjDeckIds.has(r.deckId));
    const subjCorrect = subjReviews.filter((r) => r.rating >= 3).length;
    return {
      subjectId: subj.id,
      subjectName: subj.name,
      color: subj.color,
      totalCards: subjCards.length,
      dueCards: subjCards.filter((c) => new Date(c.due) <= now).length,
      accuracyRate:
        subjReviews.length > 0
          ? Math.round((subjCorrect / subjReviews.length) * 100)
          : 0,
      reviewsCount: subjReviews.length,
    };
  });

  // Upcoming 7-day forecast
  const upcomingForecast: Array<{ label: string; count: number }> = [];
  for (let offset = 0; offset < 7; offset += 1) {
    const dStart = new Date(startOfToday);
    dStart.setDate(dStart.getDate() + offset);
    const dEnd = new Date(dStart);
    dEnd.setDate(dEnd.getDate() + 1);

    const count =
      offset === 0
        ? dueNowCount
        : userCards.filter((c) => {
            const due = new Date(c.due);
            return due >= dStart && due < dEnd;
          }).length;

    const label =
      offset === 0
        ? 'Hoje'
        : offset === 1
          ? 'Amanhã'
          : new Intl.DateTimeFormat('pt-BR', { weekday: 'short' }).format(dStart);
    upcomingForecast.push({ label, count });
  }

  // Adaptive Recommendations (PRD §6 & §7.2)
  const avgSecPerCard =
    userReviews.length > 0
      ? Math.max(
          8,
          Math.min(
            45,
            Math.round(
              userReviews.slice(0, 50).reduce((s, r) => s + (r.responseTimeMs || 15000), 0) /
                Math.min(50, userReviews.length) /
                1000,
            ),
          ),
        )
      : 18;

  const targetDue = Math.max(dueNowCount, Math.min(dailyGoalCards, userCards.length));
  const estimatedIdealMin = Math.max(
    10,
    Math.min(50, Math.round((targetDue * avgSecPerCard) / 60) + 5),
  );
  const minMinutes = Math.max(5, Math.round(estimatedIdealMin * 0.5));
  const maxMinutes = Math.min(90, Math.round(estimatedIdealMin * 1.6));

  // Find deck needing reinforcement (lowest accuracy with at least 2 reviews, or most due cards)
  let weakestDeckId: number | null = null;
  let weakestDeckName: string | null = null;
  let weakestSubjectName: string | null = null;
  let lowestScore = Number.POSITIVE_INFINITY;

  for (const deck of userDecks) {
    const dReviews = userReviews.filter((r) => r.deckId === deck.id);
    const dDue = userCards.filter(
      (c) => c.deckId === deck.id && new Date(c.due) <= now,
    ).length;
    if (dReviews.length >= 2) {
      const acc = dReviews.filter((r) => r.rating >= 3).length / dReviews.length;
      if (acc < lowestScore) {
        lowestScore = acc;
        weakestDeckId = deck.id;
        weakestDeckName = deck.name;
        const subj = userSubjects.find((s) => s.id === deck.subjectId);
        weakestSubjectName = subj?.name ?? null;
      }
    } else if (weakestDeckId === null && dDue > 0) {
      weakestDeckId = deck.id;
      weakestDeckName = deck.name;
      const subj = userSubjects.find((s) => s.id === deck.subjectId);
      weakestSubjectName = subj?.name ?? null;
    }
  }

  let focusMessage =
    'Comece criando sua primeira matéria e alguns cartões para ativar o agendamento FSRS.';
  if (userCards.length > 0 && dueNowCount === 0 && totalReviews > 0) {
    focusMessage =
      'Todas as revisões previstas para agora estão em dia. Use o Pomodoro para aprofundar ou adicionar novos cartões.';
  } else if (weakestDeckName && lowestScore < 0.75) {
    focusMessage = `Reforce "${weakestDeckName}" (${Math.round(lowestScore * 100)}% de acerto) com recuperação ativa antes de avançar para novos conteúdos.`;
  } else if (dueNowCount > 0) {
    focusMessage = `Você tem ${dueNowCount} ${dueNowCount === 1 ? 'cartão pendente' : 'cartões pendentes'}. Priorize revisões espaçadas antes de criar novos cartões.`;
  } else if (userCards.length > 0) {
    const firstDeck = deckById.values().next().value;
    if (firstDeck) {
      weakestDeckId = firstDeck.id;
      weakestDeckName = firstDeck.name;
      focusMessage = `Inicie sua primeira sessão no baralho "${firstDeck.name}" para calibrar sua retenção.`;
    }
  }

  // Recent 7-day sessions check (unused query guard removed; keep clean)
  void gte;

  return {
    totalSubjects: userSubjects.length,
    totalDecks: userDecks.length,
    totalCards: userCards.length,
    dueNowCount,
    newCardsCount,
    learningCardsCount,
    reviewCardsCount,
    totalReviews,
    accuracyRate,
    errorRate,
    estimatedRetention,
    totalStudySeconds,
    pomodoroFocusMinutes,
    pomodoroCyclesCompleted: focusPomodoros.length,
    streakDays,
    studiedTodayCards,
    dailyGoalCards,
    meaningfulSessionsCount,
    subjectBreakdown,
    upcomingForecast,
    recommendations: {
      minMinutes,
      idealMinutes: estimatedIdealMin,
      maxMinutes,
      focusMessage,
      weakestSubjectName,
      weakestDeckName,
      weakestDeckId,
    },
  };
}
