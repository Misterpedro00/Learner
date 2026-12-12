import '../index.css';
import htmx from 'htmx.org';
import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onIdTokenChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

declare global {
  interface Window {
    htmx: typeof htmx;
    __lhGetCardElapsedMs?: () => number;
  }
}

window.htmx = htmx;

const firebaseApp = getApps().length ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(firebaseApp);
const googleProvider = new GoogleAuthProvider();

let currentToken: string | null = null;
let currentUser: User | null = null;
let workspaceBooted = false;

// DOM Elements
const authLoadingEl = document.getElementById('auth-loading')!;
const authGateEl = document.getElementById('auth-gate')!;
const workspaceShellEl = document.getElementById('workspace-shell')!;
const mainViewportEl = document.getElementById('main-viewport')!;
const headerTitleEl = document.getElementById('header-title')!;
const headerKickerEl = document.getElementById('header-kicker')!;
const sidebarUserNameEl = document.getElementById('sidebar-user-name')!;
const sidebarUserEmailEl = document.getElementById('sidebar-user-email')!;
const mobileNavToggleBtn = document.getElementById('mobile-nav-toggle');
const primaryNavEl = document.getElementById('primary-nav');
const logoutBtn = document.getElementById('logout-btn');
const toastContainerEl = document.getElementById('toast-container')!;

function showToast(message: string, isError = false) {
  const el = document.createElement('div');
  el.className = `pointer-events-auto rounded-lg border px-4 py-3 text-xs font-medium shadow-lg ${
    isError
      ? 'border-[#EF4444]/40 bg-[#141E25] text-[#FCA5A5]'
      : 'border-[#19C98B]/40 bg-[#141E25] text-[#F1F5F4]'
  }`;
  el.textContent = message;
  toastContainerEl.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 4000);
}

async function authFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const user = auth.currentUser;
  if (!user) throw new Error('Usuário não autenticado.');
  const token = await user.getIdToken();
  currentToken = token;
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(url, { ...init, headers });
}

