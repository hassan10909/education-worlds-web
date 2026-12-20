import { loadState, saveState, resetState, ensureActive, getActiveCourse, getActiveChapter, getCourse, getChapter, upsertCourse, computeCourseStats, getWeakConcepts, recordAnswer, recordConceptReview, addSession, formatMinutes, timeAgo, escapeHtml, clamp, shuffle, pick, uid, nowISO } from './data.js';
import { buildSampleCourse, buildExam42 } from './sample-course.js';
import { analyzePdfFile } from './pdf.js';

const state = ensureActive(loadState());
let live = { playing: false, conceptIndex: 0, chunkIndex: 0, chunks: [], timerId: null, startedAt: null, elapsedSec: 0, tickId: null };
let quizSession = { questions: [], index: 0, answered: {}, score: 0, correct: 0, wrong: 0 };
let examSession = { questions: [], index: 0, answers: {}, flags: {}, submitted: false, startedAt: null, timerId: null, remainingSec: 0 };
let fcSession = { cards: [], index: 0, flipped: false };

// ---------- Utilities ----------
const $ = (id) => document.getElementById(id);
const $$ = (sel, root=document) => Array.from(root.querySelectorAll(sel));
function toast(msg, type='') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  $('toastContainer').appendChild(el);
  setTimeout(() => el.remove(), 3400);
}
function setText(id, val) { const el=$(id); if(el) el.textContent = val; }
function showPage(page) {
  $$('.page').forEach(p => p.classList.toggle('active', p.id === `page-${page}`));
  $$('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.page === page));
  const titles = {dashboard:'لوحة التحكم',courses:'موادي',upload:'رفع كتاب',analysis:'تحليل المقرر',chapters:'الأبواب',live:'التعلم الحي',flashcards:'بطاقات الحفظ',quiz:'الاختبار التفاعلي',exam:'امتحان 42 سؤالاً',progress:'التقدم والتحليل',settings:'الإعدادات'};
  setText('topbarTitle', titles[page] || 'عوالم التعليم');
  $('sidebar').classList.remove('open');
  // render page
  renderPage(page);
  state.progress.lastSession = { ...(state.progress.lastSession||{}), page, courseId: state.activeCourseId, chapterId: state.activeChapterId, at: nowISO() };
  persist();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
function persist() { saveState(state); }
function getActive() { return { course: getActiveCourse(state), chapter: getActiveChapter(state) }; }
function ensureDemoCourse() {
  if (!state.courses.length) {
    const demo = buildSampleCourse();
    state.courses.push(demo);
    state.activeCourseId = demo.id;
    state.activeChapterId = demo.chapters[0].id;
    persist();
  }
  ensureActive(state);
}
function fmtPct(n){ return `${Math.round(n)}%`; }

function applySettings() {
  document.body.classList.toggle('dark', !!state.settings.darkMode);
  document.body.classList.toggle('reduce-motion', !!state.settings.reduceMotion);
  $('focusModeToggle').checked = !!state.settings.focusMode;
  document.body.classList.toggle('focus-mode', !!state.settings.focusMode);
  $('settingSpeed').value = String(state.settings.speed || 1);
  $('settingTone').value = state.settings.tone || 'simple';
  $('settingHighlight').checked = !!state.settings.highlight;
  $('settingAutoNext').checked = !!state.settings.autoNext;
  $('settingSessionMinutes').value = String(state.settings.sessionMinutes || 25);
  $('settingDarkMode').checked = !!state.settings.darkMode;
  $('settingReduceMotion').checked = !!state.settings.reduceMotion;
  $('audioSpeed').value = String(state.settings.speed || 1);
  if ($('settingAIProvider')) $('settingAIProvider').value = state.settings.aiProvider || 'local';
  if ($('settingOllamaModel')) $('settingOllamaModel').value = state.settings.ollamaModel || 'dolphin3:latest';
  if ($('settingOllamaUrl')) $('settingOllamaUrl').value = state.settings.ollamaUrl || 'http://localhost:11434';
}
function syncCoursePicker() {
  const sel = $('globalCourseSelect');
  const courses = state.courses;
  sel.innerHTML = courses.length ? courses.map(c => `<option value="${c.id}" ${c.id===state.activeCourseId?'selected':''}>${escapeHtml(c.name)}</option>`).join('') : '<option value="">لا يوجد مقرر</option>';
}

// ---------- Navigation / Init ----------
function bindNav() {
  $$('.nav-item[data-page]').forEach(btn => btn.addEventListener('click', () => showPage(btn.dataset.page)));
  $('mobileMenuBtn').addEventListener('click', () => $('sidebar').classList.toggle('open'));
  $('brandHome').addEventListener('click', () => showPage('dashboard'));
  $('quickUploadBtn').addEventListener('click', () => showPage('upload'));
  $('globalCourseSelect').addEventListener('change', (e) => {
    state.activeCourseId = e.target.value;
    const c = getActiveCourse(state);
    state.activeChapterId = c?.chapters?.[0]?.id || null;
    persist(); syncCoursePicker(); renderPage(currentPage());
    toast('تم تغيير المقرر');
  });
  document.addEventListener('click', (e) => {
    const sidebar = $('sidebar');
    if (window.innerWidth <= 980 && sidebar.classList.contains('open') && !sidebar.contains(e.target) && e.target !== $('mobileMenuBtn')) {
      sidebar.classList.remove('open');
    }
  });
}
function currentPage() { return $$('.page').find(p=>p.classList.contains('active'))?.id.replace('page-','') || 'dashboard'; }

// ---------- Landing ----------
function bindLanding() {
  const goApp = (page='dashboard') => { $('landingView').classList.add('hidden'); $('appShell').classList.remove('hidden'); showPage(page); };
  $('landingStartBtn').addEventListener('click', () => { ensureDemoCourse(); goApp('dashboard'); });
  $('landingDemoBtn').addEventListener('click', () => { ensureDemoCourse(); goApp('live'); startLiveSession(); });
  $('heroUploadBtn').addEventListener('click', () => { $('landingView').classList.add('hidden'); $('appShell').classList.remove('hidden'); showPage('upload'); });
  $('heroDemoBtn').addEventListener('click', () => { ensureDemoCourse(); goApp('live'); startLiveSession(); });
}
function maybeSkipLanding() {
  if (state.courses.length || state.progress.sessions.length) {
    $('landingView').classList.add('hidden');
    $('appShell').classList.remove('hidden');
  }
}

// ---------- Dashboard ----------
function renderDashboard() {
  const { course, chapter } = getActive();
  const stats = computeCourseStats(state, course);
  setText('statCompletion', fmtPct(stats.completion));
  setText('statCompletionMeta', course ? `${stats.mastered} مفهوم متقن` : 'لم تبدأ بعد');
  setText('statChapters', `${stats.chaptersDone} / ${stats.chaptersTotal}`);
  setText('statChaptersMeta', course ? course.name : 'اختر مقرراً للبدء');
  setText('statMastered', String(stats.mastered));
  setText('statMasteredMeta', `من أصل ${stats.totalConcepts}`);
  setText('statAccuracy', fmtPct(stats.accuracy));
  setText('statAccuracyMeta', `${stats.answered} سؤال محلول`);
  setText('topbarGreeting', course ? `مرحباً بك 👋 — ${course.name}` : 'مرحباً بك 👋');

  const cont = $('continueLearningCard');
  if (!course || !chapter) {
    cont.innerHTML = `<div class="empty-state">لا يوجد مقرر بعد. <button class="btn btn-primary btn-sm" id="dashEmptyUpload" style="margin-right:8px">رفع كتاب</button> أو <button class="btn btn-secondary btn-sm" id="dashEmptyDemo">جرّب العرض التجريبي</button></div>`;
    cont.querySelector('#dashEmptyUpload')?.addEventListener('click', ()=>showPage('upload'));
    cont.querySelector('#dashEmptyDemo')?.addEventListener('click', ()=>{ ensureDemoCourse(); syncCoursePicker(); renderDashboard(); toast('تم تحميل المقرر التجريبي'); });
    return;
  }
  const concept = chapter.concepts?.[0];
  cont.innerHTML = `
    <div class="continue-course">
      <div class="continue-info">
        <span class="continue-tag">آخر جلسة</span>
        <h4>${escapeHtml(chapter.title)}</h4>
        <p>${escapeHtml(chapter.summary || 'ابدأ التعلم لفهم هذا الباب خطوة بخطوة.')}</p>
        <div class="continue-meta">
          <span>${chapter.concepts?.length || 0} مفهوم</span>
          <span>${chapter.questions?.length || 0} سؤال</span>
          <span>صفحة ${chapter.pageStart || '-'}-${chapter.pageEnd || '-'}</span>
        </div>
        <div class="continue-actions">
          <button class="btn btn-primary" id="contLive">تابع التعلم الحي</button>
          <button class="btn btn-secondary" id="contQuiz">اختبار سريع</button>
        </div>
      </div>
      <div class="continue-visual">
        <div class="cv-label">معاينة المفهوم</div>
        <div class="cv-term">${escapeHtml(concept?.term || '—')}</div>
        <div class="cv-def">${escapeHtml((concept?.definition || '').slice(0, 120))}</div>
      </div>
    </div>`;
  cont.querySelector('#contLive').addEventListener('click', ()=>{ showPage('live'); startLiveSession(); });
  cont.querySelector('#contQuiz').addEventListener('click', ()=>{ showPage('quiz'); startQuiz(); });

  // weak points
  const weak = getWeakConcepts(state, course, 4);
  const weakEl = $('weakPointsList');
  if (!weak.length) {
    weakEl.innerHTML = `<div class="empty-state">لا توجد نقاط ضعف بعد. ابدأ بحل أسئلة أو مراجعة البطاقات لتظهر لك التحليلات.</div>`;
  } else {
    weakEl.innerHTML = weak.map(w => `
      <div class="weak-item">
        <div class="weak-item-icon">!</div>
        <div class="weak-item-body"><strong>${escapeHtml(w.concept.term)}</strong><span>${escapeHtml(w.chapter.title)}</span></div>
        <button class="weak-item-action" data-ch="${w.chapter.id}" data-page="live">راجع</button>
      </div>`).join('');
    weakEl.querySelectorAll('[data-ch]').forEach(btn => btn.addEventListener('click', () => {
      state.activeChapterId = btn.dataset.ch; persist(); showPage(btn.dataset.page); if (btn.dataset.page==='live') startLiveSession();
    }));
  }

  // activity
  const act = $('recentActivityList');
  const sessions = state.progress.sessions.slice(0,5);
  if (!sessions.length) {
    act.innerHTML = `<div class="empty-state">لم تسجل جلسات بعد. ابدأ جلسة تعلم وستظهر هنا.</div>`;
  } else {
    act.innerHTML = sessions.map(s => `
      <div class="activity-item">
        <span class="activity-dot"></span>
        <div class="activity-body"><strong>${escapeHtml(s.title || 'جلسة تعلم')}</strong><span>${escapeHtml(s.detail||'')} — ${timeAgo(s.startedAt)}</span></div>
      </div>`).join('');
  }
}


// ---------- Courses ----------
function renderCourses() {
  const grid = $('coursesGrid');
  if (!state.courses.length) {
    grid.innerHTML = `<div class="panel" style="grid-column:1/-1"><div class="empty-state">لا توجد مواد بعد. <button class="btn btn-primary btn-sm" id="coursesEmptyUpload" style="margin-right:8px">رفع كتاب PDF</button></div></div>`;
    grid.querySelector('#coursesEmptyUpload')?.addEventListener('click', ()=>showPage('upload'));
    return;
  }
  grid.innerHTML = state.courses.map(course => {
    const stats = computeCourseStats(state, course);
    return `
      <article class="course-card">
        <div class="course-card-top">
          <div class="course-icon">📘</div>
          <span class="course-badge">${course.sourceType === 'pdf' ? 'PDF' : 'نموذج'}</span>
        </div>
        <div>
          <h3>${escapeHtml(course.name)}</h3>
          <p>${escapeHtml(course.description || '')}</p>
        </div>
        <div class="course-meta">
          <span>${course.chapters?.length || 0} باب</span>
          <span>${course.totalPages || '-'} صفحة</span>
          <span>${course.stats?.totalQuestions || 0} سؤال</span>
        </div>
        <div class="course-progress">
          <div class="course-progress-meta"><span>الإنجاز</span><span>${fmtPct(stats.completion)}</span></div>
          <div class="progress-track"><div class="progress-fill" style="width:${stats.completion}%"></div></div>
        </div>
        <div class="course-actions">
          <button class="btn btn-primary btn-sm" data-open="${course.id}">فتح</button>
          <button class="btn btn-secondary btn-sm" data-chapters="${course.id}">الأبواب</button>
          <button class="btn btn-ghost btn-sm" data-delete="${course.id}">حذف</button>
        </div>
      </article>`;
  }).join('');
  grid.querySelectorAll('[data-open]').forEach(btn => btn.addEventListener('click', () => {
    state.activeCourseId = btn.dataset.open; const c=getActiveCourse(state); state.activeChapterId=c?.chapters?.[0]?.id||null; persist(); syncCoursePicker(); showPage('analysis');
  }));
  grid.querySelectorAll('[data-chapters]').forEach(btn => btn.addEventListener('click', () => {
    state.activeCourseId = btn.dataset.chapters; const c=getActiveCourse(state); state.activeChapterId=c?.chapters?.[0]?.id||null; persist(); syncCoursePicker(); showPage('chapters');
  }));
  grid.querySelectorAll('[data-delete]').forEach(btn => btn.addEventListener('click', () => {
    if (!confirm('حذف هذا المقرر من الجهاز؟')) return;
    state.courses = state.courses.filter(c=>c.id!==btn.dataset.delete);
    if (state.activeCourseId === btn.dataset.delete) { state.activeCourseId = state.courses[0]?.id || null; state.activeChapterId = state.courses[0]?.chapters?.[0]?.id || null; }
    persist(); syncCoursePicker(); renderCourses(); toast('تم حذف المقرر');
  }));
}

// ---------- Analysis overview ----------
function renderAnalysis() {
  const { course } = getActive();
  setText('analysisCourseTitle', course ? `تحليل: ${course.name}` : 'تحليل المقرر');
  setText('analysisCourseMeta', course ? `${course.chapters.length} باب • ${course.totalPages || '-'} صفحة • ${course.stats?.totalQuestions || 0} سؤال مستخرج` : 'اختر مقرراً.');
  const root = $('analysisOverview');
  if (!course) { root.innerHTML = `<div class="panel"><div class="empty-state">لا يوجد مقرر محدد.</div></div>`; return; }
  const stats = computeCourseStats(state, course);
  root.innerHTML = `
    <div class="overview-hero">
      <div class="overview-kpi"><span>الأبواب</span><strong>${course.chapters.length}</strong></div>
      <div class="overview-kpi"><span>المفاهيم</span><strong>${course.stats?.totalConcepts || 0}</strong></div>
      <div class="overview-kpi"><span>الأسئلة</span><strong>${course.stats?.totalQuestions || 0}</strong></div>
      <div class="overview-kpi"><span>الإنجاز</span><strong>${fmtPct(stats.completion)}</strong></div>
    </div>
    <div class="panel">
      <div class="panel-head"><div><h3>خريطة الأبواب</h3><p class="muted">حالة كل باب وما يحتويه</p></div></div>
      <div class="overview-chapters">
        ${course.chapters.map(ch => `
          <div class="chapter-item" data-goto-ch="${ch.id}" style="cursor:pointer">
            <div class="chapter-item-top"><span class="chapter-num">باب ${ch.order}</span><span class="chapter-status">${ch.status==='ready'?'جاهز':'يحتاج مراجعة'}</span></div>
            <h4>${escapeHtml(ch.title)}</h4>
            <p>${escapeHtml((ch.summary||'').slice(0,140))}</p>
          </div>`).join('')}
      </div>
    </div>`;
  root.querySelectorAll('[data-goto-ch]').forEach(el => el.addEventListener('click', () => { state.activeChapterId = el.dataset.gotoCh; persist(); showPage('chapters'); }));
}

// ---------- Chapters ----------
function renderChapters() {
  const { course, chapter } = getActive();
  setText('chaptersCourseMeta', course ? `${course.name} — ${course.chapters.length} باب` : 'اختر مقرراً لعرض الأبواب.');
  const list = $('chaptersList');
  const detail = $('chapterDetail');
  if (!course) { list.innerHTML = `<div class="empty-state">لا يوجد مقرر.</div>`; detail.innerHTML = `<div class="empty-state-panel"><div class="empty-icon">📘</div><h3>اختر باباً</h3><p class="muted">ارفع كتاباً أولاً.</p></div>`; return; }
  const q = ($('chapterSearchInput').value || '').trim().toLowerCase();
  const chapters = course.chapters.filter(ch => !q || ch.title.toLowerCase().includes(q) || (ch.summary||'').toLowerCase().includes(q));
  setText('chaptersCountLabel', `${chapters.length} باب`);
  list.innerHTML = chapters.map(ch => `
    <div class="chapter-item ${chapter && ch.id===chapter.id ? 'active':''}" data-chapter-id="${ch.id}">
      <div class="chapter-item-top"><span class="chapter-num">باب ${ch.order}</span><span class="chapter-status">${ch.concepts.length} مفهوم</span></div>
      <h4>${escapeHtml(ch.title)}</h4>
      <p>${escapeHtml(ch.summary || '')}</p>
    </div>`).join('') || `<div class="empty-state">لا توجد نتائج.</div>`;
  list.querySelectorAll('[data-chapter-id]').forEach(el => el.addEventListener('click', () => { state.activeChapterId = el.dataset.chapterId; persist(); renderChapters(); }));

  if (!chapter) { detail.innerHTML = `<div class="empty-state-panel"><div class="empty-icon">📘</div><h3>اختر باباً</h3></div>`; return; }
  const weak = getWeakConcepts(state, course, 50).filter(w=>w.chapter.id===chapter.id).slice(0,3);
  detail.innerHTML = `
    <div class="chapter-detail-head">
      <span class="chapter-num">باب ${chapter.order}</span>
      <h2>${escapeHtml(chapter.title)}</h2>
      <p class="muted" style="line-height:1.9">${escapeHtml(chapter.summary || '')}</p>
      <div class="detail-badges">
        <span class="badge blue">${chapter.concepts.length} مفهوم</span>
        <span class="badge green">${chapter.questions.length} سؤال</span>
        <span class="badge amber">الأهمية: ${escapeHtml(chapter.examImportance || 'متوسطة')}</span>
        <span class="badge">صفحات ${chapter.pageStart || '-'}-${chapter.pageEnd || '-'}</span>
      </div>
    </div>
    <div class="detail-grid">
      <div class="detail-block"><h4>الفكرة الأساسية</h4><ul>${(chapter.keyIdeas?.length?chapter.keyIdeas:[chapter.summary]).slice(0,3).map(x=>`<li>${escapeHtml(x)}</li>`).join('')}</ul></div>
      <div class="detail-block"><h4>أهم التعريفات</h4><ul>${chapter.concepts.slice(0,5).map(c=>`<li><strong>${escapeHtml(c.term)}:</strong> ${escapeHtml(c.definition)}</li>`).join('') || '<li>غير مدعوم بوضوح من النص المتاح.</li>'}</ul></div>
      <div class="detail-block"><h4>نقاط مهمة للحفظ</h4><ul>${(chapter.quickReview?.length?chapter.quickReview:chapter.concepts.slice(0,4).map(c=>c.term)).slice(0,5).map(x=>`<li>${escapeHtml(x)}</li>`).join('')}</ul></div>
      <div class="detail-block"><h4>نقاط الخلط المتوقعة</h4><ul>${(chapter.commonMistakes?.length?chapter.commonMistakes:['لا توجد ملاحظات بعد — ستظهر بعد الحل.']).map(x=>`<li>${escapeHtml(x)}</li>`).join('')}</ul></div>
    </div>
    <div class="detail-actions">
      <button class="btn btn-primary" id="chapterStartLive">ابدأ التعلم الحي</button>
      <button class="btn btn-secondary" id="chapterStartFlash">بطاقات الحفظ</button>
      <button class="btn btn-secondary" id="chapterStartQuiz">اختبار الباب</button>
      <button class="btn btn-ghost" id="chapterStartExam">امتحان شامل</button>
    </div>`;
  detail.querySelector('#chapterStartLive').addEventListener('click', ()=>{ showPage('live'); startLiveSession(); });
  detail.querySelector('#chapterStartFlash').addEventListener('click', ()=>{ showPage('flashcards'); startFlashcards(); });
  detail.querySelector('#chapterStartQuiz').addEventListener('click', ()=>{ showPage('quiz'); startQuiz(chapter.id); });
  detail.querySelector('#chapterStartExam').addEventListener('click', ()=>{ showPage('exam'); startExam(); });
}


// ---------- Live Learning (core) ----------
function getLessonConcepts(chapter) {
  if (!chapter) return [];
  // Build teaching sequence: for each concept create a teaching unit
  return (chapter.concepts || []).map((concept, i) => {
    const explain = buildExplanation(concept, i, chapter);
    return { ...concept, explain, chunks: splitToChunks(explain) };
  });
}

function buildExplanation(concept, index, chapter) {
  const tone = state.settings.tone;
  const term = concept.term;
  const def = concept.definition;
  const ex = concept.example ? `مثال: ${concept.example}` : '';
  const parts = [];
  if (tone === 'exam') {
    parts.push(`نقطة مهمة للامتحان: ${term}.`);
    parts.push(`التعريف: ${def}.`);
    if (ex) parts.push(`${ex}.`);
    parts.push(`تذكر هذا التعريف بدقة لأنه قد يأتي في سؤال صح وخطأ أو اختيار من متعدد.`);
  } else if (tone === 'formal') {
    parts.push(`المفهوم: ${term}.`);
    parts.push(`التعريف: ${def}.`);
    if (ex) parts.push(`${ex}.`);
    parts.push(`هذا المفهوم ضمن موضوع ${chapter.title}.`);
  } else {
    parts.push(`خلينا نفهم "${term}" ببساطة.`);
    parts.push(`يعني: ${def}.`);
    if (ex) parts.push(`${ex}.`);
    parts.push(`ركز معي: ${term} من النقاط المهمة في هذا الباب.`);
  }
  return parts.map(s => s.replace(/\.\.+/g,'.').trim()).filter(Boolean);
}

function splitToChunks(textParts) {
  // each part is a chunk; also split long parts by sentence punctuation
  const out = [];
  for (const part of textParts) {
    const pieces = part.split(/(?<=[\.؟!])\s+/).map(s=>s.trim()).filter(Boolean);
    if (pieces.length === 0) out.push(part);
    else out.push(...pieces);
  }
  return out;
}

function renderLive() {
  const { course, chapter } = getActive();
  const chSel = $('liveChapterSelect');
  if (course) {
    chSel.innerHTML = course.chapters.map(ch => `<option value="${ch.id}" ${chapter&&ch.id===chapter.id?'selected':''}>${escapeHtml(ch.title)}</option>`).join('');
  } else {
    chSel.innerHTML = '<option>لا يوجد مقرر</option>';
  }
  setText('liveChapterMeta', chapter ? `${course.name} — ${chapter.title}` : 'اختر مقرراً وباباً للبدء.');
  renderLiveConcept();
}

function currentLesson() {
  const { chapter } = getActive();
  const concepts = getLessonConcepts(chapter);
  return { chapter, concepts, concept: concepts[clamp(live.conceptIndex,0,Math.max(0,concepts.length-1))] || null };
}

function renderLiveConcept() {
  const { chapter, concepts, concept } = currentLesson();
  const total = concepts.length;
  live.conceptIndex = clamp(live.conceptIndex, 0, Math.max(0,total-1));
  const idx = live.conceptIndex;
  setText('visualCounter', `${total ? idx+1 : 0} / ${total}`);
  setText('audioProgressLabel', `النقطة ${total ? idx+1 : 0} من ${total}`);
  const fill = total ? ((idx + (live.chunkIndex / Math.max(1, live.chunks.length))) / total) * 100 : 0;
  $('audioProgressFill').style.width = `${fill}%`;

  // points strip
  $('pointsStrip').innerHTML = concepts.map((c,i)=>`
    <button class="point-chip ${i===idx?'active':''}" data-point="${i}">
      <span class="point-chip-num">نقطة ${i+1}</span>
      <span class="point-chip-title">${escapeHtml(c.term)}</span>
    </button>`).join('') || `<div class="empty-note">لا توجد مفاهيم مستخرجة لهذا الباب.</div>`;
  $$('#pointsStrip [data-point]').forEach(btn=>btn.addEventListener('click', ()=>{ goToConcept(Number(btn.dataset.point), true); }));

  if (!concept) {
    $('visualStage').innerHTML = `<div class="visual-card"><div class="visual-card-tag">لا يوجد محتوى</div><div class="visual-card-title">لم يتم استخراج مفاهيم</div><div class="visual-card-body">ارفع ملف PDF نصي أو استخدم المقرر التجريبي.</div></div>`;
    $('transcriptBox').innerHTML = `<div class="empty-note">لا يوجد شرح متاح.</div>`;
    $('visualTypeBadge').textContent = '—';
    $('quickCheckBox').innerHTML = '';
    return;
  }

  $('visualTypeBadge').textContent = concept.example ? 'تعريف + مثال' : 'تعريف';
  $('visualTitle').textContent = concept.term;
  const highlightTerm = escapeHtml(concept.term);
  const defHtml = escapeHtml(concept.definition);
  $('visualStage').innerHTML = `
    <div class="visual-card">
      <div class="visual-card-tag">المفهوم الأساسي</div>
      <div class="visual-card-title">${highlightTerm} <span class="en">${escapeHtml(concept.source || '')}</span></div>
      <div class="visual-card-body">${defHtml}</div>
      ${concept.example ? `<div class="visual-card-note"><strong>مثال:</strong> ${escapeHtml(concept.example)}</div>` : `<div class="visual-card-note"><strong>نصيحة للحفظ:</strong> اربط المصطلح بكلمة مفتاحية من التعريف ثم كرره بصوتك.</div>`}
      <div class="visual-card-note" style="margin-top:10px"><strong>الكلمات المفتاحية:</strong> ${(concept.keywords||[]).slice(0,5).map(k=>`<span class="badge blue" style="margin:2px">${escapeHtml(k)}</span>`).join('') || '<span class="muted">—</span>'}</div>
    </div>`;

  // transcript
  live.chunks = concept.chunks || splitToChunks(buildExplanation(concept, idx, chapter));
  $('transcriptBox').innerHTML = live.chunks.map((chunk,i)=>`
    <div class="transcript-line ${i===live.chunkIndex?'active': i<live.chunkIndex?'done':''}" data-chunk="${i}">${escapeHtml(chunk)}</div>
  `).join('');
  $$('#transcriptBox [data-chunk]').forEach(el=>el.addEventListener('click', ()=>{ live.chunkIndex = Number(el.dataset.chunk); renderTranscriptState(); speakCurrentChunk(); }));

  renderQuickCheck(concept, chapter);
}

function renderTranscriptState() {
  $$('#transcriptBox .transcript-line').forEach((el,i)=>{
    const isActive = i===live.chunkIndex;
    el.classList.toggle('active', isActive);
    el.classList.toggle('done', i < live.chunkIndex);
    // reset word highlight when not active
    if (!isActive && live.chunks[i]) el.textContent = live.chunks[i];
  });
  const active = $('transcriptBox').querySelector('.transcript-line.active');
  if (active && live.chunks[live.chunkIndex] && !active.querySelector('mark')) active.textContent = live.chunks[live.chunkIndex];
  if (active) active.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  const { concepts } = currentLesson();
  const total = concepts.length;
  const fill = total ? ((live.conceptIndex + (live.chunkIndex / Math.max(1, live.chunks.length))) / total) * 100 : 0;
  $('audioProgressFill').style.width = `${fill}%`;
}

function setAudioStatus(status) {
  const el = $('audioStatus');
  const dot = el.querySelector('.status-dot');
  dot.className = `status-dot ${status==='playing'?'playing': status==='paused'?'paused':'idle'}`;
  el.querySelector('span:last-child').textContent = status==='playing'?'يشرح الآن': status==='paused'?'متوقف مؤقتاً':'جاهز';
  $('teacherWave').classList.toggle('playing', status==='playing');
  $('playIcon').classList.toggle('hidden', status==='playing');
  $('pauseIcon').classList.toggle('hidden', status!=='playing');
}

let speechKeepAlive = null;
let fallbackAudio = null;
let fallbackQueue = [];
let fallbackPlaying = false;
let fallbackIndex = 0;
let fallbackOnDone = null;
let fallbackOnError = null;

function clearSpeechKeepAlive(){ if (speechKeepAlive) { clearInterval(speechKeepAlive); speechKeepAlive = null; } }
function startSpeechKeepAlive(){
  clearSpeechKeepAlive();
  // Chrome/Edge bug: speechSynthesis may pause silently on long utterances.
  speechKeepAlive = setInterval(() => {
    const syn = window.speechSynthesis;
    if (!syn) return;
    if (live.playing && syn.speaking && !syn.paused) {
      try { syn.pause(); syn.resume(); } catch(e) {}
    }
  }, 10000);
}
function stopFallbackAudio(){
  fallbackPlaying = false;
  fallbackQueue = [];
  fallbackIndex = 0;
  if (fallbackAudio) {
    try { fallbackAudio.pause(); fallbackAudio.src=''; } catch(e) {}
    fallbackAudio = null;
  }
}
function stopSpeech() {
  clearSpeechKeepAlive();
  stopFallbackAudio();
  try { window.speechSynthesis?.cancel(); } catch(e) {}
  live.playing = false;
  setAudioStatus('idle');
}
function pauseSpeech() {
  clearSpeechKeepAlive();
  try { if (window.speechSynthesis?.speaking) window.speechSynthesis.pause(); } catch(e) {}
  if (fallbackAudio && fallbackPlaying) { try { fallbackAudio.pause(); } catch(e) {} }
  live.playing = false;
  setAudioStatus('paused');
}
function resumeSpeech() {
  try {
    const syn = window.speechSynthesis;
    if (syn?.paused) {
      syn.resume();
      live.playing = true;
      setAudioStatus('playing');
      startSpeechKeepAlive();
      return true;
    }
  } catch(e) {}
  if (fallbackAudio && !fallbackPlaying && fallbackQueue.length) {
    try { fallbackAudio.play(); fallbackPlaying = true; live.playing = true; setAudioStatus('playing'); return true; } catch(e) {}
  }
  return false;
}
function splitTtsChunks(text, maxLen=160) {
  const clean = String(text||'').replace(/\s+/g,' ').trim();
  if (!clean) return [];
  const parts = clean.split(/(?<=[\.\!\?\؟\n،,؛;:])\s+/);
  const out = [];
  let buf = '';
  for (const part of parts) {
    if (!part) continue;
    if ((buf + ' ' + part).trim().length <= maxLen) buf = (buf ? buf + ' ' : '') + part;
    else {
      if (buf) out.push(buf.trim());
      if (part.length <= maxLen) { buf = part; }
      else {
        for (let i=0;i<part.length;i+=maxLen) out.push(part.slice(i,i+maxLen).trim());
        buf = '';
      }
    }
  }
  if (buf) out.push(buf.trim());
  return out.filter(Boolean);
}
function buildOnlineTtsUrls(text, lang) {
  const q = encodeURIComponent(text);
  const tl = encodeURIComponent(lang);
  return [
    `https://translate.googleapis.com/translate_tts?ie=UTF-8&tl=${tl}&client=gtx&q=${q}`,
    `https://translate.google.com/translate_tts?ie=UTF-8&tl=${tl}&client=tw-ob&q=${q}`
  ];
}
function playAudioUrlList(urls, rate, onDone, onError) {
  let i = 0;
  const tryNext = () => {
    if (i >= urls.length) { onError?.(); return; }
    const url = urls[i++];
    fallbackAudio = new Audio(url);
    fallbackAudio.crossOrigin = 'anonymous';
    fallbackAudio.playbackRate = rate;
    fallbackAudio.onplay = () => { fallbackPlaying = true; live.playing = true; setAudioStatus('playing'); };
    fallbackAudio.onended = () => { fallbackPlaying = false; onDone?.(); };
    fallbackAudio.onerror = () => { fallbackPlaying = false; tryNext(); };
    const p = fallbackAudio.play();
    if (p && p.catch) p.catch(() => { fallbackPlaying = false; tryNext(); });
  };
  tryNext();
}
function speakWithAudioFallback(text, onDone, onError) {
  const chunks = splitTtsChunks(text, 160);
  if (!chunks.length) { onError?.(); return; }
  stopFallbackAudio();
  fallbackQueue = chunks;
  fallbackIndex = 0;
  fallbackOnDone = onDone;
  fallbackOnError = onError;
  const lang = resolveAudioLang(text).toLowerCase().startsWith('en') ? 'en' : 'ar';
  const rate = Number($('audioSpeed')?.value || state.settings.speed || 1);
  const playNext = () => {
    if (!fallbackQueue.length) return;
    if (fallbackIndex >= fallbackQueue.length) { stopFallbackAudio(); onDone?.(); return; }
    const q = fallbackQueue[fallbackIndex++];
    const urls = buildOnlineTtsUrls(q, lang);
    playAudioUrlList(urls, rate, () => playNext(), () => { stopFallbackAudio(); onError?.(); });
  };
  playNext();
}
function testAudio() {
  const sampleAr = 'مرحباً، هذا اختبار للصوت العربي. إذا سمعتني بوضوح فالصوت يعمل بشكل ممتاز.';
  const sampleEn = 'Hello, this is an English voice test. If you can hear me clearly, audio is working.';
  const lang = (state.settings.audioLang || 'auto');
  const text = lang === 'en' ? sampleEn : sampleAr;
  const source = state.settings.audioSource || 'auto';
  const syn = window.speechSynthesis;
  stopSpeech();
  updateAudioSupportNote();
  if (source === 'online') {
    speakWithAudioFallback(text, ()=>{ setAudioStatus('idle'); }, ()=>{ toast('تعذر تشغيل الصوت الأونلاين. تأكد من الإنترنت.', 'warn'); setAudioStatus('idle'); });
    return;
  }
  if (!syn) {
    if (source === 'device') { toast('صوت الجهاز غير متاح على هذا المتصفح.', 'warn'); setAudioStatus('idle'); return; }
    speakWithAudioFallback(text, ()=>{ setAudioStatus('idle'); }, ()=>{ toast('تعذر تشغيل الصوت على هذا الجهاز.', 'warn'); setAudioStatus('idle'); });
    return;
  }
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = resolveAudioLang(text);
  utter.rate = Number($('audioSpeed')?.value || state.settings.speed || 1);
  utter.pitch = 1;
  const voice = getSelectedVoice(utter.lang);
  if (voice) utter.voice = voice;
  utter.onstart = () => { setAudioStatus('playing'); startSpeechKeepAlive(); };
  utter.onend = () => { clearSpeechKeepAlive(); setAudioStatus('idle'); };
  utter.onerror = () => {
    clearSpeechKeepAlive();
    if (source === 'device') { toast('تعذر تشغيل صوت الجهاز. جرّب مصدر "أونلاين".', 'warn'); setAudioStatus('idle'); return; }
    speakWithAudioFallback(text, ()=>{ setAudioStatus('idle'); }, ()=>{ toast('تعذر تشغيل الصوت. جرّب Chrome/Edge أو فعّل صوت عربي في إعدادات الجهاز.', 'warn'); setAudioStatus('idle'); });
  };
  try { syn.resume?.(); } catch(e) {}
  try { syn.speak(utter); } catch(e) {
    if (source === 'device') { setAudioStatus('idle'); toast('تعذر تشغيل صوت الجهاز.', 'warn'); return; }
    speakWithAudioFallback(text, ()=>{ setAudioStatus('idle'); }, ()=>{ setAudioStatus('idle'); });
  }
}
function updateAudioSupportNote() {
  const note = $('audioSupportNote');
  if (!note) return;
  const voices = window.speechSynthesis?.getVoices?.() || [];
  const hasArabicVoice = voices.some(v => /ar|arabic/i.test(v.lang) || /ar|arabic|naayf|hoda|hamed|zariyah/i.test(v.name));
  const hasEnglishVoice = voices.some(v => /^en/i.test(v.lang) || /english/i.test(v.name));
  note.textContent = hasArabicVoice
    ? (hasEnglishVoice ? 'تم العثور على أصوات عربية وإنجليزية.' : 'تم العثور على صوت عربي.')
    : (hasEnglishVoice ? 'لا يوجد صوت عربي مثبت (الصوت الإنجليزي متاح). أضف صوت عربي من إعدادات Windows Speech.' : 'لم يتم العثور على أصوات بعد. انتظر لحظة أو أعد فتح الصفحة.');
}

function detectLangFromText(text='') {
  const ar = (text.match(/[\u0600-\u06FF]/g) || []).length;
  const en = (text.match(/[A-Za-z]/g) || []).length;
  return en > ar * 1.2 ? 'en' : 'ar';
}
function resolveAudioLang(text='') {
  const pref = state.settings.audioLang || 'auto';
  if (pref === 'en') return 'en-US';
  if (pref === 'ar') return 'ar-SA';
  // Arabic text must always be spoken as Arabic. A device voice (often English)
  // must never turn Arabic course text into an English TTS request.
  if (detectLangFromText(text) === 'ar') return 'ar-SA';
  const voice = getSelectedVoice();
  if (voice?.lang) {
    if (/^en/i.test(voice.lang)) return 'en-US';
    if (/^ar/i.test(voice.lang)) return 'ar-SA';
  }
  return detectLangFromText(text) === 'en' ? 'en-US' : 'ar-SA';
}

function speakCurrentChunk(retry=false) {
  const { concept } = currentLesson();
  if (!concept) return;
  if (!live.chunks.length) live.chunks = concept.chunks || [];
  live.chunkIndex = clamp(live.chunkIndex, 0, Math.max(0, live.chunks.length-1));
  const text = live.chunks[live.chunkIndex];
  if (!text) return;
  const __audioSource = state.settings.audioSource || 'auto';
  if (__audioSource === 'online') {
    stopSpeech();
    live.playing = true;
    setAudioStatus('loading');
    renderTranscriptState();
    speakWithAudioFallback(text, () => {
      if (!live.playing) { setAudioStatus('idle'); return; }
      const active = $('transcriptBox')?.querySelector('.transcript-line.active');
      if (active) active.textContent = text;
      if (live.chunkIndex < live.chunks.length - 1) { live.chunkIndex++; renderTranscriptState(); speakCurrentChunk(); } else { onConceptFinished(); }
    }, () => { live.playing = false; setAudioStatus('idle'); toast('تعذر تشغيل الصوت الأونلاين. تأكد من الإنترنت.', 'warn'); });
    return;
  }
  const syn = window.speechSynthesis;
  if (!syn) { toast('هذا المتصفح لا يدعم القراءة الصوتية. جرّب Chrome أو Edge.', 'warn'); return; }
  try { syn.cancel(); } catch(e) {}
  clearSpeechKeepAlive();
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = resolveAudioLang(text);
  utter.rate = Number($('audioSpeed').value || state.settings.speed || 1);
  utter.pitch = 1;
  const voice = getSelectedVoice(utter.lang);
  if (voice) utter.voice = voice;
  const wantsArabic = /^ar/i.test(utter.lang) || state.settings.audioLang === 'ar';
  const hasArabicVoice = (syn.getVoices?.() || []).some(v => /ar|arabic/i.test(v.lang) || /ar|arabic|naayf|hoda|hamed|zariyah/i.test(v.name));
  if (wantsArabic && !hasArabicVoice && !window.__arabicVoiceWarned) {
    window.__arabicVoiceWarned = true;
    toast('لا يوجد صوت عربي مثبت على الجهاز. سيتم المحاولة بالصوت المتاح، ولأفضل نتيجة أضف صوت عربي من إعدادات Windows (Speech).', 'warn');
  }
  updateAudioSupportNote();
  utter.onstart = () => { live.playing = true; setAudioStatus('playing'); renderTranscriptState(); highlightVisualForChunk(); startSpeechKeepAlive(); };
  utter.onboundary = (e) => {
    if (!state.settings.highlight) return;
    if (typeof e.charIndex !== 'number') return;
    const active = $('transcriptBox').querySelector('.transcript-line.active');
    if (!active) return;
    const full = text;
    const start = clamp(e.charIndex, 0, full.length);
    let end = start;
    const slice = full.slice(start);
    const mm = slice.match(/^[\s\S]*?(\s|$)/);
    end = start + (mm ? mm[0].length : 0);
    if (end - start < 4) end = Math.min(full.length, start + 12);
    const before = escapeHtml(full.slice(0, start));
    const mid = escapeHtml(full.slice(start, end));
    const after = escapeHtml(full.slice(end));
    active.innerHTML = `${before}<mark class="speak-mark">${mid}</mark>${after}`;
  };
  utter.onend = () => {
    clearSpeechKeepAlive();
    if (!live.playing) return;
    const active = $('transcriptBox').querySelector('.transcript-line.active');
    if (active) active.textContent = text;
    if (live.chunkIndex < live.chunks.length - 1) {
      live.chunkIndex++;
      renderTranscriptState();
      speakCurrentChunk();
    } else {
      onConceptFinished();
    }
  };
  utter.onerror = () => {
    clearSpeechKeepAlive();
    if (!retry) {
      try {
        syn.cancel();
        const utter2 = new SpeechSynthesisUtterance(text);
        utter2.lang = resolveAudioLang(text);
        utter2.rate = Number($('audioSpeed').value || state.settings.speed || 1);
        utter2.onstart = () => { live.playing = true; setAudioStatus('playing'); renderTranscriptState(); highlightVisualForChunk(); startSpeechKeepAlive(); };
        utter2.onend = utter.onend;
        utter2.onerror = () => {
          clearSpeechKeepAlive();
          // Fallback: online TTS audio (works on devices/browsers without local Arabic voice)
          speakWithAudioFallback(text, () => {
            if (!live.playing) { setAudioStatus('idle'); return; }
            const active = $('transcriptBox').querySelector('.transcript-line.active');
            if (active) active.textContent = text;
            if (live.chunkIndex < live.chunks.length - 1) {
              live.chunkIndex++;
              renderTranscriptState();
              speakCurrentChunk();
            } else {
              onConceptFinished();
            }
          }, () => { live.playing = false; setAudioStatus('idle'); toast('تعذر تشغيل الصوت على هذا الجهاز. جرّب Chrome/Edge أو فعّل صوت عربي في إعدادات الجهاز.', 'warn'); });
        };
        try { syn.resume?.(); } catch(e) {}
        syn.speak(utter2);
        return;
      } catch(err) {}
    }
    // final fallback
    speakWithAudioFallback(text, () => {
      if (!live.playing) { setAudioStatus('idle'); return; }
      const active = $('transcriptBox').querySelector('.transcript-line.active');
      if (active) active.textContent = text;
      if (live.chunkIndex < live.chunks.length - 1) { live.chunkIndex++; renderTranscriptState(); speakCurrentChunk(); } else { onConceptFinished(); }
    }, () => { live.playing = false; setAudioStatus('idle'); });
  };
  try { syn.resume?.(); } catch(e) {}
  try {
    syn.speak(utter);
  } catch(e) {
    clearSpeechKeepAlive();
    speakWithAudioFallback(text, () => {
      if (!live.playing) { setAudioStatus('idle'); return; }
      const active = $('transcriptBox').querySelector('.transcript-line.active');
      if (active) active.textContent = text;
      if (live.chunkIndex < live.chunks.length - 1) { live.chunkIndex++; renderTranscriptState(); speakCurrentChunk(); } else { onConceptFinished(); }
    }, () => { live.playing = false; setAudioStatus('idle'); toast('تعذر تشغيل الصوت على هذا الجهاز.', 'warn'); });
  }
}

function highlightVisualForChunk() {
  // simple visual sync: pulse the visual card when definition/example is spoken
  const card = document.querySelector('.visual-card');
  if (!card) return;
  card.style.boxShadow = '0 0 0 2px rgba(42,167,199,0.15), 0 12px 28px rgba(22,35,63,0.08)';
  setTimeout(()=>{ if(card) card.style.boxShadow=''; }, 600);
}

function onConceptFinished() {
  const { concepts } = currentLesson();
  recordConceptReview(state, concepts[live.conceptIndex]?.id, 'good');
  persist();
  if (live.conceptIndex < concepts.length - 1) {
    if (state.settings.autoNext) {
      live.conceptIndex++;
      live.chunkIndex = 0;
      renderLiveConcept();
      speakCurrentChunk();
    } else {
      live.playing = false; setAudioStatus('idle');
      toast('انتهت النقطة. اضغط التالي للمتابعة.');
    }
  } else {
    live.playing = false; setAudioStatus('idle');
    toast('أحسنت! أكملت شرح هذا الباب.', 'success');
    addSession(state, { courseId: state.activeCourseId, chapterId: state.activeChapterId, type:'live', minutes: Math.max(1, Math.round(live.elapsedSec/60)), title:'جلسة تعلم حي', detail: getActiveChapter(state)?.title || '' });
    persist(); updateLiveTimer();
  }
}

function goToConcept(index, autoplay=false) {
  const { concepts } = currentLesson();
  live.conceptIndex = clamp(index, 0, Math.max(0, concepts.length-1));
  live.chunkIndex = 0;
  renderLiveConcept();
  if (autoplay) speakCurrentChunk(); else { stopSpeech(); setAudioStatus('idle'); }
}
function startLiveSession() {
  ensureDemoCourse();
  live.chunkIndex = 0;
  renderLive();
  // do not autoplay without user gesture unless already in app; keep ready
  stopSpeech();
  startLiveTimer();
}
function startLiveTimer() {
  if (live.tickId) clearInterval(live.tickId);
  live.startedAt = Date.now();
  live.elapsedSec = live.elapsedSec || 0;
  const base = live.elapsedSec;
  live.tickId = setInterval(() => {
    live.elapsedSec = base + Math.floor((Date.now() - live.startedAt)/1000);
    updateLiveTimer();
  }, 1000);
}
function updateLiveTimer() {
  const s = live.elapsedSec || 0;
  const mm = String(Math.floor(s/60)).padStart(2,'0');
  const ss = String(s%60).padStart(2,'0');
  setText('liveSessionTimer', `${mm}:${ss}`);
}


function renderQuickCheck(concept, chapter) {
  const box = $('quickCheckBox');
  const others = (chapter.concepts||[]).filter(c=>c.id!==concept.id);
  if (others.length < 2) { box.innerHTML = `<h4>تحقق سريع</h4><p>أكمل مراجعة المفهوم ثم انتقل للتالي.</p>`; return; }
  const correct = concept.term;
  const opts = shuffle([correct, ...pick(others.map(o=>o.term), 3)]).slice(0,4);
  box.innerHTML = `
    <h4>تحقق سريع</h4>
    <p>أي مصطلح يطابق هذا التعريف؟<br><span style="color:var(--ink);font-weight:600">${escapeHtml(concept.definition.slice(0,120))}${concept.definition.length>120?'...':''}</span></p>
    <div class="quick-options">
      ${opts.map(o=>`<button class="quick-option" data-qopt="${escapeHtml(o)}">${escapeHtml(o)}</button>`).join('')}
    </div>
    <div class="quick-feedback" id="quickFeedback"></div>`;
  box.querySelectorAll('[data-qopt]').forEach(btn => btn.addEventListener('click', () => {
    if (btn.classList.contains('correct') || btn.classList.contains('wrong')) return;
    const chosen = btn.dataset.qopt;
    const ok = chosen === correct;
    box.querySelectorAll('[data-qopt]').forEach(b => { b.classList.add('disabled'); if (b.dataset.qopt===correct) b.classList.add('correct'); });
    if (!ok) btn.classList.add('wrong');
    $('quickFeedback').innerHTML = ok ? `<span style="color:var(--green);font-weight:700">إجابة صحيحة.</span> أحسنت.` : `<span style="color:var(--rose);font-weight:700">إجابة غير دقيقة.</span> الصحيح: <strong>${escapeHtml(correct)}</strong>.`;
    recordConceptReview(state, concept.id, ok ? 'good' : 'again');
    addSession(state, { courseId: state.activeCourseId, chapterId: chapter.id, type:'quick', minutes:0, title: ok?'تحقق سريع: صحيح':'تحقق سريع: يحتاج مراجعة', detail: concept.term });
    persist();
  }));
}

function scoreArabicVoice(v) {
  const name = (v?.name || '').toLowerCase();
  const lang = (v?.lang || '').toLowerCase();
  let score = 0;
  if (/hamed/.test(name)) score += 120; // Microsoft Hamed (Saudi) preferred
  if (/ar-sa|saudi/.test(name + ' ' + lang)) score += 50;
  if (/naayf|zariyah|hoda/.test(name)) score += 20;
  if (/ar/.test(lang)) score += 10;
  if (/natural|online|neural/.test(name)) score += 5;
  if (/microsoft/.test(name)) score += 2;
  return score;
}
function getSelectedVoice(preferredLang) {
  const voices = window.speechSynthesis?.getVoices?.() || [];
  const wanted = state.settings.voiceURI;
  if (wanted) {
    const v = voices.find(x=>x.voiceURI===wanted || x.name===wanted);
    if (v) return v;
  }
  const pref = (preferredLang || (state.settings.audioLang === 'en' ? 'en-US' : state.settings.audioLang === 'ar' ? 'ar-SA' : '')).toLowerCase();
  const isAr = pref.startsWith('ar');
  const isEn = pref.startsWith('en');
  const arVoices = voices.filter(v => /ar|arabic|hamed|naayf|zariyah|hoda/i.test((v.lang||'') + ' ' + (v.name||'')));
  arVoices.sort((a,b)=>scoreArabicVoice(b)-scoreArabicVoice(a));
  const arVoice = arVoices[0] || null;
  const enVoice = voices.find(v => /^en/i.test(v.lang) || /english/i.test(v.name)) || null;
  if (isAr) return arVoice; // don't force English voice on Arabic text
  if (isEn) return enVoice;
  const uiLang = detectLangFromText((getActiveChapter(state)?.summary || getActiveCourse(state)?.name || ''));
  if (uiLang === 'en') return enVoice || arVoice || voices[0] || null;
  return arVoice || enVoice || voices[0] || null;
}
function populateVoices() {
  const sel = $('settingVoice');
  const voices = window.speechSynthesis?.getVoices?.() || [];
  updateAudioSupportNote();
  if (!sel) return;
  // Prefer Microsoft Hamed (Saudi) automatically when no voice is manually chosen
  let current = state.settings.voiceURI;
  const ar = voices.filter(v => /ar|arabic|hamed|naayf|zariyah|hoda/i.test((v.lang||'') + ' ' + (v.name||'')));
  ar.sort((a,b)=>scoreArabicVoice(b)-scoreArabicVoice(a));
  if (!current) {
    const hamed = ar.find(v => /hamed/i.test(v.name||''));
    if (hamed) {
      current = hamed.voiceURI;
      state.settings.voiceURI = current;
      persist();
    }
  }
  const en = voices.filter(v => /^en|english/i.test((v.lang||'') + ' ' + (v.name||'')));
  const rest = voices.filter(v => !ar.includes(v) && !en.includes(v)).slice(0, 6);
  const list = [...ar, ...en, ...rest];
  const autoLabel = 'تلقائي (حسب لغة المحتوى)';
  const arLabel = 'أصوات عربية (مفضل: Microsoft Hamed)';
  const enLabel = 'English Voices';
  const otherLabel = 'أصوات أخرى';
  let html = `<option value="">${autoLabel}</option>`;
  if (ar.length) { html += `<optgroup label="${arLabel}">` + ar.map(v => `<option value="${escapeHtml(v.voiceURI)}" ${v.voiceURI===current?'selected':''}>${escapeHtml(v.name)} (${escapeHtml(v.lang)})${/hamed/i.test(v.name||'')?' ⭐':''}</option>`).join('') + `</optgroup>`; }
  if (en.length) { html += `<optgroup label="${enLabel}">` + en.map(v => `<option value="${escapeHtml(v.voiceURI)}" ${v.voiceURI===current?'selected':''}>${escapeHtml(v.name)} (${escapeHtml(v.lang)})</option>`).join('') + `</optgroup>`; }
  if (rest.length) { html += `<optgroup label="${otherLabel}">` + rest.map(v => `<option value="${escapeHtml(v.voiceURI)}" ${v.voiceURI===current?'selected':''}>${escapeHtml(v.name)} (${escapeHtml(v.lang)})</option>`).join('') + `</optgroup>`; }
  if (!list.length) { html = `<option value="">${autoLabel}</option>`; }
  sel.innerHTML = html;
}
if (window.speechSynthesis) {
  window.speechSynthesis.onvoiceschanged = populateVoices;
  setTimeout(populateVoices, 300);
}

// ---------- Flashcards ----------
function startFlashcards(chapterId) {
  const { course, chapter } = getActive();
  const ch = chapterId ? getChapter(course, chapterId) : chapter;
  if (!ch) { toast('اختر باباً أولاً'); return; }
  fcSession.cards = (ch.concepts || []).map(c => ({ ...c, chapterTitle: ch.title }));
  fcSession.index = 0; fcSession.flipped = false;
  renderFlashcards();
}
function renderFlashcards() {
  const { course, chapter } = getActive();
  const sel = $('fcChapterSelect');
  if (course) sel.innerHTML = course.chapters.map(ch=>`<option value="${ch.id}" ${chapter&&ch.id===chapter.id?'selected':''}>${escapeHtml(ch.title)}</option>`).join('');
  if (!fcSession.cards.length && chapter && (chapter.concepts||[]).length && fcSession._chapterId !== chapter.id) {
    fcSession._chapterId = chapter.id;
    fcSession.cards = chapter.concepts.map(c => ({ ...c, chapterTitle: chapter.title }));
    fcSession.index = 0; fcSession.flipped = false;
  }
  const cards = fcSession.cards;
  const i = clamp(fcSession.index, 0, Math.max(0,cards.length-1));
  fcSession.index = i;
  const card = cards[i];
  const masteredCount = cards.filter(c => state.progress.conceptMastery[c.id]?.level==='mastered').length;
  $('fcProgressFill').style.width = cards.length ? `${((i+1)/cards.length)*100}%` : '0%';
  setText('fcCounter', `بطاقة ${cards.length?i+1:0} / ${cards.length}`);
  setText('fcMasteredLabel', `${masteredCount} متقنة`);
  const flash = $('flashcard');
  flash.classList.toggle('flipped', !!fcSession.flipped);
  if (!card) {
    setText('fcTerm','لا توجد بطاقات');
    setText('fcDefinition','اختر باباً يحتوي على مفاهيم.');
    setText('fcSource','');
  } else {
    setText('fcTerm', card.term);
    setText('fcDefinition', card.definition);
    setText('fcSource', card.source || card.chapterTitle || '');
  }
  // side
  const counts = { new:0, learning:0, mastered:0 };
  cards.forEach(c => { const lvl = state.progress.conceptMastery[c.id]?.level || 'new'; if(lvl==='mastered') counts.mastered++; else if(lvl==='new') counts.new++; else counts.learning++; });
  setText('fcStatNew', counts.new); setText('fcStatLearning', counts.learning); setText('fcStatMastered', counts.mastered);
  $('fcList').innerHTML = cards.map((c,idx)=>{
    const lvl = state.progress.conceptMastery[c.id]?.level || 'new';
    return `<div class="fc-list-item ${idx===i?'active':''}" data-fc="${idx}"><span>${escapeHtml(c.term)}</span><span class="mastery-dot ${lvl==='mastered'?'mastered':lvl==='learning'?'learning':lvl==='again'?'again':''}"></span></div>`;
  }).join('') || `<div class="empty-note">لا توجد مفاهيم.</div>`;
  $$('#fcList [data-fc]').forEach(el=>el.addEventListener('click', ()=>{ fcSession.index=Number(el.dataset.fc); fcSession.flipped=false; renderFlashcards(); }));
}
function rateCard(rating) {
  const card = fcSession.cards[fcSession.index];
  if (!card) return;
  recordConceptReview(state, card.id, rating);
  addSession(state, { courseId: state.activeCourseId, chapterId: state.activeChapterId, type:'flashcard', minutes:0, title:'مراجعة بطاقة', detail: `${card.term} — ${rating}` });
  persist();
  fcSession.flipped = false;
  if (fcSession.index < fcSession.cards.length - 1) fcSession.index++;
  renderFlashcards();
  renderDashboard();
}


// ---------- Quiz ----------
function startQuiz(chapterId=null) {
  const { course, chapter } = getActive();
  const ch = chapterId ? getChapter(course, chapterId) : chapter;
  if (!course || !ch) { toast('اختر مقرراً وباباً أولاً'); return; }
  const type = $('quizTypeSelect').value;
  let qs = [...(ch.questions || [])];
  if (type !== 'all') qs = qs.filter(q => q.type === type);
  if (!qs.length) qs = [...(ch.questions||[])];
  quizSession = { questions: shuffle(qs).slice(0, 12), index: 0, answered: {}, score: 0, correct: 0, wrong: 0, chapterId: ch.id };
  $('quizChapterSelect').innerHTML = course.chapters.map(x=>`<option value="${x.id}" ${x.id===ch.id?'selected':''}>${escapeHtml(x.title)}</option>`).join('');
  renderQuiz();
}
function renderQuiz() {
  const { course } = getActive();
  if (course) $('quizChapterSelect').innerHTML = course.chapters.map(x=>`<option value="${x.id}" ${x.id===(quizSession.chapterId||state.activeChapterId)?'selected':''}>${escapeHtml(x.title)}</option>`).join('');
  const qs = quizSession.questions;
  const i = clamp(quizSession.index, 0, Math.max(0,qs.length-1));
  quizSession.index = i;
  const q = qs[i];
  setText('quizCounter', `السؤال ${qs.length?i+1:0} / ${qs.length}`);
  setText('quizScoreBadge', `النتيجة: ${quizSession.score}`);
  $('quizProgressFill').style.width = qs.length ? `${((i+1)/qs.length)*100}%` : '0%';
  setText('quizCorrectCount', quizSession.correct);
  setText('quizWrongCount', quizSession.wrong);
  const totalAnswered = quizSession.correct + quizSession.wrong;
  setText('quizAccuracy', totalAnswered ? fmtPct((quizSession.correct/totalAnswered)*100) : '0%');
  $('quizMap').innerHTML = qs.map((qq,idx)=>{
    const a = quizSession.answered[qq.id];
    const cls = idx===i?'current': a ? (a.correct?'correct':'wrong') : '';
    return `<button class="map-dot ${cls}" data-qmap="${idx}">${idx+1}</button>`;
  }).join('');
  $$('#quizMap [data-qmap]').forEach(b=>b.addEventListener('click', ()=>{ quizSession.index=Number(b.dataset.qmap); renderQuiz(); }));
  if (!q) { $('quizQuestionArea').innerHTML = `<div class="empty-state">لا توجد أسئلة لهذا الباب.</div>`; return; }
  $('quizQuestionArea').innerHTML = renderQuestionHTML(q, quizSession.answered[q.id], 'quiz');
  bindQuestionEvents($('quizQuestionArea'), q, 'quiz');
}
function renderQuestionHTML(q, answered, mode) {
  const typeLabel = ({mcq:'اختيار من متعدد', tf:'صح وخطأ', match:'مطابقة', scenario:'سؤال تطبيقي'})[q.type] || 'سؤال';
  let body = '';
  if (q.type === 'match') {
    const pairs = q.pairs || [];
    const options = q.options || pairs.map(p=>p.right);
    const current = answered?.value || {};
    body = `<div class="match-grid">${pairs.map((p,idx)=>`
      <div class="match-row ${answered ? (current[p.left]===p.right ? 'correct':'wrong') : ''}">
        <div class="match-term">${escapeHtml(p.left)}</div>
        <div class="match-arrow">←</div>
        <select class="match-select" data-match-left="${escapeHtml(p.left)}" ${answered?'disabled':''}>
          <option value="">اختر التعريف...</option>
          ${shuffle(options).map(opt=>`<option value="${escapeHtml(opt)}" ${current[p.left]===opt?'selected':''}>${escapeHtml(opt)}</option>`).join('')}
        </select>
      </div>`).join('')}</div>
      ${!answered ? `<div style="margin-top:14px"><button class="btn btn-primary" id="${mode}CheckMatch">تحقق من المطابقة</button></div>` : ''}`;
  } else if (q.type === 'tf') {
    const opts = q.options || ['صح','خطأ'];
    body = `<div class="tf-options">${opts.map(opt=>{
      const cls = answered ? (opt===q.answer ? 'correct' : (answered.value===opt ? 'wrong':'')) : (answered?.value===opt?'selected':'');
      return `<button class="tf-option ${cls} ${answered?'disabled':''}" data-opt="${escapeHtml(opt)}">${escapeHtml(opt)}</button>`;
    }).join('')}</div>`;
  } else {
    const opts = q.options || [];
    body = `<div class="q-options">${opts.map((opt,idx)=>{
      const letter = ['أ','ب','ج','د','هـ'][idx] || '';
      const cls = answered ? (opt===q.answer ? 'correct' : (answered.value===opt ? 'wrong':'')) : '';
      return `<button class="q-option ${cls} ${answered?'disabled':''}" data-opt="${escapeHtml(opt)}"><span class="opt-letter">${letter}</span><span>${escapeHtml(opt)}</span></button>`;
    }).join('')}</div>`;
  }
  const feedback = answered ? `
    <div class="q-feedback ${answered.correct?'correct':'wrong'}">
      <h4>${answered.correct ? 'إجابة صحيحة ✅' : 'إجابة غير دقيقة ❌'}</h4>
      <p><strong>الإجابة الصحيحة:</strong> ${escapeHtml(typeof q.answer === 'object' ? 'انظر المطابقة أعلاه' : String(q.answer))}</p>
      <p>${escapeHtml(q.explanation || '')}</p>
      <div class="evidence"><strong>الدليل:</strong> ${escapeHtml(q.evidence || 'غير مدعوم بوضوح من النص المتاح.')}</div>
    </div>` : '';
  return `<div class="q-type">${typeLabel}</div><div class="q-text">${escapeHtml(q.prompt)}</div>${body}${feedback}`;
}
function bindQuestionEvents(root, q, mode) {
  if (mode === 'quiz' && quizSession.answered[q.id]) return;
  if (mode === 'exam' && examSession.submitted) return;
  root.querySelectorAll('[data-opt]').forEach(btn => btn.addEventListener('click', () => {
    if (mode === 'quiz') answerQuiz(q, btn.dataset.opt);
    else answerExam(q, btn.dataset.opt);
  }));
  const checkMatch = root.querySelector('#quizCheckMatch') || root.querySelector('#examCheckMatch');
  if (checkMatch) checkMatch.addEventListener('click', () => {
    const selects = root.querySelectorAll('[data-match-left]');
    const value = {};
    selects.forEach(s => { value[s.dataset.matchLeft] = s.value; });
    if (Object.values(value).some(v=>!v)) { toast('أكمل جميع المطابقات أولاً'); return; }
    if (mode === 'quiz') answerQuiz(q, value); else answerExam(q, value);
  });
}
function isCorrectAnswer(q, value) {
  if (q.type === 'match') {
    const ans = q.answer || {};
    return Object.keys(ans).every(k => value[k] === ans[k]);
  }
  return String(value).trim() === String(q.answer).trim();
}
function answerQuiz(q, value) {
  if (quizSession.answered[q.id]) return;
  const correct = isCorrectAnswer(q, value);
  quizSession.answered[q.id] = { value, correct };
  if (correct) { quizSession.correct++; quizSession.score += 10; } else { quizSession.wrong++; }
  recordAnswer(state, q.id, correct);
  if (q.conceptId) recordConceptReview(state, q.conceptId, correct ? 'good' : 'again');
  addSession(state, { courseId: state.activeCourseId, chapterId: q.chapterId || state.activeChapterId, type:'quiz', minutes:0, title: correct?'إجابة صحيحة':'إجابة خاطئة', detail: q.prompt.slice(0,60) });
  persist();
  renderQuiz();
}


// ---------- Exam ----------
function startExam() {
  const { course } = getActive();
  if (!course) { toast('اختر مقرراً أولاً'); return; }
  let questions = buildExam42(course);
  if (questions.length < 10) {
    // fallback: gather all
    questions = shuffle(course.chapters.flatMap(ch => (ch.questions||[]).map(q=>({...q, chapterTitle: ch.title})))).slice(0,42).map((q,i)=>({...q, examIndex:i+1}));
  }
  examSession = { questions, index: 0, answers: {}, flags: {}, submitted: false, startedAt: Date.now(), remainingSec: 60*60, timerId: null, courseId: course.id };
  $('examResults').classList.add('hidden');
  $('examLayout').classList.remove('hidden');
  setText('examCourseLabel', course.name);
  renderExam();
  setupExamTimer();
}
function setupExamTimer() {
  if (examSession.timerId) clearInterval(examSession.timerId);
  const enabled = $('examTimerToggle').checked;
  if (!enabled) { setText('examTimer','--:--'); return; }
  examSession.remainingSec = 60 * 60;
  const tick = () => {
    if (examSession.submitted) return;
    const s = Math.max(0, examSession.remainingSec);
    const mm = String(Math.floor(s/60)).padStart(2,'0');
    const ss = String(s%60).padStart(2,'0');
    setText('examTimer', `${mm}:${ss}`);
    if (s <= 0) { submitExam(); return; }
    examSession.remainingSec--;
  };
  tick();
  examSession.timerId = setInterval(tick, 1000);
}
function renderExam() {
  const qs = examSession.questions;
  const i = clamp(examSession.index, 0, Math.max(0, qs.length-1));
  examSession.index = i;
  const q = qs[i];
  setText('examCounter', `السؤال ${qs.length?i+1:0} / ${qs.length}`);
  setText('examAnsweredCount', `${Object.keys(examSession.answers).length} مُجاب`);
  $('examProgressFill').style.width = qs.length ? `${((i+1)/qs.length)*100}%` : '0%';
  $('examMap').innerHTML = qs.map((qq,idx)=>{
    const ans = examSession.answers[qq.id];
    const flagged = examSession.flags[qq.id];
    const cls = [idx===i?'current':'', ans?'answered':'', flagged?'flagged':''].filter(Boolean).join(' ');
    return `<button class="map-dot ${cls}" data-emap="${idx}">${idx+1}</button>`;
  }).join('');
  $$('#examMap [data-emap]').forEach(b=>b.addEventListener('click', ()=>{ examSession.index=Number(b.dataset.emap); renderExam(); }));
  if (!q) { $('examQuestionArea').innerHTML = `<div class="empty-state">لم يتم إنشاء أسئلة. تأكد أن المقرر يحتوي على محتوى.</div>`; return; }
  if (examSession.submitted) {
    $('examQuestionArea').innerHTML = renderQuestionHTML(q, examSession.answers[q.id] ? { value: examSession.answers[q.id], correct: isCorrectAnswer(q, examSession.answers[q.id]) } : null, 'exam');
  } else {
    // render without revealing correctness
    $('examQuestionArea').innerHTML = renderExamQuestion(q, examSession.answers[q.id]);
    bindExamQuestionEvents(q);
  }
}
function renderExamQuestion(q, value) {
  const typeLabel = ({mcq:'اختيار من متعدد', tf:'صح وخطأ', match:'مطابقة', scenario:'سؤال تطبيقي'})[q.type] || 'سؤال';
  let body = '';
  if (q.type === 'match') {
    const pairs = q.pairs || [];
    const options = q.options || pairs.map(p=>p.right);
    const current = (value && typeof value === 'object') ? value : {};
    body = `<div class="match-grid">${pairs.map(p=>`
      <div class="match-row">
        <div class="match-term">${escapeHtml(p.left)}</div>
        <div class="match-arrow">←</div>
        <select class="match-select" data-match-left="${escapeHtml(p.left)}">
          <option value="">اختر التعريف...</option>
          ${options.map(opt=>`<option value="${escapeHtml(opt)}" ${current[p.left]===opt?'selected':''}>${escapeHtml(opt)}</option>`).join('')}
        </select>
      </div>`).join('')}</div>
      <div style="margin-top:14px"><button class="btn btn-secondary btn-sm" id="examSaveMatch">حفظ المطابقة</button></div>`;
  } else if (q.type === 'tf') {
    const opts = q.options || ['صح','خطأ'];
    body = `<div class="tf-options">${opts.map(opt=>`<button class="tf-option ${value===opt?'selected':''}" data-opt="${escapeHtml(opt)}" style="${value===opt?'border-color:#9fc0eb;background:#edf5ff;':''}">${escapeHtml(opt)}</button>`).join('')}</div>`;
  } else {
    const opts = q.options || [];
    body = `<div class="q-options">${opts.map((opt,idx)=>{ const letter=['أ','ب','ج','د','هـ'][idx]||''; const sel = value===opt; return `<button class="q-option ${sel?'selected':''}" data-opt="${escapeHtml(opt)}"><span class="opt-letter">${letter}</span><span>${escapeHtml(opt)}</span></button>`; }).join('')}</div>`;
  }
  return `<div class="q-type">${typeLabel}</div><div class="q-text">${escapeHtml(q.prompt)}</div>${body}`;
}
function bindExamQuestionEvents(q) {
  $('examQuestionArea').querySelectorAll('[data-opt]').forEach(btn => btn.addEventListener('click', () => {
    examSession.answers[q.id] = btn.dataset.opt;
    renderExam();
  }));
  const saveMatch = $('examQuestionArea').querySelector('#examSaveMatch');
  if (saveMatch) saveMatch.addEventListener('click', () => {
    const selects = $('examQuestionArea').querySelectorAll('[data-match-left]');
    const value = {}; selects.forEach(s=>value[s.dataset.matchLeft]=s.value);
    if (Object.values(value).some(v=>!v)) { toast('أكمل جميع المطابقات'); return; }
    examSession.answers[q.id] = value; renderExam(); toast('تم حفظ إجابة المطابقة');
  });
}
function answerExam(q, value) { examSession.answers[q.id] = value; renderExam(); }
function submitExam() {
  if (examSession.submitted) return;
  if (!confirm('تسليم الامتحان؟ لن تتمكن من تعديل الإجابات بعد التسليم.')) return;
  examSession.submitted = true;
  if (examSession.timerId) clearInterval(examSession.timerId);
  const qs = examSession.questions;
  let correct=0, wrong=0, unanswered=0;
  const byChapter = {};
  const review = [];
  for (const q of qs) {
    const val = examSession.answers[q.id];
    const ok = val !== undefined ? isCorrectAnswer(q, val) : false;
    if (val === undefined) unanswered++; else if (ok) correct++; else wrong++;
    if (val !== undefined) recordAnswer(state, q.id, ok);
    if (q.conceptId) recordConceptReview(state, q.conceptId, ok ? 'good' : 'again');
    const chKey = q.chapterTitle || q.chapterId || 'عام';
    if (!byChapter[chKey]) byChapter[chKey] = { total:0, correct:0 };
    byChapter[chKey].total++; if (ok) byChapter[chKey].correct++;
    review.push({ q, val, ok });
  }
  const percent = qs.length ? Math.round((correct/qs.length)*100) : 0;
  state.progress.examResults.unshift({ id: uid('exam'), courseId: state.activeCourseId, date: nowISO(), total: qs.length, correct, wrong, unanswered, percent, byChapter });
  addSession(state, { courseId: state.activeCourseId, chapterId: state.activeChapterId, type:'exam', minutes: 0, title:`امتحان تجريبي ${percent}%`, detail:`${correct} صحيحة من ${qs.length}` });
  persist();
  $('examLayout').classList.add('hidden');
  const res = $('examResults');
  res.classList.remove('hidden');
  setText('examResultSubtitle', `النتيجة: ${correct} من ${qs.length} — ${percent}%`);
  setText('examScorePct', `${percent}%`);
  setText('examCorrect', correct); setText('examWrong', wrong); setText('examUnanswered', unanswered);
  $('examScoreRing').style.background = `conic-gradient(var(--primary) ${percent}%, #dbe6f5 ${percent}%)`;
  $('examReview').innerHTML = review.map((r,idx)=>{
    const userAns = r.val === undefined ? 'لم تُجب' : (typeof r.val === 'object' ? 'مطابقة' : String(r.val));
    return `<div class="review-item ${r.ok?'correct':'wrong'}">
      <h4>${idx+1}. ${escapeHtml(r.q.prompt)}</h4>
      <p><strong>إجابتك:</strong> ${escapeHtml(userAns)}</p>
      <p><strong>الصحيحة:</strong> ${escapeHtml(typeof r.q.answer==='object' ? 'راجع المطابقة' : String(r.q.answer))}</p>
      <p>${escapeHtml(r.q.explanation||'')}</p>
      <p class="muted" style="font-size:12px">الدليل: ${escapeHtml(r.q.evidence||'غير مدعوم بوضوح من النص المتاح.')}</p>
    </div>`;
  }).join('');
  renderDashboard();
  toast(`تم تسليم الامتحان: ${percent}%`, percent>=60?'success':'');
}


// ---------- Progress ----------
function renderProgress() {
  const { course } = getActive();
  const stats = computeCourseStats(state, course);
  setText('progStudyTime', formatMinutes(state.progress.totalStudyMinutes));
  setText('progQuestions', stats.answered);
  setText('progQuestionsMeta', `صحيحة: ${stats.correct}`);
  setText('progCards', stats.mastered);
  setText('progCardsMeta', `من ${stats.totalConcepts}`);
  const best = (state.progress.examResults || []).filter(r=>!course || r.courseId===course.id).sort((a,b)=>b.percent-a.percent)[0];
  setText('progBestExam', best ? `${best.percent}%` : '—');
  setText('progBestExamMeta', best ? `آخر محاولة: ${new Date(best.date).toLocaleDateString('ar')}` : 'لا يوجد بعد');

  const mastery = $('chapterMasteryList');
  if (!course) { mastery.innerHTML = `<div class="empty-state">اختر مقرراً.</div>`; }
  else {
    mastery.innerHTML = course.chapters.map(ch => {
      const total = ch.concepts.length || 1;
      const mastered = ch.concepts.filter(c=>state.progress.conceptMastery[c.id]?.level==='mastered').length;
      const pct = Math.round((mastered/total)*100);
      return `<div class="mastery-row"><div class="mastery-name">${escapeHtml(ch.title)}</div><div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div><div class="mastery-pct">${pct}%</div></div>`;
    }).join('');
  }

  const weak = getWeakConcepts(state, course, 8);
  $('progressWeakList').innerHTML = weak.length ? weak.map(w=>`
    <div class="weak-item"><div class="weak-item-icon">!</div><div class="weak-item-body"><strong>${escapeHtml(w.concept.term)}</strong><span>${escapeHtml(w.chapter.title)} — ${w.mastery.level==='again'?'يحتاج إعادة': w.mastery.level==='learning'?'قيد التعلم':'جديد'}</span></div>
    <button class="weak-item-action" data-review-ch="${w.chapter.id}">راجع</button></div>`).join('') : `<div class="empty-state">لا توجد نقاط ضعف واضحة بعد.</div>`;
  $$('#progressWeakList [data-review-ch]').forEach(btn=>btn.addEventListener('click', ()=>{ state.activeChapterId=btn.dataset.reviewCh; persist(); showPage('live'); startLiveSession(); }));

  const hist = $('sessionHistory');
  const sessions = state.progress.sessions.slice(0,12);
  hist.innerHTML = sessions.length ? sessions.map(s=>`
    <div class="activity-item"><span class="activity-dot"></span><div class="activity-body"><strong>${escapeHtml(s.title||'نشاط')}</strong><span>${escapeHtml(s.detail||'')} — ${timeAgo(s.startedAt)}</span></div></div>
  `).join('') : `<div class="empty-state">لا يوجد سجل بعد.</div>`;
}

// ---------- Settings ----------
function bindSettings() {
  $('settingSpeed').addEventListener('change', e=>{ state.settings.speed=Number(e.target.value); $('audioSpeed').value=e.target.value; persist(); });
  $('settingVoice').addEventListener('change', e=>{ state.settings.voiceURI=e.target.value; persist(); toast('تم حفظ الصوت'); });

  const audioLangEl = $('settingAudioLang');
  if (audioLangEl) {
    audioLangEl.value = state.settings.audioLang || 'auto';
    audioLangEl.addEventListener('change', e=>{ state.settings.audioLang = e.target.value; persist(); populateVoices(); updateAudioSupportNote(); toast('تم حفظ لغة الصوت'); });
  }
  const audioSourceEl = $('settingAudioSource');
  if (audioSourceEl) {
    audioSourceEl.value = state.settings.audioSource || 'auto';
    audioSourceEl.addEventListener('change', e=>{ state.settings.audioSource = e.target.value; persist(); toast(e.target.value==='online' ? 'تم اختيار الصوت الأونلاين (الأوضح)' : 'تم حفظ مصدر الصوت'); });
  }
  $('testAudioBtn')?.addEventListener('click', ()=>{ testAudio(); });
  $('stopTestAudioBtn')?.addEventListener('click', ()=>{ stopSpeech(); setAudioStatus('idle'); });
  $('settingTone').addEventListener('change', e=>{ state.settings.tone=e.target.value; persist(); });
  $('settingHighlight').addEventListener('change', e=>{ state.settings.highlight=e.target.checked; persist(); });
  $('settingAutoNext').addEventListener('change', e=>{ state.settings.autoNext=e.target.checked; persist(); });
  $('settingSessionMinutes').addEventListener('change', e=>{ state.settings.sessionMinutes=Number(e.target.value); persist(); });
  $('settingDarkMode').addEventListener('change', e=>{ state.settings.darkMode=e.target.checked; applySettings(); persist(); });
  $('settingReduceMotion').addEventListener('change', e=>{ state.settings.reduceMotion=e.target.checked; applySettings(); persist(); });
  $('focusModeToggle').addEventListener('change', e=>{ state.settings.focusMode=e.target.checked; applySettings(); persist(); });
  $('settingAIProvider')?.addEventListener('change', e=>{ state.settings.aiProvider=e.target.value; persist(); toast('تم حفظ مزود التحليل'); });
  $('settingOllamaModel')?.addEventListener('change', e=>{ state.settings.ollamaModel=e.target.value.trim() || 'dolphin3:latest'; persist(); });
  $('settingOllamaUrl')?.addEventListener('change', e=>{ state.settings.ollamaUrl=e.target.value.trim() || 'http://localhost:11434'; persist(); });
  $('exportDataBtn').addEventListener('click', ()=>{
    const blob = new Blob([JSON.stringify(state, null, 2)], {type:'application/json'});
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'smart-study-data.json'; a.click(); URL.revokeObjectURL(a.href);
  });
  $('resetDataBtn').addEventListener('click', ()=>{
    if (!confirm('مسح بيانات العرض المحلي؟ سيتم حذف المقررات والتقدم من هذا المتصفح.')) return;
    const fresh = resetState(); Object.keys(state).forEach(k=>delete state[k]); Object.assign(state, fresh); ensureDemoCourse(); persist(); syncCoursePicker(); applySettings(); showPage('dashboard'); toast('تمت إعادة الضبط');
  });
}

// ---------- Upload / Analysis ----------
let pendingFile = null;
function bindUpload() {
  const drop = $('uploadDrop');
  const input = $('pdfFileInput');
  $('pickFileBtn').addEventListener('click', (e)=>{ e.stopPropagation(); input.click(); });
  drop.addEventListener('click', ()=>input.click());
  drop.addEventListener('dragover', (e)=>{ e.preventDefault(); drop.classList.add('dragover'); });
  drop.addEventListener('dragleave', ()=>drop.classList.remove('dragover'));
  drop.addEventListener('drop', (e)=>{ e.preventDefault(); drop.classList.remove('dragover'); const f=e.dataTransfer.files?.[0]; if(f) handleFile(f); });
  input.addEventListener('change', ()=>{ const f=input.files?.[0]; if(f) handleFile(f); });

  $('startAnalysisBtn').addEventListener('click', runAnalysis);
  $('goToChaptersAfterAnalysis').addEventListener('click', ()=>showPage('chapters'));
  $('goToLiveAfterAnalysis').addEventListener('click', ()=>{ showPage('live'); startLiveSession(); });
  const importBtn = $('importTextBtn');
  if (importBtn) importBtn.addEventListener('click', importCourseFromText);
}

function importCourseFromText() {
  const name = ($('importCourseName')?.value || '').trim() || 'مقرر مستورد';
  const raw = ($('importCourseText')?.value || '').trim();
  const status = $('importTextStatus');
  if (!raw) { toast('الصق محتوى الأبواب أولاً', 'warn'); return; }
  try {
    const course = buildCourseFromPastedText(name, raw);
    upsertCourse(state, course);
    state.activeCourseId = course.id;
    state.activeChapterId = course.chapters[0]?.id || null;
    persist();
    if (status) status.textContent = `تم استيراد ${course.chapters.length} باب.`;
    toast(`تم إنشاء مقرر "${course.name}" (${course.chapters.length} باب)`, 'success');
    renderAll();
    showPage('chapters');
  } catch (e) {
    console.error(e);
    toast('تعذر استيراد المحتوى: ' + (e.message||e), 'error');
    if (status) status.textContent = 'فشل الاستيراد.';
  }
}

function buildCourseFromPastedText(name, raw) {
  // clean chatgpt noise
  let text = raw
    .replace(/\r/g,'')
    .replace(/^You said:\s*$/gm,'')
    .replace(/^ChatGPT said:\s*$/gm,'')
    .replace(/^Worked for .*$/gm,'')
    .replace(/^Upgrade\s*$/gm,'')
    .replace(/^إعداد ملخص وأسئلة\s*$/gm,'')
    .replace(/^ChatGPT can make mistakes.*$/gm,'')
    .replace(/^Latest response\s*$/gm,'')
    .replace(/^Show more\s*$/gm,'')
    .replace(/^Think\s*$/gm,'')
    .replace(/^Loading older messages…\s*$/gm,'')
    .replace(/\n{3,}/g,'\n\n')
    .trim();

  // split by unit/chapter headings
  const headingRe = /^(?:#{1,3}\s*)?(?:الوحدة|الباب|الفصل)\s+([^\n:：]+)?(?:[:：]\s*|\s+)([^\n]*)$/gm;
  const matches = [];
  let m;
  while ((m = headingRe.exec(text)) !== null) {
    matches.push({ index: m.index, label: (m[1]||'').trim(), title: (m[2]||'').trim(), full: m[0].trim() });
  }

  // If no matches, try alternative pattern
  if (matches.length === 0) {
    const altRe = /^(?:#{1,3}\s*)(الوحدة\s+[^\n]+|الباب\s+[^\n]+|الفصل\s+[^\n]+)$/gm;
    while ((m = altRe.exec(text)) !== null) {
      const rawT = m[1].trim();
      matches.push({ index: m.index, label:'', title: rawT, full: rawT });
    }
  }

  const sections = [];
  if (matches.length === 0) {
    sections.push({ title: name, body: text });
  } else {
    for (let i=0;i<matches.length;i++) {
      const start = matches[i].index;
      const end = (i+1 < matches.length) ? matches[i+1].index : text.length;
      const body = text.slice(start, end).trim();
      const h = matches[i];
      const title = (h.title || h.full).replace(/^(الوحدة|الباب|الفصل)\s*/,'').trim() || h.full;
      sections.push({ title, body });
    }
  }

  const courseId = uid('course');
  const chapters = sections.map((sec, idx) => buildChapterFromText(courseId, sec.title, sec.body, idx+1));
  return {
    id: courseId,
    name,
    description: `مقرر مستورد من نص (${chapters.length} باب).`,
    language: detectLangFromText(text) === 'en' ? 'en' : 'ar',
    sourceType: 'imported-text',
    fileName: 'imported-text.txt',
    totalPages: chapters.length,
    createdAt: new Date().toISOString(),
    analyzedAt: new Date().toISOString(),
    chapters
  };
}

function buildChapterFromText(courseId, title, body, order) {
  const chapterId = uid('ch');
  const lines = body.split('\n').map(l=>l.trim()).filter(Boolean);
  // summary: take first meaningful paragraph-like lines
  const summaryLines = [];
  for (const l of lines) {
    if (/^(#{1,3}\s*)?(الوحدة|الباب|الفصل)\b/.test(l)) continue;
    if (/^(You said:|ChatGPT said:|Worked for|الإجابة:|الدليل:)/.test(l)) continue;
    if (l.length < 20) continue;
    summaryLines.push(l.replace(/^[-•*\d.)\s]+/,'').trim());
    if (summaryLines.join(' ').length > 420) break;
  }
  const summary = summaryLines.slice(0,3).join(' ').slice(0, 600) || body.slice(0, 500);

  // extract definitions from table-like lines "مصطلح \t تعريف" or "المصطلح: التعريف"
  const concepts = [];
  const defRe = /^([^:\n\t]{2,60})\s*[:：\t]\s*(.{15,300})$/;
  for (const l of lines) {
    if (/^(الإجابة|الدليل|مثال|انتبه|ملاحظة|الخطوة|صفحات|المصدر)/.test(l)) continue;
    const m = l.match(defRe);
    if (m) {
      const term = m[1].replace(/^[-•*\d.)\s]+/,'').trim();
      const def = m[2].trim();
      if (term.split(/\s+/).length > 12) continue;
      if (/^(أولاً|ثانياً|ثالثاً|رابعاً|خامساً|سادساً|سابعاً|ثامناً|تاسعاً|عاشراً)$/.test(term)) continue;
      concepts.push({ id: uid('c'), term, definition: def, example:'', page: order, source: `الوحدة ${order}`, keywords: term.split(/\s+/).slice(0,3) });
    }
    if (concepts.length >= 30) break;
  }
  // fallback: if few concepts, create from bullet points
  if (concepts.length < 4) {
    for (const l of lines) {
      if (l.startsWith('- ') || l.startsWith('• ')) {
        const t = l.replace(/^[-•]\s*/,'').trim();
        if (t.length > 25 && t.length < 220) {
          const parts = t.split(/[:：—–-]\s+/);
          if (parts.length >= 2) {
            concepts.push({ id: uid('c'), term: parts[0].trim().slice(0,60), definition: parts.slice(1).join(' - ').trim(), example:'', page: order, source:`الوحدة ${order}`, keywords:[] });
          } else {
            concepts.push({ id: uid('c'), term: t.slice(0,50), definition: t, example:'', page: order, source:`الوحدة ${order}`, keywords:[] });
          }
        }
      }
      if (concepts.length >= 20) break;
    }
  }

  // extract questions if present
  const questions = [];
  const qBlocks = body.split(/\n(?=السؤال\s+\d+|سؤال\s+\d+)/g);
  for (const block of qBlocks) {
    const qm = block.match(/(?:السؤال|سؤال)\s*\d+\s*[–\-:：]?\s*([^\n]+)?\n([\s\S]*?)(?=(?:\n(?:السؤال|سؤال)\s*\d+)|$)/);
    if (!qm) continue;
    const qTextLines = block.split('\n').map(x=>x.trim()).filter(Boolean);
    const promptLine = qTextLines.find(l => /^(السؤال|سؤال)/.test(l)) || qTextLines[0];
    const prompt = promptLine.replace(/^(السؤال|سؤال)\s*\d+\s*[–\-:：]?\s*/,'').trim();
    const ansMatch = block.match(/الإجابة\s*[:：]\s*([^\n]+)/);
    const explMatch = block.match(/(?:التصحيح|الشرح|الدليل)\s*[:：]\s*([^\n]+)/);
    // options
    const opts = [];
    const optRe = /^(?:[أ-دA-D][\).:-]\s*)(.+)$/gm;
    let om;
    while ((om = optRe.exec(block)) !== null) { opts.push(om[1].trim()); }
    let type = 'short';
    if (/صح\s*أم\s*خطأ|صح\s*أو\s*خطأ|صح\s*\/\s*خطأ/.test(block) || (opts.length===0 && /^(صح|خطأ)/.test((ansMatch?.[1]||'').trim()))) { type='tf'; }
    else if (opts.length >= 3) type = 'mcq';
    const answer = (ansMatch?.[1]||'').trim() || (type==='tf' ? 'صح' : '');
    const explanation = (explMatch?.[1]||'').trim() || (answer ? `الإجابة: ${answer}` : '');
    const finalOpts = type==='tf' ? ['صح','خطأ'] : (opts.length ? opts : null);
    if (prompt && answer) {
      questions.push({ id: uid('q'), type, prompt, options: finalOpts, answer, explanation, evidence: `الوحدة ${order}`, chapterId, conceptId: concepts[0]?.id || null, difficulty:'medium' });
    }
  }

  // if no questions parsed, generate basic ones from concepts
  const finalQuestions = questions.length ? questions : concepts.slice(0,12).flatMap(concept => {
    const defs = concepts.filter(x=>x.id!==concept.id).map(x=>x.definition);
    const opts = shuffle([concept.definition, ...pick(defs,3)]).slice(0,4);
    return opts.length>=2 ? [{ id: uid('q'), type:'mcq', prompt:`ما المقصود بـ "${concept.term}"؟`, options: opts, answer: concept.definition, explanation:`التعريف: ${concept.definition}`, evidence: concept.source||`الوحدة ${order}`, chapterId, conceptId: concept.id, difficulty:'easy' }] : [];
  });

  const keyIdeas = concepts.slice(0,5).map(c=>c.definition);
  const quickReview = concepts.slice(0,6).map(c=>`${c.term}: ${c.definition}`);
  return {
    id: chapterId,
    order,
    title: title.replace(/^#+\s*/,'').trim() || `الوحدة ${order}`,
    pageStart: order,
    pageEnd: order,
    summary,
    keyIdeas,
    examImportance: 'مرجح',
    concepts,
    functions: [],
    comparisons: [],
    commonMistakes: [],
    quickReview,
    questions: finalQuestions,
    status: 'ready'
  };
}
function handleFile(file) {
  if (!file.name.toLowerCase().endsWith('.pdf')) { toast('يرجى اختيار ملف PDF', 'error'); return; }
  pendingFile = file;
  $('startAnalysisBtn').disabled = false;
  $('analysisProgressLabel').textContent = `جاهز لتحليل: ${file.name}`;
  $('analysisStatusPill').textContent = 'ملف جاهز';
  $('analysisStatusPill').className = 'status-pill';
  if (!$('courseNameInput').value) $('courseNameInput').value = file.name.replace(/\.pdf$/i,'');
  toast('تم اختيار الملف');
}
function setStep(step, status, label) {
  const el = $(`.analysis-step[data-step="${step}"]`);
  if (!el) return;
  el.className = `analysis-step ${status}`;
  el.querySelector('.step-state').textContent = label;
}
function resetAnalysisUI() {
  ['read','chapters','concepts','questions','save'].forEach(s=>setStep(s,'','انتظار'));
  $('analysisProgressFill').style.width='0%'; $('analysisProgressPct').textContent='0%';
  $('analysisResult').classList.add('hidden');
  $('analysisStatusPill').textContent='جاهز'; $('analysisStatusPill').className='status-pill';
}
async function runAnalysis() {
  if (!pendingFile) { toast('اختر ملف PDF أولاً'); return; }
  resetAnalysisUI();
  $('startAnalysisBtn').disabled = true;
  $('analysisStatusPill').textContent='جارٍ التحليل'; $('analysisStatusPill').className='status-pill running';
  try {
    setStep('read','active','جارٍ...');
    const course = await analyzePdfFile(pendingFile, {
      courseName: $('courseNameInput').value.trim(),
      language: $('courseLangInput').value,
      mode: $('analysisModeInput').value,
      settings: state.settings
    }, (p) => {
      const pct = clamp(p.percent || 0, 0, 100);
      $('analysisProgressFill').style.width = `${pct}%`;
      $('analysisProgressPct').textContent = `${pct}%`;
      $('analysisProgressLabel').textContent = p.message || (p.stage==='read' ? `قراءة الصفحة ${p.current} من ${p.total}` : 'جارٍ المعالجة...');
      if (p.stage==='read') setStep('read','active', `${p.current}/${p.total}`);
      if (p.stage==='chapters') { setStep('read','done','تم'); setStep('chapters','active','جارٍ...'); }
      if (p.stage==='concepts') { setStep('chapters','done','تم'); setStep('concepts','active','جارٍ...'); }
      if (p.stage==='questions') { setStep('concepts','done','تم'); setStep('questions','active','جارٍ...'); }
      if (p.stage==='save') { setStep('questions','done','تم'); setStep('save','active','جارٍ...'); }
    });
    // save
    upsertCourse(state, course);
    ensureActive(state);
    persist();
    ['read','chapters','concepts','questions','save'].forEach(s=>setStep(s,'done','تم'));
    $('analysisProgressFill').style.width = '100%'; $('analysisProgressPct').textContent='100%';
    $('analysisProgressLabel').textContent = 'اكتمل التحليل بنجاح.';
    $('analysisStatusPill').textContent='مكتمل'; $('analysisStatusPill').className='status-pill done';
    $('analysisResult').classList.remove('hidden');
    $('analysisResultSummary').textContent = `${course.name}: ${course.chapters.length} باب، ${course.stats.totalConcepts} مفهوم، ${course.stats.totalQuestions} سؤال.`;
    syncCoursePicker();
    addSession(state, { courseId: course.id, chapterId: course.chapters[0]?.id, type:'analysis', minutes:0, title:'تم تحليل مقرر', detail: course.name });
    persist();
    toast('تم تحليل الكتاب بنجاح', 'success');
  } catch (err) {
    console.error(err);
    $('analysisStatusPill').textContent='خطأ'; $('analysisStatusPill').className='status-pill error';
    $('analysisProgressLabel').textContent = 'حدث خطأ أثناء التحليل.';
    setStep('read','error','خطأ');
    toast(err.message || 'فشل تحليل الملف. تأكد أنه PDF نصي.', 'error');
  } finally {
    $('startAnalysisBtn').disabled = false;
  }
}


// ---------- Event bindings ----------
function bindUI() {
  // dashboard
  $('dashGoChapters').addEventListener('click', ()=>showPage('chapters'));
  $('dashGoReview').addEventListener('click', ()=>{ showPage('progress'); });
  $('dashResumeBtn').addEventListener('click', ()=>{ const last=state.progress.lastSession; if(last?.chapterId) state.activeChapterId=last.chapterId; if(last?.courseId) state.activeCourseId=last.courseId; persist(); syncCoursePicker(); showPage(last?.page||'live'); if((last?.page||'live')==='live') startLiveSession(); });
  $('dashNewSessionBtn').addEventListener('click', ()=>{ showPage('live'); startLiveSession(); });
  $('startFocusSessionBtn').addEventListener('click', ()=>{ showPage('live'); startLiveSession(); toast(`بدأت جلسة ${state.settings.sessionMinutes} دقيقة`); });
  $('coursesUploadBtn').addEventListener('click', ()=>showPage('upload'));
  $('analysisToChapters').addEventListener('click', ()=>showPage('chapters'));
  $('analysisToLive').addEventListener('click', ()=>{ showPage('live'); startLiveSession(); });
  $('chapterSearchInput').addEventListener('input', renderChapters);

  // live
  $('liveChapterSelect').addEventListener('change', e=>{ state.activeChapterId=e.target.value; persist(); live.conceptIndex=0; live.chunkIndex=0; stopSpeech(); renderLive(); });
  $('liveModeSelect').addEventListener('change', ()=>{ stopSpeech(); renderLiveConcept(); toast('تم تغيير وضع الشرح'); });
  $('prevConceptBtn').addEventListener('click', ()=>goToConcept(live.conceptIndex-1, false));
  $('nextConceptBtn').addEventListener('click', ()=>goToConcept(live.conceptIndex+1, false));
  $('audioPlayBtn').addEventListener('click', ()=>{
    if (live.playing) { pauseSpeech(); return; }
    if (resumeSpeech()) return;
    try { window.speechSynthesis?.cancel(); } catch(e) {}
    clearSpeechKeepAlive();
    const { concept } = currentLesson();
    if (!concept) { toast('لا يوجد محتوى للتشغيل', 'warn'); return; }
    if (!live.chunks.length) renderLiveConcept();
    live.playing = false;
    speakCurrentChunk();
  });
  $('audioPrevBtn').addEventListener('click', ()=>{ if(live.chunkIndex>0){ live.chunkIndex--; renderTranscriptState(); if(live.playing) speakCurrentChunk(); } else { goToConcept(live.conceptIndex-1, live.playing); } });
  $('audioNextBtn').addEventListener('click', ()=>{ if(live.chunkIndex < live.chunks.length-1){ live.chunkIndex++; renderTranscriptState(); if(live.playing) speakCurrentChunk(); } else { goToConcept(live.conceptIndex+1, live.playing); } });
  $('audioRestartBtn').addEventListener('click', ()=>{ live.chunkIndex=0; renderTranscriptState(); speakCurrentChunk(); });
  $('audioSpeed').addEventListener('change', e=>{ state.settings.speed=Number(e.target.value); $('settingSpeed').value=e.target.value; persist(); if(live.playing) speakCurrentChunk(); });
  $('markConceptDoneBtn').addEventListener('click', ()=>{ const {concept}=currentLesson(); if(!concept) return; recordConceptReview(state, concept.id, 'easy'); persist(); toast('تم تعليم المفهوم كمتقن', 'success'); renderFlashcards(); renderDashboard(); });

  // flashcards
  $('fcChapterSelect').addEventListener('change', e=>{ state.activeChapterId=e.target.value; persist(); startFlashcards(e.target.value); });
  $('fcFlipBtn').addEventListener('click', ()=>{ fcSession.flipped=!fcSession.flipped; $('flashcard').classList.toggle('flipped', fcSession.flipped); });
  $('flashcardScene').addEventListener('click', (e)=>{ if(e.target.closest('button')) return; fcSession.flipped=!fcSession.flipped; $('flashcard').classList.toggle('flipped', fcSession.flipped); });
  $('fcPrevBtn').addEventListener('click', ()=>{ fcSession.index=Math.max(0, fcSession.index-1); fcSession.flipped=false; renderFlashcards(); });
  $('fcNextBtn').addEventListener('click', ()=>{ fcSession.index=Math.min(fcSession.cards.length-1, fcSession.index+1); fcSession.flipped=false; renderFlashcards(); });
  $('fcShuffleBtn').addEventListener('click', ()=>{ fcSession.cards=shuffle(fcSession.cards); fcSession.index=0; fcSession.flipped=false; renderFlashcards(); toast('تم خلط البطاقات'); });
  $$('.rate-btn[data-rate]').forEach(btn=>btn.addEventListener('click', ()=>rateCard(btn.dataset.rate)));

  // quiz
  $('quizChapterSelect').addEventListener('change', e=>{ state.activeChapterId=e.target.value; persist(); startQuiz(e.target.value); });
  $('quizTypeSelect').addEventListener('change', ()=>startQuiz($('quizChapterSelect').value || state.activeChapterId));
  $('quizRestartBtn').addEventListener('click', ()=>startQuiz($('quizChapterSelect').value || state.activeChapterId));
  $('quizNextBtn').addEventListener('click', ()=>{ if(quizSession.index < quizSession.questions.length-1){ quizSession.index++; renderQuiz(); } else { toast('انتهى الاختبار. يمكنك إعادة البدء.'); } });

  // exam
  $('examNewBtn').addEventListener('click', startExam);
  $('examRetryBtn').addEventListener('click', startExam);
  $('examPrevBtn').addEventListener('click', ()=>{ examSession.index=Math.max(0, examSession.index-1); renderExam(); });
  $('examNextBtn').addEventListener('click', ()=>{ examSession.index=Math.min(examSession.questions.length-1, examSession.index+1); renderExam(); });
  $('examFlagBtn').addEventListener('click', ()=>{ const q=examSession.questions[examSession.index]; if(!q) return; examSession.flags[q.id]=!examSession.flags[q.id]; renderExam(); });
  $('examSubmitBtn').addEventListener('click', submitExam);
  $('examTimerToggle').addEventListener('change', setupExamTimer);
}

function renderPage(page) {
  ensureActive(state);
  syncCoursePicker();
  switch(page) {
    case 'dashboard': renderDashboard(); break;
    case 'courses': renderCourses(); break;
    case 'upload': resetAnalysisUI(); break;
    case 'analysis': renderAnalysis(); break;
    case 'chapters': renderChapters(); break;
    case 'live': renderLive(); break;
    case 'flashcards': renderFlashcards(); break;
    case 'quiz': if (!quizSession.questions.length) startQuiz(); else renderQuiz(); break;
    case 'exam': if (!examSession.questions.length) startExam(); else renderExam(); break;
    case 'progress': renderProgress(); break;
    case 'settings': { const al=$('settingAudioLang'); if(al) al.value=state.settings.audioLang||'auto'; populateVoices(); updateAudioSupportNote(); break; }
  }
}

// ---------- Boot ----------
function registerSW() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(()=>{ /* ignore in file:// */ });
  }
}

async function loadBundledCourses() {
  const out = [];
  const urls = ['./bundled-courses.json', './bundled-course.json'];
  for (const url of urls) {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) continue;
      const data = await res.json();
      const items = Array.isArray(data) ? data : [data];
      for (const course of items) {
        if (!course || !Array.isArray(course.chapters) || !course.chapters.length) continue;
        if (!course.id) course.id = 'bundled_' + (course.name || 'course').replace(/\s+/g, '_').slice(0, 40);
        course.sourceType = course.sourceType || 'bundled';
        if (!out.find(c => c.id === course.id || c.name === course.name)) out.push(course);
      }
    } catch (e) { /* ignore */ }
  }
  return out;
}

