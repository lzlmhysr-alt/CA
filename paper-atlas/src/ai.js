// 6.1 / 6.2 / 6.3 AI Features: Auto-summary & translation, Smart tagging, Library Q&A
// Supports Google Gemini API (default, Free Tier available) and OpenAI-compatible endpoints (DeepSeek, Kimi, OpenAI, Ollama, etc.)

async function callLLM(settings, systemPrompt, userPrompt, history = []) {
  const provider = settings?.aiProvider || 'gemini';
  const apiKey = (settings?.aiApiKey || '').trim();
  const model = (settings?.aiModel || (provider === 'gemini' ? 'gemini-4-hydrogen' : 'gpt-4o-mini')).trim();

  if (!apiKey) {
    throw new Error('请先点击左下角「设置 → AI 助手」配置你的 Gemini 或 OpenAI 兼容 API Key');
  }

  if (provider === 'gemini') {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const contents = [
      ...history.map(m => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      })),
      { role: 'user', parts: [{ text: userPrompt }] },
    ];
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents,
        generationConfig: { temperature: 0.4 },
      }),
    });
    if (!res.ok) {
      const errTxt = await res.text().catch(() => '');
      throw new Error(`Gemini API 错误 (${res.status}): ${errTxt.slice(0, 180)}`);
    }
    const json = await res.json();
    const parts = json.candidates?.[0]?.content?.parts || [];
    const out = parts.filter(p => !p.thought && typeof p.text === 'string').map(p => p.text).join('');
    if (!out) throw new Error('Gemini 返回内容为空');
    return out;
  } else {
    const baseUrl = (settings?.aiBaseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
    const messages = [
      { role: 'system', content: systemPrompt },
      ...history.map(m => ({ role: m.role, content: m.content })),
      { role: 'user', content: userPrompt },
    ];
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ model, messages, temperature: 0.4 }),
    });
    if (!res.ok) {
      const errTxt = await res.text().catch(() => '');
      throw new Error(`API 错误 (${res.status}): ${errTxt.slice(0, 180)}`);
    }
    const json = await res.json();
    const out = json.choices?.[0]?.message?.content || '';
    if (!out) throw new Error('模型返回内容为空');
    return out;
  }
}

// 6.1 AI Auto-Summary & Chinese Translation
export async function generatePaperSummary(settings, paper, extractedPdfText = '') {
  const sys = `你是一位资深计算机/学术论文精读导师。请基于用户提供的论文信息，用清晰、结构化、专业的中文输出精读总结（Markdown 格式）。可使用 $...$ 表示数学符号，用 ==重点== 标记最核心的一两句结论。`;
  const context = [
    `标题：${paper.title}`,
    `作者：${(paper.authors || []).join(', ')}`,
    `年份/出处：${paper.year || '未知'} ${paper.venue || ''}`,
    `摘要：${paper.abstract || '（无摘要）'}`,
    extractedPdfText ? `PDF 节选文本：\n${extractedPdfText.slice(0, 6000)}` : '',
  ].filter(Boolean).join('\n\n');

  const prompt = `请针对以下论文输出：
1. **一句话核心总结 (TL;DR)**
2. **摘要中文精准翻译**
3. **研究痛点与核心方法拆解**（分点说明）
4. **主要贡献与关键结论**
5. **潜在局限性与值得思考的方向**

---
${context}`;

  return await callLLM(settings, sys, prompt);
}

