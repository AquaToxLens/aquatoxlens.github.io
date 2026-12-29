# AquaToxLens 조직 사이트 준비 — 2026-12-29

사용자가 지정한 조직과 루트 주소를 사용한다.

- 프로젝트 표시 이름: **AquaToxLens**
- 새 저장소: [AquaToxLens/aquatoxlens.github.io](https://github.com/AquaToxLens/aquatoxlens.github.io)
- 사이트 주소: [https://aquatoxlens.github.io/](https://aquatoxlens.github.io/)
- API 서버: 기존 `https://fish-toxicity-api.onrender.com`

GitHub의 조직 사이트 규칙에 따라 저장소 이름은 소문자 `aquatoxlens.github.io`로 지정했다. 탭 제목과 화면 상단 제목은 AquaToxLens로 표시한다. 기존 JSON과 브라우저 저장소의 내부 식별자는 데이터 호환을 위해 유지한다.

## 코드 복사와 권한

현재 GitHub 연결은 `Opal1031`이며 새 조직과 저장소의 관리 권한이 있다. 원본 `inuin09/FISH`는 쓰기 권한만 있어 소유권 이전은 실행할 수 없었다. 최신 코드를 새 저장소로 복사했고, 이후 사용자가 과거 이력 없이 시작하는 방식을 선택해 **현재 파일을 기능별 Conventional Commits로 새로 구성**한다. 원본 저장소·기존 사이트는 유지한다. 이 방식은 원본 저장소의 이슈·PR·Actions 실행 기록·저장소 설정까지 이전하는 기능은 아니다.

복사 전 기준 커밋은 `a48e80dd1eb15063cf6a3dcab11c44aad54eb10d`이며, 조직 이전 수정 후 이력 정리 기준은 `e178d75f9eaabdbf5bda750e10c74dce44a3e2f6`다. 기존 37개 커밋의 전체 Git bundle을 소스 밖의 비공개 `research-data/git-history-reset-20261229/`에 보관하고 검증했다. 새 로컬 소스 폴더는 `AquaToxLens/`이며 `origin`은 조직 저장소다. 과거 검증 자료와 내려받은 결과는 각각 소스 밖의 `research-data/`와 `downloads/`에 보관한다. 사람 기여와 외부 자료 출처는 [출처 문서](project-provenance.md)에 남긴다.

새 기본 브랜치에는 과거 커밋을 연결하지 않는다. GitHub의 이전 Actions 실행 기록이나 캐시, 기존 SHA로 조회되는 객체까지 즉시 삭제된다는 의미는 아니다. 원본 저장소와 복원 백업에는 기존 이력이 남는다. 자동 자료 갱신 커밋도 `chore(data): ...` 형식을 사용한다.

화면 제목·캐시 버전(`20261229.1`)·배포 안내·API 요청의 프로젝트 출처 링크와 예약 갱신 작업 2개의 저장소 조건을 바꿨다. 공개 저장소·main·무료 표준 runner 조건은 유지한다. 원본 저장소에 남은 예약 작업은 별개이며 이번 복사로 자동 비활성화되지 않는다.

## 논문 결과 복구

최신 다운로드 JSON·Excel·CSV와 비공개 검증 사본의 SHA-256이 일치했다. JSON은 **8편·1,377행·API 기록 117개·그림 레코드 30개·내장 JPEG 27개**를 포함한다. 실제 가져오기 함수의 메모리 실행에서 원래 workspace와 동일하게 복원했다. Excel·CSV도 대조했지만 Excel에는 실제 이미지 파일이 없으므로 **JSON 전체 파일이 복구 원본**이다.

새 주소의 IndexedDB는 기존 주소와 별개다. 새 사이트에서 `JSON 가져오기`로 `toxicity_all_20261228 (1).json`을 선택하고 8편·1,377행 및 그림을 확인한다. 이 파일 이후 기존 사이트에서 수정하거나 논문을 추가했다면 그 주소에서 `JSON 전체`를 새로 내려받아 사용한다. 이미 같은 논문이 있는 새 저장소에 중복 가져오기를 하면 덮어쓰지 않고 중단한다. 복구 확인 전까지 기존 브라우저 자료와 원본 PDF를 보관한다.

공개 저장소에는 논문 PDF·실제 추출 결과·API 키·Git bundle을 업로드하지 않는다.

## 배포 설정

GitHub Pages는 새 저장소의 `main` 브랜치, `/` 폴더에서 게시한다. 별도 유료 서비스나 데이터베이스는 만들지 않는다.

기존 Render 서비스에서 다음 항목을 맞춘다.

1. Repository URL: `https://github.com/AquaToxLens/aquatoxlens.github.io`
2. Branch: `main`
3. `ALLOWED_ORIGINS`: 기존 값을 보존하면서 `https://aquatoxlens.github.io`를 추가한다. 경로나 마지막 `/`는 넣지 않는다.
4. 기존 키·Free 서비스·API 주소를 유지하고 최신 커밋을 배포한다.
5. `/api/health`의 실행 커밋과 새 Origin의 허용 응답을 확인한다.

현재 Public Git Repository URL 방식은 수동 배포가 필요하다. GitHub의 새 화면 게시와 Render 서버 반영, 새 브라우저 주소의 JSON 복구는 각각 확인해야 한다. 크롬 제어 연결 장애 때문에 브라우저상의 복구를 실행하지 못했고, Render 관리 연결이 없어 서버 설정 변경도 아직 수행하지 못했다. 최종 실제 확인 범위는 이후 결과 기록을 따른다.

구문 검사와 전체 회귀 테스트는 실패 없이 완료했다. 실행 371개가 통과했고, 개인 원본 fixture가 없는 선택적 회귀 사례 1개는 기존 조건대로 건너뛰었다. 별도로 최신 8편 JSON의 가져오기·그림 포함 여부·Excel 22개 시트·CSV 64열을 검증했다.