function mergeBundledCourse(course) {
  if (!course) return false;
  const existing = state.courses.find(c => c.id === course.id || (c.name === course.name && (c.sourceType === 'bundled' || c.sourceType === 'imported-text')));
  if (!existing) {
    state.courses.push(course);
    if (!state.activeCourseId || state.courses.length === 1) {
      state.activeCourseId = course.id;
      state.activeChapterId = course.chapters?.[0]?.id || null;
    }
    return true;
  }
  // Update existing bundled course content (newer version) but keep id
  const keepId = existing.id;
  const keepActiveChapter = state.activeChapterId;
  Object.assign(existing, course, { id: keepId });
  if (!state.activeCourseId) { state.activeCourseId = keepId; state.activeChapterId = existing.chapters?.[0]?.id || null; }
  else if (state.activeCourseId === keepId && keepActiveChapter && !existing.chapters.find(ch => ch.id === keepActiveChapter)) {
    state.activeChapterId = existing.chapters?.[0]?.id || null;
  }
  return true;
}

async function boot() {
  // Load demo course on first run so the product is usable immediately
  if (!state.courses.length) {
    const demo = buildSampleCourse();
    state.courses.push(demo);
    state.activeCourseId = demo.id;
    state.activeChapterId = demo.chapters[0].id;
    state.progress.lastSession = { courseId: demo.id, chapterId: demo.chapters[0].id, page: 'dashboard', at: nowISO() };
    persist();
  }
  // Load bundled courses for deployed version / first-time users
  const bundledCourses = await loadBundledCourses();
  let changed = false;
  for (const course of bundledCourses) { if (mergeBundledCourse(course)) changed = true; }
  if (changed) {
    // Keep current active course if valid; otherwise prefer the main computer security course, then first bundled
    const activeValid = state.activeCourseId && state.courses.find(c => c.id === state.activeCourseId);
    if (!activeValid) {
      const preferred = state.courses.find(c => c.id === 'course_qp25u6qb') || state.courses.find(c => (c.sourceType||'').includes('bundled')) || state.courses[0];
      if (preferred) { state.activeCourseId = preferred.id; state.activeChapterId = preferred.chapters?.[0]?.id || null; }
    }
    persist();
  }
  ensureActive(state);
  applySettings();
  bindLanding();
  bindNav();
  bindUI();
  bindUpload();
  bindSettings();
  syncCoursePicker();
  populateVoices();

  // Show landing on first visit; skip to app on return visits
  const hasVisited = localStorage.getItem('smart_study_visited');
  if (hasVisited) {
    $('landingView').classList.add('hidden');
    $('appShell').classList.remove('hidden');
    showPage('dashboard');
  } else {
    localStorage.setItem('smart_study_visited', '1');
    // keep landing visible; app renders when user clicks start/demo
  }
  registerSW();
  // Expose for debug
  window.SMART_STUDY = { state, showPage, startExam, startLiveSession, buildExam42 };
}

