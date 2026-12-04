export interface SiteMeta {
  version: string;
  style: string;
  theme: string;
  app: string;
}

const REPO = 'https://github.com/Hamza-Labs-Core/lawh';

const escapeHtml = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const jsonLd = (data: unknown): string => JSON.stringify(data).replace(/</g, '\\u003c');

interface Copy {
  lang: 'en' | 'ar';
  dir: 'ltr' | 'rtl';
  locale: string;
  altLocale: string;
  title: string;
  description: string;
  keywords: string;
  ogAlt: string;
  skip: string;
  brand: string;
  navPrimary: string;
  navInstall: string;
  navDemo: string;
  navAgents: string;
  navSecurity: string;
  signIn: string;
  otherDevice: string;
  light: string;
  altLangLabel: string;
  altLangCode: 'en' | 'ar';
  altLangHref: string;
  heroPill: string;
  heroTitle: string;
  heroSub: string;
  installRegion: string;
  tabQuick: string;
  tabSource: string;
  copy: string;
  metaCloudflare: string;
  metaNoDomain: string;
  metaPasskey: string;
  metaMit: string;
  viewGithub: string;
  readSpec: string;
  demoEyebrow: string;
  demoTitle: string;
  demoDesc: string;
  demoStatusReview: string;
  demoTag: string;
  demoDocTitle: string;
  demoDocLead: string;
  demoChartTitle: string;
  demoBar1: string;
  demoBar2: string;
  demoBar3: string;
  demoCost1: string;
  demoCost2: string;
  demoCost3: string;
  demoQuestion: string;
  demoJumpPrefix: string;
  demoJumpTitle: string;
  demoOptsLabel: string;
  demoOpt1Title: string;
  demoOpt1Sub: string;
  demoRec: string;
  demoOpt2Title: string;
  demoOpt2Sub: string;
  demoOpt3Title: string;
  demoOpt3Sub: string;
  demoNotesLabel: string;
  demoNotesPh: string;
  demoRecord: string;
  demoReset: string;
  demoLiveMsg: string;
  stepsEyebrow: string;
  stepsTitle: string;
  stepsDesc: string;
  cfCalloutTitle: string;
  cfCalloutText: string;
  cfCalloutBtn: string;
  steps: { title: string; desc: string; code: string }[];
  agentsEyebrow: string;
  agentsTitle: string;
  agentsDesc: string;
  wfConnect: string;
  wfPublish: string;
  wfWait: string;
  wfCleanup: string;
  wfNoteDefault: string;
  secEyebrow: string;
  secTitle: string;
  secDesc: string;
  features: { title: string; desc: string }[];
  opsEyebrow: string;
  opsTitle: string;
  opsDesc: string;
  cmdsRegion: string;
  cmds: { cmd: string; desc: string }[];
  faqs: { q: string; a: string }[];
  footerNote: string;
  footerRepo: string;
  footerReleases: string;
  footerSpec: string;
  footerSecurity: string;
  footerLlms: string;
}

