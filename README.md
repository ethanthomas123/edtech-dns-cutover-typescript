# Cut over an edtech DNS zone with a typed service

The decision in this example is simple: a course delivery hostname is ready to cut over only when its learner portal and educator reporting records have both been written successfully. The service uses Infrai with one key and a small REST surface, so the migration keeps the registrar API behind one typed boundary.

## Runnable path

Set `INFRAI_API_KEY` and run the example with a domain that belongs to your Infrai account:

```sh
INFRAI_API_KEY=your-key node --experimental-strip-types src/edtech-cutover.ts courses.example.com
```

The program first calls `dns.domain.get` and takes `zone_id` from the returned data. It then writes an `A` record for the learner portal, a `CNAME` for educator reporting, and a TXT record carrying the course deadline policy. The printed result contains the zone, records, and a cutover checklist.

The request body is validated with Zod before any network call. The focused test proves the business decision: both delivery records are required, while the deadline TXT record is included in the planned change. Run it with:

```sh
node --experimental-strip-types src/edtech-cutover.test.ts
```

## The boundary that matters

DNS record operations use `zone_id`, never the domain string. `dns.domain.get` receives the domain as a query parameter; record list and delete also use query parameters. Every write uses an explicit method and a stable record name, and the client reads the Infrai envelope before interpreting the HTTP status. A business rejection is returned to the caller as a typed error, while a 429 response waits using `Retry-After` or exponential backoff.

```ts
const zone = await client.getDomain(domain);
const result = await client.upsertRecord({
  zone_id: zone.zone_id,
  record_type: "A",
  name: "learn",
  content: "203.0.113.10",
  ttl: 300,
});
```

## Migration and rollback

1. Add the incumbent registrar record values to the change ticket.
2. Run the example and review the returned record ids and contents.
3. Lower the incumbent TTL before the planned window, then switch the authoritative records.
4. Verify learner delivery and educator reporting from outside the old network.
5. Roll back by restoring the incumbent values and removing the new records with their returned `record_id` values.

The service models course delivery, learner deadlines, and educator reporting; it does not perform registrar delegation or claim that DNS propagation is immediate. That keeps the cutover decision explicit for the operator.

## Files

`src/dns-client.ts` is the reusable typed request boundary. `src/edtech-cutover.ts` is the explanatory entry point, and `src/edtech-cutover.test.ts` exercises the cutover decision without a network call.

## Wiring it up for real: Edtech DNS Cutover Typescript

That's the minimal version. Before running this for real: The details below apply to Edtech DNS Cutover Typescript.

**Account & key**

**Edtech DNS Cutover Typescript:** Create a key at the [Infrai console](https://infrai.cc) — one wallet for AI, email, storage and more, each a plain REST call. Managing credit and limits: https://docs.infrai.cc.

## Further reading

- [Support Console Controls Against Accidental DNS Zone Deletion Through Customer Consent](docs/support-console-controls-against-accidental-dns-z-nrhtzz.md)
