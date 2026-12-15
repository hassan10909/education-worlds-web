// عوالم التعليم - Data, Storage, and Question Engine
// ================================================

export const STORAGE_KEY = 'smart_study_v1';

export function uid(prefix = 'id') {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36).slice(-4)}`;
}

export function nowISO() { return new Date().toISOString(); }

export function defaultState() {
  return {
    version: 1,
    createdAt: nowISO(),
    settings: {
      speed: 1,
      voiceURI: '',
      audioLang: 'auto',
      audioSource: 'hamed', // hamed | auto | device | online
      tone: 'simple',
      highlight: true,
      autoNext: true,
      sessionMinutes: 25,
      darkMode: false,
      reduceMotion: false,
      focusMode: false,
      aiProvider: 'local', // local | ollama
      ollamaModel: 'dolphin3:latest',
      ollamaUrl: 'http://localhost:11434',
    },
    activeCourseId: null,
    activeChapterId: null,
    courses: [],
    progress: {
      sessions: [], // {id, courseId, chapterId, type, startedAt, minutes, notes}
      conceptMastery: {}, // conceptId -> {level: 'new'|'learning'|'mastered'|'again', seen, correct, wrong, lastReviewed}
      questionHistory: {}, // questionId -> {correct, wrong, lastAnswer, lastAt}
      examResults: [], // {id, courseId, date, total, correct, wrong, unanswered, percent, byChapter}
      totalStudyMinutes: 0,
      lastSession: null // {courseId, chapterId, page, conceptIndex}
    }
  };
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw);
    return deepMerge(defaultState(), parsed);
  } catch (e) {
    console.warn('Failed to load state, using default', e);
    return defaultState();
  }
}

export function saveState(state) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export function resetState() {
  localStorage.removeItem(STORAGE_KEY);
  return defaultState();
}

function deepMerge(base, over) {
  if (Array.isArray(base)) return Array.isArray(over) ? over : base;
  if (typeof base === 'object' && base !== null) {
    const out = { ...base };
    if (typeof over === 'object' && over !== null) {
      for (const k of Object.keys(over)) {
        out[k] = (k in base) ? deepMerge(base[k], over[k]) : over[k];
      }
    }
    return out;
  }
  return over === undefined ? base : over;
}

export function getCourse(state, courseId) {
  return state.courses.find(c => c.id === courseId) || null;
}
export function getActiveCourse(state) {
  return getCourse(state, state.activeCourseId) || state.courses[0] || null;
}
export function getChapter(course, chapterId) {
  if (!course) return null;
  return course.chapters.find(ch => ch.id === chapterId) || null;
}
export function getActiveChapter(state) {
  const course = getActiveCourse(state);
  if (!course) return null;
  return getChapter(course, state.activeChapterId) || course.chapters[0] || null;
}

export function ensureActive(state) {
  if (!state.activeCourseId && state.courses.length) state.activeCourseId = state.courses[0].id;
  const course = getActiveCourse(state);
  if (course && (!state.activeChapterId || !course.chapters.find(c => c.id === state.activeChapterId))) {
    state.activeChapterId = course.chapters[0]?.id || null;
  }
  return state;
}

export function upsertCourse(state, course) {
  const idx = state.courses.findIndex(c => c.id === course.id);
  if (idx >= 0) state.courses[idx] = course;
  else state.courses.push(course);
  state.activeCourseId = course.id;
  if (course.chapters[0]) state.activeChapterId = course.chapters[0].id;
  return state;
}

export function computeCourseStats(state, course) {
  if (!course) return { completion: 0, chaptersDone: 0, chaptersTotal: 0, mastered: 0, totalConcepts: 0, accuracy: 0, answered: 0, correct: 0 };
  const chaptersTotal = course.chapters.length;
  let mastered = 0, totalConcepts = 0, chaptersDone = 0;
  for (const ch of course.chapters) {
    const concepts = ch.concepts || [];
    totalConcepts += concepts.length;
    let chMastered = 0;
    for (const concept of concepts) {
      const m = state.progress.conceptMastery[concept.id];
      if (m && m.level === 'mastered') { mastered++; chMastered++; }
    }
    if (concepts.length > 0 && chMastered / concepts.length >= 0.7) chaptersDone++;
  }
  let answered = 0, correct = 0;
  for (const ch of course.chapters) {
    for (const q of (ch.questions || [])) {
      const h = state.progress.questionHistory[q.id];
      if (h) { answered += (h.correct || 0) + (h.wrong || 0); correct += (h.correct || 0); }
    }
  }
  const accuracy = answered ? Math.round((correct / answered) * 100) : 0;
  const completion = totalConcepts ? Math.round((mastered / totalConcepts) * 100) : 0;
  return { completion, chaptersDone, chaptersTotal, mastered, totalConcepts, accuracy, answered, correct };
}

export function getWeakConcepts(state, course, limit = 6) {
  if (!course) return [];
  const items = [];
  for (const ch of course.chapters) {
    for (const concept of (ch.concepts || [])) {
      const m = state.progress.conceptMastery[concept.id];
      const score = m ? (m.wrong * 2 + (m.level === 'again' ? 3 : m.level === 'learning' ? 1 : 0) - (m.level === 'mastered' ? 2 : 0)) : 0;
      if (score > 0 || (m && m.level !== 'mastered')) {
        items.push({ concept, chapter: ch, score, mastery: m || { level: 'new' } });
      }
    }
  }
  items.sort((a,b) => b.score - a.score || (a.mastery.level === 'again' ? -1 : 1));
  return items.slice(0, limit);
}

export function recordAnswer(state, questionId, isCorrect) {
  const h = state.progress.questionHistory[questionId] || { correct: 0, wrong: 0, lastAnswer: null, lastAt: null };
  if (isCorrect) h.correct++; else h.wrong++;
  h.lastAnswer = isCorrect ? 'correct' : 'wrong';
  h.lastAt = nowISO();
  state.progress.questionHistory[questionId] = h;
  return state;
}

export function recordConceptReview(state, conceptId, rating) {
  const m = state.progress.conceptMastery[conceptId] || { level: 'new', seen: 0, correct: 0, wrong: 0, lastReviewed: null };
  m.seen++;
  m.lastReviewed = nowISO();
  if (rating === 'easy' || rating === 'good') { m.correct++; m.level = rating === 'easy' ? 'mastered' : (m.level === 'mastered' ? 'mastered' : 'learning'); }
  else if (rating === 'hard') { m.wrong++; m.level = 'learning'; }
  else { m.wrong++; m.level = 'again'; }
  // promote if consistently good
  if (m.correct >= 3 && m.wrong === 0) m.level = 'mastered';
  state.progress.conceptMastery[conceptId] = m;
  return state;
}

export function addSession(state, session) {
  state.progress.sessions.unshift({ id: uid('sess'), startedAt: nowISO(), ...session });
  state.progress.sessions = state.progress.sessions.slice(0, 40);
  state.progress.totalStudyMinutes += Number(session.minutes || 0);
  return state;
}

export function formatMinutes(mins) {
  const m = Math.max(0, Math.round(mins));
  if (m < 60) return `${m} د`;
  const h = Math.floor(m / 60); const r = m % 60;
  return r ? `${h} س ${r} د` : `${h} س`;
}
export function timeAgo(iso) {
  if (!iso) return '';
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return 'الآن';
  if (m < 60) return `منذ ${m} دقيقة`;
  const h = Math.floor(m / 60);
  if (h < 24) return `منذ ${h} ساعة`;
  const d = Math.floor(h / 24);
  return `منذ ${d} يوم`;
}
export function escapeHtml(str='') {
  return String(str).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
export function clamp(n, a, b){ return Math.max(a, Math.min(b, n)); }
export function shuffle(arr) { const a = [...arr]; for (let i=a.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [a[i],a[j]]=[a[j],a[i]];} return a; }
export function pick(arr, n) { return shuffle(arr).slice(0, n); }