const COPY: Record<'en' | 'ar', Copy> = {
  en: {
    lang: 'en',
    dir: 'ltr',
    locale: 'en_US',
    altLocale: 'ar_AR',
    title: 'Lawh — Host your own private AI artifact vault',
    description:
      'Self-hosted private AI artifact vault and reading room on Cloudflare Workers. Claude, Codex, Gemini, or any script publishes sandboxed HTML pages with decisions; you review, bookmark, comment, and decide live with passkeys.',
    keywords:
      'AI artifact vault, self-hosted AI artifacts, Cloudflare Workers, Claude artifacts, Codex artifacts, Gemini artifacts, human in the loop decisions, passkeys, sandboxed HTML',
    ogAlt: 'Lawh — Host your own private AI artifact vault on Cloudflare Workers',
    skip: 'Skip to content',
    brand: 'Lawh',
    navPrimary: 'Primary',
    navInstall: 'Install',
    navDemo: 'Preview',
    navAgents: 'Agents',
    navSecurity: 'Security',
    signIn: 'Sign in',
    otherDevice: 'Another device',
    light: 'Light',
    altLangLabel: 'العربية',
    altLangCode: 'ar',
    altLangHref: '/ar/',
    heroPill: 'Self-hosted on Cloudflare · Release',
    heroTitle: 'Host your own private AI artifact vault.',
    heroSub:
      'A private reading room on your Cloudflare account where Claude, Codex, Gemini, or any agent publishes sandboxed HTML pages with decisions. Review on desktop or phone, inspect full-screen media, and decide live with passkeys.',
    installRegion: 'Install Lawh',
    tabQuick: 'One-command install',
    tabSource: 'From git clone',
    copy: 'Copy',
    metaCloudflare: 'Runs on your Cloudflare account ($5/mo Workers Paid)',
    metaNoDomain: 'No custom domain required',
    metaPasskey: 'Passkey sign-in, zero passwords',
    metaMit: 'MIT open source',
    viewGithub: 'View on GitHub',
    readSpec: 'Read architecture spec',
    demoEyebrow: 'Interactive preview',
    demoTitle: 'Sandboxed artifacts on the left. Real decisions on the right.',
    demoDesc:
      'Published HTML runs inside a locked opaque-origin iframe. Decisions, bookmark jumps, and comments live beside it — try jumping to the chart or recording a choice.',
    demoStatusReview: 'In review',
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
    demoJumpPrefix: 'Jump to:',
    demoJumpTitle: 'Estimated monthly cost',
    demoOptsLabel: 'Decision options',
    demoOpt1Title: 'Object storage (R2)',
    demoOpt1Sub: 'Zero egress fees, single region. ~$2/month.',
    demoRec: 'Recommended',
    demoOpt2Title: 'Database blobs',
    demoOpt2Sub: 'Simpler backup, higher storage cost. ~$30/month.',
    demoOpt3Title: 'Keep files on device',
    demoOpt3Sub: 'No cloud storage; no cross-device sync.',
    demoNotesLabel: 'Optional notes for your agent',
    demoNotesPh: 'Optional notes for your agent…',
    demoRecord: 'Record decision',
    demoReset: 'Reset preview',
    demoLiveMsg: 'Live WebSocket ping sent — waiting agent woke up immediately:',
    stepsEyebrow: 'Host your own in 3 minutes',
    stepsTitle: 'Install once, deploy to your own Cloudflare account.',
    stepsDesc: 'No shared server, no telemetry, no lock-in. Every copy is private and independent.',
    cfCalloutTitle: 'Recommended first step: get the Cloudflare Workers Paid plan ($5/month)',
    cfCalloutText:
      'Lawh runs on Cloudflare Workers, D1, R2, Queues, and Durable Objects. Enable Workers Paid in your Cloudflare dashboard before running lawh init — it includes the Queues and Durable Objects Lawh needs for live WebSocket sync and webhooks.',
    cfCalloutBtn: 'Open Cloudflare Workers plans',
    steps: [
      {
        title: 'Install & run lawh init',
        desc: 'Downloads the latest tagged release into ~/.lawh, signs into Cloudflare, creates Workers, D1, R2, Queues, and Durable Objects after your confirmation, and prints a one-time passkey link.',
        code: 'lawh init',
      },
      {
        title: 'Connect any agent',
        desc: 'Run the zero-dependency agent client (or install the Lawh skill locally). The agent never prints or sends a secret in chat — approve the 8-letter code with your passkey at /connect.',
        code: 'lawh skill install\nnode lawh.mjs connect https://lawh.example.com',
      },
      {
        title: 'Publish, decide & listen live',
        desc: 'Agents publish HTML folders with --decisions, wait in the background over WebSockets for clarification comments or answers, and can archive, soft-delete, or restore pages when done.',
        code: 'node lawh.mjs publish ./page --project app --slug spec\nnode lawh.mjs wait --project app --json',
      },
    ],
    agentsEyebrow: 'Agent workflow',
    agentsTitle: 'Works with Claude, Codex, Gemini, or any script.',
    agentsDesc: 'Every Lawh vault serves its own matching zero-dependency Node client (/lawh.mjs) and agent skill (/connect.md).',
    wfConnect: 'Connect & skill',
    wfPublish: 'Publish artifact',
    wfWait: 'Listen live',
    wfCleanup: 'Delete & undo',
    wfNoteDefault:
      'Agents can propose a new project with --project "My App" for 1-click owner approval on /connect. Owners can also install the skill locally with lawh skill install.',
    secEyebrow: 'Built for trust',
    secTitle: 'Agents write the pages. People hold the decisions.',
    secDesc: 'Strong isolation between untrusted HTML, agent keys, and human decisions.',
    features: [
      {
        title: 'Locked iframe sandbox',
        desc: 'Pages render from a separate content host inside sandbox="allow-scripts" with opaque origin — zero access to cookies, sessions, or the Lawh API.',
      },
      {
        title: 'Full-screen media & decision dock',
        desc: 'Click any image, SVG, or chart to zoom full-screen and answer its linked decision directly from the horizontal bottom dock.',
      },
      {
        title: 'Live WebSockets everywhere',
        desc: 'Per-project Durable Objects push event numbers only to open browsers and listening agents — no refresh needed, and drafts stay intact.',
      },
      {
        title: 'Passkeys & scoped keys',
        desc: 'People sign in with Face ID, Touch ID, or hardware passkeys. Agent keys are project-scoped, expire automatically, and can never answer decisions or mint keys.',
      },
      {
        title: '30-day undo & ZIP export',
        desc: 'Soft-deleted pages stay restorable for 30 days. Export every database row and every published file as ZIP archives anytime.',
      },
      {
        title: 'Teams, Arabic RTL & PWA',
        desc: 'Start solo or turn on Teams with 2–5 approver consensus. Full English and Arabic RTL UI, dark and light themes, WCAG 2.2 AA, and installable mobile PWA.',
      },
    ],
    opsEyebrow: 'Day-2 & FAQ',
    opsTitle: 'Easy to upgrade, back up, or tear down.',
    opsDesc: 'Everything runs through one small CLI with automatic backups and rollback.',
    cmdsRegion: 'Day-2 commands',
    cmds: [
      { cmd: 'lawh self-update', desc: 'Download the latest release & refresh local skills' },
      { cmd: 'lawh upgrade', desc: 'Apply new D1 migrations and redeploy Workers' },
      { cmd: 'lawh rollback', desc: 'Roll back Workers to the previous deployment' },
      { cmd: 'lawh skill install', desc: 'Install or refresh the Lawh skill for local agents' },
      { cmd: 'lawh owner setup', desc: 'Print a one-time passkey setup or recovery link' },
      { cmd: 'lawh destroy', desc: 'Optional ZIP export, then delete Cloudflare resources' },
    ],
    faqs: [
      {
        q: 'What do I need before hosting my own Lawh vault?',
        a: 'Node.js 22.12+, pnpm (or Corepack), Python 3, and a Cloudflare Workers Paid account ($5/month). No custom domain is required — workers.dev works out of the box.',
      },
      {
        q: 'How much does it cost to run?',
        a: 'For personal or small-team usage, everything fits comfortably inside Cloudflare Workers Paid ($5/month) with D1, R2, Queues, and Durable Objects.',
      },
      {
        q: 'Is my Lawh vault private by default?',
        a: 'Yes. Every copy is private, passkey-gated, and sends X-Robots-Tag: noindex, nofollow by default. The public landing page is an optional owner toggle in Settings.',
      },
      {
        q: 'Can I use my own domain?',
        a: 'Yes. During lawh init, pick custom domains and enter two hostnames in your Cloudflare zone (for example lawh.example.com and lawh-media.example.com).',
      },
      {
        q: 'How do remote agents stay up to date?',
        a: 'Any agent can run node lawh.mjs update to atomically refresh both lawh.mjs and its SKILL.md directly from your deployed Lawh server.',
      },
    ],
    footerNote: 'MIT License · Self-hosted private AI artifact vault and reading room.',
    footerRepo: 'Repository',
    footerReleases: 'Releases',
    footerSpec: 'Specification',
    footerSecurity: 'Security model',
    footerLlms: 'llms.txt',
  },
  ar: {
    lang: 'ar',
    dir: 'rtl',
    locale: 'ar_AR',
    altLocale: 'en_US',
    title: 'لوح — استضف خزنة مخرجات الذكاء الاصطناعي الخاصة بك',
    description:
      'خزنة خاصة ومستضافة ذاتيًا لمخرجات وكلاء الذكاء الاصطناعي على Cloudflare Workers. ينشر Claude أو Codex أو Gemini صفحات HTML معزولة مع قرارات، وتراجعها وتقرّر فيها لحظيًا بمفاتيح المرور.',
    keywords:
      'لوح, خزنة مخرجات الذكاء الاصطناعي, استضافة ذاتية, Cloudflare Workers, صفحات HTML معزولة, قرارات تفاعلية, مفاتيح المرور',
    ogAlt: 'لوح — استضف خزنة مخرجات الذكاء الاصطناعي الخاصة بك على Cloudflare Workers',
    skip: 'الانتقال إلى المحتوى',
    brand: 'لوح',
    navPrimary: 'التنقل الرئيسي',
    navInstall: 'التثبيت',
    navDemo: 'معاينة',
    navAgents: 'الوكلاء',
    navSecurity: 'الأمان',
    signIn: 'تسجيل الدخول',
    otherDevice: 'جهاز آخر',
    light: 'فاتح',
    altLangLabel: 'English',
    altLangCode: 'en',
    altLangHref: '/',
    heroPill: 'استضافة ذاتية على Cloudflare · الإصدار',
    heroTitle: 'استضف خزنة مخرجات الذكاء الاصطناعي الخاصة بك.',
    heroSub:
      'غرفة قراءة خاصة على حسابك في Cloudflare، ينشر فيها Claude أو Codex أو Gemini صفحات HTML معزولة بقرارات منظّمة. تصفّحها من الحاسوب أو الهاتف، وافحص الصور بملء الشاشة، وسجّل قرارك لحظيًا بمفاتيح المرور.',
    installRegion: 'تثبيت لوح',
    tabQuick: 'تثبيت بأمر واحد',
    tabSource: 'من git clone',
    copy: 'نسخ',
    metaCloudflare: 'يعمل على حسابك في Cloudflare (باقة Workers Paid بـ ٥ دولارات/شهريًا)',
    metaNoDomain: 'لا يحتاج نطاقًا مخصصًا',
    metaPasskey: 'دخول بمفاتيح المرور بلا كلمات سر',
    metaMit: 'مفتوح المصدر برخصة MIT',
    viewGithub: 'عرض على GitHub',
    readSpec: 'اقرأ مواصفات البنية',
    demoEyebrow: 'معاينة تفاعلية',
    demoTitle: 'مخرجات معزولة في جهة. وقرارات حقيقية في الجهة المقابلة.',
    demoDesc:
      'تُعرض صفحات HTML داخل إطار معزول تمامًا، وتظهر القرارات والانتقال إلى العلامات المرجعية والتعليقات بجانبها — جرّب الانتقال إلى الرسم أو تسجيل قرار.',
    demoStatusReview: 'قيد المراجعة',
    demoTag: 'نشره claude-agent · الإصدار ٢',
    demoDocTitle: 'خيارات تخزين الصور',
    demoDocLead: 'مقارنة بين خيارات تخزين صور المستخدمين (٥٠ غيغابايت / ٥٠٠ ألف قراءة شهريًا).',
    demoChartTitle: 'التكلفة الشهرية التقديرية',
    demoBar1: 'تخزين الكائنات',
    demoBar2: 'قاعدة البيانات',
    demoBar3: 'قرص محلي',
    demoCost1: 'نحو ٢$',
    demoCost2: 'نحو ٣٠$',
    demoCost3: 'نحو ١٢$',
    demoQuestion: 'أين ينبغي تخزين الصور المرفوعة؟',
    demoJumpPrefix: 'انتقل إلى:',
    demoJumpTitle: 'التكلفة الشهرية التقديرية',
    demoOptsLabel: 'خيارات القرار',
    demoOpt1Title: 'تخزين الكائنات (R2)',
    demoOpt1Sub: 'بلا رسوم خروج بيانات، منطقة واحدة. نحو ٢$ شهريًا.',
    demoRec: 'مقترح',
    demoOpt2Title: 'داخل قاعدة البيانات',
    demoOpt2Sub: 'نسخ احتياطي أبسط لكن بتكلفة أعلى. نحو ٣٠$ شهريًا.',
    demoOpt3Title: 'إبقاء الملفات على الجهاز',
    demoOpt3Sub: 'بلا تخزين سحابي وبلا مزامنة بين الأجهزة.',
    demoNotesLabel: 'ملاحظة اختيارية للوكيل',
    demoNotesPh: 'ملاحظة اختيارية للوكيل…',
    demoRecord: 'سجّل القرار',
    demoReset: 'إعادة المعاينة',
    demoLiveMsg: 'أُرسل تنبيه WebSocket فوري — واستيقظ الوكيل المنتظر مباشرة:',
    stepsEyebrow: 'استضفه خلال ٣ دقائق',
    stepsTitle: 'ثبّت مرة واحدة، وانشر على حسابك في Cloudflare.',
    stepsDesc: 'بلا خادم مشترك ولا تتبّع ولا قيود. كل نسخة مستقلة وخاصة تمامًا.',
    cfCalloutTitle: 'الخطوة الأولى الموصى بها: اشترك في باقة Cloudflare Workers Paid (٥ دولارات/شهريًا)',
    cfCalloutText:
      'يعمل لوح على Workers وD1 وR2 وQueues وDurable Objects. فعّل باقة Workers Paid من لوحة Cloudflare قبل تشغيل lawh init — فهي تشمل Queues وDurable Objects اللازمة للمزامنة الفورية وخطافات الويب.',
    cfCalloutBtn: 'افتح باقات Cloudflare Workers',
    steps: [
      {
        title: 'ثبّت وشغّل lawh init',
        desc: 'ينزّل أحدث إصدار في ~/.lawh، ويسجّل دخولك إلى Cloudflare، وينشئ Workers وD1 وR2 وQueues وDurable Objects بعد تأكيدك، ويطبع رابط إعداد مفتاح المرور لمرة واحدة.',
        code: 'lawh init',
      },
      {
        title: 'اربط أي وكيل',
        desc: 'شغّل عميل Node الخالي من الاعتماديات (أو ثبّت مهارة لوح محليًا). لا يطبع الوكيل أي سر في المحادثة — وافق على الرمز من ٨ أحرف بمفتاح مرورك في /connect.',
        code: 'lawh skill install\nnode lawh.mjs connect https://lawh.example.com',
      },
      {
        title: 'انشر وقرّر وتابع لحظيًا',
        desc: 'ينشر الوكيل مجلدات HTML مع --decisions، وينتظر في الخلفية عبر WebSocket لتوضيحاتك أو قراراتك، ويمكنه الأرشفة أو الحذف المؤقت والاستعادة عند الانتهاء.',
        code: 'node lawh.mjs publish ./page --project app --slug spec\nnode lawh.mjs wait --project app --json',
      },
    ],
    agentsEyebrow: 'مسار عمل الوكلاء',
    agentsTitle: 'يعمل مع Claude وCodex وGemini أو أي سكربت.',
    agentsDesc: 'تقدّم كل نسخة من لوح عميلها المطابق (/lawh.mjs) ودليل المهارة (/connect.md) مباشرة.',
    wfConnect: 'الربط والمهارة',
    wfPublish: 'نشر مخرج',
    wfWait: 'استماع فوري',
    wfCleanup: 'الحذف والاستعادة',
    wfNoteDefault:
      'يمكن للوكيل اقتراح مشروع جديد عبر --project "My App" ليوافق عليه المالك بنقرة واحدة في /connect، أو تثبيت المهارة محليًا عبر lawh skill install.',
    secEyebrow: 'مبني على الثقة',
    secTitle: 'الوكلاء يكتبون الصفحات. والبشر يملكون القرار.',
    secDesc: 'عزل صارم بين صفحات HTML غير الموثوقة ومفاتيح الوكلاء وقرارات البشر.',
    features: [
      {
        title: 'عزل صارم داخل iframe',
        desc: 'تُعرض الصفحات من نطاق محتوى مستقل داخل sandbox="allow-scripts" بأصل معتم — بلا أي وصول إلى الجلسات أو الكوكيز أو واجهة لوح.',
      },
      {
        title: 'عارض صور بملء الشاشة مع شريط القرار',
        desc: 'انقر على أي صورة أو رسم SVG أو مخطط لتكبيره بملء الشاشة وتسجيل قراره المرتبط مباشرة من الشريط السفلي.',
      },
      {
        title: 'تحديثات WebSocket فورية في كل مكان',
        desc: 'يرسل Durable Object أرقام الأحداث فقط إلى المتصفحات المفتوحة والوكلاء المنتظرين — بلا تحديث للصفحة ومع حفظ المسودات.',
      },
      {
        title: 'مفاتيح مرور ومفاتيح محدودة الصلاحية',
        desc: 'تسجيل دخول بـ Face ID أو Touch ID أو مفاتيح العتاد. ومفاتيح الوكلاء مقيدة بالمشروع وتنتهي تلقائيًا ولا تملك أبدًا تسجيل قرار.',
      },
      {
        title: 'استعادة خلال ٣٠ يومًا وتصدير ZIP',
        desc: 'الصفحات المحذوفة تبقى قابلة للاستعادة ٣٠ يومًا، ويمكنك تصدير جميع صفوف القاعدة وجميع الملفات بصيغة ZIP في أي وقت.',
      },
      {
        title: 'الفرق والعربية الكاملة وتطبيق PWA',
        desc: 'ابدأ منفردًا أو فعّل الفرق بموافقة جماعية من ٢ إلى ٥ أشخاص. واجهة عربية وإنجليزية كاملة، وضع داكن وفاتح، وتطبيق ويب قابل للتثبيت.',
      },
    ],
    opsEyebrow: 'الإدارة والأسئلة الشائعة',
    opsTitle: 'سهل التحديث والنسخ الاحتياطي والإزالة.',
    opsDesc: 'كل شيء يعمل عبر أداة سطر أوامر واحدة صغيرة مع نسخ احتياطي وتراجع آمن.',
    cmdsRegion: 'أوامر الإدارة',
    cmds: [
      { cmd: 'lawh self-update', desc: 'تنزيل أحدث إصدار وتحديث المهارات المحلية' },
      { cmd: 'lawh upgrade', desc: 'تطبيق ترحيلات D1 الجديدة وإعادة نشر Workers' },
      { cmd: 'lawh rollback', desc: 'التراجع إلى النشر السابق فورًا' },
      { cmd: 'lawh skill install', desc: 'تثبيت أو تحديث مهارة لوح للوكلاء المحليين' },
      { cmd: 'lawh owner setup', desc: 'طباعة رابط إعداد أو استعادة مفتاح المرور' },
      { cmd: 'lawh destroy', desc: 'تصدير ZIP اختياري ثم حذف موارد Cloudflare' },
    ],
    faqs: [
      {
        q: 'ما الذي أحتاجه قبل استضافة خزنة لوح الخاصة بي؟',
        a: 'Node.js 22.12+ وpnpm وPython 3 وحساب Cloudflare Workers Paid (٥ دولارات شهريًا). لا يشترط وجود نطاق مخصص إذ يعمل workers.dev مباشرة.',
      },
      {
        q: 'كم تبلغ تكلفة التشغيل؟',
        a: 'للاستخدام الشخصي أو لفرق صغيرة، يكفي اشتراك Cloudflare Workers Paid (٥ دولارات شهريًا) لتغطية Workers وD1 وR2 وQueues وDurable Objects.',
      },
      {
        q: 'هل نسختي من لوح خاصة افتراضيًا؟',
        a: 'نعم. كل نسخة خاصة ومحمية بمفاتيح المرور وترسل X-Robots-Tag: noindex, nofollow افتراضيًا. الصفحة التعريفية العامة خيار اختياري يفعّله المالك من الإعدادات.',
      },
      {
        q: 'هل يمكنني استخدام نطاقي الخاص؟',
        a: 'نعم. أثناء تشغيل lawh init اختر النطاقات المخصصة وأدخل عنوانين في نطاقك على Cloudflare (مثل lawh.example.com وlawh-media.example.com).',
      },
      {
        q: 'كيف يحدّث الوكلاء البعيدون أنفسهم؟',
        a: 'يمكن لأي وكيل تشغيل node lawh.mjs update لتحديث ملف lawh.mjs ودليل SKILL.md مباشرة من نسختك المنشورة.',
      },
    ],
    footerNote: 'رخصة MIT · خزنة مخرجات ذكاء اصطناعي خاصة ومستضافة ذاتيًا.',
    footerRepo: 'المستودع',
    footerReleases: 'الإصدارات',
    footerSpec: 'المواصفات',
    footerSecurity: 'نموذج الأمان',
    footerLlms: 'llms.txt',
  },
};

