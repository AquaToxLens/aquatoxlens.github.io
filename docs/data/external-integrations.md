# 외부 정보 연결과 결과 해석

PDF 추출값은 외부 조회값으로 덮어쓰지 않습니다. 조회 기록에는 조회어·출처 URL·조회 시각·상태를 남기며, 인증값은 공개 출처 URL이나 내보내기에 포함하지 않습니다. 전체 지원 범위는 [연결 현황](connection-status.md)을 참고하세요.

물질명과 subtype 중 더 짧은 분류명을 무조건 우선하지 않습니다. 원문 `microcystin-LR`를 일반명 `microcystin`으로 축약해 CAS를 확정하지 않으며, 염·수화물·이성질체 이름이 상충하면 후보와 확인 필요 상태를 보존합니다.

## 실제 조회 범위

| 공급자                   | 연결 방식과 제공 정보                                                                     | 주의할 구분                                                            |
| ------------------------ | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| PubChem                  | 원문 CAS 조회. CAS 미보고 시 물질명 조회 후 정확한 동의어·유일한 유효 CAS 재확인          | 외부 CAS를 논문 보고 CAS로 바꾸지 않음. 제형·입자 크기 확인은 별도     |
| KECO                     | CAS 검색으로 물질분류·함량·용도·예외·고시일 조회                                          | 동일 CAS에 여러 입자 형태가 나오면 `ambiguous`; 규제 조건을 모두 보존  |
| KOSHA                    | CAS 목록 조회 후 유해성(02), 생태독성(12), 법적 규제현황(15)                              | 참고용 MSDS이며 제조·수입자 문서나 법적 판단을 대체하지 않음           |
| PubChem GHS              | CID의 GHS 주석과 ECHA 등 원출처·이용조건                                                  | ECHA C&L 신고 유해성과 EU 금지·허가·제한 여부는 다름                   |
| PubChem 공급처           | CID에 연결된 공급자 기탁 제품 목록                                                        | 현재 재고·가격·순도·구매 권장 여부는 조회하지 않음                     |
| WoRMS                    | 정확한 학명, 유효 학명, AphiaID, 분류, 해수/기수/담수 구분                                | 불분명한 이름·복수 후보는 자동으로 확정하지 않음                       |
| GBIF                     | 정확한 학명 및 WoRMS 교차 확인, 공개 관측자료 건수                                        | 퍼지 매칭·충돌·동명이종은 `ambiguous`. 관측건수는 생산량/개체수 아님   |
| OBIS                     | 확인한 AphiaID로 관측건수·자료집 수·연도 범위 조회                                        | 0건은 해당 생물의 부재를 뜻하지 않음                                   |
| GBIF 사진                | 정확한 종 식별자와 사진별 CC BY/CC0 이용조건을 확인한 공개 사진                           | 논문 시험 개체의 사진이 아님. 저작자·라이선스·원출처 보존              |
| KOSIS                    | 어업생산동향조사 품종군 연간 생산량 API 및 공식 CSV 예비자료                              | 품종군과 단일 종을 구분. 미검토 학명은 연결하지 않음                   |
| 국가법령정보센터         | 기존 고시 4종의 현행 제목·발령일·시행일·원문 링크 조회                                    | 고시 존재/현행 여부가 해당 물질의 규제 적용 판정은 아님                |
| FishBase·SeaLifeBase·FAO | 공식 파일 기반 인덱스와 최신판 확인         | 실제 값은 배포된 판 기준이며 매 요청 원본 전체를 받지 않음             |
| EU REACH·CLP             | CELLAR 공식 API로 받은 법령 XML의 CAS 인덱스. Annex XIV/XVII·CLP VI 및 Entry 78 일반 조항 | 출처·통합본 날짜·조건·예외를 제공하며 제품별 규제 적용을 판정하지 않음 |
| ECHA SVHC Candidate List | 공식 목록·내보내기 링크와 수동 확인 필요 상태                                             | 현재 자동 수집·인덱스 조회 미완료. REACH/CLP 법령 연결과 구분          |
| 기존 국내 규제목록       | 확인된 CAS의 `assets/data/kr_reg.json` 기록을 외부 조회 저장 시 논문별 사본으로 보관                  | KECO 실시간 응답과 별도 카드·`KR reference` 시트로 표시                |

