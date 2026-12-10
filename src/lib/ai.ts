// One connection to an OpenAI-compatible server: llama-server on the user's PC in production.
// Every call starts a fresh conversation built from state, has an input and output budget,
// is forced into a JSON schema, and never keeps the model's reasoning.

export type Thinking = "off" | "low" | "high";
export interface AiStatus {
  state: "checking" | "ok" | "loading" | "off";
  model?: string;
  ctx?: number;
  vision?: boolean;
  tps?: number;
  dev?: boolean;
}

export class AiError extends Error {
  constructor(public kind: "offline" | "context" | "truncated" | "invalid" | "cancelled" | "budget" | "http", msg: string) { super(msg); }
}

const url = (base: string, p: string) => `${base.replace(/\/$/, "")}${p}`;

export async function checkStatus(base: string): Promise<AiStatus> {
  try {
    const h = await fetch(url(base, "/health"), { signal: AbortSignal.timeout(3000) });
    if (h.status === 503) return { state: "loading" };
    if (!h.ok) return { state: "off" };
    const p = await fetch(url(base, "/props"), { signal: AbortSignal.timeout(3000) }).then((r) => r.json()).catch(() => ({}));
    const path: string = p.model_alias || p.model_path || "";
    const name = path.split(/[\\/]/).pop()?.replace(/\.gguf$/i, "").replace(/-0000\d-of-0000\d$/, "") || "연결된 모델";
    return {
      state: "ok", model: name, dev: !!p.dev,
      ctx: p.default_generation_settings?.n_ctx ?? p.n_ctx,
      vision: !!(p.modalities?.vision ?? p.vision),
    };
  } catch {
    return { state: "off" };
  }
}

/** Rough count first; Hangul is about one token per syllable in Qwen's tokenizer. */
export function estimateTokens(s: string): number {
  let hangul = 0;
  for (const ch of s) if (ch >= "\uac00" && ch <= "\ud7a3") hangul++;
  return Math.ceil(hangul * 1.1 + (s.length - hangul) / 3.2);
}

async function exactTokens(base: string, s: string): Promise<number> {
  try {
    const r = await fetch(url(base, "/tokenize"), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ content: s }), signal: AbortSignal.timeout(5000) });
    if (r.ok) { const j = await r.json(); if (Array.isArray(j.tokens)) return j.tokens.length; }
  } catch { /* fall through */ }
  return estimateTokens(s);
}

// ---------- queue: one request at a time (-np 1), cancellable ----------
let chain: Promise<unknown> = Promise.resolve();
let active: AbortController | null = null;
export function cancelAi() { active?.abort(); }
/** Generation speed of the last successful call (tokens/s), for the status panel. */
let speedListener: ((tps: number) => void) | null = null;
export function onSpeed(f: (tps: number) => void) { speedListener = f; }
const CALL_TIMEOUT_MS = 240_000;
function enqueue<T>(fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const run = async () => {
    active = new AbortController();
    try { return await fn(active.signal); } finally { active = null; }
  };
  const p = chain.then(run, run);
  chain = p.catch(() => {});
  return p;
}

// ---------- JSON schema subset check ----------
type Schema = { type?: string | string[]; enum?: unknown[]; properties?: Record<string, Schema>; required?: string[]; items?: Schema; maxItems?: number; maxLength?: number };
export function validate(v: unknown, s: Schema, path = "결과"): string | null {
  const types = s.type ? (Array.isArray(s.type) ? s.type : [s.type]) : null;
  const t = v === null ? "null" : Array.isArray(v) ? "array" : typeof v === "number" ? (Number.isInteger(v) ? "integer" : "number") : typeof v;
  if (types && !types.includes(t) && !(t === "integer" && types.includes("number"))) return `${path}의 형식이 ${types.join("|")}가 아니에요(${t})`;
  if (s.enum && !s.enum.includes(v)) return `${path} 값 ${JSON.stringify(v)}는 허용되지 않아요. 가능한 값: ${s.enum.join(", ")}`;
  if (t === "object" && s.properties) {
    for (const r of s.required ?? []) if (!(r in (v as object))) return `${path}.${r}가 빠졌어요`;
    for (const [k, sub] of Object.entries(s.properties)) {
      const val = (v as Record<string, unknown>)[k];
      if (val !== undefined) { const e = validate(val, sub, `${path}.${k}`); if (e) return e; }
    }
  }
  if (t === "array" && s.items) {
    const arr = v as unknown[];
    if (s.maxItems && arr.length > s.maxItems) return `${path} 항목이 너무 많아요`;
    for (let i = 0; i < arr.length; i++) { const e = validate(arr[i], s.items, `${path}[${i}]`); if (e) return e; }
  }
  return null;
}

export interface Prompt { system: string; user: string; image?: string }
export interface CallOpts<T> {
  base: string;
  stage: string;
  build: (level: number) => Prompt;   // level 0 = full; each level shrinks the input
  levels: number;
  schema: Schema;
  budget: number;                      // input tokens
  maxTokens: number;                   // output tokens
  thinking?: Thinking;
  onProgress?: (msg: string) => void;
  accept?: (v: T) => string | null;    // extra semantic check
  style?: (v: T) => string | null;     // asked to fix once, then accepted anyway (말투 같은 것)
}

export interface CallResult<T> { value: T; shrunk: number; tps?: number }

