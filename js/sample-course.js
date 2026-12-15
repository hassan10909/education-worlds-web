import { uid } from './data.js';

function c(id, term, def, example='', page=1, extra={}) {
  return { id, term, definition: def, example, page, source: `الصفحة ${page}`, ...extra };
}
function q({type, prompt, options, answer, explanation, evidence, chapterId, conceptId, difficulty='medium'}) {
  return { id: uid('q'), type, prompt, options: options || null, answer, explanation, evidence, chapterId, conceptId, difficulty };
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function pick(arr, n) {
  return shuffle(arr).slice(0, Math.max(0, n));
}

export function buildSampleCourse() {
  const courseId = uid('course');
  const ch1 = uid('ch');
  const ch2 = uid('ch');
  const ch3 = uid('ch');

  const concepts1 = [
    c('c1_sec', 'أمن المعلومات', 'حماية المعلومات والأنظمة المعلوماتية من الوصول غير المصرح به أو الاستخدام أو الكشف أو التعطيل أو التعديل أو الإتلاف، بما يضمن استمرار الأعمال وتقليل المخاطر.', 'تشفير بيانات الطلاب ومنع غير المخولين من الاطلاع عليها.', 3, { keywords:['حماية','وصول غير مصرح','مخاطر'] }),
    c('c1_conf', 'السرية (Confidentiality)', 'منع الأشخاص غير المخولين من الاطلاع على المعلومات أو الوصول إليها.', 'كلمة مرور لحساب الطالب.', 5, { keywords:['منع','غير مخولين','اطلاع'] }),
    c('c1_int', 'السلامة/التكامل (Integrity)', 'ضمان عدم تعديل المعلومات أو تغييرها إلا من قبل أشخاص مخولين وبطريقة صحيحة.', 'منع تعديل الدرجات بدون صلاحية.', 6, { keywords:['عدم تعديل','مخولين','صحة البيانات'] }),
    c('c1_avail', 'الإتاحة (Availability)', 'ضمان أن المعلومات والخدمات متاحة للمستخدمين المصرح لهم عند الحاجة إليها.', 'عمل موقع الجامعة أثناء التسجيل.', 7, { keywords:['متاحة','عند الحاجة','مصرح لهم'] }),
    c('c1_auth', 'المصادقة (Authentication)', 'التحقق من هوية المستخدم للتأكد من أنه الشخص الذي يدّعي أنه هو.', 'الدخول باسم مستخدم وكلمة مرور أو بصمة.', 9, { keywords:['التحقق من الهوية'] }),
    c('c1_nonrep', 'عدم الإنكار (Non-repudiation)', 'ضمان عدم قدرة الشخص على إنكار قيامه بعملية أو إرسال رسالة بعد حدوثها.', 'التوقيع الرقمي على معاملة إلكترونية.', 10, { keywords:['عدم الإنكار','إثبات'] }),
  ];

  const concepts2 = [
    c('c2_threat', 'التهديد (Threat)', 'أي حدث أو فعل محتمل يمكن أن يسبب ضرراً لنظام المعلومات أو أصول المؤسسة.', 'محاولة اختراق أو فيروس.', 15, { keywords:['حدث محتمل','ضرر'] }),
    c('c2_vuln', 'نقطة الضعف (Vulnerability)', 'خلل أو ضعف في النظام يمكن أن يستغله التهديد لإحداث ضرر.', 'نظام بدون تحديثات أمنية.', 16, { keywords:['خلل','ضعف','يستغله'] }),
    c('c2_risk', 'الخطر (Risk)', 'احتمال وقوع ضرر عندما يستغل تهديدٌ نقطة ضعفٍ موجودة في النظام.', 'اختراق نظام قديم غير محمي.', 17, { keywords:['احتمال','تهديد','نقطة ضعف'] }),
    c('c2_malware', 'البرمجيات الخبيثة (Malware)', 'برامج ضارة صُممت لإلحاق الضرر بالحاسوب أو الشبكة أو سرقة البيانات أو تعطيلها.', 'فيروس، دودة، حصان طروادة.', 20, { keywords:['برامج ضارة','ضرر'] }),
    c('c2_virus', 'الفيروس (Virus)', 'برنامج خبيث يلتصق بملف أو برنامج وينتشر عند تشغيله، وقد يسبب تلفاً أو تعطيلًا.', 'فيروس ينتشر عبر ملف USB.', 21, { keywords:['يلتصق','ينتشر عند التشغيل'] }),
    c('c2_worm', 'الدودة (Worm)', 'برنامج خبيث ينتشر ذاتياً عبر الشبكات دون الحاجة للالتصاق بملف مضيف.', 'دودة تنتشر عبر البريد أو الشبكة.', 22, { keywords:['ينتشر ذاتياً','شبكات'] }),
    c('c2_trojan', 'حصان طروادة (Trojan)', 'برنامج يبدو مفيداً أو عادياً لكنه يخفي وظيفة خبيثة تتيح مهاجمة النظام أو سرقة البيانات.', 'برنامج مجاني يفتح منفذاً للمهاجم.', 23, { keywords:['يبدو مفيداً','وظيفة خبيثة'] }),
    c('c2_phishing', 'التصيّد (Phishing)', 'محاولة خداع المستخدم للحصول على معلومات حساسة مثل كلمات المرور عبر رسائل أو مواقع مزيفة.', 'رسالة بريد تطلب تحديث كلمة المرور عبر رابط مزيف.', 25, { keywords:['خداع','معلومات حساسة','مواقع مزيفة'] }),
  ];

  const concepts3 = [
    c('c3_password', 'كلمة المرور القوية', 'كلمة مرور يصعب تخمينها وتجمع بين الطول والتنوع وعدم الارتباط بمعلومات شخصية.', 'P@ssw0rd!2026 بدل 123456.', 31, { keywords:['طول','تنوع','صعبة التخمين'] }),
    c('c3_encryption', 'التشفير (Encryption)', 'تحويل البيانات من شكل مقروء إلى شكل غير مفهوم إلا لمن يملك مفتاح فك التشفير.', 'تشفير الرسائل بحيث لا يقرأها إلا المستقبل.', 33, { keywords:['تحويل','غير مفهوم','مفتاح'] }),
    c('c3_backup', 'النسخ الاحتياطي (Backup)', 'إنشاء نسخة إضافية من البيانات لحمايتها واستعادتها عند الفقدان أو التلف.', 'نسخ ملفات المقرر على قرص خارجي وسحابة.', 35, { keywords:['نسخة إضافية','استعادة'] }),
    c('c3_firewall', 'جدار الحماية (Firewall)', 'نظام أمني يراقب حركة البيانات بين الشبكات ويسمح أو يمنع الاتصالات وفق قواعد محددة.', 'منع منفذ مشبوه من الوصول للشبكة.', 37, { keywords:['يراقب','يسمح أو يمنع','قواعد'] }),
    c('c3_2fa', 'التحقق الثنائي (2FA)', 'آلية تحقق تتطلب عاملين مختلفين لإثبات الهوية، مثل كلمة مرور ورمز مؤقت.', 'كلمة مرور + رمز يصل للهاتف.', 39, { keywords:['عاملين','رمز'] }),
    c('c3_policy', 'سياسة أمن المعلومات', 'مجموعة قواعد وإجراءات تحدد كيفية حماية المعلومات واستخدامها داخل المؤسسة.', 'سياسة تحدد طول كلمة المرور وصلاحيات الوصول.', 41, { keywords:['قواعد','إجراءات','حماية'] }),
  ];

  function buildChapter(id, title, order, summary, concepts, pageStart, pageEnd) {
    const questions = buildQuestionsForChapter(id, title, concepts);
    return {
      id, order, title,
      pageStart, pageEnd,
      summary,
      keyIdeas: concepts.slice(0,3).map(x => x.definition),
      examImportance: order === 1 ? 'عالية' : 'متوسطة إلى عالية',
      concepts,
      functions: concepts.filter(x => /حماية|منع|ضمان|تحويل|يراقب|إنشاء|التحقق/.test(x.definition)).map(x => ({ name: x.term, text: x.definition, page: x.page })),
      comparisons: buildComparisons(concepts),
      commonMistakes: buildMistakes(concepts),
      quickReview: concepts.slice(0,4).map(x => `${x.term}: ${x.definition}`),
      questions,
      status: 'ready'
    };
  }

  const chapters = [
    buildChapter(ch1, 'مبادئ أمن المعلومات', 1, 'يقدّم هذا الباب المفاهيم الأساسية لأمن المعلومات وعناصره الجوهرية: السرية، السلامة، والإتاحة، إضافة إلى المصادقة وعدم الإنكار.', concepts1, 3, 12),
    buildChapter(ch2, 'التهديدات والبرمجيات الخبيثة', 2, 'يتناول التهديدات ونقاط الضعف والخطر، ثم يشرح أنواع البرمجيات الخبيثة وأساليب خداع المستخدم مثل التصيّد.', concepts2, 15, 28),
    buildChapter(ch3, 'وسائل الحماية والممارسات الآمنة', 3, 'يركز على الإجراءات والتقنيات المستخدمة لحماية المعلومات مثل كلمات المرور القوية، التشفير، النسخ الاحتياطي، وجدار الحماية.', concepts3, 31, 44),
  ];

  const totalQuestions = chapters.reduce((s,ch)=>s+ch.questions.length,0);
  return {
    id: courseId,
    name: 'أمن المعلومات',
    description: 'مقرر تمهيدي يغطي مفاهيم أمن المعلومات، التهديدات، ووسائل الحماية.',
    language: 'ar',
    sourceType: 'sample',
    fileName: 'نموذج_أمن_المعلومات.pdf',
    totalPages: 44,
    createdAt: new Date().toISOString(),
    analyzedAt: new Date().toISOString(),
    chapters,
    stats: { totalQuestions, totalConcepts: chapters.reduce((s,ch)=>s+ch.concepts.length,0) }
  };
}

function buildComparisons(concepts) {
  const pairs = [];
  for (let i=0;i<concepts.length;i++){
    for (let j=i+1;j<concepts.length;j++){
      const a=concepts[i], b=concepts[j];
      // simple heuristic: similar domain but different terms
      if ((a.id.includes('virus') && b.id.includes('worm')) || (a.id.includes('conf') && b.id.includes('int')) || (a.id.includes('threat') && b.id.includes('vuln')) || (a.id.includes('vuln') && b.id.includes('risk')) || (a.id.includes('auth') && b.id.includes('nonrep'))) {
        pairs.push({ a: a.term, b: b.term, diff: `${a.term}: ${a.definition} بينما ${b.term}: ${b.definition}` });
      }
    }
  }
  return pairs.slice(0,2);
}
function buildMistakes(concepts) {
  const m = [];
  if (concepts.find(x=>x.id.includes('virus')) && concepts.find(x=>x.id.includes('worm'))) m.push('الخلط بين الفيروس والدودة: الفيروس يحتاج ملفاً مضيفاً، أما الدودة فتنتشر ذاتياً عبر الشبكة.');
  if (concepts.find(x=>x.id.includes('conf')) && concepts.find(x=>x.id.includes('int'))) m.push('الخلط بين السرية والسلامة: السرية تمنع الاطلاع غير المصرح به، والسلامة تمنع التعديل غير المصرح به.');
  if (concepts.find(x=>x.id.includes('threat')) && concepts.find(x=>x.id.includes('risk'))) m.push('الخلط بين التهديد والخطر: التهديد حدث محتمل، أما الخطر فهو احتمال وقوع الضرر عند وجود ضعف.');
  if (!m.length && concepts[0]) m.push(`انتبه لتعريف "${concepts[0].term}" بدقة لأنه قابل للصياغة كسؤال تعريف أو صح وخطأ.`);
  return m;
}


function buildQuestionsForChapter(chapterId, chapterTitle, concepts) {
  const qs = [];
  const byId = Object.fromEntries(concepts.map(c => [c.id, c]));
  const terms = concepts.map(c => c.term);

  for (const concept of concepts) {
    // Rule 1: definition -> question
    qs.push(q({
      type: 'mcq',
      prompt: `ما المقصود بـ "${concept.term}"؟`,
      options: shuffle([concept.definition, ...pick(concepts.filter(x=>x.id!==concept.id).map(x=>x.definition), 3)]).slice(0,4),
      answer: concept.definition,
      explanation: `التعريف الصحيح وفقاً للمقرر: ${concept.definition}`,
      evidence: `المصدر: ${concept.source} — "${concept.term}"`,
      chapterId, conceptId: concept.id, difficulty: 'easy'
    }));

    // Rule 5: flip true/false (true)
    qs.push(q({
      type: 'tf',
      prompt: `عبارة: ${concept.term} تعني: ${concept.definition}`,
      options: ['صح', 'خطأ'],
      answer: 'صح',
      explanation: 'العبارة صحيحة لأنها تطابق تعريف المصطلح في المقرر.',
      evidence: `المصدر: ${concept.source}`,
      chapterId, conceptId: concept.id, difficulty: 'easy'
    }));

    // Rule 5: false statement (swap definition)
    const other = concepts.find(x => x.id !== concept.id);
    if (other) {
      qs.push(q({
        type: 'tf',
        prompt: `عبارة: ${concept.term} هو ${other.definition}`,
        options: ['صح', 'خطأ'],
        answer: 'خطأ',
        explanation: `خطأ. هذا التعريف يخص "${other.term}" وليس "${concept.term}". التعريف الصحيح لـ ${concept.term}: ${concept.definition}`,
        evidence: `المصدر: ${concept.source}`,
        chapterId, conceptId: concept.id, difficulty: 'medium'
      }));
    }
  }

  // Rule 3: properties/functions as MCQ (pick concepts with function-like definitions)
  const functional = concepts.filter(x => /منع|ضمان|تحويل|يراقب|إنشاء|التحقق|حماية/.test(x.definition));
  for (const concept of functional.slice(0,4)) {
    qs.push(q({
      type: 'mcq',
      prompt: `أي مما يلي يصف وظيفة/هدف "${concept.term}" بشكل أدق؟`,
      options: shuffle([concept.definition, ...pick(concepts.filter(x=>x.id!==concept.id).map(x=>x.definition), 3)]).slice(0,4),
      answer: concept.definition,
      explanation: `الوظيفة/الهدف الأساسي: ${concept.definition}`,
      evidence: `المصدر: ${concept.source}`,
      chapterId, conceptId: concept.id, difficulty: 'medium'
    }));
  }

  // Rule 4: comparisons
  const compPairs = [];
  for (let i=0;i<concepts.length;i++) for (let j=i+1;j<concepts.length;j++) {
    const a=concepts[i], b=concepts[j];
    const related = (a.id.includes('virus')&&b.id.includes('worm')) || (a.id.includes('conf')&&b.id.includes('int')) || (a.id.includes('int')&&b.id.includes('avail')) || (a.id.includes('conf')&&b.id.includes('avail')) || (a.id.includes('threat')&&b.id.includes('vuln')) || (a.id.includes('vuln')&&b.id.includes('risk')) || (a.id.includes('threat')&&b.id.includes('risk')) || (a.id.includes('virus')&&b.id.includes('trojan')) || (a.id.includes('worm')&&b.id.includes('trojan')) || (a.id.includes('auth')&&b.id.includes('nonrep')) || (a.id.includes('password')&&b.id.includes('2fa')) || (a.id.includes('encryption')&&b.id.includes('backup'));
    if (related) compPairs.push([a,b]);
  }
  for (const [a,b] of compPairs.slice(0,3)) {
    qs.push(q({
      type: 'mcq',
      prompt: `ما الفرق الأصح بين "${a.term}" و"${b.term}"؟`,
      options: shuffle([
        `${a.term}: ${a.definition}؛ أما ${b.term}: ${b.definition}`,
        `${a.term}: ${b.definition}؛ أما ${b.term}: ${a.definition}`,
        `كلاهما له نفس المعنى تماماً ولا يوجد فرق.`,
        `${a.term} إجراء احترازي فقط، و${b.term} لا علاقة له بأمن المعلومات.`
      ]),
      answer: `${a.term}: ${a.definition}؛ أما ${b.term}: ${b.definition}`,
      explanation: `الفرق يعتمد على تعريف كل مصطلح كما ورد في المقرر.`,
      evidence: `${a.source} / ${b.source}`,
      chapterId, conceptId: a.id, difficulty: 'hard'
    }));
  }

  // Rule 6 & 8: matching
  if (concepts.length >= 4) {
    const picked = concepts.slice(0,4);
    qs.push(q({
      type: 'match',
      prompt: `طابق بين المصطلح وتعريفه المناسب (الفصل: ${chapterTitle}):`,
      pairs: picked.map(p => ({ left: p.term, right: p.definition })),
      options: picked.map(p => p.definition),
      answer: Object.fromEntries(picked.map(p => [p.term, p.definition])),
      explanation: 'المطابقة الصحيحة مبنية على التعريفات الواردة في الفصل.',
      evidence: `مصدر: ${chapterTitle}`,
      chapterId, conceptId: picked[0].id, difficulty: 'medium'
    }));
  }

  // Rule 9: small details / scenario
  for (const concept of concepts.slice(0,2)) {
    if (concept.example) {
      const others = concepts.filter(x=>x.id!==concept.id);
      qs.push(q({
        type: 'scenario',
        prompt: `موقف تطبيقي: ${concept.example}\n\nهذا المثال يمثل بشكل أفضل:`,
        options: shuffle([concept.term, ...pick(others.map(x=>x.term), 3)]).slice(0,4),
        answer: concept.term,
        explanation: `المثال يوضح "${concept.term}" لأن ${concept.definition}`,
        evidence: `المصدر: ${concept.source}`,
        chapterId, conceptId: concept.id, difficulty: 'medium'
      }));
    }
  }

  // Rule 7: tool/function mapping (if chapter has protection tools)
  const tools = concepts.filter(x => ['c3_firewall','c3_encryption','c3_backup','c3_2fa','c3_password','c3_policy'].includes(x.id));
  if (tools.length >= 3) {
    qs.push(q({
      type: 'match',
      prompt: 'طابق بين وسيلة الحماية ووظيفتها:',
      pairs: tools.slice(0,4).map(p => ({ left: p.term, right: p.definition })),
      options: tools.slice(0,4).map(p => p.definition),
      answer: Object.fromEntries(tools.slice(0,4).map(p => [p.term, p.definition])),
      explanation: 'كل وسيلة حماية لها وظيفة محددة وفقاً للمقرر.',
      evidence: `مصدر: ${chapterTitle}`,
      chapterId, conceptId: tools[0].id, difficulty: 'medium'
    }));
  }

  return qs;
}

// Build a 42-question exam distributed across chapters
export function buildExam42(course) {
  const chapters = course.chapters || [];
  if (!chapters.length) return [];
  const all = chapters.flatMap(ch => (ch.questions || []).map(q => ({...q, chapterTitle: ch.title})));
  if (all.length === 0) return [];

  // Target distribution by chapter weight (number of concepts)
  const totalConcepts = chapters.reduce((s,ch)=>s + (ch.concepts?.length||1), 0);
  const targets = chapters.map(ch => {
    const weight = (ch.concepts?.length || 1) / totalConcepts;
    return { chapter: ch, count: Math.max(8, Math.round(weight * 42)) };
  });
  // adjust to 42
  let sum = targets.reduce((s,t)=>s+t.count,0);
  while (sum > 42) { const t = targets.find(x=>x.count>8); if(!t) break; t.count--; sum--; }
  while (sum < 42) { targets[0].count++; sum++; }

  const selected = [];
  const used = new Set();
  for (const t of targets) {
    const pool = shuffle(all.filter(q => q.chapterId === t.chapter.id));
    const pickN = [];
    // ensure type mix
    const types = ['mcq','tf','match','scenario'];
    for (const type of types) {
      const found = pool.find(q => q.type === type && !used.has(q.id));
      if (found && pickN.length < t.count) { pickN.push(found); used.add(found.id); }
    }
    for (const q of pool) {
      if (pickN.length >= t.count) break;
      if (used.has(q.id)) continue;
      pickN.push(q); used.add(q.id);
    }
    selected.push(...pickN);
  }
  // fill if short
  for (const q of shuffle(all)) {
    if (selected.length >= 42) break;
    if (!used.has(q.id)) { selected.push(q); used.add(q.id); }
  }
  return shuffle(selected).slice(0, 42).map((q, i) => ({ ...q, examIndex: i + 1 }));
}
