import {
  createEmptyCard,
  fsrs,
  generatorParameters,
  Rating,
  State,
  type Card as FsrsCard,
  type Grade,
} from 'ts-fsrs';
import { formatIntervalPt } from '../shared/html.ts';

export interface StoredCardFsrsFields {
  fsrsState: number;
  due: Date;
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  reps: number;
  lapses: number;
  learningSteps: number;
  lastReview: Date | null;
}

export interface IntervalPreview {
  rating: 1 | 2 | 3 | 4;
  label: string;
  intervalText: string;
  nextDue: Date;
}

export interface ReviewScheduleResult {
  updatedCard: StoredCardFsrsFields;
  reviewLog: {
    rating: number;
    stateBefore: number;
    stateAfter: number;
    stabilityBefore: number;
    stabilityAfter: number;
    scheduledDays: number;
    nextReviewAt: Date;
  };
}

function buildScheduler(desiredRetention: number) {
  const clampedRetention = Math.min(0.97, Math.max(0.7, desiredRetention || 0.9));
  const params = generatorParameters({
    request_retention: clampedRetention,
    maximum_interval: 36500,
    enable_fuzz: true,
    enable_short_term: true,
  });
  return fsrs(params);
}

function toFsrsCard(row: StoredCardFsrsFields, now: Date): FsrsCard {
  if (row.reps === 0 && !row.lastReview && row.fsrsState === 0) {
    return createEmptyCard(now);
  }
  return {
    due: row.due,
    stability: row.stability,
    difficulty: row.difficulty,
    scheduled_days: row.scheduledDays,
    learning_steps: row.learningSteps,
    reps: row.reps,
    lapses: row.lapses,
    state: row.fsrsState as State,
    last_review: row.lastReview ?? undefined,
  };
}

function toGrade(rating: number): Grade {
  switch (rating) {
    case 1:
      return Rating.Again;
    case 2:
      return Rating.Hard;
    case 3:
      return Rating.Good;
    case 4:
      return Rating.Easy;
    default:
      return Rating.Good;
  }
}

export function previewCardIntervals(
  cardRow: StoredCardFsrsFields,
  desiredRetention: number,
  now: Date = new Date(),
): IntervalPreview[] {
  const scheduler = buildScheduler(desiredRetention);
  const card = toFsrsCard(cardRow, now);
  const preview = scheduler.repeat(card, now);

  const grades: Array<{ rating: 1 | 2 | 3 | 4; grade: Grade; label: string }> = [
    { rating: 1, grade: Rating.Again, label: 'Errei' },
    { rating: 2, grade: Rating.Hard, label: 'Difícil' },
    { rating: 3, grade: Rating.Good, label: 'Bom' },
    { rating: 4, grade: Rating.Easy, label: 'Fácil' },
  ];

  return grades.map(({ rating, grade, label }) => {
    const item = preview[grade];
    return {
      rating,
      label,
      intervalText: formatIntervalPt(item.card.scheduled_days, item.card.due),
      nextDue: item.card.due,
    };
  });
}

export function scheduleCardReview(
  cardRow: StoredCardFsrsFields,
  rating: number,
  desiredRetention: number,
  now: Date = new Date(),
): ReviewScheduleResult {
  const scheduler = buildScheduler(desiredRetention);
  const fsrsCard = toFsrsCard(cardRow, now);
  const grade = toGrade(rating);
  const result = scheduler.next(fsrsCard, now, grade);
  const nextCard = result.card;

  const elapsedDays = cardRow.lastReview
    ? Math.max(0, Math.round((now.getTime() - cardRow.lastReview.getTime()) / 86400000))
    : 0;

  return {
    updatedCard: {
      fsrsState: Number(nextCard.state),
      due: nextCard.due,
      stability: Number(nextCard.stability),
      difficulty: Number(nextCard.difficulty),
      elapsedDays,
      scheduledDays: Number(nextCard.scheduled_days),
      reps: Number(nextCard.reps),
      lapses: Number(nextCard.lapses),
      learningSteps: Number(nextCard.learning_steps),
      lastReview: now,
    },
    reviewLog: {
      rating,
      stateBefore: cardRow.fsrsState,
      stateAfter: Number(nextCard.state),
      stabilityBefore: cardRow.stability,
      stabilityAfter: Number(nextCard.stability),
      scheduledDays: Number(nextCard.scheduled_days),
      nextReviewAt: nextCard.due,
    },
  };
}

export function estimateCardRetrievability(
  cardRow: StoredCardFsrsFields,
  desiredRetention: number,
  now: Date = new Date(),
): number | null {
  if (cardRow.reps === 0 || cardRow.fsrsState === State.New || !cardRow.lastReview) {
    return null;
  }
  const scheduler = buildScheduler(desiredRetention);
  const card = toFsrsCard(cardRow, now);
  const r = scheduler.retrievability(card, now);
  return Math.max(0, Math.min(1, Number.isFinite(r) ? r : 0));
}
