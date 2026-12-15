# roovi

> 우리들의 일주일

가까운 사람들끼리 룸을 만들어 사진으로 일상을 나누는 비공개 SNS. 기록은 오늘 포함 최근 7일만 보이고, 그 뒤에는 사라진다. 7일은 비용 때문에 생긴 제약이 아니라 서비스의 정체성이다.

## 문서

| 문서 | 내용 |
|---|---|
| [docs/01-plan.md](docs/01-plan.md) | 기획·운영 정책 V0.5 (현재 기준 문서) |
| [docs/02-decisions.md](docs/02-decisions.md) | 결정 기록: 무엇을 왜 정했고 무엇을 버렸는지 |
| [docs/03-phase0.md](docs/03-phase0.md) | Phase 0 기술 검증 계획과 통과 조건 |
| [docs/04-security.md](docs/04-security.md) | 보안 설계와 A단계 보안 시험 목록 |
| [docs/05-screens.md](docs/05-screens.md) | 화면 구성: 익숙한 관례와 우리만의 요소, 화면 목록 |
| [docs/06-design.md](docs/06-design.md) | 디자인 확정 사항(글씨·로고·앱 아이콘·첫 화면), 남은 결정, 다음 디자인 순서, 로고 탐색 기록 |
| [docs/07-handoff.md](docs/07-handoff.md) | **다른 PC에서 이어 가기**: 준비, 지금 위치, 다음 할 일, 예정 기능, 작업 규칙 |
| [design/](design/) | 확정 디자인 자료(앱 아이콘, rv 원본, 글씨, 첫 화면 사진 원본)와 GPT에 보낸 글 기록 |

## 현재 상태 (2026-12-11)

- 기획 V0.5 확정, 이름 **roovi** 확정
- 1. 기본 화면 끝 (가짜 데이터, 웹 베타 화면 24개)
- 3. **디자인 진행 중**: 이름 글씨(Fraunces 기울임, r·v 루비), 소개 문구 "우리들의 일주일", 앱 아이콘 rv, 첫 화면(필름 사진 연출) 확정
- 12/14 기본 다크·메인 컬러 루비 확정 / 아직 안 한 것: 상표 확인(KIPRIS)
- 다음: [docs/07-handoff.md](docs/07-handoff.md) 3절

## 실행 (로컬)

```bash
npm install
npm run web          # http://localhost:8095
npm run typecheck
npm run lint
```

- `http://localhost:8095/dev`: 화면 목록과 상태 전환(업로드 차단, 10장 다 씀, 연결 끊김)
- 가짜 "지금"은 2026-12-16(수) 21:30 KST로 고정. 새로 고침하면 데이터가 처음으로 돌아간다

## 코드 구조

| 위치 | 내용 |
|---|---|
| `src/app/` | 화면 (Expo Router, 파일 하나가 화면 하나) |
| `src/data/api.ts` | **화면이 부르는 유일한 데이터 입구.** 기능 구현 단계에서 이 파일 안쪽만 Supabase·Worker로 바꾼다 |
| `src/data/mock.ts` | 가짜 데이터 (화면에서 직접 부르지 않음) |
| `src/lib/day.ts` | 새벽 4시 기준 기록일·만료 시각 계산 |
| `src/ui/kit.tsx` | 공통 부품. `theme`, 이름 글씨 `Wordmark`, rv 아이콘 `RvMark` |
| `src/ui/palette.ts` | 색표 (메인 컬러 후보, 밝은 화면/다크) |
| `src/ui/Intro.tsx` | 첫 화면 사진 연출 |
| `assets/intro/` | 첫 화면 사진 10장 |
| `scripts/e2e/` | headless 크롬 화면 시험 (사용법은 07-handoff.md) |

## 원칙

- 1인 개발·운영
- 성과 검증 전 월 인프라 비용 0원, 선지출 없음, 유료 전환은 명시적 승인 뒤에만
- 이미 약속한 7일 열람은 어떤 경우에도 줄이지 않는다
- 비공개 룸 콘텐츠는 관리자도 신고 처리 등 필요한 범위에서만 접근