export function callJson<T>(o: CallOpts<T>): Promise<CallResult<T>> {
  return enqueue(async (signal) => {
    let level = 0;
    let prompt = o.build(0);
    // 1) input budget: estimate, then count exactly near the line, shrink until it fits
    for (;;) {
      const text = prompt.system + prompt.user;
      let n = estimateTokens(text) + (prompt.image ? 1100 : 0);
      if (n > o.budget * 0.8) n = (await exactTokens(o.base, text)) + (prompt.image ? 1100 : 0);
      if (n <= o.budget) break;
      if (++level >= o.levels) throw new AiError("budget", "데이터가 너무 커서 AI에게 보낼 수 없어요. 열을 직접 골라 주세요.");
      prompt = o.build(level);
    }
    let fix: { prev: string; note: string } | null = null;
    let thinking = o.thinking ?? "off";
    let shortRetry = false;
    let contextRetry = false;
    for (let attempt = 0; attempt < 4; attempt++) {
      const messages: unknown[] = [{ role: "system", content: prompt.system }];
      const userText = prompt.user + (shortRetry ? "\n\n[주의] 지난 답이 너무 길어 잘렸어요. 꼭 필요한 항목만 짧게 답하세요." : "");
      messages.push({ role: "user", content: prompt.image ? [{ type: "text", text: userText }, { type: "image_url", image_url: { url: prompt.image } }] : userText });
      // a correction is a real turn: the model sees its own answer, then what was wrong with it
      if (fix) messages.push({ role: "assistant", content: fix.prev }, { role: "user", content: fix.note });
      const body = {
        messages, temperature: 0.2, top_p: 0.9, max_tokens: o.maxTokens + (thinking === "off" ? 0 : thinking === "low" ? 1024 : 4096), stream: false,
        response_format: { type: "json_schema", json_schema: { name: o.stage, schema: o.schema, strict: true } },
        chat_template_kwargs: { enable_thinking: thinking !== "off" },
        ...(thinking !== "off" ? { reasoning_effort: thinking } : {}),
        cache_prompt: true,
      };
      const t0 = performance.now();
      let r: Response;
      try {
        r = await fetch(url(o.base, "/v1/chat/completions"), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.any([signal, AbortSignal.timeout(CALL_TIMEOUT_MS)]) });
      } catch (e) {
        if (signal.aborted) throw new AiError("cancelled", "요청을 멈췄어요. 이전 그래프 그대로예요.");
        if (e instanceof DOMException && e.name === "TimeoutError") throw new AiError("http", "AI가 4분 안에 답하지 못했어요. 「더 깊게」를 끄거나 요청을 짧게 해서 다시 해 주세요.");
        throw new AiError("offline", "내 PC AI에 연결되지 않았어요.");
      }
      if (!r.ok) {
        const txt = await r.text().catch(() => "");
        if (r.status === 503) throw new AiError("http", "AI를 아직 불러오는 중이에요. 오른쪽 위 상태가 「연결됨」이 되면 다시 해 주세요.");
        if (/context|exceed|too long|n_ctx/i.test(txt) && !contextRetry && level + 1 < o.levels) {
          contextRetry = true; level++; prompt = o.build(level); o.onProgress?.("입력을 줄여서 다시 보내는 중"); continue;
        }
        if (/dev-key/.test(txt)) throw new AiError("http", "미리보기용 AI 연결이 끊겼어요. 앱 전용 AI 키를 만들면 다시 돼요. (내 PC에 설치한 앱과는 상관없어요)");
        if (r.status === 401 || r.status === 403) throw new AiError("http", `AI가 요청을 거절했어요 (오류 ${r.status}). 진단과 설정에서 AI 주소를 확인해 주세요.`);
        if (/context|exceed/i.test(txt)) throw new AiError("context", "AI에 보낼 내용이 너무 길어요. 열이나 행을 줄여서 다시 해 주세요.");
        throw new AiError("http", `AI 요청을 완료하지 못했어요 (오류 ${r.status}). 다시 시도해 주세요.`);
      }
      const j = await r.json();
      const ch = j.choices?.[0];
      const content: string = ch?.message?.content ?? "";
      const outTok = j.usage?.completion_tokens;
      // llama-server reports pure generation speed; otherwise estimate from wall time
      const tps: number | undefined = j.timings?.predicted_per_second ?? (outTok ? outTok / ((performance.now() - t0) / 1000) : undefined);
      if (ch?.finish_reason === "length") {
        if (!shortRetry) { shortRetry = true; o.onProgress?.("답이 길어서 짧게 다시 요청하는 중"); continue; }
        throw new AiError("truncated", "AI 답이 너무 길어서 끝까지 받지 못했어요.");
      }
      // thinking mode with a forced schema can end with the answer missing: ask once more without thinking
      if (!content.trim() && thinking !== "off") { thinking = "off"; o.onProgress?.("생각 없이 다시 요청하는 중"); continue; }
      let value: T;
      try {
        value = JSON.parse(content.replace(/^```(?:json)?\s*|\s*```$/g, "").trim());
      } catch {
        if (!fix) { fix = { prev: content.slice(0, 1500), note: "방금 답이 올바른 JSON이 아니었어요. 스키마에 맞는 JSON만 다시 보내세요." }; continue; }
        throw new AiError("invalid", "AI 답을 읽지 못했어요.");
      }
      const err: string | null = validate(value, o.schema) ?? o.accept?.(value) ?? (fix ? null : o.style?.(value) ?? null);
      if (err && import.meta.env.DEV) console.warn(`[ai:${o.stage}]`, err, content.slice(0, 400));
      if (err) {
        if (!fix) { fix = { prev: content.slice(0, 1500), note: `방금 답에 문제가 있어요: ${err}\n이 부분만 고친 JSON 전체를 다시 보내세요.` }; continue; }
        throw new AiError("invalid", "AI 답이 형식에 맞지 않았어요.");
      }
      if (tps) speedListener?.(tps);
      return { value, shrunk: level, tps };
    }
    throw new AiError("invalid", "AI 답을 받지 못했어요.");
  });
}
