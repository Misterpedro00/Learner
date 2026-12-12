import { escapeHtml } from '../shared/html.ts';

export function pageMetaMarker(navKey: string, title: string, kicker: string): string {
  return `<div class="hidden" data-page-meta data-nav-key="${escapeHtml(navKey)}" data-page-title="${escapeHtml(title)}" data-page-kicker="${escapeHtml(kicker)}"></div>`;
}

export function renderAlertBanner(
  kind: 'success' | 'error' | 'info',
  message: string,
): string {
  const styles =
    kind === 'success'
      ? 'border-[#19C98B]/40 bg-[#19C98B]/10 text-[#19C98B]'
      : kind === 'error'
        ? 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#FCA5A5]'
        : 'border-[#18B6A4]/40 bg-[#18B6A4]/10 text-[#18B6A4]';
  const label = kind === 'success' ? 'Confirmado' : kind === 'error' ? 'Atenção' : 'Nota';
  return `
    <div class="rounded-lg border ${styles} px-4 py-3 text-sm flex items-center justify-between gap-4 mb-6" role="status">
      <div class="flex items-center gap-2.5 min-w-0">
        <span class="font-semibold shrink-0">${label}:</span>
        <span class="text-[#F1F5F4] truncate">${escapeHtml(message)}</span>
      </div>
      <button type="button" onclick="this.parentElement.remove()" class="text-xs text-[#A8B3B0] hover:text-[#F1F5F4] shrink-0">Fechar</button>
    </div>
  `;
}

export function renderEmptyState(options: {
  title: string;
  description: string;
  actionLabel?: string;
  actionUrl?: string;
}): string {
  const btn =
    options.actionLabel && options.actionUrl
      ? `<button type="button" hx-get="${escapeHtml(options.actionUrl)}" hx-target="#main-viewport" hx-swap="innerHTML" class="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#19C98B] text-[#080D12] text-xs font-semibold hover:bg-[#18B6A4] transition-colors">${escapeHtml(options.actionLabel)}</button>`
      : '';
  return `
    <div class="lh-card p-8 text-center">
      <h3 class="font-serif text-lg font-medium text-[#F1F5F4]">${escapeHtml(options.title)}</h3>
      <p class="mt-2 text-sm text-[#A8B3B0] max-w-md mx-auto">${escapeHtml(options.description)}</p>
      ${btn}
    </div>
  `;
}
