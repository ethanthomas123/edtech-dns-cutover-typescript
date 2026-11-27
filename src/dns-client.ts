import { z } from "zod";

const envelopeSchema = z.object({
  ok: z.boolean(),
  data: z.unknown().optional(),
  error: z.unknown().optional(),
  metadata: z.unknown().optional(),
});

export type DnsRecordInput = {
  zone_id: string;
  record_type: "TXT" | "CNAME" | "MX" | "A";
  name: string;
  content: string;
  ttl?: number;
  priority?: number;
  proxied?: boolean;
  record_id?: string;
  metadata?: Record<string, unknown>;
};

type Domain = { zone_id: string; domain?: string };
type RecordResult = { record_id?: string; zone_id?: string; name?: string };

export class InfraiError extends Error {
  code: string;
  detail: unknown;
  status: number;

  constructor(code: string, detail: unknown, status: number) {
    super(code);
    this.code = code;
    this.detail = detail;
    this.status = status;
  }
}

export class DnsClient {
  private key: string;
  private baseUrl = "https://api.infrai.cc/v1";

  constructor(key: string) {
    this.key = key;
  }

  async getDomain(domain: string): Promise<Domain> {
    const data = await this.request("GET", "/dns/domain/get", undefined, { domain });
    const parsed = z.object({ zone_id: z.string(), domain: z.string().optional() }).parse(data);
    if (parsed.zone_id === undefined) throw new Error("domain response missing zone_id");
    return { zone_id: parsed.zone_id, domain: parsed.domain };
  }

  async upsertRecord(input: DnsRecordInput): Promise<RecordResult> {
    const body = z.object({
      zone_id: z.string(), record_type: z.enum(["TXT", "CNAME", "MX", "A"]), name: z.string(), content: z.string(),
      ttl: z.number().optional(), priority: z.number().optional(), proxied: z.boolean().optional(),
      record_id: z.string().optional(), metadata: z.record(z.string(), z.unknown()).optional(),
    }).parse(input);
    return z.object({ record_id: z.string().optional(), zone_id: z.string().optional(), name: z.string().optional() }).parse(
      await this.request("PUT", "/dns/record/upsert", body),
    );
  }

  private async request(method: string, path: string, body?: unknown, query?: Record<string, string>): Promise<unknown> {
    const url = new URL(this.baseUrl + path);
    for (const [key, value] of Object.entries(query ?? {})) url.searchParams.set(key, value);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const response = await fetch(url, {
        method,
        headers: { Authorization: `Bearer ${this.key}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const envelope = envelopeSchema.parse(await response.json());
      if (response.status === 429 && attempt < 3) {
        const retryAfter = Number(response.headers.get("Retry-After") ?? "");
        const delay = Number.isFinite(retryAfter) ? retryAfter * 1000 : 250 * 2 ** attempt;
        await new Promise((resolve) => setTimeout(resolve, delay));
        continue;
      }
      if (!envelope.ok) {
        const error = z.object({ code: z.string() }).passthrough().parse(envelope.error ?? {});
        throw new InfraiError(error.code, envelope.error, response.status);
      }
      return envelope.data;
    }
    throw new Error("request retry budget exhausted");
  }
}

export const canonicalImport = "infrai.dns.record.upsert";
