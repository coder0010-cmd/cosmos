/**
 * Zero-dependency Context-Aware AXIOM Copilot (SCAR TERMINAL)
 * Mounted directly inside PROJECT COSMOS (TypeScript + Three.js PWA).
 * Zero API keys in client code — routes through hardened Cloudflare Worker proxy
 * with hard 10s timeout + rich instant local guide fallback.
 */

export interface AxiomFaq {
  keywords: string[];
  answer: string;
}

export interface AxiomWidgetConfig {
  projectName: string;
  accentHex: string;
  bottomOffsetPx?: number;
  proxyUrl?: string;
  welcomeMessage: string;
  contextDossier: string;
  suggestedPrompts: string[];
  faqs: AxiomFaq[];
}

const DEFAULT_PROXY_URL = 'https://axiom-proxy.abhishekjdp2007.workers.dev';
const TIMEOUT_MS = 10_000;

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function renderRich(text: string): string {
  return escapeHtml(text)
    .replace(/\*\*([^*]+)\*\*/g, '<strong style="color:#f4f1ea;font-weight:600">$1</strong>')
    .replace(
      /`([^`]+)`/g,
      '<code style="font-family:ui-monospace,monospace;font-size:0.88em;padding:1px 5px;border-radius:4px;background:rgba(255,255,255,0.09)">$1</code>',
    )
    .replace(/\n/g, '<br/>');
}

export function mountAxiomWidget(config: AxiomWidgetConfig): { destroy: () => void } {
  const accent = config.accentHex;
  const proxyUrl = config.proxyUrl ?? DEFAULT_PROXY_URL;
  const bottomPx = config.bottomOffsetPx ?? 68;
  const messages: { role: 'user' | 'model'; text: string; source?: 'live' | 'local'; initial?: boolean }[] = [
    { role: 'model', text: config.welcomeMessage, source: 'local', initial: true },
  ];
  let loading = false;
  let activeController: AbortController | null = null;

  const root = document.createElement('div');
  root.id = 'axiom-copilot-root';
  root.style.cssText = 'position:relative;z-index:900;font-family:system-ui,-apple-system,sans-serif;';

  const pill = document.createElement('button');
  pill.type = 'button';
  pill.setAttribute('aria-label', `Ask AXIOM about ${config.projectName}`);
  pill.innerHTML = `<span style="color:${accent};font-size:13px;line-height:1">✦</span><span>Ask AXIOM</span>`;
  pill.style.cssText = `
    position:fixed;right:14px;bottom:calc(${bottomPx}px + env(safe-area-inset-bottom,0px));
    height:36px;padding:0 14px;border-radius:999px;display:inline-flex;align-items:center;gap:7px;
    border:1px solid ${accent}88;background:rgba(6,10,18,0.92);backdrop-filter:blur(14px);
    color:#f1eee8;font-family:ui-monospace,SFMono-Regular,monospace;font-size:10.5px;
    font-weight:600;letter-spacing:0.1em;text-transform:uppercase;cursor:pointer;
    box-shadow:0 12px 32px rgba(0,0,0,0.62);
  `;

  const panel = document.createElement('aside');
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', `AXIOM Guide for ${config.projectName}`);
  panel.style.cssText = `
    position:fixed;right:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));
    width:min(390px,calc(100vw - 24px));height:min(520px,calc(100dvh - 80px));
    display:none;flex-direction:column;border-radius:16px;overflow:hidden;
    border:1px solid ${accent}55;background:rgba(6,10,18,0.97);backdrop-filter:blur(20px);
    box-shadow:0 28px 80px rgba(0,0,0,0.8);color:#f1eee8;
  `;

  panel.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:11px 14px;border-bottom:1px solid rgba(255,255,255,0.09)">
      <div style="min-width:0">
        <div style="display:flex;align-items:center;gap:6px">
          <span style="font-size:12.5px;font-weight:600">AXIOM Guide</span>
          <span style="font-size:8.5px;font-family:ui-monospace,monospace;letter-spacing:0.1em;padding:1px 5px;border-radius:4px;border:1px solid ${accent}55;color:${accent}">SCAR TERMINAL</span>
        </div>
        <div style="font-size:10.5px;color:#94a3b8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(config.projectName)}</div>
      </div>
      <button type="button" data-ax-close aria-label="Close AXIOM" style="width:28px;height:28px;border-radius:8px;border:1px solid rgba(255,255,255,0.12);background:rgba(255,255,255,0.05);color:#cbd5e1;cursor:pointer;font-size:14px">×</button>
    </div>
    <div data-ax-scroll style="flex:1;overflow-y:auto;padding:12px 13px;display:flex;flex-direction:column;gap:10px"></div>
    <form data-ax-form style="display:flex;gap:8px;padding:10px 12px;border-top:1px solid rgba(255,255,255,0.09);background:rgba(0,0,0,0.28)">
      <input data-ax-input type="text" placeholder="Ask anything about orbits or physics…" aria-label="Ask AXIOM" style="flex:1;min-width:0;height:36px;padding:0 11px;border-radius:9px;border:1px solid rgba(255,255,255,0.14);background:rgba(255,255,255,0.05);color:#f1eee8;font-size:12.2px;outline:none" />
      <button type="submit" aria-label="Send" style="width:36px;height:36px;border-radius:9px;border:none;background:${accent};color:#05080d;font-weight:700;cursor:pointer;flex-shrink:0">↑</button>
    </form>
  `;

  const scrollEl = panel.querySelector<HTMLDivElement>('[data-ax-scroll]')!;
  const formEl = panel.querySelector<HTMLFormElement>('[data-ax-form]')!;
  const inputEl = panel.querySelector<HTMLInputElement>('[data-ax-input]')!;
  const closeBtn = panel.querySelector<HTMLButtonElement>('[data-ax-close]')!;

  function answerLocally(query: string): string {
    const q = query.trim().toLowerCase();
    for (const faq of config.faqs) {
      if (faq.keywords.some((kw) => q.includes(kw.toLowerCase()))) return faq.answer;
    }
    return `Main **AXIOM** hoon — **${config.projectName}** ka built-in astrophysics guide.\n\nNeeche ke quick questions tap karo ya kisi bhi scenario, integrator (Verlet/Leapfrog/RK4), ya black hole formula ke baare me poochho!`;
  }

  function render() {
    scrollEl.innerHTML = '';
    for (const m of messages) {
      const bubble = document.createElement('div');
      bubble.style.cssText = `
        align-self:${m.role === 'user' ? 'flex-end' : 'flex-start'};
        max-width:90%;padding:9px 12px;
        border-radius:${m.role === 'user' ? '12px 12px 2px 12px' : '12px 12px 12px 2px'};
        border:1px solid ${m.role === 'user' ? `${accent}55` : 'rgba(255,255,255,0.08)'};
        background:${m.role === 'user' ? `${accent}22` : 'rgba(255,255,255,0.04)'};
        font-size:12.2px;line-height:1.55;color:#e6e3dc;
      `;
      bubble.innerHTML = renderRich(m.text);
      if (m.role === 'model' && !m.initial) {
        const tag = document.createElement('div');
        tag.style.cssText = 'margin-top:5px;font-size:9px;font-family:ui-monospace,monospace;color:#7b8794;letter-spacing:0.08em';
        tag.textContent = m.source === 'live' ? 'SCAR TERMINAL · LIVE' : 'INSTANT GUIDE';
        bubble.appendChild(tag);
      }
      scrollEl.appendChild(bubble);
    }

    if (loading) {
      const wait = document.createElement('div');
      wait.style.cssText = 'align-self:flex-start;display:flex;align-items:center;gap:10px;padding:8px 11px;border-radius:10px;border:1px solid rgba(255,255,255,0.08);font-size:11.5px;color:#94a3b8';
      wait.innerHTML = `<span>AXIOM is thinking…</span><button type="button" data-ax-cancel style="font-size:10px;padding:2px 7px;border-radius:6px;border:1px solid ${accent}66;background:transparent;color:${accent};cursor:pointer">Instant</button>`;
      wait.querySelector('[data-ax-cancel]')?.addEventListener('click', () => activeController?.abort());
      scrollEl.appendChild(wait);
    }

    if (messages.length <= 2 && !loading && config.suggestedPrompts.length > 0) {
      const chips = document.createElement('div');
      chips.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin-top:2px';
      for (const prompt of config.suggestedPrompts) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = prompt;
        b.style.cssText = 'text-align:left;font-size:11px;padding:5px 10px;border-radius:999px;border:1px solid rgba(255,255,255,0.12);background:rgba(255,255,255,0.03);color:#d4d8de;cursor:pointer';
        b.addEventListener('click', () => void sendQuery(prompt));
        chips.appendChild(b);
      }
      scrollEl.appendChild(chips);
    }

    scrollEl.scrollTo({ top: scrollEl.scrollHeight, behavior: 'smooth' });
  }

  async function sendQuery(raw: string) {
    const query = raw.trim();
    if (!query || loading) return;
    messages.push({ role: 'user', text: query });
    inputEl.value = '';
    loading = true;
    render();

    const controller = new AbortController();
    activeController = controller;
    const timer = window.setTimeout(() => controller.abort(), TIMEOUT_MS);

    try {
      const historyPayload = messages
        .filter((m) => !m.initial)
        .slice(-6)
        .map((m) => ({ role: m.role, text: m.text.slice(0, 600) }));

      const res = await fetch(proxyUrl, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: `[Active Project: ${config.projectName}] ${query}`,
          history: historyPayload,
          projectContext: config.contextDossier.slice(0, 4400),
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { reply?: string };
        if (data?.reply) {
          messages.push({ role: 'model', text: data.reply, source: 'live' });
          return;
        }
      }
      throw new Error('fallback');
    } catch {
      messages.push({ role: 'model', text: answerLocally(query), source: 'local' });
    } finally {
      window.clearTimeout(timer);
      activeController = null;
      loading = false;
      render();
    }
  }

  pill.addEventListener('click', () => {
    pill.style.display = 'none';
    panel.hidden = false;
    panel.style.display = 'flex';
    render();
    setTimeout(() => inputEl.focus(), 60);
  });

  closeBtn.addEventListener('click', () => {
    panel.hidden = true;
    panel.style.display = 'none';
    pill.style.display = 'inline-flex';
  });

  formEl.addEventListener('submit', (e) => {
    e.preventDefault();
    void sendQuery(inputEl.value);
  });

  root.append(pill, panel);
  document.body.appendChild(root);
  return { destroy: () => root.remove() };
}
