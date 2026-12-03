// Vercel Serverless Function: /api/translate
// GEMINI_API_KEY는 Vercel 프로젝트 환경 변수에서만 읽습니다.

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "POST 요청만 허용됩니다." });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: "서버에 GEMINI_API_KEY 환경 변수가 설정되지 않았습니다." });
  }

  const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
  if (!text) return res.status(400).json({ error: "번역할 중국어 문장을 입력해 주세요." });
  if (text.length > 1200) return res.status(400).json({ error: "한 번에 1,200자까지만 번역할 수 있습니다." });

  const prompt = `너는 중국어 위챗·샤오홍슈·웨이보의 실제 구어체와 인터넷 신조어에 익숙한 한국어 번역가야.
아래 원문을 한국어로 자연스럽게 번역해.
- 단어를 기계적으로 직역하지 말고 문장 전체의 문맥과 말투를 반영해.
- 신조어, 줄임말, 밈, 두 단어 이상이 결합된 표현은 가능한 경우 실제 채팅에서 쓰이는 의미로 해석해.
- 친구 사이의 대화라면 지나치게 격식 있는 문어체보다 자연스러운 반말/구어체를 사용해.
- 원문에 없는 정보나 감정을 덧붙이지 마.
- 번역문만 출력하고 설명, 따옴표, 머리말은 붙이지 마.

중국어 원문:
${text}`;

  try {
    const upstream = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey
      },
      body: JSON.stringify({
        model: process.env.GEMINI_MODEL || "gemini-3.8-flash",
        input: prompt
      })
    });

    const payload = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      const message = payload?.error?.message || `Gemini API 오류 (${upstream.status})`;
      return res.status(upstream.status >= 500 ? 502 : upstream.status).json({ error: message });
    }

    let translation = typeof payload.output_text === "string" ? payload.output_text : "";
    // REST Interactions API 응답은 최종 텍스트를 steps[].content[]에 담아 반환합니다.
    if (!translation && Array.isArray(payload.steps)) {
      translation = payload.steps
        .filter(step => step.type === "model_output")
        .flatMap(step => Array.isArray(step.content) ? step.content : [])
        .filter(item => item.type === "text" && typeof item.text === "string")
        .map(item => item.text)
        .join("\n");
    }
    // 구형 응답 구조도 호환합니다.
    if (!translation && Array.isArray(payload.output)) {
      translation = payload.output
        .flatMap(item => Array.isArray(item.content) ? item.content : [])
        .filter(item => item.type === "text" && typeof item.text === "string")
        .map(item => item.text)
        .join("\n");
    }
    translation = String(translation).trim();
    if (!translation) return res.status(502).json({ error: "Gemini가 번역문을 반환하지 않았습니다." });

    return res.status(200).json({ translation });
  } catch (error) {
    return res.status(500).json({ error: error?.message || "Gemini API 요청 중 오류가 발생했습니다." });
  }
}
