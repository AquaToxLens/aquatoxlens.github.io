# EU 법령·ECHA 자료

REACH·CLP는 EU의 **CELLAR 공개 API**가 제공하는 날짜별 법령 XML에서 참조 인덱스를 생성합니다. ECHA의 Candidate List와는 별도의 자료이며, 특정 물질·제품의 법적 적용을 자동 판정하지 않습니다.

## 제공 범위

| 자료                  | 연결                       | 범위                                                                             |
| --------------------- | -------------------------- | -------------------------------------------------------------------------------- |
| REACH Annex XIV       | EUR-Lex/CELLAR 원문 스냅샷 | 명시적 CAS 53개 행. 신청 마감·sunset date·면제 용도 보존                         |
| REACH Annex XVII      | 동일                       | 명시적 CAS 1,908개 행. 본표, CMR 부록 1–6, azo 부록 8–9, 농도 부록 12–13         |
| CLP Annex VI Table 3  | 동일                       | 명시적 CAS 3,839개 행. 분류·표시·농도 한계·M-factor·ATE·주석 정의                |
| 미세플라스틱 Entry 78 | 일반 조항 별도 조회        | 조건 전체와 분해성·용해성 Appendix 15·16. 고분자 CAS로 규제 적용을 판정하지 않음 |
| ECHA Candidate List   | 공식 링크·상태             | 공식 CSV 등 존재 확인. 현재 자동 수집/복제는 하지 않음                           |

총 5,800개 참조 행, 서로 다른 유효 CAS 4,293개다. 동일 CAS의 물질 형태를 합치지 않는다. 납 7439-92-1의 경우 분말 `<1 mm`와 큰 입자 `≥1 mm` CLP 행을 각각 반환한다. 행 수는 전체 규제 물질 수가 아니다.

통합본은 REACH **02006R1907-20260622**, CLP **02008R1272-20260701**이다. 통합본 기준일과 다운로드일을 구분한다. 통합본은 정보 제공용이며 실제 법적 효력은 Official Journal의 원문·개정문에서 확인해야 한다. [REACH 원문](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:02006R1907-20260622), [CLP 원문](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:02008R1272-20260701)

## Candidate List의 미연결 범위

