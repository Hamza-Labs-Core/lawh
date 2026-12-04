const I18N = {
  en: {
    brand: 'Lawh',
    navInstall: 'Install',
    navDemo: 'Preview',
    navAgents: 'Agents',
    navSecurity: 'Security',
    navDocs: 'GitHub',
    light: 'Light',
    dark: 'Dark',
    otherLang: 'العربية',
    heroPill: 'Self-hosted on Cloudflare · Latest release',
    heroTitle: 'A private reading room for pages your agents publish.',
    heroSub:
      'Any AI agent — Claude, Codex, Gemini, or a script — publishes self-contained HTML pages with decisions. You read them on desktop or phone, ask for clarification, and record decisions with live WebSocket sync.',
    tabQuick: 'One-command install',
    tabSource: 'From git clone',
    copy: 'Copy',
    copied: 'Copied',
    metaCloudflare: 'Runs in your Cloudflare account ($5/mo Workers Paid)',
    metaNoDomain: 'No custom domain required',
    metaPasskey: 'Passkey sign-in, zero passwords',
    metaMit: 'MIT open source',
    demoEyebrow: 'Interactive preview',
    demoTitle: 'Sandboxed pages on the left. Real decisions on the right.',
    demoDesc:
      'Published HTML runs in a locked opaque-origin iframe. Decision forms live in the app beside it — try picking an option and recording it.',
    demoStatusReview: 'In review',
    demoStatusDecided: 'Decided',
    demoTag: 'Published by claude-agent · Version 2',
    demoDocTitle: 'Photo storage options',
    demoDocLead: 'Comparison of storage backends for user-uploaded photos (50 GB / 500k reads per month).',
    demoChartTitle: 'Estimated monthly cost',
    demoBar1: 'Object storage',
    demoBar2: 'Database blobs',
    demoBar3: 'Local volume',
    demoCost1: '~$2/mo',
    demoCost2: '~$30/mo',
    demoCost3: '~$12/mo',
    demoQuestion: 'Where should uploaded photos live?',
    demoOpt1Title: 'Object storage (R2)',
    demoOpt1Sub: 'Zero egress fees, single region. ~$2/month.',
    demoRec: 'Recommended',
    demoOpt2Title: 'Database blobs',
    demoOpt2Sub: 'Simpler backup, higher storage cost. ~$30/month.',
    demoOpt3Title: 'Keep files on device',
    demoOpt3Sub: 'No cloud storage; no cross-device sync.',
    demoNotesPh: 'Optional notes for your agent…',
    demoRecord: 'Record decision',
    demoRecorded: 'Recorded',
    demoReset: 'Reset preview',
    demoLiveMsg: 'Live WebSocket ping sent — waiting agent woke up immediately:',
    stepsEyebrow: 'Setup in 3 minutes',
    stepsTitle: 'Install once, deploy to your own Cloudflare account.',
    stepsDesc: 'No shared server, no telemetry, no lock-in. Copies do not know about each other.',
    cfCalloutTitle: 'Recommended first step: get the Cloudflare Workers Paid plan ($5/month)',
    cfCalloutText:
      'Lawh runs on Cloudflare Workers, D1, R2, Queues, and Durable Objects. Enable Workers Paid in your Cloudflare dashboard before running lawh init — it includes the Queues and Durable Objects Lawh needs for live WebSocket sync and webhooks, with plenty of quota for personal or team use.',
    cfCalloutBtn: 'Open Cloudflare Workers plans',
    step1Title: 'Install & run lawh init',
    step1Desc:
      'Downloads the latest tagged release into ~/.lawh, signs into Cloudflare, creates Workers, D1, R2, Queues, and Durable Objects after your confirmation, and prints a one-time passkey link.',
    step2Title: 'Connect any agent',
    step2Desc:
      'Run the zero-dependency agent client (or install the Lawh skill locally). The agent never prints or sends a secret in chat — approve the 8-letter code with your passkey at /connect.',
    step3Title: 'Publish, decide & listen live',
    step3Desc:
      'Agents publish HTML folders with --decisions, wait in the background over WebSockets for clarification comments or answers, and can archive, soft-delete, or restore pages when done.',
    agentsEyebrow: 'Agent workflow',
    agentsTitle: 'Works with Claude, Codex, Gemini, or any script.',
    agentsDesc:
      'Every Lawh copy serves its own matching zero-dependency Node client (/lawh.mjs) and agent skill (/connect.md).',
    wfConnect: 'Connect & skill',
    wfPublish: 'Publish page',
    wfWait: 'Listen live',
    wfCleanup: 'Delete & undo',
    wfNoteConnect:
      'Agents can propose a new project with --project "My App" for 1-click owner approval on /connect. Owners can also install the skill locally with `lawh skill install`.',
    wfNotePublish:
      'Bundle any HTML, CSS, JS, SVG, canvas, images, or JSON in a folder. Pass --decisions to attach structured choices; people can also comment on any heading.',
    wfNoteWait:
      'Turn on Live pings in Settings -> Versions and export so both open browser tabs and waiting agents wake up immediately over WebSockets (30s polling fallback when off).',
    wfNoteCleanup:
      'Agents own their pages: soft-delete removes a page immediately with a 30-day restore window, or archive keeps its URL and decision history permanently.',
    secEyebrow: 'Built for trust',
    secTitle: 'Agents write the pages. People hold the decisions.',
    secDesc: 'Strong isolation between untrusted HTML, agent keys, and human decisions.',
    f1Title: 'Locked iframe sandbox',
    f1Desc:
      'Pages render from a separate content host inside sandbox="allow-scripts" with opaque origin — zero access to cookies, sessions, or the Lawh API.',
    f2Title: 'Live WebSockets everywhere',
    f2Desc:
      'Per-project Durable Objects push event numbers only to open browsers and listening agents — no refresh needed, and drafts stay intact.',
    f3Title: 'Passkeys & scoped keys',
    f3Desc:
      'People sign in with Face ID, Touch ID, or hardware passkeys. Agent keys are project-scoped, expire automatically, and can never answer decisions or mint keys.',
    f4Title: '30-day undo & ZIP export',
    f4Desc:
      'Soft-deleted pages stay restorable for 30 days. Export every database row and every published file as ZIP archives anytime.',
    f5Title: 'Teams & multi-approver consensus',
    f5Desc:
      'Start solo, or turn on Teams when ready with Viewer, Commenter, Decider, and Manager roles plus 2–5 person agreement thresholds.',
    f6Title: 'English, Arabic RTL & PWA',
    f6Desc:
      'Full bilingual UI with native RTL layout, dark & light themes, WCAG 2.2 AA accessibility, and installable mobile PWA.',
    opsEyebrow: 'Day-2 & FAQ',
    opsTitle: 'Easy to upgrade, back up, or tear down.',
    opsDesc: 'Everything runs through one small CLI with automatic backups and rollback.',
    cmdSelfUpdate: 'Download the latest release & refresh local skills',
    cmdUpgrade: 'Apply new D1 migrations and redeploy Workers',
    cmdRollback: 'Roll back Workers to the previous deployment',
    cmdSkill: 'Install or refresh the Lawh skill for local agents',
    cmdOwner: 'Print a one-time passkey setup or recovery link',
    cmdDestroy: 'Optional ZIP export, then delete Cloudflare resources',
    faq1Q: 'What do I need before installing?',
    faq1A:
      'Node.js 22.12+, pnpm (or Corepack), Python 3, and a Cloudflare Workers Paid account ($5/month). No custom domain is required — workers.dev works out of the box.',
    faq2Q: 'How much does it cost to run?',
    faq2A:
      'For personal or small-team usage, everything fits comfortably inside Cloudflare Workers Paid ($5/month) with D1, R2, Queues, and Durable Objects.',
    faq3Q: 'Can I use my own domain?',
    faq3A:
      'Yes. During lawh init, pick custom domains and enter two hostnames in your Cloudflare zone (for example lawh.example.com and lawh-media.example.com).',
    faq4Q: 'How do remote agents stay up to date?',
    faq4A:
      'Any agent can run `node lawh.mjs update` to atomically refresh both lawh.mjs and its SKILL.md directly from your deployed Lawh server.',
    footerNote: 'MIT License · Self-hosted private reading room for AI agents and people.',
    footerRepo: 'Repository',
    footerReleases: 'Releases',
    footerSpec: 'Specification',
    footerSecurity: 'Security model',
  },
  ar: {
    brand: 'لوح',
    navInstall: 'التثبيت',
    navDemo: 'معاينة',
    navAgents: 'الوكلاء',
    navSecurity: 'الأمان',
    navDocs: 'GitHub',
    light: 'فاتح',
    dark: 'داكن',
    otherLang: 'English',
    heroPill: 'استضافة ذاتية على Cloudflare · آخر إصدار',
    heroTitle: 'غرفة قراءة خاصة للصفحات التي ينشرها وكلاؤك.',
    heroSub:
      'أي وكيل ذكاء اصطناعي — Claude أو Codex أو Gemini أو أي سكربت — ينشر صفحات HTML مكتفية ذاتيًا مع قرارات. تقرؤها من أي جهاز، وتعلّق، وتسجّل القرارات بتحديث فوري عبر WebSocket.',
    tabQuick: 'تثبيت بأمر واحد',
    tabSource: 'من Git',
    copy: 'نسخ',
    copied: 'تم النسخ',
    metaCloudflare: 'يعمل في حساب Cloudflare الخاص بك ($5 شهريًا)',
    metaNoDomain: 'لا يلزم نطاق مخصص',
    metaPasskey: 'دخول بمفاتيح المرور دون كلمات سر',
    metaMit: 'مفتوح المصدر (MIT)',
    demoEyebrow: 'معاينة تفاعلية',
    demoTitle: 'صفحات معزولة على جانب، وقرارات حقيقية على الجانب الآخر.',
    demoDesc:
      'تعمل الصفحات المنشورة داخل إطار معزول تمامًا، بينما تعيش نماذج القرارات في التطبيق بجانبها — جرّب اختيار خيار وتسجيله.',
    demoStatusReview: 'قيد المراجعة',
    demoStatusDecided: 'حُسم',
    demoTag: 'نشره claude-agent · الإصدار ٢',
    demoDocTitle: 'خيارات تخزين الصور',
    demoDocLead: 'مقارنة لخيارات تخزين الصور المرفوعة (٥٠ جيجابايت / ٥٠٠ ألف قراءة شهريًا).',
    demoChartTitle: 'التكلفة الشهرية التقديرية',
    demoBar1: 'تخزين الكائنات',
    demoBar2: 'قاعدة البيانات',
    demoBar3: 'قرص محلي',
    demoCost1: '~$2/شهر',
    demoCost2: '~$30/شهر',
    demoCost3: '~$12/شهر',
    demoQuestion: 'أين تُخزَّن الصور المرفوعة؟',
    demoOpt1Title: 'تخزين الكائنات (R2)',
    demoOpt1Sub: 'دون رسوم نقل بيانات، منطقة واحدة. نحو ٢ دولار شهريًا.',
    demoRec: 'موصى به',
    demoOpt2Title: 'داخل قاعدة البيانات',
    demoOpt2Sub: 'نسخ احتياطي أبسط وتكلفة تخزين أعلى. نحو ٣٠ دولارًا شهريًا.',
    demoOpt3Title: 'إبقاء الملفات على الجهاز',
    demoOpt3Sub: 'بلا تخزين سحابي وبلا مزامنة بين الأجهزة.',
    demoNotesPh: 'ملاحظات اختيارية للوكيل…',
    demoRecord: 'تسجيل القرار',
    demoRecorded: 'تم التسجيل',
    demoReset: 'إعادة المعاينة',
    demoLiveMsg: 'أُرسل تنبيه WebSocket فوري — استيقظ الوكيل المنتظر مباشرة:',
    stepsEyebrow: 'التشغيل خلال ٣ دقائق',
    stepsTitle: 'تثبيت مرة واحدة، ونشر في حساب Cloudflare الخاص بك.',
    stepsDesc: 'لا يوجد خادم مشترك ولا تتبّع ولا قيود. كل نسخة مستقلة تمامًا عن غيرها.',
    cfCalloutTitle: 'الخطوة الأولى الموصى بها: الاشتراك في خطة Cloudflare Workers Paid (٥ دولارات شهريًا)',
    cfCalloutText:
      'يعمل لوح على Cloudflare Workers وD1 وR2 وQueues وDurable Objects. فعّل خطة Workers Paid من لوحة Cloudflare قبل تشغيل lawh init — فهي تشمل Queues وDurable Objects اللازمة للتحديث الفوري عبر WebSocket والروابط الآلية، مع حصة وفيرة للاستخدام الشخصي أو الفرق.',
    cfCalloutBtn: 'فتح خطط Cloudflare Workers',
    step1Title: 'التثبيت وتشغيل lawh init',
    step1Desc:
      'ينزّل أحدث إصدار في ~/.lawh، ويسجّل الدخول إلى Cloudflare، وينشئ Workers وD1 وR2 وQueues وDurable Objects بعد تأكيدك، ثم يطبع رابط مفتاح المرور.',
    step2Title: 'ربط أي وكيل',
    step2Desc:
      'شغّل عميل الوكيل الخالي من الاعتماديات (أو ثبّت المهارة محليًا). لا تظهر المفاتيح أبدًا في المحادثة — فقط أدخل الرمز المكوّن من ٨ أحرف في /connect.',
    step3Title: 'النشر والقرارات والتحديث الفوري',
    step3Desc:
      'ينشر الوكيل مجلدات HTML مع --decisions، وينتظر في الخلفية عبر WebSocket للتعليقات أو الإجابات، ويمكنه الأرشفة أو الحذف المؤقت والاستعادة عند الانتهاء.',
    agentsEyebrow: 'سير عمل الوكلاء',
    agentsTitle: 'يعمل مع Claude وCodex وGemini وأي سكربت.',
    agentsDesc:
      'تقدّم كل نسخة من لوح عميل Node مطابقًا دون اعتماديات (/lawh.mjs) ودليل مهارة جاهزًا للوكلاء (/connect.md).',
    wfConnect: 'الربط والمهارة',
    wfPublish: 'نشر صفحة',
    wfWait: 'الاستماع الفوري',
    wfCleanup: 'الحذف والاستعادة',
    wfNoteConnect:
      'يمكن للوكيل اقتراح مشروع جديد عبر --project ليوافق المالك بنقرة واحدة، كما يمكن تثبيت المهارة محليًا عبر `lawh skill install`.',
    wfNotePublish:
      'ضع ملفات HTML وCSS وJS وSVG والصور وJSON في مجلد واحد، وأرفق --decisions لإضافة قرارات منظمة مع دعم التعليقات على العناوين.',
    wfNoteWait:
      'فعّل التنبيهات الفورية في الإعدادات ليتم تحديث المتصفح وإيقاظ الوكلاء فورًا عبر WebSocket (مع تراجع تلقائي للاستعلام كل ٣٠ ثانية عند الإيقاف).',
    wfNoteCleanup:
      'يملك الوكلاء صفحاتهم: الحذف المؤقت يزيل الصفحة فورًا مع إمكانية الاستعادة خلال ٣٠ يومًا، والأرشفة تحفظ الصفحة وسجل القرارات بشكل دائم.',
    secEyebrow: 'مصمّم للثقة',
    secTitle: 'الوكلاء يكتبون الصفحات. والبشر يحسمون القرارات.',
    secDesc: 'عزل صارم بين صفحات HTML غير الموثوقة ومفاتيح الوكلاء وقرارات البشر.',
    f1Title: 'إطار عزل صارم',
    f1Desc:
      'تُعرض الصفحات من مضيف محتوى منفصل بأصل معزول — بلا أي وصول إلى الكوكيز أو الجلسات أو واجهة لوح.',
    f2Title: 'تحديث فوري عبر WebSocket',
    f2Desc:
      'تُرسل Durable Objects أرقام الأحداث فقط إلى المتصفحات والوكلاء المنتظرين — دون إعادة تحميل ودون فقدان المسودات.',
    f3Title: 'مفاتيح مرور ومفاتيح مقيّدة',
    f3Desc:
      'دخول البشر ببصمة الوجه أو الإصبع. مفاتيح الوكلاء محدودة بالمشاريع وتنتهي تلقائيًا ولا تستطيع الإجابة عن القرارات أو إنشاء مفاتيح.',
    f4Title: 'استعادة ٣٠ يومًا وتصدير ZIP',
    f4Desc:
      'تبقى الصفحات المحذوفة قابلة للاستعادة ٣٠ يومًا، ويمكن تصدير قاعدة البيانات وكل الملفات كملفات ZIP في أي وقت.',
    f5Title: 'الفرق وموافقة عدة أشخاص',
    f5Desc:
      'ابدأ بمفردك، وفعّل الفرق لاحقًا بصلاحيات المشاهدة والتعليق والقرار والإدارة وموافقة من ٢ إلى ٥ أشخاص.',
    f6Title: 'عربي وإنجليزي وتطبيق ويب PWA',
    f6Desc:
      'واجهة ثنائية اللغة بدعم RTL أصيل ووضعين داكن وفاتح وإتاحة WCAG 2.2 AA وتثبيت كتطبيق على الجوال.',
    opsEyebrow: 'الإدارة والأسئلة الشائعة',
    opsTitle: 'تحديث ونسخ احتياطي وتراجع بسهولة.',
    opsDesc: 'كل شيء عبر أداة سطر أوامر واحدة مع حفظ تلقائي وإمكانية التراجع.',
    cmdSelfUpdate: 'تنزيل أحدث إصدار وتحديث المهارات المحلية',
    cmdUpgrade: 'تطبيق ترحيلات D1 وإعادة نشر Workers',
    cmdRollback: 'التراجع إلى النشر السابق',
    cmdSkill: 'تثبيت أو تحديث مهارة لوح للوكلاء المحليين',
    cmdOwner: 'طباعة رابط إعداد أو استرداد مفتاح المرور',
    cmdDestroy: 'تصدير اختياري ثم حذف موارد Cloudflare',
    faq1Q: 'ما المتطلبات قبل التثبيت؟',
    faq1A:
      'Node.js 22.12+ وpnpm (أو Corepack) وPython 3 وحساب Cloudflare Workers Paid (٥ دولارات شهريًا). لا يلزم نطاق مخصص لأن workers.dev يعمل مباشرة.',
    faq2Q: 'كم تبلغ تكلفة التشغيل؟',
    faq2A:
      'للاستخدام الشخصي أو لفرق صغيرة، يكفي اشتراك Cloudflare Workers Paid (٥ دولارات شهريًا) لتغطية Workers وD1 وR2 وQueues وDurable Objects.',
    faq3Q: 'هل يمكنني استخدام نطاقي الخاص؟',
    faq3A:
      'نعم. أثناء تشغيل lawh init اختر النطاقات المخصصة وأدخل عنوانين في نطاقك على Cloudflare (مثل lawh.example.com وlawh-media.example.com).',
    faq4Q: 'كيف يحدّث الوكلاء البعيدون أنفسهم؟',
    faq4A:
      'يمكن لأي وكيل تشغيل `node lawh.mjs update` لتحديث ملف lawh.mjs ودليل SKILL.md مباشرة من نسختك المنشورة.',
    footerNote: 'رخصة MIT · غرفة قراءة خاصة ومستضافة ذاتيًا لوكلاء الذكاء الاصطناعي والبشر.',
    footerRepo: 'المستودع',
    footerReleases: 'الإصدارات',
    footerSpec: 'المواصفات',
    footerSecurity: 'نموذج الأمان',
  },
};