function renderAuthGate() {
  authGateEl.innerHTML = `
    <div class="min-h-screen lh-atmosphere flex flex-col justify-between">
      <header class="px-6 sm:px-10 py-5 border-b border-[#202B32] flex items-center justify-between gap-8">
        <span class="font-serif text-xl font-semibold text-[#F1F5F4] whitespace-nowrap shrink-0">LearningHub</span>
        <nav class="hidden md:flex items-center gap-6 text-sm text-[#A8B3B0]">
          <a href="#metodo" class="hover:text-[#F1F5F4] transition-colors whitespace-nowrap shrink-0">Método FSRS</a>
          <a href="#recuperacao" class="hover:text-[#F1F5F4] transition-colors whitespace-nowrap shrink-0">Recuperação Ativa</a>
          <a href="#metricas" class="hover:text-[#F1F5F4] transition-colors whitespace-nowrap shrink-0">Métricas e Pomodoro</a>
        </nav>
        <button
          type="button"
          id="header-signin-btn"
          class="px-4 py-2 rounded-lg bg-[#19C98B] text-[#080D12] text-xs font-semibold hover:bg-[#18B6A4] transition-colors whitespace-nowrap shrink-0"
        >
          Entrar com Google
        </button>
      </header>

      <main class="flex-1 max-w-6xl w-full mx-auto px-6 sm:px-10 py-12 lg:py-16 grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
        <div class="lg:col-span-7 flex flex-col justify-center">
          <p class="text-xs font-medium text-[#19C98B]">Plataforma de Aprendizagem Inteligente</p>
          <h1 class="mt-3 font-serif text-3xl sm:text-5xl font-semibold text-[#F1F5F4] leading-tight">
            Construa conhecimento duradouro com autonomia e método.
          </h1>
          <p class="mt-5 text-base text-[#A8B3B0] max-w-xl leading-relaxed">
            Organize matérias e baralhos, crie ou importe cartões em segundos, revise no momento exato com repetição espaçada FSRS e acompanhe sua retenção real em um ambiente silencioso e objetivo.
          </p>

          <div class="mt-8 flex flex-wrap items-center gap-4">
            <button
              type="button"
              id="hero-signin-btn"
              class="inline-flex items-center gap-3 px-6 py-3 rounded-lg bg-[#19C98B] text-[#080D12] text-sm font-semibold hover:bg-[#18B6A4] transition-colors"
            >
              <span>Acessar Meu Ambiente de Estudos</span>
            </button>
          </div>
          <p id="auth-error-msg" class="hidden mt-3 text-xs text-[#FCA5A5]"></p>

          <div id="metodo" class="mt-10 pt-8 border-t border-[#202B32] grid grid-cols-1 sm:grid-cols-3 gap-6">
            <div id="recuperacao">
              <p class="text-sm font-semibold text-[#F1F5F4]">Recuperação Ativa</p>
              <p class="mt-1 text-xs text-[#A8B3B0] leading-relaxed">Recorde antes de ver a resposta e registre a dificuldade real.</p>
            </div>
            <div>
              <p class="text-sm font-semibold text-[#F1F5F4]">Algoritmo FSRS</p>
              <p class="mt-1 text-xs text-[#A8B3B0] leading-relaxed">Intervalos calibrados pela sua retenção desejada e estabilidade de memória.</p>
            </div>
            <div id="metricas">
              <p class="text-sm font-semibold text-[#F1F5F4]">Pomodoro Integrado</p>
              <p class="mt-1 text-xs text-[#A8B3B0] leading-relaxed">Ciclos de concentração salvos diretamente nas suas métricas de estudo.</p>
            </div>
          </div>
        </div>

        <div class="lg:col-span-5 flex">
          <div class="lh-card overflow-hidden w-full flex flex-col justify-between">
            <div class="relative flex-1 min-h-[280px] bg-[#0B1117]">
              <img
                src="/src/assets/images/hero_learninghub_study_1797116431514.jpg"
                alt="Ilustração geométrica minimalista representando livros abertos e curvas de retenção de memória"
                referrerpolicy="no-referrer"
                class="w-full h-full object-cover"
                onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';"
              />
              <div class="hidden absolute inset-0 items-center justify-center p-8 text-center bg-[#0B1117]">
                <p class="font-serif text-lg text-[#A8B3B0]">LearningHub · Retenção de Longo Prazo</p>
              </div>
            </div>
            <div class="p-5 border-t border-[#202B32] bg-[#0E151B]">
              <p class="text-xs text-[#A8B3B0]">
                Autenticação segura via conta Google com isolamento individual dos seus dados de estudo.
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  `;

  const triggerSignIn = async () => {
    const errEl = document.getElementById('auth-error-msg');
    if (errEl) errEl.classList.add('hidden');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      console.error('Google Sign-In error:', error);
      if (errEl) {
        errEl.textContent = 'Não foi possível concluir o login. Verifique se pop-ups estão permitidos.';
        errEl.classList.remove('hidden');
      }
    }
  };

  document.getElementById('header-signin-btn')?.addEventListener('click', triggerSignIn);
  document.getElementById('hero-signin-btn')?.addEventListener('click', triggerSignIn);
}

// HTMX Auth Header Injection
document.body.addEventListener('htmx:configRequest', (evt: Event) => {
  const customEvt = evt as CustomEvent<{ headers: Record<string, string> }>;
  if (currentToken) {
    customEvt.detail.headers['Authorization'] = `Bearer ${currentToken}`;
  }
});

// Retry once on 401 with refreshed token, or show clear message on error
document.body.addEventListener('htmx:responseError', async (evt: Event) => {
  const customEvt = evt as CustomEvent<{
    xhr: XMLHttpRequest;
    elt: HTMLElement;
  }>;
  if (customEvt.detail.xhr?.status === 401 && auth.currentUser) {
    try {
      currentToken = await auth.currentUser.getIdToken(true);
      showToast('Sessão renovada. Tente a ação novamente.');
    } catch {
      showToast('Sessão expirada. Faça login novamente.', true);
    }
  } else if (customEvt.detail.xhr?.status >= 500) {
    showToast('Ocorreu um erro no servidor ao processar sua solicitação.', true);
  }
});

// Sync active nav state & page titles after every HTMX swap
document.body.addEventListener('htmx:afterSwap', () => {
  const metaEl = mainViewportEl.querySelector('[data-page-meta]') as HTMLElement | null;
  if (metaEl) {
    const navKey = metaEl.dataset.navKey ?? 'dashboard';
    const title = metaEl.dataset.pageTitle ?? 'LearningHub';
    const kicker = metaEl.dataset.pageKicker ?? 'Workspace Pessoal';

    headerTitleEl.textContent = title;
    headerKickerEl.textContent = kicker;

    document.querySelectorAll<HTMLElement>('[data-nav]').forEach((btn) => {
      if (btn.dataset.nav === navKey) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    });
  }

  // Close mobile nav after selection
  if (window.innerWidth < 1024 && primaryNavEl && !primaryNavEl.classList.contains('hidden')) {
    primaryNavEl.classList.add('hidden');
  }

  initViewBehaviors();
});