// 6.2 AI Smart Tagging, Difficulty & Collection Recommendation
export async function suggestTagsAndMeta(settings, paper, existingCollections = [], existingTags = []) {
  const sys = `你是学术文献整理助手。请仅返回一个合法 JSON 对象，不要包含 Markdown 代码块之外的多余解释。
JSON 结构必须为：
{
  "tldr": "一句话中文核心总结（不超过45字）",
  "tags": ["标签1", "标签2", "标签3", "标签4"],
  "difficulty": "easy" | "medium" | "hard",
  "collectionId": "从已有合集ID中选最匹配的一个，或空字符串"
}`;
  const colList = existingCollections.map(c => `- ${c.id}: ${c.name}`).join('\n');
  const prompt = `论文标题：${paper.title}
发表出处：${paper.venue || ''} (${paper.year || ''})
摘要：${paper.abstract || '无'}
现有合集列表：
${colList || '无'}
常用标签参考：${existingTags.slice(0, 25).join(', ') || '无'}

请给出精准的中文 TL;DR、3~5 个简洁标签（中英文皆可，如 LLM / SOTA / 长上下文）、阅读难度（easy/medium/hard）和最匹配的合集 ID。`;

  const raw = await callLLM(settings, sys, prompt);
  const jsonMatch = raw.match(/\{[\s\S]*\}/);
  if (!jsonMatch) throw new Error('AI 返回格式解析失败');
  return JSON.parse(jsonMatch[0]);
}

// 6.3 AI Personal Paper Library Q&A (Grounded RAG-style retrieval over read library)
export function retrieveRelevantPapers(state, query, limit = 8) {
  const tokens = query
    .toLowerCase()
    .split(/[\s,，。？！?!、/\\()（）]+/)
    .filter(w => w.length >= 2);

  const scored = (state.papers || []).map(p => {
    const hls = (state.highlights || []).filter(h => h.paperId === p.id);
    const corpus = [
      p.title,
      (p.authors || []).join(' '),
      p.venue,
      (p.tags || []).join(' '),
      p.tldr,
      p.abstract,
      p.notes,
      hls.map(h => `${h.text} ${h.note}`).join(' '),
    ].join(' ').toLowerCase();

    let score = 0;
    for (const tok of tokens) {
      if (p.title.toLowerCase().includes(tok)) score += 6;
      if ((p.tags || []).some(t => t.toLowerCase().includes(tok))) score += 4;
      if (corpus.includes(tok)) score += 2;
    }
    // Slight boost for completed/reading papers
    if (['completed', 'reread'].includes(p.status)) score += 1.5;
    if (p.status === 'reading') score += 1;
    return { paper: p, highlights: hls, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit);
}

export async function askLibraryAI(settings, state, question, chatHistory = []) {
  const relevant = retrieveRelevantPapers(state, question, 8);
  const libraryContext = relevant.map(({ paper: p, highlights }) => {
    const hlStr = highlights.slice(0, 5).map(h => `  * [P.${h.pageNumber}] "${h.text}" ${h.note ? `(批注: ${h.note})` : ''}`).join('\n');
    return `### [PAPER:${p.id}] ${p.title} (${p.year || '?'}, ${p.venue || '未知'})
- 状态: ${p.status} | 评分: ${p.rating || '未评'}★ | 标签: ${(p.tags || []).join(', ')}
- TL;DR: ${p.tldr || '无'}
- 摘要: ${(p.abstract || '').slice(0, 400)}
- 用户笔记: ${(p.notes || '').slice(0, 600)}
${hlStr ? `- 荧光笔高亮:\n${hlStr}` : ''}`;
  }).join('\n\n---\n\n');

  const sys = `你是用户的私人学术论文知识库助手「PaperAtlas AI」。
请严格基于下方用户的个人论文库回答问题（包括用户写的笔记和荧光笔高亮批注）。
当引用库中某篇论文时，请使用格式 [[PAPER_ID|论文标题]]（例如 [[paper_transformer|Attention Is All You Need]]），前端会自动把它渲染成可点击跳转的论文卡片链接！
如果库里没有相关论文，请诚实告知并给出建议。回答使用清晰简洁的中文 Markdown。`;

  const prompt = `【我的论文库相关文献（共库内 ${state.papers.length} 篇，已检索最相关的 ${relevant.length} 篇）】
${libraryContext}

【我的问题】
${question}`;

  const answer = await callLLM(settings, sys, prompt, chatHistory.slice(-6));
  return { answer, sources: relevant.map(r => r.paper) };
}
