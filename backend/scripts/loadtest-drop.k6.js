import http from "k6/http";
import { check, sleep } from "k6";

export const options = {
  scenarios: {
    drop_opening_burst: {
      executor: "ramping-arrival-rate",
      startRate: 20,
      timeUnit: "1s",
      preAllocatedVUs: 100,
      maxVUs: 400,
      stages: [
        { target: 150, duration: "2m" }, // 19:00 opening spike
        { target: 100, duration: "5m" }, // first 7 minutes browsing + checkout
        { target: 30, duration: "3m" },  // tail of first 10 minutes
      ],
    },
  },
  thresholds: {
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<400"],
  },
};

const BASE_URL = __ENV.TARGET_URL || "http://127.0.0.1:4000";

export default function () {
  const dropRes = http.get(`${BASE_URL}/api/drops/current`);
  check(dropRes, {
    "current drop 200": (r) => r.status === 200,
  });

  const timeRes = http.get(`${BASE_URL}/api/drops/time`);
  check(timeRes, {
    "server time 200": (r) => r.status === 200,
  });

  sleep(1);
}
