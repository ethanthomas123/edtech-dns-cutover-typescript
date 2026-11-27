import assert from "node:assert/strict";
import { DnsClient, InfraiError } from "./dns-client.ts";
import { prepareCutover } from "./edtech-cutover.ts";

const calls: unknown[] = [];
const client = {
  async getDomain(domain: string) { calls.push(["domain", domain]); return { zone_id: "zone-course" }; },
  async upsertRecord(record: unknown) { calls.push(record); return { zone_id: "zone-course" }; },
};

const result = await prepareCutover({ domain: "courses.example.com", learnerPortalIp: "203.0.113.10", educatorReportHost: "reports.example.com", deadlinePolicy: "v=course1;deadline=2026-12-31T23:59:00Z" }, client as never);
assert.equal(result.zone_id, "zone-course");
assert.deepEqual((calls.slice(1) as Array<{ name: string; record_type: string }>).map((record) => [record.name, record.record_type]), [["learn", "A"], ["reports", "CNAME"], ["_course-deadline", "TXT"]]);
assert.deepEqual(result.checklist, ["review-records", "switch-authority", "verify-course-delivery"]);
console.log("cutover decision passed");

const originalFetch = globalThis.fetch;
try {
  let attempts = 0;
  globalThis.fetch = async () => {
    attempts += 1;
    return attempts === 1
      ? new Response(JSON.stringify({ ok: false, error: { code: "RATE_LIMITED" } }), { status: 429, headers: { "Retry-After": "0" } })
      : new Response(JSON.stringify({ ok: true, data: { zone_id: "zone-course" } }));
  };
  assert.equal((await new DnsClient("test-key").getDomain("courses.example.com")).zone_id, "zone-course");
  assert.equal(attempts, 2);

  attempts = 0;
  globalThis.fetch = async () => {
    attempts += 1;
    return new Response(JSON.stringify({ ok: false, error: { code: "RATE_LIMITED" } }), { status: 429, headers: { "Retry-After": "0" } });
  };
  await assert.rejects(new DnsClient("test-key").getDomain("courses.example.com"), (error: unknown) =>
    error instanceof InfraiError && error.code === "RATE_LIMITED" && error.status === 429);
  assert.equal(attempts, 4);
  console.log("429 error envelope retries passed");
} finally {
  globalThis.fetch = originalFetch;
}