document.addEventListener('DOMContentLoaded', boot);

// ===== HAMED BUNDLED AUDIO (ar-SA-HamedNeural) =====
let hamedManifest = null;
let hamedAudio = null;
let hamedActiveKey = '';
let hamedChunk = null;
let hamedAdvancing = false;
let hamedGuardUntil = 0;

function migrateHamedDefault(){
  const st = state && state.settings;
  if(st && !st.hamedMigrated && (!st.audioSource || st.audioSource==='online' || st.audioSource==='auto')){
    st.audioSource = 'hamed';
    st.hamedMigrated = true;
    persist();
  }
  const sel = $('settingAudioSource');
  if(sel) sel.value = (state.settings && state.settings.audioSource) || 'hamed';
}
async function loadHamedManifest(){
  migrateHamedDefault();
  try{
    const resp = await fetch('./hamed-audio/manifest.json?cache=' + Date.now());
    if(!resp.ok) return;
    hamedManifest = await resp.json();
    const sel = $('settingAudioSource');
    if(sel) sel.value = state.settings.audioSource || 'hamed';
    if(!live.playing && $('page-live')?.classList.contains('active')){
      try{ renderLiveConcept(); }catch(e){}
    }
  }catch(e){}
}
function hamedEntry(){
  try{
    const {chapter,concept} = currentLesson();
    if(!chapter || !concept) return null;
    const e = hamedManifest?.chapters?.[chapter.id];
    if(!e) return null;
    const c = (e.concepts||[]).find(x=>x.id===concept.id);
    if(!c) return null;
    return {chapter, entry:e, info:c.chunks?.[live.chunkIndex]};
  }catch(e){ return null; }
}
function switchToOnline(reason){
  state.settings.audioSource = 'online';
  persist();
  const sel=$('settingAudioSource'); if(sel) sel.value='online';
  if(reason) toast(reason,'warn');
}
const __origGetLessonConcepts = getLessonConcepts;
getLessonConcepts = function(chapter){
  const base = __origGetLessonConcepts(chapter) || [];
  const e = hamedManifest?.chapters?.[chapter?.id];
  if(!e) return base;
  return base.map(c=>{
    const hc = (e.concepts||[]).find(x=>x.id===c.id);
    return hc?.chunks?.length ? {...c, chunks:hc.chunks.map(k=>k.text)} : c;
  });
};
function stopHamed(){
  if(hamedAudio){ try{ hamedAudio.pause(); }catch(e){} }
  hamedChunk = null;
}
function finishHamedChunk(){
  const done = hamedChunk; hamedChunk = null;
  if(!done) return;
  try{ const el=$('transcriptBox')?.querySelector('.transcript-line.active'); if(el) el.textContent=done.text; }catch(e){}
  if(live.chunkIndex < live.chunks.length-1){ live.chunkIndex++; renderTranscriptState(); speakCurrentChunk(); }
  else { try{ onConceptFinished(); }catch(e){} }
}
const __origStopSpeech = stopSpeech;
stopSpeech = function(){ stopHamed(); return __origStopSpeech(); };
const __origPauseSpeech = pauseSpeech;
pauseSpeech = function(){
  if((state.settings.audioSource||'auto')==='hamed' && hamedAudio && live.playing && hamedChunk){
    try{ hamedAudio.pause(); }catch(e){}
    live.playing=false; setAudioStatus('paused'); return;
  }
  return __origPauseSpeech();
};
const __origResumeSpeech = resumeSpeech;
resumeSpeech = function(){
  if((state.settings.audioSource||'auto')==='hamed' && hamedAudio && hamedChunk && !live.playing){
    const p=hamedAudio.play(); if(p&&p.catch) p.catch(()=>{});
    live.playing=true; setAudioStatus('playing'); return true;
  }
  return __origResumeSpeech();
};
const __origSpeakCurrentChunk = speakCurrentChunk;
speakCurrentChunk = function(retry=false){
  if((state.settings.audioSource||'auto')!=='hamed') return __origSpeakCurrentChunk(retry);
  const h = hamedEntry();
  if(!h || !h.info){ return __origSpeakCurrentChunk(retry); }
  const {chapter,entry,info} = h;
  if(!hamedAudio || hamedActiveKey!==chapter.id){
    if(hamedAudio){ try{ hamedAudio.pause(); }catch(e){} }
    hamedAudio = new Audio('./hamed-audio/'+entry.file);
    hamedAudio.preload = 'auto';
    hamedActiveKey = chapter.id;
  }
  const a = hamedAudio;
  hamedChunk = info;
  hamedAdvancing = false;
  a.playbackRate = Number($('audioSpeed')?.value || state.settings.speed || 1);
  a.ontimeupdate = ()=>{
    if(hamedChunk!==info || hamedAdvancing || a.seeking || performance.now()<hamedGuardUntil) return;
    if(a.currentTime < info.start - 0.05) return;
    if(a.currentTime >= info.end - 0.04){
      hamedAdvancing = true;
      try{ a.pause(); }catch(e){}
      finishHamedChunk();
    }
  };
  a.onended = ()=>{
    if(hamedChunk===info && !hamedAdvancing && performance.now()>=hamedGuardUntil){
      hamedAdvancing = true; finishHamedChunk();
    }
  };
  a.onplaying = ()=>{ if(live.playing) setAudioStatus('playing'); renderTranscriptState(); };
  live.playing = true; setAudioStatus('loading'); renderTranscriptState();
  const doPlay = ()=>{
    try{ a.currentTime = info.start; }catch(e){}
    hamedGuardUntil = performance.now() + 350;
    const p = a.play();
    if(p && p.catch) p.catch(()=>{ switchToOnline('تعذر تشغيل الصوت المدمج، تم التحويل للأونلاين'); __origSpeakCurrentChunk(); });
  };
  if(a.readyState>=1) doPlay();
  else { a.addEventListener('loadedmetadata', doPlay, {once:true}); a.load(); }
};
const __origTestAudio = testAudio;
testAudio = function(){
  if((state.settings.audioSource||'auto')!=='hamed') return __origTestAudio();
  const {chapter} = currentLesson();
  const e = hamedManifest?.chapters?.[chapter?.id] || (hamedManifest?.chapters ? Object.values(hamedManifest.chapters)[0] : null);
  if(!e) return __origTestAudio();
  if(hamedAudio){ try{ hamedAudio.pause(); }catch(e){} }
  const a = new Audio('./hamed-audio/'+e.file);
  const first = e.concepts?.[0]?.chunks?.[0];
  hamedAudio=a; hamedActiveKey='__test__'; hamedChunk=first||null;
  a.playbackRate = Number($('audioSpeed')?.value || state.settings.speed || 1);
  a.ontimeupdate = ()=>{ if(first && a.currentTime>=first.end-0.04){ try{a.pause();}catch(e){} hamedChunk=null; setAudioStatus('idle'); } };
  a.onended = ()=>{ hamedChunk=null; setAudioStatus('idle'); };
  a.onerror = ()=>{ hamedChunk=null; setAudioStatus('idle'); switchToOnline('تعذر تشغيل الصوت المدمج، تم التحويل للأونلاين'); };
  setAudioStatus('loading');
  a.addEventListener('loadedmetadata', ()=>{
    try{ a.currentTime = first?.start || 0; }catch(e){}
    const p=a.play(); if(p&&p.catch) p.catch(()=>{ hamedChunk=null; setAudioStatus('idle'); switchToOnline('تعذر تشغيل الصوت المدمج، تم التحويل للأونلاين'); });
  }, {once:true});
  a.load();
};
document.addEventListener('DOMContentLoaded', ()=>{ loadHamedManifest(); });