// Study Card Timing & Reveal Controls + CSV File Reader + Pomodoro View Binding
window.__lhGetCardElapsedMs = () => {
  const stage = document.getElementById('study-stage');
  if (!stage) return 0;
  const loadedAt = Number(stage.dataset.cardLoadedAt || Date.now());
  return Math.max(0, Math.min(600000, Date.now() - loadedAt));
};

function revealStudyAnswer() {
  const answerPanel = document.getElementById('study-answer-panel');
  const revealControls = document.getElementById('study-reveal-controls');
  const ratingControls = document.getElementById('study-rating-controls');
  if (!answerPanel || !revealControls || !ratingControls) return;
  answerPanel.classList.remove('hidden');
  revealControls.classList.add('hidden');
  ratingControls.classList.remove('hidden');
}

function initViewBehaviors() {
  const revealBtn = document.getElementById('reveal-answer-btn');
  if (revealBtn) {
    revealBtn.addEventListener('click', revealStudyAnswer);
  }

  const csvInput = document.getElementById('csv-file-input') as HTMLInputElement | null;
  const rawTextarea = document.getElementById('rawText') as HTMLTextAreaElement | null;
  if (csvInput && rawTextarea) {
    csvInput.addEventListener('change', () => {
      const file = csvInput.files?.[0];
      if (!file) return;
      if (file.size > 512 * 1024) {
        showToast('Arquivo muito grande (limite de 512 KB).', true);
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          rawTextarea.value = reader.result;
          showToast(`Arquivo "${file.name}" carregado. Clique em Pré-visualizar Cartões.`);
        }
      };
      reader.readAsText(file, 'utf-8');
    });
  }

  bindPomodoroWorkspace();
}

// Keyboard Shortcuts for Active Study Session
document.addEventListener('keydown', (e) => {
  const stage = document.getElementById('study-stage');
  if (!stage) return;
  const tag = (e.target as HTMLElement)?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

  const answerPanel = document.getElementById('study-answer-panel');
  const isRevealed = answerPanel && !answerPanel.classList.contains('hidden');

  if ((e.code === 'Space' || e.key === 'Enter') && !isRevealed) {
    e.preventDefault();
    revealStudyAnswer();
    return;
  }

  if (isRevealed && ['1', '2', '3', '4'].includes(e.key)) {
    e.preventDefault();
    const btn = document.querySelector<HTMLButtonElement>(`[data-study-rate="${e.key}"]`);
    btn?.click();
  }
});

// Persistent Pomodoro Engine across HTMX navigation
type PomoMode = 'focus' | 'short_break' | 'long_break';

const pomoState = {
  mode: 'focus' as PomoMode,
  running: false,
  remainingSec: 25 * 60,
  plannedMin: 25,
  cycle: 1,
  focusMin: 25,
  shortMin: 5,
  longMin: 15,
  cyclesBeforeLong: 4,
  deckId: '',
  intervalId: null as number | null,
  endTimestampMs: 0,
};

function playChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(523.25, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(659.25, ctx.currentTime + 0.18);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.6);
  } catch {
    // Ignore audio context block
  }
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

function phaseLabel(mode: PomoMode): string {
  if (mode === 'focus') return 'Foco';
  if (mode === 'short_break') return 'Pausa Curta';
  return 'Pausa Longa';
}

