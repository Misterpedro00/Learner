import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  pgTable,
  real,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull().default('Estudante'),
  desiredRetention: real('desired_retention').notNull().default(0.9),
  dailyGoalCards: integer('daily_goal_cards').notNull().default(20),
  minSessionCards: integer('min_session_cards').notNull().default(3),
  pomodoroFocusMin: integer('pomodoro_focus_min').notNull().default(25),
  pomodoroShortBreakMin: integer('pomodoro_short_break_min').notNull().default(5),
  pomodoroLongBreakMin: integer('pomodoro_long_break_min').notNull().default(15),
  pomodoroCyclesBeforeLong: integer('pomodoro_cycles_before_long').notNull().default(4),
  workspaceType: text('workspace_type').notNull().default('personal'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const subjects = pgTable('subjects', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  color: text('color').notNull().default('#19C98B'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const topics = pgTable('topics', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  subjectId: integer('subject_id')
    .references(() => subjects.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const decks = pgTable('decks', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  subjectId: integer('subject_id')
    .references(() => subjects.id, { onDelete: 'cascade' })
    .notNull(),
  topicId: integer('topic_id').references(() => topics.id, { onDelete: 'set null' }),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  category: text('category').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const cards = pgTable('cards', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  deckId: integer('deck_id')
    .references(() => decks.id, { onDelete: 'cascade' })
    .notNull(),
  front: text('front').notNull(),
  back: text('back').notNull(),
  notes: text('notes').notNull().default(''),
  subtopic: text('subtopic').notNull().default(''),
  fsrsState: integer('fsrs_state').notNull().default(0),
  due: timestamp('due').defaultNow().notNull(),
  stability: real('stability').notNull().default(0),
  difficulty: real('difficulty').notNull().default(0),
  elapsedDays: integer('elapsed_days').notNull().default(0),
  scheduledDays: integer('scheduled_days').notNull().default(0),
  reps: integer('reps').notNull().default(0),
  lapses: integer('lapses').notNull().default(0),
  learningSteps: integer('learning_steps').notNull().default(0),
  lastReview: timestamp('last_review'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const studySessions = pgTable('study_sessions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  deckId: integer('deck_id').references(() => decks.id, { onDelete: 'set null' }),
  startedAt: timestamp('started_at').defaultNow().notNull(),
  endedAt: timestamp('ended_at'),
  durationSeconds: integer('duration_seconds').notNull().default(0),
  cardsReviewed: integer('cards_reviewed').notNull().default(0),
  cardsCorrect: integer('cards_correct').notNull().default(0),
  status: text('status').notNull().default('active'),
  isMeaningful: boolean('is_meaningful').notNull().default(false),
});

export const reviews = pgTable('reviews', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  cardId: integer('card_id')
    .references(() => cards.id, { onDelete: 'cascade' })
    .notNull(),
  deckId: integer('deck_id')
    .references(() => decks.id, { onDelete: 'cascade' })
    .notNull(),
  sessionId: integer('session_id').references(() => studySessions.id, { onDelete: 'set null' }),
  rating: integer('rating').notNull(),
  perceivedDifficulty: text('perceived_difficulty').notNull().default('medium'),
  responseTimeMs: integer('response_time_ms').notNull().default(0),
  stateBefore: integer('state_before').notNull(),
  stateAfter: integer('state_after').notNull(),
  stabilityBefore: real('stability_before').notNull(),
  stabilityAfter: real('stability_after').notNull(),
  scheduledDays: integer('scheduled_days').notNull(),
  nextReviewAt: timestamp('next_review_at').notNull(),
  reviewedAt: timestamp('reviewed_at').defaultNow().notNull(),
});

export const pomodoroSessions = pgTable('pomodoro_sessions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  deckId: integer('deck_id').references(() => decks.id, { onDelete: 'set null' }),
  phase: text('phase').notNull().default('focus'),
  plannedMinutes: integer('planned_minutes').notNull(),
  completedMinutes: integer('completed_minutes').notNull(),
  cycleNumber: integer('cycle_number').notNull().default(1),
  completed: boolean('completed').notNull().default(true),
  startedAt: timestamp('started_at').notNull(),
  endedAt: timestamp('ended_at').defaultNow().notNull(),
});

export const learningEvents = pgTable('learning_events', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  eventType: text('event_type').notNull(),
  entityId: integer('entity_id'),
  metadataJson: text('metadata_json').notNull().default('{}'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  subjects: many(subjects),
  topics: many(topics),
  decks: many(decks),
  cards: many(cards),
  studySessions: many(studySessions),
  reviews: many(reviews),
  pomodoroSessions: many(pomodoroSessions),
  learningEvents: many(learningEvents),
}));

export const subjectsRelations = relations(subjects, ({ one, many }) => ({
  user: one(users, { fields: [subjects.userId], references: [users.id] }),
  topics: many(topics),
  decks: many(decks),
}));

export const topicsRelations = relations(topics, ({ one, many }) => ({
  user: one(users, { fields: [topics.userId], references: [users.id] }),
  subject: one(subjects, { fields: [topics.subjectId], references: [subjects.id] }),
  decks: many(decks),
}));

export const decksRelations = relations(decks, ({ one, many }) => ({
  user: one(users, { fields: [decks.userId], references: [users.id] }),
  subject: one(subjects, { fields: [decks.subjectId], references: [subjects.id] }),
  topic: one(topics, { fields: [decks.topicId], references: [topics.id] }),
  cards: many(cards),
}));

export const cardsRelations = relations(cards, ({ one, many }) => ({
  user: one(users, { fields: [cards.userId], references: [users.id] }),
  deck: one(decks, { fields: [cards.deckId], references: [decks.id] }),
  reviews: many(reviews),
}));
