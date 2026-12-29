# KOSIS 국내 생산량 연결

검토된 학명과 공식 통계 품종 사이의 대응 관계를 확인한 뒤 KOSIS OpenAPI를 조회합니다. API 문서는 [통계자료](https://kosis.kr/openapi/devGuide/devGuide_0201List.do)와 [메타데이터](https://kosis.kr/openapi/file/openApi_manual_v1.0.pdf)를 기준으로 구현했습니다. 2026-12-24에 실제 응답과 공식 CSV를 대조했고, 2026-12-28에는 같은 공식 CSV와 국명·학명 출처를 재검토해 숭어류·붕어를 추가했습니다. 기본 연결은 10개 품종군/12개 학명입니다.

## 통계 범위

품종은 생물학적 종과 일치하지 않을 수 있습니다. 모든 기본 연결은 `scope: statistical_variety_group`, `is_species_total: false`를 반환합니다. 특히 틸라피아·송어류·넙치류·굴류·뱀장어는 논문의 단일 종 생산량으로 표시하거나 FAO의 종별 값에 합산하면 안 됩니다. 국명이 동일한 조피볼락·흰다리새우도 KOSIS의 품종 집계라는 출처 범위를 유지합니다.

| 정확 학명                               | KOSIS 품종       | 어업/품종 코드 쌍                  | 학명·국명 연결 근거                                                                                                                                                                |
| --------------------------------------- | ---------------- | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Oreochromis niloticus                   | 틸라피아(민물돔) | `4/410015`                         | [FAO Nile tilapia](https://www.fao.org/fishery/docs/DOCUMENT/aquaculture/CulturedSpecies/file/en/en_niletilapia.htm)                                                               |
| Sebastes schlegelii                     | 조피볼락         | `1/110099`, `2/210099`             | [국립해양생물자원관](https://www.mbris.kr/pub/marine/tsearch/tsearchDetail.do?spcTxnId=270000016253)                                                                               |
| Litopenaeus vannamei / Penaeus vannamei | 흰다리새우       | `1/120223`, `2/220223`             | [국립수산과학원 연구의 KCI 서지](https://www.kci.go.kr/kciportal/landing/article.kci?arti_id=ART003028312), [FAO](https://www.fao.org/fishery/culturedspecies/Penaeus_vannamei/en) |
| Paralichthys olivaceus                  | 넙치류           | `1/110024`, `2/210024`             | [부산 수산자원연구소](https://www.busan.go.kr/fisheries/frfishpoint05)                                                                                                             |
| Oncorhynchus mykiss                     | 송어류           | `1/110120`, `2/210120`, `4/410036` | [국립해양생물자원관](https://www.mbris.kr/pub/marine/tsearch/tsearchDetail.do?spcTxnId=270000012139)                                                                               |
| Crassostrea gigas / Magallana gigas     | 굴류             | `1/130306`, `2/230306`             | [시험기준의 참굴 학명](https://www.law.go.kr/LSW/flDownload.do?bylClsCd=200201&flSeq=167092969), [변경 학명](https://www.law.go.kr/LSW/flDownload.do?flSeq=171672791)              |
| Cyprinus carpio                         | 잉어, 비단잉어   | `4/410060`, `4/410057`             | [부산 수산자원연구소](https://www.busan.go.kr/fisheries/frstudy03)                                                                                                                 |
| Anguilla japonica                       | 뱀장어           | `4/410018`                         | [부산 수산자원연구소](https://www.busan.go.kr/fisheries/frfishpoint14)                                                                                                             |
| Mugil cephalus                          | 숭어류           | `1/110126`, `2/210126`, `4/410039` | [국립해양생물자원관: 숭어](https://www.mbris.kr/pub/marine/tsearch/tsearchDetail.do?spcTxnId=270000028620) |
| Carassius auratus                       | 붕어             | `4/410027`                         | [국립낙동강생물자원관 담수생물종목록: 붕어](https://fbp.nnibr.re.kr/ebook/ListofFreshwaterSpecies_total/files/basic-html/page133.html) |

`1`은 연근해어업, `2`는 해면양식업, `4`는 내수면어업입니다. 잉어 연결은 검토한 두 품종을 각각 표시하며 향어 등을 포함한 종 전체 생산량을 계산하지 않습니다. 학명 축약·유사 문자열·미검토 이명은 자동 연결하지 않습니다. 새 학명은 [매핑 정의](../../server/kosis-mappings.mjs)에서 출처와 코드 쌍을 함께 검토합니다.

숭어류는 다른 숭어류를 포함할 수 있으므로 `Mugil cephalus` 한 종의 생산량이 아닙니다. 붕어 연결도 통계 품종의 범위를 유지하며, 별도 품종인 금붕어(`410024`)와 떡붕어(`410028`)를 포함하거나 합산하지 않습니다. 따라서 관상용 금붕어를 포함한 `Carassius auratus` 전체의 생산량으로 읽으면 안 됩니다. 이 두 연결의 `mapping_reviewed`는 `2026-12-28`이며 기존 연결의 검토일은 바꾸지 않았습니다.

## API 요청과 중복 방지

- 기본 표: [DT_1EW0004 어업별 품종별 통계](https://kosis.kr/statHtml/statHtml.do?orgId=101&tblId=DT_1EW0004).
- 참고 표: [DT_1EW0005 어업별 품종별 어법별 통계](https://kosis.kr/statHtml/statHtml.do?orgId=101&tblId=DT_1EW0005). 내수면어업의 어로(`4300100`)와 양식(`4300200`)만 별도 조회합니다.
- `statisticsData.do?method=getMeta&type=ITM`에서 항목·품종명·어업명·분류 축을 확인한 후 `Param/statisticsParameterData.do?method=getList`를 호출합니다. 검토한 명칭·축이 바뀌면 실시간 값을 연결하지 않고 변경 상태를 남깁니다.
- 기본 표의 축은 C(어업), E(품종), A(행정구역), B(판매형태)입니다. 어법 표는 C/E/D(어법)/A/B입니다. 행정구역 `00=계`, 판매형태 `0=계`만 조회합니다.
- `itmId=T01`은 `생산량:계`, `prdSe=Y`, 최근 연간 시점 3개입니다. 응답은 연간을 `PRD_SE=A`로 표시합니다. 실조회 메타데이터의 연간 최종 시점은 2025년이었습니다. 월별 통계를 섞지 않습니다.
- 응답의 `UNIT_NM`은 표 공통 단위인 `톤 천원`입니다. 생산량 `T01`만 선택하므로 표시 단위는 톤으로 설정하고 원문을 `UNIT_NM_RAW`에 보존합니다. 생산금액 항목 `T05~T08`을 조회하거나 더하지 않습니다.
- 총계/하위 분류, 지역, 판매형태, 어로/양식을 합산하지 않습니다. 동일 키의 같은 값만 중복 제거하고 값이 충돌하면 오류로 남깁니다. `-`, 공백, 자료 없음은 0톤이 아닙니다.
- 공식 오류 코드 `30`은 메타데이터 검증을 통과한 생산량 요청에서만 `notfound`로 구분합니다. 키·서버 오류는 이 상태와 구분합니다.
- 메타데이터와 결과는 서버 메모리에 최대 24시간 캐시합니다. API의 새 연간 자료는 캐시 만료 후 새 외부 조회에 반영됩니다. 이미 저장된 논문별 사본은 재조회 전까지 유지하며 사용자 논문·추출 결과를 서버 파일로 저장하지 않습니다.

## API 실패 시 공식 CSV 예비자료

[KOSIS 공식 대용량 다운로드](https://kosis.kr/statisticsList/mass/mass_list.jsp?org_id=101&tbl_id=DT_1EW0004&srh_prd=Y)에서 2025년 파일 `101_DT_1EW0004_Y_2025.csv`를 확인했습니다. 생성일은 2026-11-30, 최초 다운로드일은 2026-12-24입니다. 이 파일에서 검토한 코드 쌍·전국·판매형태 전체의 `생산량:계`만 추린 18행을 [공식 CSV 예비자료](../../server/data/kosis-fisheries-2025.json)에 보관합니다. 이는 공공 통계 참조자료이며 논문 추출 결과 저장소가 아닙니다.

2026-12-28에 공식 다운로드 양식으로 다시 받은 ZIP의 SHA-256이 기존 원본과 같음을 확인한 뒤, 숭어류 3개 어업과 붕어 1개 어업의 4행을 추가했습니다. 기존 14행과 원본 생성일·최초 다운로드일·SHA-256은 그대로 보존했고 추가 검토일은 `mapping_updates`에 기록했습니다. 새 예비값은 숭어류 연근해 `4339.3308`, 해면양식 `7979.4773`, 내수면 `692.8870`, 붕어 내수면 `2303.1903`톤입니다. 서로 더해 단일 종의 총량을 만들지 않습니다.

실시간 요청이 실패하거나 API 키가 없으면 이 자료를 제공하되 `source_mode=official_csv_snapshot`, `snapshot_year`, `snapshot_generated`, `snapshot_downloaded`, `live_status`, `live_reason`을 함께 표시해야 합니다. API가 정상적으로 자료 없음을 반환하면 예비자료로 덮지 않습니다. 공식 CSV에는 소수점 넷째 자리 반올림이 있어 API의 더 긴 소수점 값과 문자열이 다를 수 있습니다. 예비자료를 최신 실시간 수치로 표시하지 않습니다.

파일을 갱신하려면 위 공식 다운로드에서 새 연간 CSV를 받아, CP949 인코딩의 3번째 줄 헤더를 읽고 다음 조건만 선택합니다: 등록된 `(C어업별,C품종별)` 쌍, `C행정구역별=00`, `C판매형태별=0`, 항목 `생산량:계`. 코드 앞의 작은따옴표는 제거합니다. 관측값은 원문 문자열을 유지하고 파일명·생성일·다운로드일·다운로드 ZIP SHA-256을 갱신합니다. 새로운 품종을 추가할 때에는 코드 메타데이터와 학명 출처를 먼저 검토합니다. 예비자료 자체는 자동 갱신하지 않으며 실시간 API가 주 경로입니다.

## 반환 필드와 검증

- `observations`: 원자료 필드와 `UNIT_NM_RAW`, `numeric_tonnes`. `group_rows`는 연도·품종·어업별 표시/내보내기용 요약입니다.
- `scope`, `is_species_total`, `group_label`, `group_note`, `mapping_sources`, `mapping_reviewed`: 품종군 연결의 근거와 한계.
- `source_mode`, `table_url`, `requests`: 자료 경로와 비밀키가 제거된 메타/API 출처. `method_observations`는 별도 표의 어법 참고자료입니다.
- `missing_series`: 검토한 코드 중 조회기간 응답이 없었던 어업/품종 쌍. 값은 생성하지 않습니다.

이 필드들은 품종군의 생산 통계를 설명합니다. 독성 실험의 결과·노출량 또는 추출 정확도 평가값이 아닙니다. API 연결이 구현되어 있어도 분류 검증 실패·통신 오류·자료 없음이 발생할 수 있으므로 실제 응답 상태를 함께 확인합니다.

## 검토 후 연결하지 않은 학명

다음 학명은 2026-12-28 검토에서 공식 품종 분류와 학명 사이에 충분한 대응 근거를 확보하지 못해 연결하지 않았습니다. 이는 국내 생산량 0 또는 해당 생물 부재를 뜻하지 않으며, 외부 기관 문의나 추가 공식 분류 근거로 향후 연결할 수 있습니다. 키가 있어도 `not_configured`이며, `credential_configured: true`는 통계 품종 매핑의 제한과 키 누락을 구분합니다.

| 연결하지 않은 학명 | 이번에 연결하지 않은 이유 |
| --- | --- |
| Carassius carassius | [공식 붕어 학명](https://fbp.nnibr.re.kr/ebook/ListofFreshwaterSpecies_total/files/basic-html/page133.html)은 `C. auratus`입니다. 다른 종을 붕어 품종에 대신 연결하지 않습니다. |
| Dicentrarchus labrax, Sparus aurata | 국내 농어류·참돔·기타돔류 분류에 이 유럽종이 포함된다는 공식 통계 근거를 확인하지 못했습니다. [공식 농어·참돔 명칭](https://www.fsis.go.kr/front/contents/cmsView.do?cate_id=0101&cnts_id=20529&select_list_no=148)의 학명은 각각 `Lateolabrax japonicus`, `Pagrus major`입니다. |
| Clarias gariepinus, Pangasianodon hypophthalmus | 국내 메기 품종과 연결할 근거가 없습니다. [공식 메기 학명](https://www.nibr.go.kr/aiibook/access/ecatalogt.jsp?Dir=1320&callmode=admin&catimage=&eclang=ko&start=176&um=s)은 `Silurus asotus`이며 메기목이라는 이유로 합치지 않습니다. |
| Salmo trutta fario | 확인한 국내 송어류 통계에 이 학명·아종이 포함된다는 근거가 없어 무지개송어와 같은 코드에 자동 연결하지 않습니다. |
| Anoplopoma fimbria | 은대구에 대응하는 별도 품종을 확인하지 못했습니다. 유사한 명칭의 은민대구·대구류를 대신 사용하지 않습니다. [식품안전나라의 은민대구 학명](https://www.foodsafetykorea.go.kr/popup/safefoodlife/food/foodRvlv/foodRvlvDetail.do?rvlv_no=3)은 `Merluccius australis`로 다릅니다. |
| Danio rerio, Poecilia reticulata, Oryzias latipes, Oryzias melastigma, Prochilodus lineatus, Symphysodon aequifasciatus, Cyprinodon variegatus, Pomatoschistus microps, Pimephales promelas, Chitala ornata, Osphronemus goramy, Trichogaster pectoralis, Monopterus albus | 확인한 2025년 공개 품종에서 이들 학명에 대한 정확한 대응을 확보하지 못했습니다. 관상어·기타어류·미꾸라지류 등 넓거나 다른 분류의 값을 대신 넣지 않습니다. |

추가 조사에서는 [공식 2021년 통계정보보고서](https://mods.go.kr/boardDownload.es?bid=12030&list_no=351191&seq=6)의 본문 68쪽(PDF 71쪽)에서 내수면 양식 열대어를 조사 대상에서 제외하는 사례를 확인했습니다. 따라서 관상·실험 어종의 생산량 공백이 모두 API 연결 부족인 것은 아닙니다. 다만 이 과거 지침만으로 위 20종이 현재 모두 조사 제외라고 단정하지 않습니다. [2026년 지침서 소장 정보](https://mlib1.kostat.go.kr/search/detail/CATSTZ000000104458?mainLink=%2FsearchS%2Fstz)는 확인했지만 이번에 공개 본문을 확보하지 못해 최신 지침의 종별 적용은 확정하지 않았습니다.

관세의 [송어 학명 목록](https://unipass.customs.go.kr/clip/hsinfosrch/openULS0201007Q.do?cntyCd=KR&searchVal=0302140000) 등 무역품목 분류에 `Salmo trutta`나 `Clarias`·`Carassius`가 있다는 사실도 KOSIS 어업 생산품종과의 공식 대응표는 아닙니다. 무역분류·같은 국명·다른 통계의 수치 일치만으로 국내 생산량 코드를 연결하지 않습니다.

KOSIS와 별도로 제공하는 [FAO 자료](reference-data.md)는 ASFIS 코드에 보고된 생체중 톤 통계입니다. 종 코드만 있고 생산량은 미보고일 수 있으며, 이를 0으로 표시하지 않습니다. FAO에 한국의 보고값이 있더라도 KOSIS 품종군과 범위·연도가 다를 수 있으므로 KOSIS 값으로 바꾸거나 합산하지 않습니다.

[공개 테스트](../../tests/kosis.test.mjs)는 품종군 표시, 통계부호와 실제 0 구분, 중복 총계 제외, 분류 변경 차단, 과거 CSV 표시, 캐시 및 비밀키 제거를 검사합니다. 숭어류의 세 어업 분리·내수면에 한정한 어법 조회, 붕어/금붕어/떡붕어 혼합 방지, 추가 4행의 날짜 보존과 유럽종·미검토 학명 연결 차단도 확인합니다.