function syncPomodoroUI() {
  const miniBox = document.getElementById('mini-pomodoro');
  const miniPhase = document.getElementById('mini-pomo-phase');
  const miniTime = document.getElementById('mini-pomo-time');

  if (miniBox && miniPhase && miniTime) {
    if (pomoState.running || pomoState.remainingSec !== pomoState.plannedMin * 60) {
      miniBox.classList.remove('hidden');
      miniPhase.textContent = phaseLabel(pomoState.mode);
      miniTime.textContent = formatClock(pomoState.remainingSec);
    } else {
      miniBox.classList.add('hidden');
    }
  }

  const clockEl = document.getElementById('pomo-clock-display');
  const toggleBtn = document.getElementById('pomo-toggle-btn');
  const phaseCaption = document.getElementById('pomo-phase-caption');
  const cycleLabel = document.getElementById('pomo-cycle-label');

  if (clockEl) clockEl.textContent = formatClock(pomoState.remainingSec);
  if (toggleBtn) toggleBtn.textContent = pomoState.running ? 'Pausar' : 'Iniciar';
  if (phaseCaption) {
    phaseCaption.textContent =
      pomoState.mode === 'focus'
        ? 'Concentração Ativa'
        : pomoState.mode === 'short_break'
          ? 'Intervalo Curto'
          : 'Intervalo Longo';
  }
  if (cycleLabel) {
    cycleLabel.textContent = `Ciclo ${pomoState.cycle} de ${pomoState.cyclesBeforeLong}`;
  }

  document.querySelectorAll<HTMLButtonElement>('[data-pomo-mode]').forEach((btn) => {
    const isCurrent = btn.dataset.pomoMode === pomoState.mode;
    btn.className = `pomo-mode-btn px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
      isCurrent ? 'bg-[#141E25] text-[#F1F5F4]' : 'text-[#A8B3B0] hover:text-[#F1F5F4]'
    }`;
  });
}

async function completePomodoroPhase(manualEarly = false) {
  if (pomoState.intervalId !== null) {
    clearInterval(pomoState.intervalId);
    pomoState.intervalId = null;
  }
  pomoState.running = false;

  const elapsedMin = manualEarly
    ? Math.max(1, Math.round((pomoState.plannedMin * 60 - pomoState.remainingSec) / 60) || pomoState.plannedMin)
    : pomoState.plannedMin;

  try {
    await authFetch('/api/pomodoro/complete', {
      method: 'POST',
      body: JSON.stringify({
        phase: pomoState.mode,
        plannedMinutes: pomoState.plannedMin,
        completedMinutes: elapsedMin,
        cycleNumber: pomoState.cycle,
        deckId: pomoState.deckId ? Number(pomoState.deckId) : null,
      }),
    });
    playChime();
    showToast(`${phaseLabel(pomoState.mode)} registrado (${elapsedMin} min).`);
  } catch {
    showToast('Não foi possível salvar o ciclo Pomodoro.', true);
  }

  // Advance mode
  if (pomoState.mode === 'focus') {
    if (pomoState.cycle >= pomoState.cyclesBeforeLong) {
      pomoState.mode = 'long_break';
      pomoState.plannedMin = pomoState.longMin;
    } else {
      pomoState.mode = 'short_break';
      pomoState.plannedMin = pomoState.shortMin;
    }
  } else {
    if (pomoState.mode === 'long_break') {
      pomoState.cycle = 1;
    } else {
      pomoState.cycle += 1;
    }
    pomoState.mode = 'focus';
    pomoState.plannedMin = pomoState.focusMin;
  }

  pomoState.remainingSec = pomoState.plannedMin * 60;
  syncPomodoroUI();

  if (document.getElementById('pomodoro-workspace')) {
    htmx.ajax('get', '/app/pomodoro', { target: '#main-viewport', swap: 'innerHTML' });
  }
}

function setPomodoroMode(mode: PomoMode) {
  if (pomoState.intervalId !== null) {
    clearInterval(pomoState.intervalId);
    pomoState.intervalId = null;
  }
  pomoState.running = false;
  pomoState.mode = mode;
  pomoState.plannedMin =
    mode === 'focus'
      ? pomoState.focusMin
      : mode === 'short_break'
        ? pomoState.shortMin
        : pomoState.longMin;
  pomoState.remainingSec = pomoState.plannedMin * 60;
  syncPomodoroUI();
}

