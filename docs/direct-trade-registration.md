# 화면 없이 매수 등록

운영 프로젝트 `investment-manager`의 Vercel Global Config
`investment-manager-direct-trades` (`ecfg_qzso4w4riwvqsal62wqxv6r656sv`)에
거래별 항목을 `create`로 저장한다. ChatGPT에서는 연결된 Vercel 도구
`patch_edge_config_items`를 사용하므로 앱 비밀번호나 브라우저 로그인은 필요하지 않다.
운영 앱은 서버에서 `TRADE_GLOBAL_CONFIG`로 읽어 기존 거래와 합쳐 보여준다.

항목의 키는 `trade_<날짜>_<고유번호>` 형식이다. 값은 기존 거래 구조를 그대로 사용한다.

```json
{
  "id": 1796800000000001,
  "account": "연금저축",
  "date": "2026-12-09",
  "type": "매수",
  "product": "정확한 기존 종목명",
  "qty": 2,
  "price": 10000
}
```

입력 전 계좌, 거래일, 종목명, 수량, 단가를 확인한다. `id`는 안전한 정수이며
기존 거래 ID와 달라야 한다. 재시도 시 같은 키로 `create`를 사용한다.
이미 같은 계좌·날짜·구분·종목·수량·단가가 서버에 있으면 앱은 한 건만 표시한다.
등록 후 Global Config에서 항목을 읽고 운영 앱의 `/api/trade-connection`이
`{"connected":true}`를 반환하는지 확인한다. 실제 거래 반영은 로그인된
앱의 `/api/state` 조회 또는 새로고침으로 확인한다.

앱 자체에서 매수할 때는 기존 거래 입력 화면을 계속 사용한다. 거래 취소 시에는
삭제 ID를 서버에 기록해 이전 화면의 저장이나 Global Config 항목이 거래를
되살리지 않도록 한다. `POST /api/trades`도 로그인된 앱에서 거래 한 건을
원자적으로 추가하는 경로로 제공한다.
