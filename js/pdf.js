import { uid } from './data.js';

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
import { buildExam42 } from './sample-course.js';

function cleanText(t='') {
  return t.replace(/[\u200f\u200e\u00a0]/g, ' ').replace(/\s+/g, ' ').replace(/\s+([،.؟!:؛)])/g, '$1').trim();
}

async function callOllama({ url, model, prompt }) {
  const body = JSON.stringify({ model, prompt, stream: false, options: { temperature: 0.2 } });
  // Prefer local proxy (serve.py) to avoid CORS issues
  const endpoints = [];
  if (location.protocol.startsWith('http')) endpoints.push('/api/ollama/generate');
  endpoints.push(`${(url || 'http://localhost:11434').replace(/\/$/,'')}/api/generate`);
  let lastErr;
  for (const endpoint of endpoints) {
    try {
      const res = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
      if (!res.ok) { lastErr = new Error(`Ollama HTTP ${res.status}`); continue; }
      const data = await res.json();
      if (data.error) { lastErr = new Error(data.error); continue; }
      return String(data.response || '').trim();
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('تعذر الاتصال بـ Ollama');
}

function extractJsonBlock(text) {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('لم يتم العثور على JSON في رد النموذج');
  return JSON.parse(m[0]);
}

async function enhanceChapterWithOllama(chapter, settings, onProgress) {
  const url = settings.ollamaUrl || 'http://localhost:11434';
  const model = settings.ollamaModel || 'dolphin3:latest';
  const sample = chapter.text.slice(0, 6000);
  const prompt = `أنت محلل مقررات جامعية. استخرج من النص التالي معلومات تعليمية دقيقة فقط (لا تخترع معلومات غير موجودة).
أعد JSON فقط بهذه البنية:
{
  "summary": "ملخص قصير",
  "concepts": [
    {"term":"...","definition":"...","example":"...","examNote":"..."}
  ],
  "commonMistakes": ["..."],
  "questions": [
    {"type":"mcq","prompt":"...","options":["A","B","C","D"],"answer":"...","explanation":"...","evidence":"..."},
    {"type":"tf","prompt":"...","options":["صح","خطأ"],"answer":"صح","explanation":"...","evidence":"..."}
  ]
}
القواعد: اجعل الأسئلة مبنية على التعريفات/الوظائف/المقارنات/التفاصيل. اجعل evidence اقتباساً قصيراً أو إشارة للنص. إذا غير واضح اكتب "غير مدعوم بوضوح من النص المتاح".
عنوان الباب: ${chapter.title}
النص:
${sample}`;
  const raw = await callOllama({ url, model, prompt });
  return extractJsonBlock(raw);
}

export async function extractPdfText(file, onProgress) {
  const pdfjsLib = window['pdfjs-dist/build/pdf'] || window.pdfjsLib;
  if (!pdfjsLib) throw new Error('مكتبة PDF.js غير متاحة. تأكد من اتصال الإنترنت عند أول تحميل.');
  pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

  const buf = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
  const pages = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const strings = content.items.map(it => it.str).filter(Boolean);
    const text = cleanText(strings.join(' '));
    pages.push({ page: i, text });
    if (onProgress) onProgress({ stage: 'read', current: i, total: pdf.numPages, percent: Math.round((i / pdf.numPages) * 45) });
  }
  return { pages, totalPages: pdf.numPages };
}

function splitIntoChapters(pages) {
  const fullLines = [];
  for (const p of pages) {
    // split by common separators / line-like cues
    const parts = p.text
      .split(/(?=(?:الفصل|الباب|الوحدة|المبحث|Chapter|Unit|Module)\s*[\d٠-٩]+)/g)
      .map(s => cleanText(s))
      .filter(Boolean);
    if (parts.length === 0 && p.text) parts.push(p.text);
    for (const part of parts) fullLines.push({ page: p.page, text: part });
  }

  const chapters = [];
  let current = null;
  const chapterRe = /^(?:الفصل|الباب|الوحدة|المبحث|Chapter|Unit|Module)\s*([\d٠-٩]+)?\s*[:\-–.]?\s*(.*)$/i;

  for (const item of fullLines) {
    const m = item.text.match(chapterRe);
    if (m) {
      if (current) chapters.push(current);
      const num = m[1] || String(chapters.length + 1);
      const rest = cleanText(m[2] || '');
      const title = rest ? `${'الفصل'} ${num}: ${rest.slice(0, 80)}` : `الفصل ${num}`;
      current = { title, pageStart: item.page, pageEnd: item.page, texts: [item.text] };
    } else {
      if (!current) {
        current = { title: 'الفصل 1: مقدمة المقرر', pageStart: item.page, pageEnd: item.page, texts: [] };
      }
      current.texts.push(item.text);
      current.pageEnd = item.page;
    }
  }
  if (current) chapters.push(current);

  // If detection produced one giant chapter, split by page groups
  if (chapters.length === 1 && pages.length > 6) {
    const chunkSize = Math.max(3, Math.ceil(pages.length / 4));
    const grouped = [];
    for (let i = 0; i < pages.length; i += chunkSize) {
      const chunk = pages.slice(i, i + chunkSize);
      const text = cleanText(chunk.map(p=>p.text).join(' '));
      grouped.push({
        title: `الوحدة ${grouped.length + 1}`,
        pageStart: chunk[0].page,
        pageEnd: chunk[chunk.length - 1].page,
        texts: [text]
      });
    }
    return grouped;
  }

  return chapters.map((ch, idx) => ({
    title: cleanText(ch.title) || `الفصل ${idx + 1}`,
    pageStart: ch.pageStart,
    pageEnd: ch.pageEnd,
    text: cleanText(ch.texts.join(' ')).slice(0, 15000)
  }));
}

function extractConcepts(text, chapterId, pageStart) {
  const concepts = [];
  const seen = new Set();
  const sentences = text.split(/(?<=[\.\!\?؟])\s+|(?<=:)\s+/).map(cleanText).filter(s => s.length > 15);

  const defPatterns = [
    /^(.{2,60}?)[\s:–-]+(?:هو|هي|تعني|يعني|يُعرف بأنه|تعرف بأنها|يُقصد به|يقصد بها|عبارة عن|تتمثل في)\s+(.{15,260})$/,
    /^(?:تعريف\s+)?(.{2,60}?)[\s:–-]+(.{20,260})$/
  ];

  for (const s of sentences) {
    for (const re of defPatterns) {
      const m = s.match(re);
      if (!m) continue;
      let term = cleanText(m[1]).replace(/^(تعريف|مفهوم)\s+/,'').replace(/[:""«»]/g,'').trim();
      let def = cleanText(m[2]).replace(/[\.؛;]+$/,'').trim();
      if (term.split(' ').length > 8) continue;
      if (def.split(' ').length < 4) continue;
      if (/^(و|أو|كما|حيث|التي|الذي|إذا|عند|ذلك)$/.test(term)) continue;
      const key = term.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      concepts.push({
        id: uid('concept'),
        term,
        definition: def,
        example: '',
        page: pageStart,
        source: `صفحة ${pageStart} (مستخرج من النص)`,
        keywords: def.split(' ').slice(0,5)
      });
      break;
    }
    if (concepts.length >= 10) break;
  }

  // fallback: create key points from long sentences
  if (concepts.length < 4) {
    const candidates = sentences.filter(s => s.length > 40 && s.length < 220).slice(0, 8);
    candidates.forEach((s, i) => {
      const term = `نقطة أساسية ${i + 1}`;
      const key = term + i;
      if (seen.has(key)) return;
      seen.add(key);
      concepts.push({ id: uid('concept'), term, definition: s, example: '', page: pageStart, source: `صفحة ${pageStart} (مستخرج من النص)`, keywords: [] });
    });
  }
  return concepts.slice(0, 10);
}

function makeSummary(text) {
  const s = cleanText(text);
  if (!s) return 'لم يتم استخراج نص كافٍ من هذا الباب. جرّب ملف PDF نصي (غير مصوّر).';
  return s.slice(0, 280) + (s.length > 280 ? '...' : '');
}

function buildQuestions(concepts, chapterId, chapterTitle) {
  // lightweight builder (mirrors sample rules)
  const qs = [];
  for (const concept of concepts) {
    const others = concepts.filter(x=>x.id!==concept.id);
    const defs = others.map(x=>x.definition);
    const terms = others.map(x=>x.term);
    if (defs.length >= 1) {
      qs.push({ id: uid('q'), type:'mcq', prompt:`ما المقصود بـ "${concept.term}"؟`, options: shuffle([concept.definition, ...pick(defs,3)]).slice(0,4), answer: concept.definition, explanation:`التعريف المستخرج: ${concept.definition}`, evidence:`${concept.source}`, chapterId, conceptId: concept.id, difficulty:'easy' });
      qs.push({ id: uid('q'), type:'tf', prompt:`${concept.term}: ${concept.definition}`, options:['صح','خطأ'], answer:'صح', explanation:'العبارة مطابقة للنص المستخرج.', evidence: concept.source, chapterId, conceptId: concept.id, difficulty:'easy' });
      const other = others[0];
      if (other) qs.push({ id: uid('q'), type:'tf', prompt:`${concept.term}: ${other.definition}`, options:['صح','خطأ'], answer:'خطأ', explanation:`خطأ. هذا التعريف يخص "${other.term}".`, evidence: concept.source, chapterId, conceptId: concept.id, difficulty:'medium' });
    }
    if (terms.length >= 3) {
      qs.push({ id: uid('q'), type:'scenario', prompt:`أي مصطلح يطابق الوصف التالي؟\n"${concept.definition}"`, options: shuffle([concept.term, ...pick(terms,3)]).slice(0,4), answer: concept.term, explanation:`الوصف يخص ${concept.term}.`, evidence: concept.source, chapterId, conceptId: concept.id, difficulty:'medium' });
    }
  }
  if (concepts.length >= 4) {
    const picked = concepts.slice(0,4);
    qs.push({ id: uid('q'), type:'match', prompt:`طابق المصطلحات بتعاريفها (${chapterTitle}):`, pairs: picked.map(p=>({left:p.term,right:p.definition})), options: picked.map(p=>p.definition), answer: Object.fromEntries(picked.map(p=>[p.term,p.definition])), explanation:'مطابقة حسب النص المستخرج.', evidence: chapterTitle, chapterId, conceptId: picked[0].id, difficulty:'medium' });
  }
  return qs;
}

export async function analyzePdfFile(file, { courseName, language='ar', mode='full', settings={} } = {}, onProgress) {
  const { pages, totalPages } = await extractPdfText(file, onProgress);
  if (onProgress) onProgress({ stage:'chapters', percent: 55, message:'جارٍ اكتشاف الأبواب...' });
  const rawChapters = splitIntoChapters(pages);
  const chapters = [];

  for (let i=0; i<rawChapters.length; i++) {
    const raw = rawChapters[i];
    if (onProgress) onProgress({ stage:'concepts', percent: 55 + Math.round((i/Math.max(1,rawChapters.length))*20), message:`استخراج مفاهيم: ${raw.title}` });
    const id = uid('ch');
    let concepts = extractConcepts(raw.text, id, raw.pageStart);
    let summary = makeSummary(raw.text);
    let commonMistakes = concepts.length > 1 ? [`راجع الفرق بين "${concepts[0].term}" و"${concepts[1]?.term || 'المفهوم التالي'}" بدقة.`] : [];
    let questions = mode === 'quick' ? buildQuestions(concepts.slice(0,5), id, raw.title).slice(0,10) : buildQuestions(concepts, id, raw.title);

    // Free local AI enhancement (Ollama) for higher accuracy
    if (settings.aiProvider === 'ollama') {
      try {
        if (onProgress) onProgress({ stage:'concepts', percent: 55 + Math.round((i/Math.max(1,rawChapters.length))*20), message:`تحليل ذكي (Ollama): ${raw.title}` });
        const ai = await enhanceChapterWithOllama(raw, settings, onProgress);
        if (ai?.summary) summary = cleanText(ai.summary);
        if (Array.isArray(ai?.concepts) && ai.concepts.length) {
          concepts = ai.concepts.slice(0, 12).map((c, idx) => ({
            id: uid('concept'),
            term: cleanText(c.term || `مفهوم ${idx+1}`),
            definition: cleanText(c.definition || 'غير مدعوم بوضوح من النص المتاح.'),
            example: cleanText(c.example || ''),
            page: raw.pageStart,
            source: `صفحة ${raw.pageStart} (تحليل Ollama)`,
            keywords: cleanText(c.examNote || '').split(' ').slice(0,5).filter(Boolean)
          }));
        }
        if (Array.isArray(ai?.commonMistakes) && ai.commonMistakes.length) {
          commonMistakes = ai.commonMistakes.slice(0,4).map(cleanText);
        }
        if (Array.isArray(ai?.questions) && ai.questions.length) {
          const aiQs = ai.questions.map(q => ({
            id: uid('q'),
            type: ['mcq','tf','match','scenario'].includes(q.type) ? q.type : 'mcq',
            prompt: cleanText(q.prompt || ''),
            options: Array.isArray(q.options) ? q.options.map(cleanText).filter(Boolean) : (q.type==='tf'?['صح','خطأ']:[]),
            answer: typeof q.answer === 'object' ? q.answer : cleanText(String(q.answer || '')),
            explanation: cleanText(q.explanation || ''),
            evidence: cleanText(q.evidence || `صفحة ${raw.pageStart}`),
            chapterId: id,
            conceptId: concepts[0]?.id || null,
            difficulty: 'medium'
          })).filter(q => q.prompt && (q.answer || q.type==='match'));
          if (aiQs.length) questions = [...aiQs, ...buildQuestions(concepts, id, raw.title)].slice(0, mode==='quick'?12:30);
        } else {
          questions = mode === 'quick' ? buildQuestions(concepts.slice(0,5), id, raw.title).slice(0,10) : buildQuestions(concepts, id, raw.title);
        }
      } catch (e) {
        console.warn('Ollama enhancement failed, fallback to local rules', e);
        // fallback keeps local concepts/questions
      }
    }

    chapters.push({
      id, order: i+1, title: raw.title, pageStart: raw.pageStart, pageEnd: raw.pageEnd,
      summary,
      keyIdeas: concepts.slice(0,3).map(c=>c.definition),
      examImportance: 'متوسطة',
      concepts,
      functions: concepts.filter(c=>/حماية|منع|ضمان|تحويل|يراقب|إنشاء|التحقق|يهدف|تساعد|يسمح/.test(c.definition)).map(c=>({name:c.term,text:c.definition,page:c.page})),
      comparisons: [],
      commonMistakes,
      quickReview: concepts.slice(0,5).map(c=>`${c.term}: ${c.definition}`),
      questions,
      status: concepts.length ? 'ready' : 'needs_review'
    });
  }

  if (onProgress) onProgress({ stage:'questions', percent: 85, message:'جارٍ تجهيز الأسئلة...' });

  const course = {
    id: uid('course'),
    name: courseName || file.name.replace(/\.pdf$/i,''),
    description: `مقرر مستخرج من ملف ${file.name}${settings.aiProvider==='ollama' ? ' (تحليل محلي بالذكاء الاصطناعي)' : ''}`,
    language,
    sourceType: 'pdf',
    fileName: file.name,
    totalPages,
    createdAt: new Date().toISOString(),
    analyzedAt: new Date().toISOString(),
    chapters,
    stats: { totalQuestions: chapters.reduce((s,ch)=>s+ch.questions.length,0), totalConcepts: chapters.reduce((s,ch)=>s+ch.concepts.length,0) }
  };

  if (onProgress) onProgress({ stage:'save', percent: 95, message:'جارٍ حفظ المقرر...' });
  return course;
}