function bindPomodoroWorkspace() {
  const ws = document.getElementById('pomodoro-workspace');
  if (!ws) {
    syncPomodoroUI();
    return;
  }

  const fInput = document.getElementById('pomo-cfg-focus') as HTMLInputElement;
  const sInput = document.getElementById('pomo-cfg-short') as HTMLInputElement;
  const lInput = document.getElementById('pomo-cfg-long') as HTMLInputElement;
  const cInput = document.getElementById('pomo-cfg-cycles') as HTMLInputElement;
  const dSelect = document.getElementById('pomo-deck-select') as HTMLSelectElement;

  if (!pomoState.running && pomoState.remainingSec === pomoState.plannedMin * 60) {
    pomoState.focusMin = Number(ws.dataset.defaultFocus || 25);
    pomoState.shortMin = Number(ws.dataset.defaultShort || 5);
    pomoState.longMin = Number(ws.dataset.defaultLong || 15);
    pomoState.cyclesBeforeLong = Number(ws.dataset.defaultCycles || 4);
    if (pomoState.mode === 'focus') pomoState.plannedMin = pomoState.focusMin;
    if (pomoState.mode === 'short_break') pomoState.plannedMin = pomoState.shortMin;
    if (pomoState.mode === 'long_break') pomoState.plannedMin = pomoState.longMin;
    pomoState.remainingSec = pomoState.plannedMin * 60;
  } else {
    fInput.value = String(pomoState.focusMin);
    sInput.value = String(pomoState.shortMin);
    lInput.value = String(pomoState.longMin);
    cInput.value = String(pomoState.cyclesBeforeLong);
    dSelect.value = pomoState.deckId;
  }

  const applyConfig = () => {
    pomoState.focusMin = Math.min(90, Math.max(1, Number(fInput.value) || 25));
    pomoState.shortMin = Math.min(30, Math.max(1, Number(sInput.value) || 5));
    pomoState.longMin = Math.min(60, Math.max(1, Number(lInput.value) || 15));
    pomoState.cyclesBeforeLong = Math.min(8, Math.max(2, Number(cInput.value) || 4));
    pomoState.deckId = dSelect.value;
    if (!pomoState.running) {
      setPomodoroMode(pomoState.mode);
    }
  };

  [fInput, sInput, lInput, cInput, dSelect].forEach((el) =>
    el.addEventListener('change', applyConfig),
  );

  document.querySelectorAll<HTMLButtonElement>('[data-pomo-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = btn.dataset.pomoMode as PomoMode;
      setPomodoroMode(m);
    });
  });

  document.getElementById('pomo-toggle-btn')?.addEventListener('click', () => {
    if (pomoState.running) {
      if (pomoState.intervalId !== null) {
        clearInterval(pomoState.intervalId);
        pomoState.intervalId = null;
      }
      pomoState.running = false;
      syncPomodoroUI();
      return;
    }

    pomoState.running = true;
    pomoState.endTimestampMs = Date.now() + pomoState.remainingSec * 1000;
    void authFetch('/api/pomodoro/start', {
      method: 'POST',
      body: JSON.stringify({ phase: pomoState.mode }),
    }).catch(() => {});

    pomoState.intervalId = window.setInterval(() => {
      const diffSec = Math.ceil((pomoState.endTimestampMs - Date.now()) / 1000);
      pomoState.remainingSec = Math.max(0, diffSec);
      syncPomodoroUI();
      if (pomoState.remainingSec <= 0) {
        void completePomodoroPhase(false);
      }
    }, 500);
    syncPomodoroUI();
  });

  document.getElementById('pomo-reset-btn')?.addEventListener('click', () => {
    setPomodoroMode(pomoState.mode);
  });

  document.getElementById('pomo-complete-now-btn')?.addEventListener('click', () => {
    void completePomodoroPhase(true);
  });

  syncPomodoroUI();
}

// Mobile Menu & Logout
mobileNavToggleBtn?.addEventListener('click', () => {
  primaryNavEl?.classList.toggle('hidden');
  primaryNavEl?.classList.toggle('flex');
});

logoutBtn?.addEventListener('click', async () => {
  try {
    await signOut(auth);
  } catch (error) {
    console.error('Sign-out failed:', error);
  }
});

// Firebase Auth State Gate
onIdTokenChanged(auth, async (user) => {
  authLoadingEl.classList.add('hidden');
  currentUser = user;

  if (!user) {
    currentToken = null;
    workspaceBooted = false;
    workspaceShellEl.classList.add('hidden');
    authGateEl.classList.remove('hidden');
    renderAuthGate();
    return;
  }

  try {
    currentToken = await user.getIdToken();
  } catch (err) {
    console.error('Failed to get ID token:', err);
    return;
  }

  authGateEl.classList.add('hidden');
  workspaceShellEl.classList.remove('hidden');

  sidebarUserNameEl.textContent =
    user.displayName || user.email?.split('@')[0] || 'Estudante';
  sidebarUserEmailEl.textContent = user.email || '';

  if (!workspaceBooted) {
    workspaceBooted = true;
    htmx.ajax('get', '/app/dashboard', {
      target: '#main-viewport',
      swap: 'innerHTML',
    });
  }
});

void currentUser;