키가 필요한 4개 기관은 인증 설정 여부와 실제 조회 성공 여부를 별도로 관리합니다. `configured`는 설정이 있다는 뜻이며, 자료가 조회되었다는 뜻은 아닙니다.

물질 식별은 논문에 보고된 유효 CAS를 우선합니다. CAS 미보고 시 구체적인 화학 형태가 `subtype`에 있으면 그 이름의 PubChem 동의어와 유일한 유효 CAS를 확인합니다. 산화수 괄호 주변 공백만 정규화하며 염·수화물·이성질체 표기를 제거하지 않습니다. 불명확한 염·혼합물·입자 형태는 추측하지 않고, 세부 형태 조회가 실패해도 일반 원소명으로 대체하지 않습니다. 범주만 표시한 subtype은 물질 식별어로 사용하지 않습니다. 결과에는 일반명·세부 형태·실제 조회어·식별 근거를 보존하고, 같은 일반명에 다른 형태가 있으면 각각 별도 키로 저장합니다. 외부 화학 형태의 식별은 논문 농도의 원소 질량과 화합물 질량을 자동 변환한다는 뜻이 아닙니다.

`Ca2+`와 `water calcium ion`처럼 전하가 명시된 단원자 이온의 매질 설명은 `water`만 분리하고, 원문 이온명과 남은 설명을 **같은 CID의 정확한 동의어로 함께 확인**합니다. 다른 이온·전하·염을 대신 연결하지 않으며, CAS가 여러 개면 모든 확인된 후보와 미확정 상태를 남깁니다. 구학명 사진·한국명 연결 역시 현재 WoRMS 응답이 확인한 동일 유효 AphiaID 관계에 한정합니다.

## CAS 후보와 원출처 확인

PubChem 동의어의 CAS는 서로 다른 출처에서 기탁된 후보일 수 있습니다. 유일한 CID와 정확 동의어 검증을 통과한 복수 CAS 후보에 대해서는 CAS 주석의 `ReferenceNumber`, `CAS Common Chemistry` 출처명, CAS 값·SourceID·공식 링크의 번호, 원출처 물질명과 기존 후보 포함 여부를 함께 확인합니다. 모두 일치하는 원출처 CAS가 유일하면 `preferred_cas`와 `registry_evidence`를 제공합니다.

이 값은 **논문 원문에서 확인된 CAS가 아닙니다.** 원문의 `NR`, 전체 후보, 확인 필요 상태와 확정 CAS 필드는 유지하며 선호 후보만으로 규제 조회를 자동 실행하지 않습니다. 원출처 주석은 독립적인 분자구조 대조도 아닙니다. 주석 조회 실패·자료 없음·충돌은 각각 사유와 함께 보존합니다.

