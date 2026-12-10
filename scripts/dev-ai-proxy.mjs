// Development only. The real app talks to llama-server on the user's PC, which serves
// /health, /props, /tokenize and /v1/chat/completions on the same address as the screen.
// In this sandbox there is no GPU, so these routes stand in for it:
//   LLAMA_URL set      -> forward to that llama-server
//   otherwise          -> a cloud model through BAZE (key stays here, never in the browser)
// None of this is part of the built app.

import { readFileSync } from "node:fs";
import { homedir } from "node:os";

const CLOUD_MODEL = process.env.DEV_AI_MODEL || "gemini-3.8-flash";

// The app's own key is saved to project.env after this server started: read it on every call.
function devKey() {
  try {
    const m = readFileSync(`${homedir()}/.config/factchat/project.env`, "utf8").match(/^(?:export\s+)?BAZE_API_KEY=["']?([^"'\n]+)/m);
    if (m) return m[1].trim();
  } catch {}
  return process.env.BAZE_API_KEY;
}

export function devAiProxy() {
  return {
    name: "dev-ai-proxy",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const path = (req.url || "").split("?")[0];
        if (!["/health", "/props", "/tokenize", "/v1/chat/completions"].includes(path)) return next();
        const llama = process.env.LLAMA_URL;
        const body = req.method === "POST" ? await readBody(req) : undefined;
        try {
          if (llama) {
            const r = await fetch(llama.replace(/\/$/, "") + path, { method: req.method, headers: { "content-type": "application/json" }, body });
            res.statusCode = r.status;
            res.setHeader("content-type", r.headers.get("content-type") || "application/json");
            return res.end(Buffer.from(await r.arrayBuffer()));
          }
          const base = process.env.BAZE_API_BASE, key = devKey();
          if (!base || !key || process.env.DEV_AI_OFF) { res.statusCode = 404; return res.end("no ai"); }
          if (path === "/health") return json(res, 200, { status: "ok" });
          if (path === "/props") return json(res, 200, { model_alias: `개발용 클라우드 (${CLOUD_MODEL})`, dev: true, default_generation_settings: { n_ctx: 32768 }, modalities: { vision: true } });
          if (path === "/tokenize") {
            const { content = "" } = JSON.parse(body || "{}");
            let h = 0; for (const ch of content) if (ch >= "\uac00" && ch <= "\ud7a3") h++;
            return json(res, 200, { tokens: new Array(Math.ceil(h * 1.1 + (content.length - h) / 3.2)).fill(0) });
          }
          const j = JSON.parse(body || "{}");
          delete j.chat_template_kwargs; delete j.cache_prompt; delete j.reasoning_effort; delete j.top_p;
          j.model = CLOUD_MODEL;
          // cloud models spend part of max_tokens on hidden reasoning; the local Qwen runs with thinking off
          if (j.max_tokens) j.max_tokens = Math.max(j.max_tokens * 4, 4096);
          const r = await fetch(base.replace(/\/$/, "") + "/chat/completions", {
            method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}` }, body: JSON.stringify(j),
          });
          if (!r.ok) {
            const txt = await r.text().catch(() => "");
            console.warn(`[dev-ai-proxy] cloud ${r.status}: ${txt.slice(0, 200)}`);
            // 401/403: the temporary key ended; tell the screen in words, not a code
            const msg = r.status === 401 || r.status === 403 ? "dev-key" : txt.slice(0, 300);
            return json(res, r.status === 401 || r.status === 403 ? 401 : r.status, { error: { message: msg } });
          }
          res.statusCode = r.status;
          res.setHeader("content-type", "application/json");
          res.end(Buffer.from(await r.arrayBuffer()));
        } catch (e) {
          console.warn("[dev-ai-proxy] failed:", e?.message ?? e);
          json(res, 502, { error: "dev proxy failed" });
        }
      });
    },
  };
}

const json = (res, code, obj) => { res.statusCode = code; res.setHeader("content-type", "application/json"); res.end(JSON.stringify(obj)); };
const readBody = (req) => new Promise((ok) => { let s = ""; req.on("data", (c) => (s += c)); req.on("end", () => ok(s)); });
