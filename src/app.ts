import express from 'express';
import { authRouter } from './modules/auth.routes.ts';
import { cardsRouter } from './modules/cards.routes.ts';
import { dashboardRouter } from './modules/dashboard.routes.ts';
import { pomodoroRouter } from './modules/pomodoro.routes.ts';
import { studyRouter } from './modules/study.routes.ts';
import { subjectsRouter } from './modules/subjects.routes.ts';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  // Security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.use(authRouter);
  app.use(dashboardRouter);
  app.use(subjectsRouter);
  app.use(cardsRouter);
  app.use(studyRouter);
  app.use(pomodoroRouter);

  return app;
}
