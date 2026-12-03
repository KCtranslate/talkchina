// Vercel Serverless Function: /api/translate
// Gemini API key is read only from Vercel environment variables.

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite"
];

function getErrorMessage(payload, status) {
  return payload?.error?.message || `Gemini API 오류 (${status})`;
}

function isRetryable(status) {
  return [408, 500, 502, 503, 504].includes(status);
}

async function requestGemini(model, apiKey, prompt) {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey
      },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 1024
        }
      })
    }
  );

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(getErrorMessage(payload, response.status));
    error.status = response.status;
    throw error;
  }

  const translation = (payload?.candidates?.[0]?.content?.parts || [])
    .map((part) => part.text || "")
    .join("\n")
    .trim();

  if (!translation) {
    const error = new Error("Gemini가 번역문을 반환하지 않았습니다.");
    error.status = 502;
    throw error;
  }

  return translation;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "POST 요청만 허용됩니다." });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({
      error: "서버에 GEMINI_API_KEY 환경 변수가 설정되지 않았습니다."
    });
  }

  const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
  if (!text) {
    return res.status(400).json({ error: "번역할 중국어 문장을 입력해 주세요." });
  }
  if (text.length > 1200) {
    return res.status(400).json({ error: "한 번에 1,200자까지만 번역할 수 있습니다." });
  }

  const prompt = `너는 중국어 위챗·샤오홍슈·웨이보의 실제 구어체와 인터넷 신조어에 익숙한 한국어 번역가야.
아래 원문을 한국어로 자연스럽게 번역해.
- 단어를 기계적으로 직역하지 말고 문장 전체의 문맥과 말투를 반영해.
- 신조어, 줄임말, 밈, 두 단어 이상이 결합된 표현은 가능한 경우 실제 채팅에서 쓰이는 의미로 해석해.
- 친구 사이의 대화라면 지나치게 격식 있는 문어체보다 자연스러운 반말/구어체를 사용해.
- 원문에 없는 정보나 감정을 덧붙이지 마.
- 번역문만 출력하고 설명, 따옴표, 머리말은 붙이지 마.

중국어 원문:
${text}`;

  let lastError;

  // Try each model; retry transient server errors once with a short backoff.
  for (const model of MODELS) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const translation = await requestGemini(model, apiKey, prompt);
        return res.status(200).json({ translation, model });
      } catch (error) {
        lastError = error;
        const status = Number(error?.status || 0);
        if (!isRetryable(status)) {
          return res.status(status >= 400 && status < 600 ? status : 502).json({
            error: error?.message || "Gemini API 요청 중 오류가 발생했습니다.",
            model
          });
        }
        if (attempt === 0) await sleep(700);
      }
    }
  }

  return res.status(503).json({
    error: `Gemini 모델에 일시적으로 접속할 수 없습니다. 잠시 후 다시 시도해 주세요. 마지막 오류: ${lastError?.message || "알 수 없는 서버 오류"}`,
    modelsTried: MODELS
  });
}
