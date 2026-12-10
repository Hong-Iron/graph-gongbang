<p align="center"><img src="public/logo.svg" width="72" alt="그래프공방 로고"></p>

# 그래프공방

엑셀·CSV를 끌어다 놓으면 그래프가 되는 Windows용 프로그램이에요.
내 PC에서 돌아가는 AI(Qwen4-35B-A3B)가 말로 고치기, 그림 점검, 설명 쓰기를 도와줘요.
표 내용은 인터넷으로 나가지 않고, 원본 파일은 읽기만 해요.

## 할 수 있는 것

- **표 찾기**: 제목 줄·빈 줄·병합 셀·칸 안의 단위(V, mm)를 알아서 정리하고 x·y 열을 골라요. 한국어 Windows 엑셀의 CSV(CP949)도 읽어요.
- **그래프 직접 고치기**: 끌어서 고른 점에 의견·삭제·추가, 기준선·구간·추세선·메모, 메모는 끌어서 이동.
- **데이터 가공**: 조건으로 거르기, 범위 자르기, 묶어서 평균·합계, 새 열 계산(`[전압] * 1000`), 열로 펼치기, 정렬. AI도 같은 명령만 쓸 수 있어요(코드를 실행하지 않아요).
- **작업 흐름**: 모든 변경이 단계로 남고, 아무 단계로 돌아가 새 가지를 만들 수 있어요. Ctrl+Z / Ctrl+Shift+Z.
- **AI 도움**(선택): 말로 요청하면 제안을 미리 보여 주고 적용해요. 설명 속 숫자는 코드가 원본에서 계산하고 AI는 문장만 써요.
- **양식과 일괄 처리**: 지금 그래프를 양식으로 저장하면 머리글이 같은 파일에 자동 적용. 여러 파일을 한꺼번에 그려 zip으로.
- **내보내기**: PNG, SVG, 고칠 수 있는 PowerPoint 차트, 정리한 CSV, 클립보드 복사.
- **여러 파일 탭**: 파일마다 탭과 작업 흐름이 따로 남아요(최대 12개). 고른 탭을 하나로 **합쳐서** 파일별로 비교할 수 있어요.
- **말로 새 값 만들기**: "시료마다 처음 대비 몇 %"처럼 말하면 계산식과 미리보기를 보여 주고, 확인하면 열로 추가해요.
- **볼 만한 그래프 찾기**: 표를 보고 그려 볼 만한 조합을 썸네일로 골라 줘요.
- **논문용 내보내기**: 학술지 칸 너비(8.5/12/17.8cm)·글자 8pt 기준, 흑백 인쇄용, 300/600dpi PNG·SVG·PDF, 그림 설명과 요약표(TSV/CSV/LaTeX).
- **보고서 묶기**: 탭마다의 그래프를 순서대로 모아 Word(.docx)나 PDF 보고서 한 편으로 저장해요.

## 둘러보기

### 1. 시작과 표 읽기

파일을 끌어다 놓거나 예시 파일로 바로 써 볼 수 있어요. 읽은 표는 「시트」 탭에서 그대로 확인해요.

| 첫 화면 | 시트 |
|---|---|
| ![첫 화면](docs/screenshots/01-start.png) | ![시트 탭](docs/screenshots/02-sheet.png) |

### 2. 그래프와 설명

x·y 열을 알아서 골라 그리고, 「설명 쓰기」를 누르면 AI가 그래프를 설명해요. 설명 속 숫자는 앱이 원본에서 계산한 값이에요.
오른쪽에서 열·데이터 가공·모양·축을 바꾸고, 아래 칸에 말로 요청할 수도 있어요.

![그래프와 설명](docs/screenshots/03-chart.png)

### 3. 말로 새 값 만들기

그래프 아래 「말로 새 값 만들기」에 원하는 값을 적으면 AI가 계산식을 만들고, 몇 줄을 미리 계산해 보여 줘요.
확인하면 새 열로 추가되고 바로 y축에 놓을 수 있어요. 계산식은 앱의 계산기(허용된 함수만)로만 실행돼요.

| 계산식 미리보기 | y축에 놓은 결과 |
|---|---|
| ![새 값 미리보기](docs/screenshots/04-derive.png) | ![새 값 그래프](docs/screenshots/05-derive-chart.png) |

### 4. 여러 파일 합치기

위쪽 + 버튼 메뉴의 「탭 합치기」에서 합칠 탭을 고르면 열 이름을 짝지어 주고, 「파일」 열을 붙인 새 탭으로 열어요. 원래 탭은 그대로 남아요.

