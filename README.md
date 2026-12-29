# AquaToxLens

수생독성 논문의 **물질·시험생물·노출 및 사육 조건·독성 결과**를 원문 근거와 함께 살펴보는 연구용 대시보드입니다. PDF에서 추출한 내용을 구조화하고, 국내외 외부 데이터와 비교하며, Excel·CSV·JSON으로 내보낼 수 있습니다.

[대시보드 열기](https://aquatoxlens.github.io/) · [외부 데이터 연결 범위](docs/data/connection-status.md) · [연구 평가 계획](docs/research/evaluation-protocol.md)

![AquaToxLens 대시보드의 논문 정보와 추출 결과 화면](assets/images/dashboard-overview.png)

*실제 대시보드에 공개용 가상 예시 데이터를 표시한 화면입니다. 실제 논문의 추출 결과나 성능 검증 결과를 나타내지 않습니다.*

## 무엇을 확인할 수 있나요?

| 항목 | 확인하는 내용 |
| --- | --- |
| 논문 | 제목·저자·연도·DOI·논문 유형·연구 목적 |
| 물질·시험생물 | 물질명·CAS 식별 근거·입자 특성·학명·생애단계 |
| 실험 조건 | 농도·기간·노출 경로·수질·사육 환경·실험군 |
| 독성 결과 | 평가 지표·통계량·단위·반응·원문 위치와 근거 |
| 그림·표 | 그림 영역 저장·표 구조화·선택적 그래프 수치 판독 |
| 외부 정보 | 화학물질·생물 분류·생산 통계·규제 자료의 출처와 조회 상태 |

원문에 보고된 값과 외부 DB에서 찾은 정보는 구분하여 표시합니다. 정보가 없는 경우에도 **미보고·미검색·미지원·조회 오류**를 같은 의미로 처리하지 않습니다.

<details>
<summary>독성 결과 화면 보기</summary>

![가상 예시 데이터의 독성 결과 표와 원문 근거 확인 화면](assets/images/dashboard-results.png)

</details>

## 사용 흐름

1. PDF를 선택하고 필요한 옵션을 켭니다. 여러 논문은 순서대로 처리하며, 그래프 판독·그림 저장·외부 DB 조회를 선택할 수 있습니다.
2. 추출된 항목을 탭별로 확인하고 원문 근거와 대조합니다. 부분 완료나 검토 필요 표시도 함께 확인합니다.
3. 저장된 논문 전체를 Excel·JSON으로, 독성 결과 행을 CSV로 내보냅니다. JSON은 그림과 구조화된 정보를 포함한 백업 및 가져오기에 사용합니다.

결과는 현재 브라우저에 보관되며 다른 기기와 자동으로 동기화되지 않습니다. 브라우저 데이터를 삭제하거나 기기를 옮기기 전에 **JSON 전체**를 백업하세요. 추출에 필요한 본문과 선택한 이미지는 OpenAI로 전송됩니다.

## 외부 데이터와 출처

| 자료 | 활용 범위 |
| --- | --- |
| PubChem | 화학물질 식별 후보·물성·출처별 유해성 주석 |
| KECO·KOSHA·국가법령정보센터 | 국내 물질 분류·MSDS·규제 근거 및 법령 원문 |
| WoRMS·GBIF·OBIS·Wikimedia | 학명·분류·출현 기록·이용조건을 확인한 생물 사진 |
| FishBase·SeaLifeBase·FAO | 공식 원본에서 구성한 생물 특성·생산 통계 참조자료 |
| KOSIS | 지원되는 수산 품종군의 생산 통계와 기준일을 표시한 예비자료 |
| EU REACH·CLP | 공식 법령 원본에서 구성한 CAS별 조건·예외 참조자료 |

자료마다 실시간 API, 공식 원본 기반 참조자료, 수동 확인이 필요한 범위가 다릅니다. **ECHA SVHC Candidate List 자동 수집은 미완료**이며, KOSIS의 품종군 통계는 개별 종의 생산량과 같지 않을 수 있습니다. 외부 목록에서 검색되지 않았다는 이유만으로 비규제 또는 안전하다고 판단하지 않습니다.

연결 방식과 한계는 [외부 연동](docs/data/external-integrations.md), 원본·갱신 기준·이용조건은 [공식 참조자료](docs/data/reference-data.md), [EU 법령 자료](docs/data/echa-integration.md), [수산 생산 통계](docs/data/kosis-fisheries.md)에 기록합니다.

## 연구 평가와 한계

모델 간 일치율과 실제 추출 정확도는 별개입니다. [평가 계획](docs/research/evaluation-protocol.md)은 사람이 원문으로 확정한 정답과 비교하여 항목별 정확도, 누락·추가 추출, 외부 조회 및 그림·표 품질을 평가하도록 구분합니다. 개발에 사용한 논문은 [평가 제외 기록](docs/research/development-exclusions.md)에 남겨 독립 평가 자료와 분리합니다.

복잡한 표, 다단 편집, 그림의 축·범례, 혼합물 및 모호한 CAS는 추가 검토가 필요합니다. 그래프에서 읽은 값은 원문에 명시된 수치와 구분하며, 추출 완료가 내용의 정확성을 보장하지는 않습니다. [추출 방법](docs/research/extraction-methods.md)과 [원문 검토 기준](docs/research/source-audit.md)을 참고하세요.

LLM을 활용한 보조 교차검토는 [원문 근거 검토 지침](evaluation/review-instructions.md)을 따릅니다. 논문별 원문·추출값·그림·화면 증거를 함께 검토하고, 미확인 항목을 점수로 바꾸지 않습니다.

필드 평가 도구에는 가상 예제가 포함되어 있습니다. 이 예제는 실제 논문의 정답셋이나 검증 성능을 의미하지 않습니다.

```bash
node evaluation/evaluate.mjs evaluation/gold.example.json evaluation/prediction.example.json
```
