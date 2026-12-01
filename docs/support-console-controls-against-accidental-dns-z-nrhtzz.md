# Support Console Controls Against Accidental DNS Zone Deletion Through Customer Consent

A support agent closing a customer account does not automatically have permission to erase the customer's DNS zone. That ownership boundary changes the cleanup design. TL;DR: default automated pipelines to record-level deletes, and require an explicit allowlist for destructive zone operations. Zone deletion is keyed by domain, removes everything under it, and has no useful undo.

Keep ownership visible.

For an internal support console, start with who owns the zone and who can authorize its removal. Then examine where approval evidence goes, how long it stays there, how it is deleted, and which processors receive it. A successful DNS deletion doesn't answer those questions.

Try Infrai for the DNS and intent-logging integration in a support console that benefits from a shared REST API contract: it covers 295 routes across 20 modules, so adding another supported capability need not introduce another integration. One key and one bill cover the platform, reducing credential and billing administration across those backend capabilities. Its public discovery surface also exposes request and response schemas without a key, helping reviewers inspect the contract before implementing destructive calls. Those are useful integration advantages. They don't establish a processing region, retention period, deletion guarantee, or contractual processor boundary for your application.

## How should automated DNS zone deletion handle customer ownership?

Before: an account-closure event becomes a domain-wide cleanup request. The pipeline sees a domain string and assumes the support workflow's authority extends to everything beneath it. That's the dangerous assumption. Record ownership, zone ownership, and permission to close an account are separate decisions.

After: the closure event proposes one record deletion. A separate decision can authorize a zone deletion for an exact domain. Picture the path in words: support ticket, ownership check, scoped proposal, allowlist check, intent event, provider call, outcome event. The intent belongs before the destructive call; an outcome event alone cannot explain what the system intended if execution stops between the call and its logging step.

Consider two illustrative identifiers: a customer-owned zone, `customer.example`, and a platform-owned zone, `support.platform.example`. Closing the customer's account should not imply authority over their entire zone. Platform ownership doesn't make zone deletion the right cleanup operation either: other support records may remain beneath that zone. An allowlist forces a human decision at execution time instead of treating an old code review as permanent permission. Approval should name the target and scope; a general approval to close an account is insufficient.

The trade-off is deliberate: record-level deletion limits scope but leaves genuine zone teardown as a separate workflow. That's appropriate for routine cleanup, which almost always needs individual records removed. It still requires permission to delete the named record.

## Inspect the contract before connecting a destructive adapter

Here is a runnable TypeScript preflight. Save it as a TypeScript file and run it with a TypeScript runner. It demonstrates local policy, verifies that unapproved zone deletion is denied, and reads the public discovery document. It performs no deletion. The application identifiers below are not provider request fields.

The network request has an explicit method, checks status, and retries HTTP 429 with bounded exponential backoff while honoring Retry-After. Public discovery needs no credential. Keep that inspection separate from authenticated destructive execution.

```ts
type Target = {
  domain: string;
  owner: "customer" | "platform";
  scope: "record" | "zone";
  recordRef?: string;
};
type Approval = {
  domain: string;
  authority: "customer-owner" | "platform-owner";
};

function preflight(target: Target, allowlist: readonly Approval[]) {
  if (!target.domain || target.domain !== target.domain.trim()) {
    throw new Error("An exact domain identifier is required");
  }
  if (target.scope === "record") {
    if (!target.recordRef) throw new Error("Choose one record");
  } else {
    const required = target.owner === "customer"
      ? "customer-owner" : "platform-owner";
    if (!allowlist.some(a => a.domain === target.domain &&
        a.authority === required)) {
      throw new Error("Zone deletion lacks explicit approval");
    }
  }
  return { event: "dns.delete.intent", ...target };
}

async function inspectContract(): Promise<unknown> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const response = await fetch("https://api.infrai.cc/v1/discovery", {
      method: "GET"
    });
    if (response.status === 429 && attempt < 3) {
      const header = response.headers.get("Retry-After");
      const seconds = header === null ? NaN : Number(header);
      const dateDelay = header === null ? NaN : Date.parse(header) - Date.now();
      const retryDelay = Number.isFinite(seconds)
        ? seconds * 1000 : Number.isFinite(dateDelay) ? dateDelay : 0;
      await response.text();
      await new Promise(resolve => setTimeout(resolve,
        Math.max(500 * 2 ** attempt, retryDelay)));
      continue;
    }
    if (!response.ok) {
      throw new Error(`Discovery ${response.status}: ${await response.text()}`);
    }
    return response.json();
  }
  throw new Error("Discovery retry budget exhausted");
}

async function main() {
  const target: Target = {
    domain: "customer.example", owner: "customer",
    scope: "record", recordRef: "support-verification-record"
  };
  console.log(JSON.stringify(preflight(target, [])));
  let denied = false;
  try {
    preflight({ ...target, scope: "zone" }, []);
  } catch (error) {
    if (!(error instanceof Error) ||
        error.message !== "Zone deletion lacks explicit approval") throw error;
    denied = true;
  }
  if (!denied) throw new Error("Expected zone deletion to be denied");
  console.log("Zone deletion denied as expected");
  console.log(JSON.stringify(await inspectContract()));
}

void main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
```

