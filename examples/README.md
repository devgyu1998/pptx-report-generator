# 보고서 생성 예시

각 폴더의 `topic.txt`에는 웹 화면에 붙여 넣을 요청 원문이, `sources.json`에는 파일별 출처 입력값이 들어 있습니다. 업로드 파일은 내려받은 통계 파일의 이름만 바꾼 것입니다. 두 보고서는 Claude Sonnet 5.5로 생성했습니다.

| 예시 | 입력 | 생성 결과 | 원자료에서 확인할 답 |
| --- | --- | --- | --- |
| 한국의 1인 가구 비중 | [주제](households/topic.txt) · [XLSX](households/households.xlsx) · [출처](households/sources.json) | [6장 PPTX](households/report.pptx) | 전국 비중은 2015년 27.2%에서 2024년 36.1%로 8.9%p 상승했습니다. 2024년 17개 시도 중 서울이 39.9%로 가장 높습니다. |
| 한국·미국·일본의 명목 GDP | [주제](gdp/topic.txt) · [CSV](gdp/gdp.csv) · [출처](gdp/sources.json) | [5장 PPTX](gdp/report.pptx) | 2020년 대비 2024년 증가율은 미국이 37.5%로 가장 높습니다. 같은 기간 한국은 7.8% 증가했고 일본은 19.3% 감소했습니다. |

1인 가구 자료는 국가데이터처 인구총조사과의 「1인가구비율(시도/시/군/구)」입니다. 파일에는 2025년까지 수록되어 있으며 보고서의 비교 기간은 2015~2024년입니다. [KOSIS 원본 통계표](https://kosis.kr/statHtml/statHtml.do?orgId=101&tblId=DT_1YL21161&conn_path=I3)

GDP 자료는 OECD가 작성하고 한국은행 ECOS가 제공하는 「9.1.4.2. 국제 주요국 국내총생산(GDP)」입니다. 시장환율을 적용한 명목 GDP이며 금액 단위는 백만달러입니다. 증감률은 각 나라의 2020년 금액을 기준으로 계산합니다. [한국은행 경제통계시스템](https://ecos.bok.or.kr)

## 다시 만들기

웹 화면에서 주제를 붙여 넣고 해당 XLSX 또는 CSV 한 개를 업로드합니다. 출처 칸에 `sources.json`의 값을 입력하고 Claude Sonnet 5.5를 선택한 뒤 **보고서 만들기**를 누릅니다. 예시의 대상 독자 칸은 비워 둡니다.

명령줄에서는 프로젝트 루트에서 아래 명령을 실행합니다. 프로젝트 의존성과 `ANTHROPIC_API_KEY`가 필요합니다. 실제 모델을 호출하므로 제목이나 문장, 슬라이드 구성은 실행마다 달라질 수 있습니다.

```sh
npm run generate:example -- claude-sonnet-5-5 examples/households/topic.txt examples/households/sources.json examples/households/generated.pptx examples/households/households.xlsx
npm run generate:example -- claude-sonnet-5-5 examples/gdp/topic.txt examples/gdp/sources.json examples/gdp/generated.pptx examples/gdp/gdp.csv
```