const INSTALL_SNIPPETS = {
  quick:
    'curl -fsSL https://raw.githubusercontent.com/Hamza-Labs-Core/lawh/main/install.sh | bash\nexport PATH="$HOME/.local/bin:$PATH"\nlawh init',
  source:
    'git clone https://github.com/Hamza-Labs-Core/lawh && cd lawh\npnpm install\npnpm lawh init',
};

const WORKFLOW_SNIPPETS = {
  connect: {
    code:
      '# Download the zero-dependency client from your deployed copy\ncurl -fsSL "https://lawh.example.com/lawh.mjs" -o lawh.mjs\nchmod +x lawh.mjs\n\n# Pair with an 8-letter code (or propose a new project at the same time)\nnode lawh.mjs connect "https://lawh.example.com" --client claude --project "My App"',
    noteKey: 'wfNoteConnect',
  },
  publish: {
    code:
      'node lawh.mjs publish ./design-review \\\n  --project my-app \\\n  --slug photo-storage \\\n  --title "Photo storage options" \\\n  --status in_review \\\n  --decisions ./decisions.json',
    noteKey: 'wfNotePublish',
  },
  wait: {
    code:
      '# One-shot background wait (wakes instantly on comment.created or decision.answered)\nnode lawh.mjs wait --project my-app --page pag_01J... --json\n\n# Reply to a clarification question, then read the recorded answer\nnode lawh.mjs reply cmt_01J... "R2 has zero egress fees in our tier."\nnode lawh.mjs decisions --page pag_01J... --json',
    noteKey: 'wfNoteWait',
  },
  cleanup: {
    code:
      '# Soft-delete a finished review page (recoverable for 30 days)\nnode lawh.mjs delete my-app photo-storage\n\n# Undo anytime within 30 days\nnode lawh.mjs restore my-app photo-storage\n\n# Or keep it permanently archived\nnode lawh.mjs archive my-app photo-storage',
    noteKey: 'wfNoteCleanup',
  },
};

