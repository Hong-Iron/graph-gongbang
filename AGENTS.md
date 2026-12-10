# 그래프공방

## 이 앱

- 친구(실험·측정 데이터를 엑셀로 정리하는 사람)를 위한 Windows용 그래프 프로그램. 승인된 설계도는 `.baze/plan.md`(사본: `.baze-files/outputs/그래프공방_설계도.md`).
- 완성본은 서버 없이 사용자 PC에서 돈다: `llama-server`가 Qwen4-35B-A3B UD-IQ4_XS를 띄우고 `--path`로 빌드된 화면(`dist`)도 함께 준다. BAZE 호스팅에 올리지 않는다.
- 미리보기에서는 `scripts/dev-ai-proxy.mjs`가 같은 경로로 클라우드 모델을 대신 연결한다(개발용). 앱 전용 AI 키를 만들어 두었다(2026-12-10). 키가 project.env에 생기면 대리 연결이 요청마다 다시 읽는다. 거절되면 화면에 「미리보기용 AI 연결이 끊겼어요」.
- 화면은 한 페이지(`src/pages/Home.tsx`): 왼쪽 작업 흐름, 가운데 시트/그래프 탭과 말로 요청하기, 오른쪽 열·데이터 가공·모양·축·AI가 바꾼 것. 대화상자: 내보내기, 양식, 진단과 설정, 여러 파일, 나란히 비교.
- 저장: 원본 파일은 저장하지 않는다. 작업 흐름·양식·설정은 브라우저 IndexedDB(`src/lib/idb.ts`)에만. 키: `workspace2`(탭 목록·양식·설정), 탭마다 `ds:<id>`(표, 한 번만 씀)와 `tab:<id>`(작업 흐름). 옛 `workspace` 한 덩어리는 첫 실행 때 첫 탭으로 옮긴다.
- 여러 파일(`src/lib/tabs.ts`, `src/components/TabBar.tsx`): 열린 파일은 위쪽 탭, 최대 12개. 화면 상태(ds, nodes…)는 늘 활성 탭 것이고 나머지는 메모리(최근 3개)나 저장소에. 파일은 한 줄로 차례로 읽는다(`files.ts` 큐). 같은 이름+크기면 그 탭으로, 이름만 같으면 「새 내용으로 다시 읽기」 막대. 저장 공간이 차면 오래 안 본 탭의 표를 빼고 missing 표시(파일을 다시 놓으면 흐름에 다시 붙음). 탭을 옮기거나 새 파일을 열면 AI 작업은 멈춘다(pipeline의 epoch).
- 여러 파일을 한꺼번에 놓으면 「탭으로 열기」 또는 「같은 양식으로 한꺼번에 그리기」 중 고른다. 다른 파일끼리 한 그래프에 겹치기는 아직 안 함.
- 데이터 가공은 고정 명령(`src/lib/ops.ts`: filter, range, sort, group, derive, pivot)만. AI도 이 JSON만 낸다. 새 열 계산은 전용 계산기(허용 함수만).
- 설명 속 숫자는 코드가 사실표로 계산하고 AI는 `{F번호}`로만 인용, 숫자 대조로 확인.
- AI 호출마다 새 대화, 단계별 입력 예산(전체 12K), 스키마 검사 후 한 번 고치기(직전 답을 assistant로 넣고 고칠 점을 user로), 실패하면 규칙 기본값. 호출 4분 제한, 503이면 「불러오는 중」 안내, 생각 모드에서 빈 답이면 생각 없이 재요청.
- AI가 답하는 동안 작업 흐름의 현재 단계가 바뀌면 그 답은 버린다(pipeline의 unchanged 검사). 점검·설명은 데이터 가공 뒤의 표(viewOf)를 본다.
- 로딩 표시: 공용 Spinner. AI 단계는 아래 진행 막대(경과 초)와 그래프 위 배지, 설명 칸은 「쓰는 중」 문구, 파일 읽기는 전체 덮개(store.loading), 내보내기·여러 파일·연결 확인 버튼에도 표시.
- 화면: 1280px 미만은 작업 흐름을 아이콘 막대로, 768px 미만(휴대폰)은 오른쪽 설정을 「설정」 버튼의 아래 시트로 연다. 축 눈금은 축마다 소수 자릿수를 맞춘다.

## Windows 꾸러미

- `windows/install.bat`, `start.bat`, `tools/*.ps1`(PowerShell 5.1 호환: `??`, `&&`, 삼항 금지), `README.txt`.
- `npm run package:windows`가 빌드 후 `release/GraphGongbang-windows-<버전>.zip`을 만든다. ps1/txt에는 BOM과 CRLF를 붙인다(5.1이 BOM 없는 UTF-8을 CP949로 읽음).
- 설치 위치 `%LOCALAPPDATA%\GraphGongbang`. 설정 `config.json`(port, ctx, nCpuMoe, backend, llamaTag).
- 시작 스크립트: 모르는 옵션 제거, 메모리 부족이면 `--n-cpu-moe` +6 재시도(최대 48), 모델이 없으면 화면만 띄움.
- 모의 시험: pwsh(~/.cache/pwsh) + 가짜 GitHub/HF 서버 + 가짜 nvidia-smi·llama-server로 처음 설치, 이어 받기, 재시도, 이미 켜짐, 모델 없음을 확인했다. 실제 Windows·NVIDIA 장비 시험은 아직 없다.
- 시험용 환경 변수: GG_HOME, GG_RELEASE_API, GG_HF_BASE, GG_TEST, GG_ASSUME_YES, GG_NO_BROWSER, GG_NO_START.

## 결정

- 디자인 「형광펜과 교정지」(`DESIGN.md`). 보라 그라데이션·카드 남용·이모지 금지.
- 기준 사양: 그래픽카드 12GB, RAM 32GB, `mmproj-F16`, `--n-cpu-moe 28`에서 시작.
- GitHub: Hong-Iron/graph-gongbang (비공개), 릴리스 v1.0.0, v1.0.1, v1.1.0에 Windows 꾸러미 첨부.
