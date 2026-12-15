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
      audioSource: 'online', // auto | device | online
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

