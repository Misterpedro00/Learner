export function escapeHtml(value: unknown): string {
  const str = String(value ?? '');
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatDurationCompact(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  if (hours > 0) {
    return `${hours}h ${String(minutes).padStart(2, '0')}m`;
  }
  return `${minutes}m`;
}

export function formatIntervalPt(days: number, nextDate?: Date): string {
  if (days <= 0) {
    if (nextDate) {
      const diffMinutes = Math.max(1, Math.round((nextDate.getTime() - Date.now()) / 60000));
      if (diffMinutes < 60) return `${diffMinutes} min`;
      const diffHours = Math.round(diffMinutes / 60);
      if (diffHours < 24) return `${diffHours} h`;
    }
    return 'Hoje';
  }
  if (days === 1) return '1 dia';
  if (days < 30) return `${days} dias`;
  const months = Math.round(days / 30);
  if (months < 12) return months === 1 ? '1 mês' : `${months} meses`;
  const years = (days / 365).toFixed(1).replace('.0', '');
  return years === '1' ? '1 ano' : `${years} anos`;
}

export function formatDatePt(date: Date | string | null | undefined): string {
  if (!date) return '—';
  const d = typeof date === 'string' ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export function formatDateTimePt(date: Date | string | null | undefined): string {
  if (!date) return '—';
  const d = typeof date === 'string' ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export function stateLabelPt(state: number): string {
  switch (state) {
    case 0:
      return 'Novo';
    case 1:
      return 'Aprendendo';
    case 2:
      return 'Revisão';
    case 3:
      return 'Reaprendendo';
    default:
      return 'Novo';
  }
}

export function ratingLabelPt(rating: number): string {
  switch (rating) {
    case 1:
      return 'Errei';
    case 2:
      return 'Difícil';
    case 3:
      return 'Bom';
    case 4:
      return 'Fácil';
    default:
      return 'Bom';
  }
}