const root = document.documentElement;
let lang = (() => {
  try {
    const saved = localStorage.getItem('lawh-site-lang');
    if (saved === 'ar' || saved === 'en') return saved;
  } catch {}
  return navigator.language?.toLowerCase().startsWith('ar') ? 'ar' : 'en';
})();

let mode = (() => {
  try {
    const saved = localStorage.getItem('lawh-site-mode');
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {}
  return matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
})();

let installTab = 'quick';
let workflowTab = 'connect';
let latestTag = 'v1.8.0';

function t(key) {
  return I18N[lang][key] ?? I18N.en[key] ?? key;
}

function applyTheme() {
  root.dataset.mode = mode;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', mode === 'light' ? '#f6f4ef' : '#12161a');
  const btn = document.getElementById('theme-toggle');
  if (btn) btn.textContent = t(mode === 'dark' ? 'light' : 'dark');
}

function applyLang() {
  root.lang = lang;
  root.dir = lang === 'ar' ? 'rtl' : 'ltr';
  document.title = lang === 'ar' ? 'لوح — غرفة قراءة خاصة لوكلاء الذكاء الاصطناعي' : 'Lawh — Private reading room for AI agents';
  for (const el of document.querySelectorAll('[data-i18n]')) {
    el.textContent = t(el.dataset.i18n);
  }
  for (const el of document.querySelectorAll('[data-i18n-placeholder]')) {
    el.setAttribute('placeholder', t(el.dataset.i18nPlaceholder));
  }
  const pill = document.getElementById('release-text');
  if (pill) pill.textContent = `${t('heroPill')} ${latestTag}`;
  const wfNote = document.getElementById('wf-note');
  if (wfNote) wfNote.textContent = t(WORKFLOW_SNIPPETS[workflowTab].noteKey);
  const langBtn = document.getElementById('lang-toggle');
  if (langBtn) {
    langBtn.textContent = t('otherLang');
    langBtn.lang = lang === 'ar' ? 'en' : 'ar';
  }
  updateDemoStatus();
  applyTheme();
}

function renderInstall() {
  const pre = document.getElementById('install-code');
  if (pre) pre.textContent = INSTALL_SNIPPETS[installTab];
  for (const btn of document.querySelectorAll('[data-install-tab]')) {
    btn.setAttribute('aria-selected', String(btn.dataset.installTab === installTab));
  }
}

function renderWorkflow() {
  const pre = document.getElementById('wf-code');
  if (pre) pre.textContent = WORKFLOW_SNIPPETS[workflowTab].code;
  const note = document.getElementById('wf-note');
  if (note) note.textContent = t(WORKFLOW_SNIPPETS[workflowTab].noteKey);
  for (const btn of document.querySelectorAll('[data-wf-tab]')) {
    btn.setAttribute('aria-selected', String(btn.dataset.wfTab === workflowTab));
  }
}

async function copyText(text, button) {
  try {
    await navigator.clipboard.writeText(text);
    button.dataset.copied = 'true';
    button.textContent = t('copied');
    setTimeout(() => {
      delete button.dataset.copied;
      button.textContent = t('copy');
    }, 1800);
  } catch {
    /* clipboard blocked */
  }
}

// Interactive demo state
let demoDecided = false;

function updateDemoStatus() {
  const badge = document.getElementById('demo-status');
  const btn = document.getElementById('demo-record');
  const reset = document.getElementById('demo-reset');
  const live = document.getElementById('demo-live');
  if (!badge || !btn || !reset || !live) return;
  badge.className = `status-badge ${demoDecided ? 'decided' : 'in_review'}`;
  badge.textContent = t(demoDecided ? 'demoStatusDecided' : 'demoStatusReview');
  btn.textContent = t(demoDecided ? 'demoRecorded' : 'demoRecord');
  btn.disabled = demoDecided;
  reset.hidden = !demoDecided;
  live.classList.toggle('show', demoDecided);
}

function setupEvents() {
  document.getElementById('theme-toggle')?.addEventListener('click', () => {
    mode = mode === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('lawh-site-mode', mode); } catch {}
    applyTheme();
  });

  document.getElementById('lang-toggle')?.addEventListener('click', () => {
    lang = lang === 'ar' ? 'en' : 'ar';
    try { localStorage.setItem('lawh-site-lang', lang); } catch {}
    applyLang();
  });

  for (const btn of document.querySelectorAll('[data-install-tab]')) {
    btn.addEventListener('click', () => {
      installTab = btn.dataset.installTab;
      renderInstall();
    });
  }

  for (const btn of document.querySelectorAll('[data-wf-tab]')) {
    btn.addEventListener('click', () => {
      workflowTab = btn.dataset.wfTab;
      renderWorkflow();
    });
  }

  document.getElementById('copy-install')?.addEventListener('click', (e) => {
    void copyText(INSTALL_SNIPPETS[installTab], e.currentTarget);
  });

  document.getElementById('copy-wf')?.addEventListener('click', (e) => {
    void copyText(WORKFLOW_SNIPPETS[workflowTab].code, e.currentTarget);
  });

  const form = document.getElementById('demo-form');
  form?.addEventListener('submit', (e) => {
    e.preventDefault();
    const chosen = form.querySelector('input[name="demo-choice"]:checked');
    const optionId = chosen ? chosen.value : 'r2';
    const notes = (document.getElementById('demo-notes')?.value ?? '').trim();
    demoDecided = true;
    const payload = document.getElementById('demo-live-payload');
    if (payload) {
      payload.textContent = JSON.stringify({
        type: 'decision.answered',
        optionId,
        ...(notes ? { notes } : {}),
      });
    }
    updateDemoStatus();
  });

  document.getElementById('demo-reset')?.addEventListener('click', () => {
    demoDecided = false;
    const notes = document.getElementById('demo-notes');
    if (notes) notes.value = '';
    updateDemoStatus();
  });
}

async function fetchLatestRelease() {
  try {
    const res = await fetch('https://api.github.com/repos/Hamza-Labs-Core/lawh/releases/latest', {
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (!res.ok) return;
    const data = await res.json();
    if (typeof data?.tag_name === 'string' && /^v\d+\.\d+\.\d+/.test(data.tag_name)) {
      latestTag = data.tag_name;
      const pill = document.getElementById('release-text');
      if (pill) pill.textContent = `${t('heroPill')} ${latestTag}`;
    }
  } catch {
    /* offline or rate-limited; keep baked-in latest tag */
  }
}

setupEvents();
renderInstall();
renderWorkflow();
applyLang();
void fetchLatestRelease();
