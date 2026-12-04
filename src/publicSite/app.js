// Interactive controls for the server-rendered public Lawh landing page (strict CSP, zero third-party calls).
const root = document.documentElement;
const isAr = root.lang === 'ar';

const LABELS = isAr
  ? {
      light: 'فاتح',
      dark: 'داكن',
      copy: 'نسخ',
      copied: 'تم النسخ',
      review: 'قيد المراجعة',
      decided: 'تم القرار',
      record: 'سجّل القرار',
      recorded: 'تم التسجيل',
      wfNotes: {
        connect: 'يمكن للوكيل اقتراح مشروع جديد عبر --project "My App" ليوافق عليه المالك بنقرة واحدة في /connect، أو تثبيت المهارة محليًا عبر lawh skill install.',
        publish: 'اجمع أي HTML أو CSS أو JS أو SVG أو صور أو JSON داخل مجلد واحد، وأضف --decisions لربط كل قرار بعلامة مرجعية داخل الصفحة.',
        wait: 'فعّل التنبيهات الفورية من الإعدادات لتصلك التحديثات لحظيًا في المتصفح وللعملاء عبر WebSocket (مع تحقّق احتياطي كل ٣٠ ثانية عند الإيقاف).',
        cleanup: 'يمتلك الوكيل صفحاته: الحذف المؤقت يخفي الصفحة فورًا مع مهلة استعادة ٣٠ يومًا، والأرشفة تحفظ الرابط وسجل القرارات دائمًا.',
      },
    }
  : {
      light: 'Light',
      dark: 'Dark',
      copy: 'Copy',
      copied: 'Copied',
      review: 'In review',
      decided: 'Decided',
      record: 'Record decision',
      recorded: 'Recorded',
      wfNotes: {
        connect: 'Agents can propose a new project with --project "My App" for 1-click owner approval on /connect. Owners can also install the skill locally with lawh skill install.',
        publish: 'Bundle any HTML, CSS, JS, SVG, canvas, images, or JSON in a folder. Pass --decisions to attach structured choices and bookmark links; people can also comment on any heading.',
        wait: 'Turn on Live pings in Settings so open browser tabs and waiting agents wake up immediately over WebSockets (30s polling fallback when off).',
        cleanup: 'Agents own their pages: soft-delete removes a page immediately with a 30-day restore window, or archive keeps its URL and decision history permanently.',
      },
    };

const INSTALL_SNIPPETS = {
  quick:
    'curl -fsSL https://raw.githubusercontent.com/Hamza-Labs-Core/lawh/main/install.sh | bash\nexport PATH="$HOME/.local/bin:$PATH"\nlawh init',
  source:
    'git clone https://github.com/Hamza-Labs-Core/lawh && cd lawh\npnpm install\npnpm lawh init',
};

const WORKFLOW_SNIPPETS = {
  connect:
    '# Download the zero-dependency client from your deployed vault\ncurl -fsSL "https://lawh.example.com/lawh.mjs" -o lawh.mjs\nchmod +x lawh.mjs\n\n# Pair with an 8-letter code (or propose a new project at the same time)\nnode lawh.mjs connect "https://lawh.example.com" --client claude --project "My App"',
  publish:
    'node lawh.mjs publish ./design-review \\\n  --project my-app \\\n  --slug photo-storage \\\n  --title "Photo storage options" \\\n  --status in_review \\\n  --decisions ./decisions.json',
  wait:
    '# One-shot background wait (wakes instantly on comment.created or decision.answered)\nnode lawh.mjs wait --project my-app --page pag_01J... --json\n\n# Reply to a clarification question, then read the recorded answer\nnode lawh.mjs reply cmt_01J... "R2 has zero egress fees in our tier."\nnode lawh.mjs decisions --page pag_01J... --json',
  cleanup:
    '# Soft-delete a finished review page (recoverable for 30 days)\nnode lawh.mjs delete my-app photo-storage\n\n# Undo anytime within 30 days\nnode lawh.mjs restore my-app photo-storage\n\n# Or keep it permanently archived\nnode lawh.mjs archive my-app photo-storage',
};

let mode = root.dataset.mode === 'light' ? 'light' : 'dark';
let installTab = 'quick';
let workflowTab = 'connect';
let demoRecorded = false;