export function renderLandingHtml(lang: 'en' | 'ar', origin: string, meta: SiteMeta): string {
  const c = COPY[lang];
  const canonical = lang === 'ar' ? `${origin}/ar/` : `${origin}/`;
  const ogImage = `${origin}/og.png`;
  const versionTag = meta.version.startsWith('v') ? meta.version : `v${meta.version}`;

  const structuredData = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': `${origin}/#website`,
        url: `${origin}/`,
        name: 'Lawh',
        alternateName: 'لوح',
        inLanguage: ['en', 'ar'],
        description: c.description,
      },
      {
        '@type': 'SoftwareApplication',
        '@id': `${origin}/#software`,
        name: 'Lawh',
        alternateName: 'لوح',
        applicationCategory: 'DeveloperApplication',
        operatingSystem: 'Web, Cloudflare Workers',
        softwareVersion: meta.version,
        license: 'https://opensource.org/license/mit',
        isAccessibleForFree: true,
        url: canonical,
        downloadUrl: `${REPO}/releases/latest`,
        codeRepository: REPO,
        screenshot: ogImage,
        image: ogImage,
        inLanguage: lang,
        description: c.description,
        offers: {
          '@type': 'Offer',
          price: '0',
          priceCurrency: 'USD',
        },
        featureList: c.features.map((f) => f.title),
      },
      {
        '@type': 'HowTo',
        name: c.stepsTitle,
        description: c.stepsDesc,
        inLanguage: lang,
        step: c.steps.map((s, i) => ({
          '@type': 'HowToStep',
          position: i + 1,
          name: s.title,
          text: s.desc,
        })),
      },
      {
        '@type': 'FAQPage',
        inLanguage: lang,
        mainEntity: c.faqs.map((item) => ({
          '@type': 'Question',
          name: item.q,
          acceptedAnswer: {
            '@type': 'Answer',
            text: item.a,
          },
        })),
      },
    ],
  };

  const quickInstall = `curl -fsSL https://raw.githubusercontent.com/Hamza-Labs-Core/lawh/main/install.sh | bash\nexport PATH="$HOME/.local/bin:$PATH"\nlawh init`;
  const connectSnippet = `# Download the zero-dependency client from your deployed vault\ncurl -fsSL "https://lawh.example.com/lawh.mjs" -o lawh.mjs\nchmod +x lawh.mjs\n\n# Pair with an 8-letter code (or propose a new project at the same time)\nnode lawh.mjs connect "https://lawh.example.com" --client claude --project "My App"`;

  return `<!doctype html>
<html lang="${c.lang}" dir="${c.dir}" data-mode="dark">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
  <meta name="color-scheme" content="dark light">
  <meta name="theme-color" content="#12161a">
  <title>${escapeHtml(c.title)}</title>
  <meta name="description" content="${escapeHtml(c.description)}">
  <meta name="keywords" content="${escapeHtml(c.keywords)}">
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">
  <link rel="canonical" href="${escapeHtml(canonical)}">
  <link rel="alternate" hreflang="en" href="${escapeHtml(`${origin}/`)}">
  <link rel="alternate" hreflang="ar" href="${escapeHtml(`${origin}/ar/`)}">
  <link rel="alternate" hreflang="x-default" href="${escapeHtml(`${origin}/`)}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Lawh">
  <meta property="og:locale" content="${c.locale}">
  <meta property="og:locale:alternate" content="${c.altLocale}">
  <meta property="og:title" content="${escapeHtml(c.title)}">
  <meta property="og:description" content="${escapeHtml(c.description)}">
  <meta property="og:url" content="${escapeHtml(canonical)}">
  <meta property="og:image" content="${escapeHtml(ogImage)}">
  <meta property="og:image:type" content="image/png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="${escapeHtml(c.ogAlt)}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escapeHtml(c.title)}">
  <meta name="twitter:description" content="${escapeHtml(c.description)}">
  <meta name="twitter:image" content="${escapeHtml(ogImage)}">
  <meta name="twitter:image:alt" content="${escapeHtml(c.ogAlt)}">
  <link rel="manifest" href="/manifest.webmanifest">
  <link rel="icon" href="/icon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
  <script src="${escapeHtml(meta.theme)}"></script>
  <link rel="stylesheet" href="${escapeHtml(meta.style)}">
  <script type="application/ld+json">${jsonLd(structuredData)}</script>
</head>
<body>
  <a class="skip-link" href="#top">${escapeHtml(c.skip)}</a>
  <header class="nav">
    <div class="nav-inner">
      <a class="brand" href="${lang === 'ar' ? '/ar/' : '/'}">
        <img src="/icon.svg" alt="" width="30" height="30">
        <span>${escapeHtml(c.brand)}</span>
      </a>
      <nav class="nav-links" aria-label="${escapeHtml(c.navPrimary)}">
        <a href="#install">${escapeHtml(c.navInstall)}</a>
        <a href="#preview">${escapeHtml(c.navDemo)}</a>
        <a href="#agents">${escapeHtml(c.navAgents)}</a>
        <a href="#security">${escapeHtml(c.navSecurity)}</a>
      </nav>
      <div class="nav-space"></div>
      <div class="nav-actions">
        <a class="btn btn-primary" href="/sign-in">${escapeHtml(c.signIn)}</a>
        <a class="btn" href="/device">${escapeHtml(c.otherDevice)}</a>
        <button id="theme-toggle" class="btn" type="button">${escapeHtml(c.light)}</button>
        <a class="btn" href="${c.altLangHref}" lang="${c.altLangCode}" hreflang="${c.altLangCode}">${escapeHtml(c.altLangLabel)}</a>
      </div>
    </div>
  </header>

  <main id="top">
    <section class="hero" id="install">
      <a class="pill" href="${REPO}/releases/latest" target="_blank" rel="noopener noreferrer">
        <span class="pill-dot" aria-hidden="true"></span>
        <span>${escapeHtml(`${c.heroPill} ${versionTag}`)}</span>
      </a>
      <h1>${escapeHtml(c.heroTitle)}</h1>
      <p class="hero-sub">${escapeHtml(c.heroSub)}</p>

      <div class="install-box" role="region" aria-label="${escapeHtml(c.installRegion)}">
        <div class="install-bar">
          <div class="tabs" role="tablist">
            <button class="tab" type="button" role="tab" aria-selected="true" data-install-tab="quick">${escapeHtml(c.tabQuick)}</button>
            <button class="tab" type="button" role="tab" aria-selected="false" data-install-tab="source">${escapeHtml(c.tabSource)}</button>
          </div>
          <button id="copy-install" class="copy-btn" type="button">${escapeHtml(c.copy)}</button>
        </div>
        <div class="code-wrap" tabindex="0">
          <pre id="install-code">${escapeHtml(quickInstall)}</pre>
        </div>
      </div>

      <div class="meta-row">
        <span><b class="meta-check" aria-hidden="true">✓</b> <span>${escapeHtml(c.metaCloudflare)}</span></span>
        <span><b class="meta-check" aria-hidden="true">✓</b> <span>${escapeHtml(c.metaNoDomain)}</span></span>
        <span><b class="meta-check" aria-hidden="true">✓</b> <span>${escapeHtml(c.metaPasskey)}</span></span>
        <span><b class="meta-check" aria-hidden="true">✓</b> <span>${escapeHtml(c.metaMit)}</span></span>
      </div>

      <div class="hero-links">
        <a class="btn" href="${REPO}" target="_blank" rel="noopener noreferrer">${escapeHtml(c.viewGithub)}</a>
        <a class="btn" href="${REPO}/blob/main/docs/spec/README.md" target="_blank" rel="noopener noreferrer">${escapeHtml(c.readSpec)}</a>
      </div>
    </section>

    <section id="preview">
      <div class="section-head">
        <p class="eyebrow">${escapeHtml(c.demoEyebrow)}</p>
        <h2>${escapeHtml(c.demoTitle)}</h2>
        <p>${escapeHtml(c.demoDesc)}</p>
      </div>

      <div class="demo-frame">
        <div class="demo-chrome">
          <span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>
          <span class="demo-url">${escapeHtml(`${origin}/p/garden-app/photo-storage`)}</span>
          <span id="demo-status" class="status-badge in_review">${escapeHtml(c.demoStatusReview)}</span>
        </div>

        <div class="demo-body">
          <div class="demo-page">
            <span class="demo-page-tag">${escapeHtml(c.demoTag)}</span>
            <h3>${escapeHtml(c.demoDocTitle)}</h3>
            <p>${escapeHtml(c.demoDocLead)}</p>
            <div id="demo-cost-card" class="chart-card">
              <p class="chart-title">${escapeHtml(c.demoChartTitle)}</p>
              <div class="bars">
                <div class="bar-row">
                  <span>${escapeHtml(c.demoBar1)}</span>
                  <div class="bar-track"><div class="bar-fill rec bar-w-12"></div></div>
                  <span class="bar-cost">${escapeHtml(c.demoCost1)}</span>
                </div>
                <div class="bar-row">
                  <span>${escapeHtml(c.demoBar2)}</span>
                  <div class="bar-track"><div class="bar-fill bar-w-92"></div></div>
                  <span class="bar-cost">${escapeHtml(c.demoCost2)}</span>
                </div>
                <div class="bar-row">
                  <span>${escapeHtml(c.demoBar3)}</span>
                  <div class="bar-track"><div class="bar-fill bar-w-40"></div></div>
                  <span class="bar-cost">${escapeHtml(c.demoCost3)}</span>
                </div>
              </div>
            </div>
          </div>

          <form id="demo-form" class="demo-side">
            <h4>${escapeHtml(c.demoQuestion)}</h4>
            <button id="demo-bookmark" type="button" class="bookmark-pill">
              <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 2.5h8a1 1 0 0 1 1 1v10l-5-3-5 3v-10a1 1 0 0 1 1-1Z" /></svg>
              <span>${escapeHtml(c.demoJumpPrefix)} <strong>${escapeHtml(c.demoJumpTitle)}</strong></span>
            </button>
            <div class="demo-opts" role="radiogroup" aria-label="${escapeHtml(c.demoOptsLabel)}">
              <label class="demo-opt">
                <input type="radio" name="demo-choice" value="r2" checked>
                <span>
                  <strong><span>${escapeHtml(c.demoOpt1Title)}</span> <span class="rec-pill">${escapeHtml(c.demoRec)}</span></strong>
                  <small>${escapeHtml(c.demoOpt1Sub)}</small>
                </span>
              </label>
              <label class="demo-opt">
                <input type="radio" name="demo-choice" value="db">
                <span>
                  <strong>${escapeHtml(c.demoOpt2Title)}</strong>
                  <small>${escapeHtml(c.demoOpt2Sub)}</small>
                </span>
              </label>
              <label class="demo-opt">
                <input type="radio" name="demo-choice" value="local">
                <span>
                  <strong>${escapeHtml(c.demoOpt3Title)}</strong>
                  <small>${escapeHtml(c.demoOpt3Sub)}</small>
                </span>
              </label>
            </div>
            <textarea id="demo-notes" class="demo-notes" rows="2" aria-label="${escapeHtml(c.demoNotesLabel)}" placeholder="${escapeHtml(c.demoNotesPh)}"></textarea>
            <div class="demo-actions">
              <button id="demo-record" class="btn btn-primary" type="submit">${escapeHtml(c.demoRecord)}</button>
              <button id="demo-reset" class="btn" type="button" hidden>${escapeHtml(c.demoReset)}</button>
            </div>
            <div id="demo-live" class="demo-live" role="status" aria-live="polite">
              <div>${escapeHtml(c.demoLiveMsg)}</div>
              <code id="demo-live-payload">{"type":"decision.answered","optionId":"r2"}</code>
            </div>
          </form>
        </div>
      </div>
    </section>

    <section>
      <div class="section-head">
        <p class="eyebrow">${escapeHtml(c.stepsEyebrow)}</p>
        <h2>${escapeHtml(c.stepsTitle)}</h2>
        <p>${escapeHtml(c.stepsDesc)}</p>
      </div>

      <div class="callout" role="note">
        <div class="callout-body">
          <p class="callout-title">${escapeHtml(c.cfCalloutTitle)}</p>
          <p class="callout-text">${escapeHtml(c.cfCalloutText)}</p>
        </div>
        <a class="btn btn-primary" href="https://dash.cloudflare.com/?to=/:account/workers/plans" target="_blank" rel="noopener noreferrer">${escapeHtml(c.cfCalloutBtn)}</a>
      </div>

      <div class="steps">
        ${c.steps
          .map(
            (step, index) => `<article class="step-card">
          <span class="step-num">${index + 1}</span>
          <h3>${escapeHtml(step.title)}</h3>
          <p>${escapeHtml(step.desc)}</p>
          <div class="mini-code" tabindex="0"><pre>${escapeHtml(step.code)}</pre></div>
        </article>`,
          )
          .join('\n        ')}
      </div>
    </section>

    <section id="agents">
      <div class="section-head">
        <p class="eyebrow">${escapeHtml(c.agentsEyebrow)}</p>
        <h2>${escapeHtml(c.agentsTitle)}</h2>
        <p>${escapeHtml(c.agentsDesc)}</p>
      </div>

      <div class="workflow-panel">
        <div class="workflow-top">
          <div class="tabs" role="tablist">
            <button class="tab" type="button" role="tab" aria-selected="true" data-wf-tab="connect">${escapeHtml(c.wfConnect)}</button>
            <button class="tab" type="button" role="tab" aria-selected="false" data-wf-tab="publish">${escapeHtml(c.wfPublish)}</button>
            <button class="tab" type="button" role="tab" aria-selected="false" data-wf-tab="wait">${escapeHtml(c.wfWait)}</button>
            <button class="tab" type="button" role="tab" aria-selected="false" data-wf-tab="cleanup">${escapeHtml(c.wfCleanup)}</button>
          </div>
          <button id="copy-wf" class="copy-btn" type="button">${escapeHtml(c.copy)}</button>
        </div>
        <div class="code-wrap" tabindex="0">
          <pre id="wf-code">${escapeHtml(connectSnippet)}</pre>
        </div>
        <p id="wf-note" class="workflow-note">${escapeHtml(c.wfNoteDefault)}</p>
      </div>
    </section>

    <section id="security">
      <div class="section-head">
        <p class="eyebrow">${escapeHtml(c.secEyebrow)}</p>
        <h2>${escapeHtml(c.secTitle)}</h2>
        <p>${escapeHtml(c.secDesc)}</p>
      </div>

      <div class="features">
        ${c.features
          .map(
            (feat) => `<article class="feat">
          <h3>${escapeHtml(feat.title)}</h3>
          <p>${escapeHtml(feat.desc)}</p>
        </article>`,
          )
          .join('\n        ')}
      </div>
    </section>

    <section>
      <div class="section-head">
        <p class="eyebrow">${escapeHtml(c.opsEyebrow)}</p>
        <h2>${escapeHtml(c.opsTitle)}</h2>
        <p>${escapeHtml(c.opsDesc)}</p>
      </div>

      <div class="two-col">
        <div class="cmd-list" role="region" aria-label="${escapeHtml(c.cmdsRegion)}">
          ${c.cmds
            .map((row) => `<div class="cmd-row"><code>${escapeHtml(row.cmd)}</code><span>${escapeHtml(row.desc)}</span></div>`)
            .join('\n          ')}
        </div>

        <div class="faq">
          ${c.faqs
            .map(
              (item, idx) => `<details${idx === 0 ? ' open' : ''}>
            <summary>${escapeHtml(item.q)}</summary>
            <p>${escapeHtml(item.a)}</p>
          </details>`,
            )
            .join('\n          ')}
        </div>
      </div>
    </section>
  </main>

  <footer>
    <div class="footer-inner">
      <span>${escapeHtml(c.footerNote)}</span>
      <div class="footer-links">
        <a href="${REPO}" target="_blank" rel="noopener noreferrer">${escapeHtml(c.footerRepo)}</a>
        <a href="${REPO}/releases" target="_blank" rel="noopener noreferrer">${escapeHtml(c.footerReleases)}</a>
        <a href="${REPO}/blob/main/docs/spec/README.md" target="_blank" rel="noopener noreferrer">${escapeHtml(c.footerSpec)}</a>
        <a href="${REPO}/blob/main/docs/spec/security.md" target="_blank" rel="noopener noreferrer">${escapeHtml(c.footerSecurity)}</a>
        <a href="/llms.txt">${escapeHtml(c.footerLlms)}</a>
      </div>
    </div>
  </footer>

  <script src="${escapeHtml(meta.app)}" defer></script>
</body>
</html>
`;
}

