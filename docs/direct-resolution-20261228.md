# 남은 세 항목 직접 조사 — 2026-12-28

팀에 자료 요청을 넘기기 전에, 공개 공식 자료와 사용자가 제공한 PDF·논문 ZIP을 직접 대조했다. [앞선 8편 검증](external-db-followup-20261228.md)의 저장 결과를 기준으로 삼았으며 유료 OpenAI 재추출은 호출하지 않았다.

## CAS: 원출처가 확인된 후보를 추가 표시

| 원문 대상 | CAS 원출처 확인 후보 | 직접 확인한 범위 |
| --- | --- | --- |
| H2SO4 | 7664-93-9 | PubChem CID 1118의 CAS Common Chemistry 주석·이름·식별자 일치 |
| Ca2+ | 14127-61-8 | CID 271의 동일 출처·칼슘 이온 이름 일치. 원소나 칼슘염으로 대체하지 않음 |
| ammonia | 7664-41-7 | CID 222의 동일 출처·암모니아 이름 일치. NH4Cl 투입원과 구분 |

PubChem 동의어 목록에는 다양한 출처의 번호가 함께 들어갈 수 있다. 황산 후보 중 `12772-98-4`는 [NIST의 별도 SO4 radical 기록](https://webbook.nist.gov/cgi/formula?ID=C12772984&Mask=800&Units=CAL)과 연결되므로 두 후보를 동등한 확정 CAS로 취급하면 안 된다. 이를 한 물질의 하드코딩 예외로 처리하지 않고, CAS 원출처 주석과 기존 이름 조회 결과의 관계를 검증한다.

새 표시는 유일 CID·정확 동의어 검증을 통과한 복수 CAS 후보에 한정한다. PubChem CAS 섹션의 ReferenceNumber를 원출처와 연결하고, `CAS Common Chemistry`라는 정확한 출처명, CAS 값·SourceID·공식 링크의 번호, 원출처 물질명의 동의어 일치, 기존 후보 포함 여부를 함께 확인한다. 모두 일치하는 원출처 CAS가 유일할 때 `preferred_cas`와 `registry_evidence`를 제공한다. 실패·자료 없음·충돌은 그 상태와 사유를 보존한다.

**이 값은 원문에서 확인된 CAS가 아니다.** 원문 `NR`, 기존 후보 전체, 식별 확인 필요 상태, 확정 `cas` 값은 그대로 둔다. 선호 후보만으로 후속 규제 조회를 자동 실행하지 않는다. 화면과 기존 내보내기 후보 설명에 근거를 추가하고 원래 결과 열을 바꾸지 않는다. 원출처 주석은 독립적인 분자구조 대조를 제공하지 않으므로 구조 동일성까지 검증했다고 표시하지 않는다.

공식 조회 근거: [황산 CAS 주석](https://pubchem.ncbi.nlm.nih.gov/rest/pug_view/data/compound/1118/JSON?heading=CAS), [칼슘 이온 CAS 주석](https://pubchem.ncbi.nlm.nih.gov/rest/pug_view/data/compound/271/JSON?heading=CAS), [암모니아 CAS 주석](https://pubchem.ncbi.nlm.nih.gov/rest/pug_view/data/compound/222/JSON?heading=CAS). 응답에 명시된 원출처·이용조건을 함께 보존한다.

### 원문을 확인해도 단일 CAS로 합칠 수 없는 항목

- 18번 리뷰는 PE·PS·PVC·PET·PA·PP·EVA 등 여러 고분자를 다룬다. 개별 연구·고분자의 번호를 리뷰 전체의 CAS로 사용하지 않는다.
- 97번 Selsaf는 Lesaffre의 셀레늄 강화 효모 제품이다. 논문의 Se 함량은 2.2 g/kg이고 [현재 제조사 Selsaf 3000 자료](https://phileo-lesaffre.com/wp-content/uploads/2022/11/Datasheet_Selsaf.pdf)는 3000±300 mg/kg이므로 동일 사양으로 단정하지 않는다. 셀레늄 성분 CAS를 제품 전체에 부여하지 않는다.
- 은대구 논문 p.2는 Sigma의 NH4Cl을 노출원으로 명시한다. 물에서 다룬 ammonia와 투입 시약은 별도다. 제품번호가 없으므로 현재 [Sigma SDS](https://www.sigmaaldrich.com/US/en/sds/Aldrich/254134)의 제품을 그 논문이 사용했다고 단정하지 않는다.
- 20번 p.2의 낮은 Ca2+ 조건은 수조수 희석으로 만들었다. 칼슘염 제품을 첨가했다고 추정하지 않는다.

## KOSIS: 추가 대응 근거와 기존 FAO 제공 범위

미연결 20개 학명에 대한 새로운 공식 KOSIS 품종 대응 근거는 확보하지 못했다. [공식 2021 통계정보보고서](https://mods.go.kr/boardDownload.es?bid=12030&list_no=351191&seq=6)에는 내수면 양식 열대어 조사 제외 사례가 있지만, 과거 지침을 20개 종 전체의 현재 제외 근거로 확대하지 않았다. 관세 무역품목에 학명이 나오는 것도 국내 생산통계의 품종 대응 근거와 다르다.

이 20개 학명 중 기존 FAO 자료는 **12종에 생산량, 7종에 종 코드만** 제공한다. `Oryzias melastigma` 1종은 정확 학명 기록이 없다. FAO 자료는 현재 저장된 2026.1.0판의 최근 2024년 보고값이며 KOSIS 국내 품종군 통계와 별도로 제공한다. 따라서 KOSIS 미연결이 모든 생산량 자료의 부재를 뜻하지 않는다. [학명 목록과 통계 범위](kosis-fisheries.md)에 근거를 보완했다.

## ECHA: 원본 다운로드 차단과 브라우저 연결 장애

정상 공개 요청으로 다시 확인한 결과 기존 공식 목록은 HTTP 403, [ECHA CHEM 목록](https://chem.echa.europa.eu/obligation-lists/candidateList)은 HTTP 502였다. [공식 FAQ](https://euon.echa.europa.eu/documents/10162/77244094/echa-chem_faq_en.pdf/84056036-acde-71a2-777e-3348c22f40c5?t=1712731492667)의 검색 색인에는 전체 목록 Excel 다운로드와 검색 결과 내보내기의 차이가 설명돼 있지만 원본 파일은 직접 확보하지 못했다. 일부 검색 결과를 전체 목록으로 재구성하지 않았다.

크롬과 내장 브라우저 연결도 시도했고 한 차례 초기화해 확인했지만, 네이티브 연결 시작 실패·앱 탐색 시간초과와 `browser access host is unavailable`로 실제 화면을 읽을 수 없었다. 이는 ECHA 사이트 자체의 상태와 별개의 도구 연결 장애다. 수동 다운로드를 직접 시도할 수 없었고 로그인·CAPTCHA 여부도 확인하지 못했다.

ECHA는 `manual_check_required`, `lookup_performed=false`를 유지한다. 일반 브라우저 연결이 복구되면 공식 전체 목록 다운로드부터 이어갈 수 있다. 다른 환경에서도 파일이 제공되지 않는다면 기관의 공식 파일 제공 경로가 필요하다. [ECHA 연결 범위](echa-integration.md)에 기존 법령 참조자료와의 차이가 기록돼 있다.

## 검증과 배포 상태

구문 검사와 전체 테스트 **372개**가 통과했다. 추가 원출처 검사는 다른 CID·이름·번호·출처·URL·복수 원출처 값·오류·캐시 재평가를 다루며, 선호 후보만으로 규제 조회를 실행하지 않는 것도 검증했다.

실제 공개 PubChem API를 `createEnricher`·`createLookup` 전체 경로로 조회해 위 세 물질의 후보를 확인했다. 세 건 모두 `status=check`, `match_status=ambiguous`, 확정 `cas` 빈 값, 원후보 2·3·3개, 원문 `NR`이 유지됐다. 추가 규제 조회 결과는 없으며 원출처 링크·조회일·CC BY-NC 4.0 이용조건이 최종 반환에 남았다. 유료 API나 운영 비밀키는 사용하지 않았다.

기존 8편 저장본을 현재 코드로 렌더링·내보내기 대조한 결과 **1,377행·64열·22개 Excel 시트·CSV 바이트가 유지**됐다. 이는 로컬 코드 검증이며 운영 브라우저의 재조회 검증과는 구분한다. 브라우저의 8편 저장 데이터와 기존 다운로드 파일은 수정하지 않았다.

프런트엔드 캐시 버전은 `20261228.4`로 올렸다. 이번 서버 변경은 기존 Render 서비스에 새 커밋을 배포한 후 외부 DB 조회를 다시 실행해야 저장본에 반영된다. 현재 브라우저 제어 장애 때문에 수동 배포를 실행하지 못했으며, 배포 기능을 가진 Render 플러그인을 확인했다. 연결 또는 브라우저 제어 복구 후 배포·운영 재조회를 이어갈 수 있다. 이 문서 시점에는 운영 반영 완료를 주장하지 않는다.

비공개 원문 대조 자료·실응답·보존 검증 보고서는 `local-data/direct-resolution-20261228/`에 보관하며 저장소에 포함하지 않는다.