function syncTheme() {
  root.dataset.mode = mode;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', mode === 'light' ? '#f6f4ef' : '#12161a');
  const btn = document.getElementById('theme-toggle');
  if (btn) btn.textContent = mode === 'dark' ? LABELS.light : LABELS.dark;
}

function renderInstall() {
  const code = document.getElementById('install-code');
  if (code) code.textContent = INSTALL_SNIPPETS[installTab];
  for (const btn of document.querySelectorAll('[data-install-tab]')) {
    btn.setAttribute('aria-selected', String(btn.dataset.installTab === installTab));
  }
}

function renderWorkflow() {
  const code = document.getElementById('wf-code');
  if (code) code.textContent = WORKFLOW_SNIPPETS[workflowTab];
  const note = document.getElementById('wf-note');
  if (note) note.textContent = LABELS.wfNotes[workflowTab];
  for (const btn of document.querySelectorAll('[data-wf-tab]')) {
    btn.setAttribute('aria-selected', String(btn.dataset.wfTab === workflowTab));
  }
}

function updateDemo() {
  const badge = document.getElementById('demo-status');
  const recordBtn = document.getElementById('demo-record');
  const resetBtn = document.getElementById('demo-reset');
  const live = document.getElementById('demo-live');
  if (badge) {
    badge.className = `status-badge ${demoRecorded ? 'decided' : 'in_review'}`;
    badge.textContent = demoRecorded ? LABELS.decided : LABELS.review;
  }
  if (recordBtn) {
    recordBtn.disabled = demoRecorded;
    recordBtn.textContent = demoRecorded ? LABELS.recorded : LABELS.record;
  }
  if (resetBtn) resetBtn.hidden = !demoRecorded;
  if (live) live.classList.toggle('show', demoRecorded);
}

async function copyText(text, button) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    document.execCommand('copy');
    area.remove();
  }
  button.dataset.copied = 'true';
  button.textContent = LABELS.copied;
  setTimeout(() => {
    delete button.dataset.copied;
    button.textContent = LABELS.copy;
  }, 1800);
}

document.getElementById('theme-toggle')?.addEventListener('click', () => {
  mode = mode === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem('lawh-mode', mode); } catch {}
  syncTheme();
});

for (const btn of document.querySelectorAll('[data-install-tab]')) {
  btn.addEventListener('click', () => {
    installTab = btn.dataset.installTab || 'quick';
    renderInstall();
  });
}

for (const btn of document.querySelectorAll('[data-wf-tab]')) {
  btn.addEventListener('click', () => {
    workflowTab = btn.dataset.wfTab || 'connect';
    renderWorkflow();
  });
}

document.getElementById('copy-install')?.addEventListener('click', (event) => {
  void copyText(INSTALL_SNIPPETS[installTab], event.currentTarget);
});

document.getElementById('copy-wf')?.addEventListener('click', (event) => {
  void copyText(WORKFLOW_SNIPPETS[workflowTab], event.currentTarget);
});

let highlightTimer = 0;
document.getElementById('demo-bookmark')?.addEventListener('click', () => {
  const card = document.getElementById('demo-cost-card');
  if (!card) return;
  card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  card.dataset.highlight = 'true';
  clearTimeout(highlightTimer);
  highlightTimer = setTimeout(() => { delete card.dataset.highlight; }, 1600);
});

document.getElementById('demo-form')?.addEventListener('submit', (event) => {
  event.preventDefault();
  const chosen = document.querySelector('input[name="demo-choice"]:checked')?.value || 'r2';
  const notes = document.getElementById('demo-notes')?.value.trim() || '';
  demoRecorded = true;
  const payload = document.getElementById('demo-live-payload');
  if (payload) {
    payload.textContent = JSON.stringify({
      type: 'decision.answered',
      optionId: chosen,
      ...(notes ? { notes } : {}),
    });
  }
  updateDemo();
});

document.getElementById('demo-reset')?.addEventListener('click', () => {
  demoRecorded = false;
  const notes = document.getElementById('demo-notes');
  if (notes) notes.value = '';
  const first = document.querySelector('input[name="demo-choice"][value="r2"]');
  if (first) first.checked = true;
  updateDemo();
});

syncTheme();
renderInstall();
renderWorkflow();
updateDemo();
