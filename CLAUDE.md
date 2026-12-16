# roovi 작업 안내 (Claude)

새 대화를 시작하면 먼저 읽는다:

1. [docs/07-handoff.md](docs/07-handoff.md): 준비, 지금 위치, 다음 할 일, **작업 규칙**
2. [docs/06-design.md](docs/06-design.md): 디자인 확정 사항, 남은 결정, 다음 디자인 순서, 버린 로고 방향
3. 필요할 때: [docs/01-plan.md](docs/01-plan.md)(기획 기준), [docs/02-decisions.md](docs/02-decisions.md)(결정 기록), [docs/03-phase0.md](docs/03-phase0.md), [docs/04-security.md](docs/04-security.md), [docs/05-screens.md](docs/05-screens.md), [docs/09-db.md](docs/09-db.md)(DB), [docs/11-server.md](docs/11-server.md)(서버 코드)

핵심 규칙 (자세한 건 07-handoff.md 5절):
- 답변은 한글로만. 시안은 `npm run web` 개발 서버(localhost:8095) 주소로 보여 준다
- 배포·커밋·푸시는 사용자가 시킬 때만, `main` 하나에서
- 일을 끝내면 07-handoff.md의 "지금 위치"와 "다음에 할 일"을, 디자인을 정하면 06-design.md를 갱신한다

Expo 관련 규칙은 [AGENTS.md](AGENTS.md).