예를 들어 황산 동의어 후보의 `12772-98-4`는 [NIST의 별도 SO4 radical 기록](https://webbook.nist.gov/cgi/formula?ID=C12772984&Mask=800&Units=CAL)과 연결되므로 모든 후보를 동등한 확정 CAS로 취급할 수 없습니다. 원출처 대조 예시는 [황산](https://pubchem.ncbi.nlm.nih.gov/rest/pug_view/data/compound/1118/JSON?heading=CAS), [칼슘 이온](https://pubchem.ncbi.nlm.nih.gov/rest/pug_view/data/compound/271/JSON?heading=CAS), [암모니아](https://pubchem.ncbi.nlm.nih.gov/rest/pug_view/data/compound/222/JSON?heading=CAS)의 PubChem CAS 주석이며, 각 응답의 원출처·이용조건을 함께 보존합니다.

혼합물·셀레늄 강화 효모·여러 고분자를 다루는 리뷰 전체에 단일 성분 CAS를 부여하지 않습니다. 용액에서 다룬 이온·암모니아와 투입한 염·시약도 별개의 정보입니다. 제품번호나 사양이 없으면 현재 판매 제품이 원문의 제품이라고 추정하지 않습니다.

## 상태와 원문 보존

- `ok`: 요청 범위에서 응답·대응 조건 확인.
- `notfound`: 정상 조회했으나 일치 자료 없음. 안전/미규제/생물 부재를 뜻하지 않음.
- `ambiguous`: 복수 후보, 동명이종, DB 간 충돌, 조건별 물질 형태 등으로 자동 단일 연결 불가.
- `not_configured`: 키 또는 검토된 종별 통계 매핑이 없음.
- `error`: HTTP/API 인증 오류, 응답 형식 오류, 시간 초과 등. 자료 없음과 구분.
- `skipped`: 유효한 조회 식별자가 없어 후속 조회 생략.
- `unsupported`: 해당 공급자가 원하는 조회를 제공하지 않거나 현재 구현하지 않은 범위.
- `manual_check_required`: 자동 수집하지 못한 Candidate List 등에서 공식 원문 확인이 필요한 상태. 미등재 판정이 아님.

KOSHA의 일부 섹션만 실패하면 `partial: true`와 섹션별 상태를 남깁니다. KOSIS 내수면 어법 자료의 부분 실패는 `method_status`·`method_partial`로 구분합니다. KOSIS의 `status=ok`라도 `source_mode=official_csv_snapshot`이면 실시간 조회 성공이 아니라 날짜가 표시된 예비자료이며 `live_status`를 함께 확인해야 합니다. KECO의 함량·예외·발효 조건을 생략하여 단순 위험 점수로 바꾸지 않습니다. 논문 결과, 물질의 유해성, 법적 규제, 관측자료, 생산 통계는 서로 다른 자료입니다.

## 생물 이름과 대표 이미지

WoRMS 또는 GBIF가 정확히 확인한 학명으로 자료를 연결합니다. Wikipedia와 연결된 Wikidata의 P225 학명이 일치해야 하며, 구학명은 현재 WoRMS 성공 응답이 확인한 같은 유효 AphiaID 관계에서만 수용합니다. 한국어 이름은 출처가 있는 외부 정보로 보관하고 논문의 이름을 덮어쓰거나 추측 번역하지 않습니다.

Wikidata 대표 이미지, 같은 종의 Wikipedia 대표 이미지, GBIF 관측 사진을 순서대로 검토합니다. 파일별 저작자·원본 URL·CC BY/CC BY-SA/CC0 또는 명시적 public-domain 정보를 함께 보존합니다. 출처·이용조건이 불명확한 이미지는 사용하지 않습니다. 이 메타데이터 검증은 모든 사진의 구도나 종 동정의 완전성을 보장하지 않습니다.

API 근거: [MediaWiki Pageimages](https://www.mediawiki.org/wiki/API:Pageimages), [Imageinfo](https://www.mediawiki.org/wiki/API:Imageinfo), [Wikibase API](https://www.mediawiki.org/wiki/Wikibase/API).

## 생산량과 자료 시점

KOSIS는 검토된 품종군의 최근 3개 연간 자료를 조회합니다. 품종군을 단일 종의 생산량으로 바꾸거나 FAO 종별 통계와 합산하지 않습니다. 분류 변경·실시간 실패 시에는 원인과 날짜가 있는 공식 CSV 예비자료를 구분합니다. [학명·분류 연결 근거](kosis-fisheries.md)를 확인하세요.

API는 조회 시점의 응답과 캐시 정보를 제공합니다. FishBase·SeaLifeBase·FAO와 EU 법령은 공식 원본에서 만든 참조 파일을 사용하며, 최신판 확인과 실제 사용 데이터 버전을 구분합니다. 공식 파일 변경의 발견·가공·서비스 반영은 서로 다른 단계입니다. [해외 참조자료](reference-data.md)와 [EU 법령 자료](echa-integration.md)에 출처와 갱신 범위를 기록합니다.

브라우저의 논문별 `external_snapshot`은 외부 조회를 다시 실행할 때 갱신됩니다. 다른 논문의 조회나 서버 자료 갱신으로 이전 논문의 사본을 바꾸지 않습니다. KOSIS 예비 CSV와 국내 참조 목록은 정기 자동 갱신 대상이 아닙니다. 연구 비교에는 실행 당시의 JSON과 조회일·사용 버전을 함께 보관해야 합니다.

## 남은 제한

- EU REACH Annex XIV/XVII·CLP Annex VI는 공식 CELLAR 법령 스냅샷으로 연결되어 있습니다. 실시간 법률 판정 API는 아니며, 명시적 CAS가 없는 포괄 물질군·혼합물·형태·용도별 적용과 다른 법령까지 자동 판정하지 않습니다. PubChem의 ECHA 출처 GHS와도 구분합니다.
- ECHA SVHC Candidate List는 공식 파일 제공을 확인했지만 직접 접근의 HTTP 403 등으로 자동 수집을 완료하지 못했습니다. 공식 링크와 `manual_check_required` 상태를 제공하며, 원문 파일·재사용 조건을 확인하는 수동 작업이 남습니다.
- KOSIS는 검토된 품종군의 생산량을 제공합니다. 미검토 학명은 시계열을 추측 연결하지 않으며 품종군을 단일 종의 생산량으로 표시하지 않습니다.
- 판매처 가격·실시간 재고는 미연결입니다. 사진은 최대 10개 공개 관측자료 중 정확한 종·이용조건이 확인된 항목만 채택하므로 모든 종에서 확보되지 않습니다.
- 정상 조회의 `notfound`, 인증·시간 초과 등의 `error`, 미설정, 수동 확인 필요는 서로 다릅니다. 어느 상태도 안전·미규제의 증거가 아닙니다.

## 공식 문서

- [한국환경공단 화학물질 API](https://www.data.go.kr/data/15149420/openapi.do): `ncissbstn/chemSbstnList`, CAS 검색 구분 `2`.
- [안전보건공단 MSDS API](https://www.data.go.kr/data/15157612/openapi.do): `msdschem1/getChemList001`, CAS 검색 구분 `1`, 상세 섹션 조회.
- [PubChem PUG REST](https://pubchem.ncbi.nlm.nih.gov/docs/pug-rest), [PUG View](https://pubchem.ncbi.nlm.nih.gov/docs/pug-view), [ECHA 이용조건](https://echa.europa.eu/legal-notice).
- [WoRMS REST](https://www.marinespecies.org/rest/), [GBIF API](https://techdocs.gbif.org/en/openapi/), [OBIS API](https://api.obis.org/).
- [KOSIS 통계자료](https://kosis.kr/openapi/devGuide/devGuide_0201List.do), [KOSIS 통합검색](https://kosis.kr/openapi/devGuide/devGuide_0701List.do).
- [국가법령정보 공동활용](https://open.law.go.kr/LSO/openApi/guideList.do): 행정규칙 목록 조회 `lawSearch.do?target=admrul`.
- [CELLAR 공개 API](https://op.europa.eu/en/web/cellar/cellar-data/publications), [EUR-Lex 기계 판독 형식](https://eur-lex.europa.eu/content/tools/Retrieval_machine-readable_formats.pdf), [ECHA CHEM Candidate List](https://chem.echa.europa.eu/obligation-lists/candidateList).
- [rOpenSci FishBase 연결 방식 변경 안내](https://github.com/ropensci/fishbaseapi): 기존 REST 서비스 폐기와 Parquet/S3 접근 방식.