Candidate List 자동 수집·연결은 완료되지 않았습니다. 2026-12-28 공개 접근 점검에서는 기존 ECHA 목록이 HTTP 403, [ECHA CHEM Candidate List](https://chem.echa.europa.eu/obligation-lists/candidateList)가 HTTP 502를 반환해 원본 전체 파일을 확보하지 못했습니다. 이는 그 시점·환경의 접근 기록이며 모든 사용자의 현재 접근 상태를 뜻하지 않습니다.

`manual_check_required`, `lookup_performed=false`를 유지하고 접근 점검일과 응답 생성 시각을 구분합니다. 이를 매 요청의 새 오류, API 키 누락, 목록 미등재 또는 비규제로 바꾸지 않습니다. 일부 검색 결과를 전체 목록처럼 재구성하지 않습니다.

[ECHA의 플랫폼 이전 안내](https://echa.europa.eu/view-article/-/journal_content/title/echa-weekly-9-december-2026)와 [공식 권고 문서](https://echa.europa.eu/documents/10162/ef5ff7a6-5123-3f15-f437-20bada7700f5)에 근거해 ECHA CHEM 목록을 수동 확인 경로로 제시합니다. 이는 최신 목록 본문을 조회했다는 의미가 아닙니다. [기존 Candidate List](https://echa.europa.eu/candidate-list-table)의 CSV/XML 내보내기와 [SCIP 참조 패키지](https://echa.europa.eu/candidate-list-package)는 범위를 구분해야 하며, SCIP 참조물질 목록을 법적 Candidate List 전체와 동일하게 취급하지 않습니다.

전체 원본을 확보하더라도 기준일·실제 다운로드 URL·다운로드일·필터 적용 여부·그룹과 수화물 범위를 검토해야 합니다. [ECHA 이용조건](https://echa.europa.eu/legal-notice)과 [ECHA CHEM 이용조건](https://chem.echa.europa.eu/legal-notice)은 일반 자료의 이용과 데이터베이스 전체 또는 상당 부분의 복제를 구분하므로 자료별 조건을 확인합니다. 접근 제한은 우회하지 않습니다.

[ECHA CLP Excel 안내](https://echa.europa.eu/information-on-chemicals/annex-vi-to-clp)는 편의용 비공식 자료임을 명시합니다. 본 프로젝트는 그 파일을 재배포하지 않고 EU 법령 XML을 사용합니다. [C&L Inventory](https://echa.europa.eu/en/regulations/clp/cl-inventory)의 조화분류·기업 신고 및 PubChem의 GHS 주석도 본 법령 참조와 구분합니다.

## 결과 필드와 해석

`eu_regulatory.lists`의 `reach_annex_xiv`, `reach_annex_xvii`, `clp_annex_vi`는 조회 상태·스냅샷 버전·통합본 기준일·다운로드일·원문 행을 포함합니다. 조건·예외·각주·연결 부록의 `full_entry_text`와 `notes_definitions`, 원문 URL을 저장·내보내기에서 보존합니다. `is_regulatory_decision=false`, `requires_manual_review=true`를 유지합니다.

CAS 정확 일치는 참고 항목 연결일 뿐입니다. 형태·농도·용도·예외·시행일은 사람이 확인해야 합니다. 미일치 `notfound`는 규제 없음이 아니며, 포괄 물질군·혼합물·다른 법령까지 자동 해석하지 않습니다. Entry 78 일반 조항도 `applicability=not_assessed`입니다.

## 원본 선택과 갱신

[EU 기계 판독 형식 안내](https://eur-lex.europa.eu/content/tools/Retrieval_machine-readable_formats.pdf), [CELLAR 다운로드 API](https://op.europa.eu/en/web/cellar/cellar-data/publications), [공식 SPARQL 인터페이스](https://op.europa.eu/en/web/cellar/cellar-data)를 사용합니다. 가공 절차는 [공개 도구](../../scripts/update-echa-data.py), 사용 판과 원본 해시는 [manifest](../../server/data/echa/manifest.json)에 남깁니다.

CELEX 형식 `02006R1907-YYYYMMDD`, `02008R1272-YYYYMMDD`와 문서 날짜를 함께 확인해 현재 UTC 날짜 이하의 최신 통합본을 선택합니다. 미래 통합본, 날짜·응답 구조 불일치, 잘린 결과는 거절하며 이미 사용하는 판보다 오래된 자료로 자동 후퇴하지 않습니다. 버전이 같더라도 원본 ZIP의 해시로 정오표·제작본 변경을 확인합니다.

공식 원본은 주간 작업에서 변경을 확인합니다. 원문 검증 실패·접근 제한·시간초과·구조 변경 시에는 기존 스냅샷과 실패 원인을 보존합니다. 같은 원본이면 manifest의 생성·다운로드 시각을 새 조회 시각으로 바꾸지 않습니다. 자동 확인·가공·서비스 반영은 서로 다른 단계이며, 미통합 개정 법령까지 즉시 반영된다고 보장하지 않습니다. Candidate List는 이 갱신 작업의 대상이 아닙니다.

날짜는 다음처럼 별도로 보존한다.

| 필드                                         | 의미                                                                                                              |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `consolidation_date`                         | CELEX·CELLAR 문서 날짜·Formex `START.DATE`가 일치하는 통합본 기준일. 모든 개별 조항의 시행/적용일이라는 뜻은 아님 |
| `production_date`                            | Formex `CONSLEG.DATE`, XML 제작일                                                                                 |
| `formex_last_modification_date`              | Formex `DATE.LAST.MOD`, 문서 메타데이터의 최종 변경일                                                             |
| `amending_acts[].act_date`                   | 통합본이 참조하는 개정문·정오표의 문서 날짜                                                                       |
| `amending_acts[].oj_publication_date`        | 해당 문서의 Official Journal 발행일                                                                               |
| `version_checked_at` / `source_retrieved_at` | 버전 탐지 시각 / 파일을 가져온 시각                                                                               |

개별 조항의 발효·유예·적용일을 제작일이나 발행일에서 추정하지 않는다. 원문 행의 조건과 해당 개정문을 확인하도록 보존한다. 예를 들어 CLP 2026-07-01 통합본의 제작일은 2026-04-10이고 최종 변경 메타데이터는 2025-09-22로 서로 다르다.

## 원문 처리·검증·출처

Formex XML은 삭제 이력도 포함한다. `CLG.MDFO ACTION=DELETED` 구간을 대응 종료 ID와 함께 확인하여 제거한다. 삭제 구간을 제거하고 폐지된 CLP Table 3.2를 현재 자료로 되살리지 않는다. 병합 셀, 각주, 위/아래 첨자, 농도 부등식 및 연결된 Appendix 조건을 보존한다. 원문에 남은 주석 중 정의가 없는 경우에는 원문 확인 필요 문구를 남긴다.

납의 입자 형태, DEHP 허가 날짜·면제, CMR의 제한·면제 부록, 미세플라스틱 시험 부록, 미일치·파일 오류·취소, 삭제 이력·병합 셀·각주를 검증한다. 자동 갱신에는 미래 통합본 제외, 날짜 불일치·잘린 응답 거절, 버전 후퇴 방지, 개정문/발행일 구분, HTTP 403 실패 로그와 기존 파일 보존 테스트를 추가했다. PubChem에 ECHA 출처의 GHS 정보가 있어도 EU 법령의 미일치를 규제 없음으로 바꾸지 않는 통합 회귀 테스트도 포함한다. 제품별 법률 적용을 검증했다는 뜻은 아니다.

© European Union; source: EUR-Lex/CELLAR. 통합본은 CC BY 4.0의 출처·변경 표시를 적용했다. 변경 내용은 삭제 이력 제거, 명시적 CAS 인덱스 생성, 행 병합 복원, 텍스트·각주 연결이다. 법령 조건을 요약해 적용을 판정하지 않았다. [EUR-Lex legal notice](https://eur-lex.europa.eu/content/legal-notice/legal-notice.html), [재사용 안내](https://eur-lex.europa.eu/content/help/content/help/data-reuse/reuse-contents-eurlex-details.html)