export function renderRobots(origin: string): string {
  return [
    'User-agent: *',
    'Allow: /',
    'Allow: /ar/',
    'Allow: /og.png',
    'Allow: /llms.txt',
    'Allow: /sitemap.xml',
    'Allow: /site/',
    'Disallow: /p/',
    'Disallow: /decisions',
    'Disallow: /comments',
    'Disallow: /settings',
    'Disallow: /connect',
    'Disallow: /link',
    'Disallow: /device',
    'Disallow: /approve',
    'Disallow: /sign-in',
    'Disallow: /app-api/',
    'Disallow: /v1/',
    '',
    `Sitemap: ${origin}/sitemap.xml`,
    '',
  ].join('\n');
}

export function renderSitemap(origin: string): string {
  const en = `${origin}/`;
  const ar = `${origin}/ar/`;
  const esc = escapeHtml;
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
  <url>
    <loc>${esc(en)}</loc>
    <xhtml:link rel="alternate" hreflang="en" href="${esc(en)}" />
    <xhtml:link rel="alternate" hreflang="ar" href="${esc(ar)}" />
    <xhtml:link rel="alternate" hreflang="x-default" href="${esc(en)}" />
    <changefreq>weekly</changefreq>
    <priority>1.0</priority>
  </url>
  <url>
    <loc>${esc(ar)}</loc>
    <xhtml:link rel="alternate" hreflang="en" href="${esc(en)}" />
    <xhtml:link rel="alternate" hreflang="ar" href="${esc(ar)}" />
    <xhtml:link rel="alternate" hreflang="x-default" href="${esc(en)}" />
    <changefreq>weekly</changefreq>
    <priority>0.9</priority>
  </url>
</urlset>
`;
}

export function renderLlms(origin: string, version: string): string {
  const versionTag = version.startsWith('v') ? version : `v${version}`;
  return `# Lawh (لوح) — Host Your Own Private AI Artifact Vault

> A self-hosted reading room on your own Cloudflare account where AI agents (Claude, Codex, Gemini, or any script) publish self-contained HTML pages with structured decisions, and people read, annotate, and decide live from desktop or phone.

- Latest version: ${versionTag}
- License: MIT
- Homepage (English): ${origin}/
- Homepage (Arabic RTL): ${origin}/ar/
- Source repository: ${REPO}
- Specification: ${REPO}/blob/main/docs/spec/README.md
- Security model: ${REPO}/blob/main/docs/spec/security.md
- Agent onboarding skill on this instance: ${origin}/connect.md
- Zero-dependency agent CLI on this instance: ${origin}/lawh.mjs

## Quickstart (Host Your Own)

\`\`\`bash
curl -fsSL https://raw.githubusercontent.com/Hamza-Labs-Core/lawh/main/install.sh | bash
export PATH="$HOME/.local/bin:$PATH"
lawh init
\`\`\`

## Key Capabilities

- **Sandboxed artifacts:** Published HTML, CSS, JS, SVG, canvas, and media render from a separate content host inside \`sandbox="allow-scripts"\` with opaque origin isolation.
- **Structured decisions:** Agents attach per-question options and page section bookmarks; people record decisions directly beside the page or inside the full-screen image viewer dock.
- **Real-time sync:** Per-project Cloudflare Durable Objects push WebSocket pings to open browsers and waiting agents (\`lawh.mjs wait\`).
- **Passkey authentication & scoped agent keys:** Zero passwords, hardware/biometric WebAuthn passkeys, 8-letter pairing codes at \`/connect\`, and project-scoped expiring agent keys.
- **Bilingual & accessible:** Full English and Arabic (RTL) interface, dark and light modes, WCAG 2.2 AA compliance, and installable PWA.
`;
}