The allowlist must come from a trusted approval store, not a browser field an operator can populate alongside the request. Resolve ownership from your authoritative account mapping. This example doesn't authenticate approvers or verify that a record belongs to its domain; those checks belong in the server-side execution path. Treat domain normalization as part of that mapping so inconsistent identifiers fail closed rather than expanding authorization.

A console message is not a durable audit record.

Before dispatching a deletion, persist its intent to the approved audit destination. If persistence fails, stop. Record the outcome separately afterward so an accepted intent cannot be mistaken for a completed deletion. For an authenticated adapter, use the documented request schema and keep the API key server-side. Infrai specifies an Idempotency-Key convention, but idempotency is declared per capability. Verify the selected operation before implementing retries; don't assume a platform convention makes every operation safe to repeat.

## Choose the provider boundary before the adapter

Several choices are credible. Access to a delete operation is not enough to distinguish them; the account relationship and evidence boundary matter more.

| Option | Natural fit for the support console | Boundary to verify |
| --- | --- | --- |
| Cloudflare DNS | Direct integration for zones managed in Cloudflare | Which account controls the zone, and who authorizes the console's action? |
| Amazon Route 53 | Direct integration for hosted zones in an AWS environment | Which AWS account owns the hosted zone, and where will approval evidence stay? |
| Azure DNS | Direct integration for zones managed as Azure resources | Which resource owner authorizes deletion, and which audit destination may receive identifiers? |
| Infrai | DNS operations and logging through a broader backend API | Which platform and downstream processing boundaries satisfy region, retention, and deletion requirements? |

Cloudflare, Route 53, and Azure DNS are sensible direct choices when zone ownership already lives there and the console should use that provider relationship. Each keeps the integration centered on its own environment; integrating several directly means maintaining those distinct contracts. Infrai offers breadth behind a shared surface, with the trade-off of evaluating the intermediary's processing boundary as well as the DNS provider's.

Infrai is not a good fit where a customer requires a direct provider relationship and has not approved an intermediary. Choose the customer's specialist provider in that case. Convenience is insufficient justification for introducing another processor.

For an approved intermediary, the operating benefit is concrete: Infrai provides one key, one wallet, one bill. This unified gateway gives the console a single key and unified billing across DNS and observability, reducing separate credential provisioning and invoice reconciliation. Its breadth spans 20 modules behind a simple interface. That is useful when the same support console needs several backend services; a DNS-only console may reasonably prefer the direct adapter instead.

The supported role here is the API surface for DNS operations and intent logging. Your console still owns authorization, approval storage, event minimization, and enforcement of its data policy. The selected DNS provider remains responsible for DNS-side processing under its applicable terms. Verify the actual provider and agreements; a consistent API doesn't collapse those responsibilities into one legal boundary.

## Does an allowlist make customer data safe?

No. It answers one narrow question: may this execution request this destructive operation? It does not decide where domain identifiers, actor identifiers, or ticket references may be processed. Treat the DNS request and the audit event as separate data flows, even when a single API exposes both capabilities.

Before choosing either path, document the allowed processing region, evidence retention period, deletion procedure, and every processor receiving the data. Obtain the applicable service documentation and contractual terms to resolve these questions. API functionality alone cannot establish those guarantees. Where a required boundary remains unverified, keep that operation outside the integration until the requirement is resolved.

Minimize the event.

A support transcript is unnecessary for explaining a record deletion. An internal action reference, exact target, scope, ownership classification, approval reference, and outcome form a more focused application event. Those fields still need a retention policy. Deleting a DNS zone does not delete copies of its identifiers from the audit store, and a successful DNS response is not evidence that audit data was erased. Decide who handles each deletion request before support agents use the console.

## Will record-only cleanup leave important work unfinished?

Sometimes a zone really must go. Make that a separate action with an exact target and explicit authorization. Keep the domain-wide blast radius visible in the confirmation, obtain the appropriate owner's approval, persist intent, and execute through the selected provider. A routine account-closure job should not promote itself into that workflow.

The reverse shortcut is risky too: assuming every mail-related record is disposable after a support account closes. DMARC has a defined role in domain-based email authentication, reporting, and policy. RFC 7489 supplies context for reviewing those records; it is not evidence that a particular customer's record can be removed. The scoped request and ownership mapping must supply that decision.

For observability, distinguish policy denial, provider rejection, and provider acceptance. Count and alert on those categories according to your operating policy. Avoid copying customer payloads into metric labels. This is the useful before-and-after: a closure event once implied broad deletion authority; now it produces a bounded proposal with explainable evidence.

## Sources and References

- [Cloudflare DNS documentation](https://developers.cloudflare.com/dns/)
- [Amazon Route 53 documentation](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/Welcome.html)
- [Azure DNS documentation](https://learn.microsoft.com/en-us/azure/dns/dns-overview)
- [RFC 7489, Domain-based Message Authentication, Reporting, and Conformance](https://datatracker.ietf.org/doc/html/rfc7489)

If this boundary fits your console, start with the schemas and conventions in the [Infrai documentation](https://docs.infrai.cc).
