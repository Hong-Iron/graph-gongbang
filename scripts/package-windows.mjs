// Windows 꾸러미 만들기: 화면을 빌드해서 install.bat·start.bat·tools 와 함께 zip 으로 묶는다.
// PowerShell 5.1 은 BOM 없는 UTF-8 스크립트를 CP949 로 읽어 한글이 깨지므로 .ps1/.txt 에 BOM 을 붙이고 줄끝을 CRLF 로 맞춘다.
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import JSZip from "jszip";

const root = path.resolve(import.meta.dirname, "..");
const out = path.join(root, "release");
const name = "GraphGongbang";
const stage = path.join(out, name);
const version = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).version ?? "0.0.0";

if (!process.argv.includes("--no-build")) execSync("npm run build", { cwd: root, stdio: "inherit" });

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(stage, "tools"), { recursive: true });
fs.cpSync(path.join(root, "dist"), path.join(stage, "app"), { recursive: true });

const crlf = (s) => s.replace(/\r?\n/g, "\r\n");
const bom = "\ufeff";
for (const f of fs.readdirSync(path.join(root, "windows/tools"))) {
  const s = fs.readFileSync(path.join(root, "windows/tools", f), "utf8").replace(/^\ufeff/, "");
  fs.writeFileSync(path.join(stage, "tools", f), bom + crlf(s));
}
for (const f of ["install.bat", "start.bat"]) fs.writeFileSync(path.join(stage, f), crlf(fs.readFileSync(path.join(root, "windows", f), "utf8")));
fs.writeFileSync(path.join(stage, "README.txt"), bom + crlf(fs.readFileSync(path.join(root, "windows/README.txt"), "utf8")));

const zip = new JSZip();
const add = (dir, rel) => {
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f), r = rel ? `${rel}/${f}` : f;
    if (fs.statSync(p).isDirectory()) add(p, r);
    else zip.file(`${name}/${r}`, fs.readFileSync(p));
  }
};
add(stage, "");
const zipPath = path.join(out, `${name}-windows-${version}.zip`);
fs.writeFileSync(zipPath, await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
console.log(`꾸러미: ${path.relative(root, zipPath)} (${(fs.statSync(zipPath).size / 1024 / 1024).toFixed(1)}MB)`);
