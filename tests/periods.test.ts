import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { isPeriodLabel, orderPeriods, splitPeriodMarker } from "@/lib/structure/periods";

// 설계서 4.2: 시점 순서는 주기에 맞게 코드가 정하고, 띄어 붙은 표시(잠정치 등)는 뗀다

describe("orderPeriods", () => {
  test("연·반기·분기·월을 시간 순서로 놓는다", () => {
    assert.deepEqual(orderPeriods(["2024", "2015", "2020"], "year").ordered, ["2015", "2020", "2024"]);
    assert.deepEqual(orderPeriods(["2024 하반기", "2024 상반기", "2023 2반기"], "half").ordered, ["2023 2반기", "2024 상반기", "2024 하반기"]);
    assert.deepEqual(orderPeriods(["2024 Q2", "2024 1/4", "2023 4분기"], "quarter").ordered, ["2023 4분기", "2024 1/4", "2024 Q2"]);
    // 글자 순서로 놓으면 10월이 2월보다 앞에 온다
    assert.deepEqual(orderPeriods(["2024.10", "2024.02", "2023.12"], "month").ordered, ["2023.12", "2024.02", "2024.10"]);
    assert.deepEqual(orderPeriods(["2024년 10월", "2024년 9월"], "month").ordered, ["2024년 9월", "2024년 10월"]);
  });

  test("주기가 other면 나온 순서를 그대로 쓴다", () => {
    assert.deepEqual(orderPeriods(["나중", "처음"], "other"), { ordered: ["나중", "처음"], failed: [] });
  });

  test("주기대로 읽지 못한 시점은 순서를 바꾸지 않고 알려 준다", () => {
    assert.deepEqual(orderPeriods(["2024", "합계"], "year"), { ordered: ["2024", "합계"], failed: ["합계"] });
    assert.deepEqual(orderPeriods(["2024.13", "2024.01"], "month").failed, ["2024.13"]);
  });
});

describe("splitPeriodMarker", () => {
  test("띄어 붙은 표시는 떼고, 붙어 있는 글자는 시점 이름으로 둔다", () => {
    assert.deepEqual(splitPeriodMarker("2026/10 p)", "month"), { period: "2026/10", marker: "p)" });
    assert.deepEqual(splitPeriodMarker("2024 p)", "year"), { period: "2024", marker: "p)" });
    assert.deepEqual(splitPeriodMarker("2020년", "year"), { period: "2020년", marker: null });
    assert.deepEqual(splitPeriodMarker("2026년 10월", "month"), { period: "2026년 10월", marker: null });
  });

  test("주기가 other면 떼지 않는다", () => {
    assert.deepEqual(splitPeriodMarker("기준 시점 p)", "other"), { period: "기준 시점 p)", marker: null });
  });
});

describe("isPeriodLabel", () => {
  test("주기대로 읽을 수 있는지 본다", () => {
    assert.equal(isPeriodLabel("2024 p)", "year"), true);
    assert.equal(isPeriodLabel("가중치", "year"), false);
    assert.equal(isPeriodLabel("2024", "other"), false);
  });
});
