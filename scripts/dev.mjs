// 미리보기: 화면(vite, 5173) 하나만 띄운다. AI 경로(/health, /v1…)는 vite 안의 개발용 대리 연결이 받는다.
import { spawn } from "node:child_process";

const p = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "--strictPort"], { stdio: "inherit" });
const stop = () => { p.kill("SIGTERM"); process.exit(0); };
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
p.on("exit", (code) => process.exit(code ?? 0));
