import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { learningEvents, users } from '../db/schema.ts';

export async function getOrCreateUser(uid: string, email: string, displayName?: string) {
  try {
    const existing = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    if (existing.length > 0) {
      const current = existing[0];
      if (current.email !== email || (displayName && current.displayName === 'Estudante')) {
        const updated = await db
          .update(users)
          .set({
            email,
            displayName:
              displayName && current.displayName === 'Estudante'
                ? displayName
                : current.displayName,
            updatedAt: new Date(),
          })
          .where(eq(users.id, current.id))
          .returning();
        return updated[0];
      }
      return current;
    }

    const inserted = await db
      .insert(users)
      .values({
        uid,
        email,
        displayName: displayName?.trim() || email.split('@')[0] || 'Estudante',
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email, updatedAt: new Date() },
      })
      .returning();

    const userRow = inserted[0];
    await recordLearningEvent(userRow.id, 'signup_completed', userRow.id, {
      workspaceType: userRow.workspaceType,
    });
    return userRow;
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Não foi possível carregar os dados da conta.', { cause: error });
  }
}

export async function recordLearningEvent(
  userId: number,
  eventType: string,
  entityId?: number | null,
  metadata: Record<string, unknown> = {},
) {
  try {
    await db.insert(learningEvents).values({
      userId,
      eventType,
      entityId: entityId ?? null,
      metadataJson: JSON.stringify(metadata),
    });
  } catch (error) {
    console.error('Failed to record instrumentation event:', error);
  }
}
