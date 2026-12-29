# 프로젝트 작업 규칙

- 커밋 제목은 Conventional Commits 형식으로 작성한다. 예: `feat(dashboard): add result filters`, `fix(api): handle empty responses`, `chore(data): refresh official references`.
- 한 커밋에는 설명 가능한 하나의 변경 목적을 담고, 실제 변경 내용과 맞는 제목을 사용한다.
- 사용자가 명시적으로 요청하지 않은 AI 도구의 `Co-Authored-By`를 추가하지 않는다. 실제 사람의 기여와 외부 자료의 출처는 보존한다.
- API 키, `.env`, 논문 PDF, 실제 추출 결과, 개인 검토 자료와 Git 백업을 공개 저장소에 포함하지 않는다.
- 코드 변경에 맞는 검사와 테스트를 실행한다. 배포 확인과 실제 논문 검증은 모의 테스트와 구분해 기록한다.
- Render는 기존 Free 서비스를 사용한다. 유료 서비스나 영구 저장소를 임의로 추가하지 않는다.
