import { z } from "zod";
import { DnsClient } from "./dns-client.ts";

const planSchema = z.object({
  domain: z.string().min(1),
  learnerPortalIp: z.string().min(1),
  educatorReportHost: z.string().min(1),
  deadlinePolicy: z.string().min(1),
});

export async function prepareCutover(input: unknown, client: DnsClient) {
  const plan = planSchema.parse(input);
  const zone = await client.getDomain(plan.domain);
  const learner = await client.upsertRecord({ zone_id: zone.zone_id, record_type: "A", name: "learn", content: plan.learnerPortalIp, ttl: 300 });
  const reporting = await client.upsertRecord({ zone_id: zone.zone_id, record_type: "CNAME", name: "reports", content: plan.educatorReportHost, ttl: 300 });
  const deadline = await client.upsertRecord({ zone_id: zone.zone_id, record_type: "TXT", name: "_course-deadline", content: plan.deadlinePolicy, ttl: 300 });
  return { zone_id: zone.zone_id, records: { learner, reporting, deadline }, checklist: ["review-records", "switch-authority", "verify-course-delivery"] };
}

const apiKey = process.env.INFRAI_API_KEY;
const domain = process.argv[2];
if (apiKey && domain) {
  const result = await prepareCutover({ domain, learnerPortalIp: "203.0.113.10", educatorReportHost: "reports.incumbent.example", deadlinePolicy: "v=course1;deadline=2026-12-31T23:59:00Z" }, new DnsClient(apiKey));
  console.log(JSON.stringify(result, null, 2));
}