| 열 짝짓기 | 합친 그래프 |
|---|---|
| ![탭 합치기](docs/screenshots/06-merge.png) | ![합친 그래프](docs/screenshots/07-merged-chart.png) |

### 5. 볼 만한 그래프 찾기

규칙으로 고른 후보를 먼저 보여 주고, AI가 더 나은 후보로 바꿔요. 고르면 작업 흐름에 새 단계로 들어가요.

![그래프 후보](docs/screenshots/08-candidates.png)

### 6. 논문용 내보내기

내보내기 > 「논문용」에서 칸 너비와 해상도를 고르고, 흑백 인쇄용(선·점 모양으로 구분)으로 바꿀 수 있어요.
그림 설명(합쇼체)과 요약표(n, 평균, 표본 SD, 최소, 최대, 처음 대비 %)도 함께 만들어요.

![논문용 내보내기](docs/screenshots/09-paper.png)

### 7. 보고서 묶기

열린 탭마다 지금 보고 있는 그래프가 들어가요. 순서를 바꾸고 항목(그림 설명·그래프 설명·결과 요약표)을 골라 Word나 PDF로 저장해요.
고른 순서와 제목은 PC에 기억돼서 다시 열면 이어서 고칠 수 있어요.

![보고서 묶기](docs/screenshots/10-report.png)

## 설치 (Windows)

1. [Releases](../../releases)에서 `GraphGongbang-windows-*.zip`을 받아 **압축을 모두 풀어요**.
2. `install.bat`을 두 번 눌러요. PC 점검 → llama.cpp → AI 모델(약 33GB) → 바로가기 순서로 진행돼요.
   끊겨도 다시 실행하면 이어 받아요.
3. 바탕화면의 「그래프공방」을 누르면 브라우저에 열려요.

자세한 안내와 문제 해결은 꾸러미 안의 `README.txt`를 보세요.

**권장 사양**: NVIDIA 그래픽카드 메모리 12GB, 본체 메모리 32GB, SSD 빈 공간 36GB.
AI 없이도 그래프 그리기·편집·내보내기는 모두 돼요.

### AI 실행 설정

시작 파일은 아래 설정으로 `llama-server`를 띄우고, 그 서버가 화면까지 함께 제공해요.

```
llama-server -m Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf --mmproj mmproj-F16.gguf
  --load-mode mmap --lazy-mode on -ot per_layer_token_embd=CPU
  -ngl 99 --n-cpu-moe 28 -c 32768 -np 1 -fa on --spec-draft-n-max 2
  --jinja --host 127.0.0.1 --port 8080 --path app
```

- 설치된 llama.cpp가 모르는 옵션은 빼고 실행해요.
- 그래픽카드 메모리가 모자라 시작하지 못하면 `--n-cpu-moe`를 6씩 올려 다시 시도하고 설정에 기억해요.
- 모델이 없으면 화면만 띄워요(AI 없이 사용).

## 개발

```bash
npm install
npm run dev              # 화면 + 개발용 AI 대리 연결
npm run build            # dist/
npm run package:windows  # release/GraphGongbang-windows-<버전>.zip
```

- `src/lib/parse.ts`: 엑셀·CSV 읽기, 표 찾기, 열 종류·단위 추정 (`parse.worker.ts`에서 실행)
- `src/lib/ops.ts`: 데이터 가공 명령과 새 열 계산기
- `src/lib/ai.ts`, `stages.ts`, `pipeline.ts`: AI 호출(입력 예산·스키마 검사·재시도), 단계별 프롬프트, 작업 순서
- `src/lib/store.ts`: 작업 흐름(가지), 저장(IndexedDB), 되돌리기
- `src/components/Chart.tsx`: SVG 그래프와 선택·편집
- `src/lib/tabs.ts`, `merge.ts`: 여러 파일 탭, 탭 합치기
- `src/lib/candidates.ts`: 그래프 후보 찾기
- `src/lib/paper.ts`, `report.ts`: 논문용 내보내기(그림 설명·요약표), 보고서(docx·PDF)
- `docs/screenshots/`: 설명서용 화면
- `windows/`: 설치·시작 스크립트(Windows PowerShell 5.1 호환)와 사용 안내

개발 중에는 `scripts/dev-ai-proxy.mjs`가 같은 경로(`/health`, `/props`, `/v1/chat/completions`)로 클라우드 모델을 대신 연결해요. 완성본은 llama-server에 바로 붙어요.

## 라이선스

AI 모델(Qwen4)과 llama.cpp는 각자의 라이선스를 따라요. 설치 스크립트는 공식 배포처(Hugging Face `unsloth/Qwen4-35B-A3B-GGUF`, GitHub `ggml-org/llama.cpp`)에서 직접 받아요.
