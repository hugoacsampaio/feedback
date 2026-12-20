# Feedback — a button you drop on any app

<!--
front-matter
slot: CONSTRAINTS
reader: a session checking what v1 promised
cadence: rarely: it is the original brief
last-reviewed: 2026-12-20
-->

## What this is

A small service that lets someone using one of my apps tap a button, say what is
wrong, and have it land in a list I can work through.

One service, many apps. Every report says which app it came from and who sent it.
I build several things; I do not want a bug tracker per thing, and I do not want
to hear about problems only when somebody remembers to mention them in
conversation.

**Two moving parts:**

1. A **Cloudflare Worker + D1** that receives reports and stores them.
2. A **one-line embed** that puts a button in the corner of any app.

That is the whole product. If it grows a third part, ask whether it should.

## Who it is for

- **The people using my apps** — small private sites used by non-technical people, on phones. The
  button has to be obvious, the form has to be one field, and sending has to feel
  like it worked.
- **Me** — I triage from a CLI, fix things, and report back what shipped.

The first consumer is **Example App** (`the example-app repo`), a
small private site behind Cloudflare Access. It is a *consumer*, not the
owner: nothing about this service should assume that app.

## Decisions already taken

Settled before this repo existed. Revisit any of them if you find a real reason —
but know that they were chosen deliberately.

1. **A standalone service in its own repo**, not a feature inside an app.
   Reusable from day one is the entire point.
2. **A report carries** what the person typed, plus page URL, app id, their email,
   browser, viewport and the app's build id. **No screenshots** — they need blob
   storage, and a screenshot of an itinerary contains booking references.
3. **Triage is a CLI**, `npm run bugs`. No admin UI: it is one more surface to
   build and to keep secure, and a list is a query.
4. **Named `feedback`**, at `feedback.<account>.workers.dev`. Wider than "bugs"
   on purpose — most of what people actually send is "this is confusing" or "could
   it also…", and a button labelled Bug collects only the first kind.
5. **Public since 2026-12-20.** Originally planned to stay private until the embed's
   interface settled, because an embeddable script carries a security expectation.
   See `DECISIONS.md`, 2026-12-20, for the reversal.

## Shape

**The Worker**

- `POST /report` — takes a report. Public by necessity, so it needs a per-app key
  and rate limiting.
- `GET /reports` — lists them, behind a bearer token. Filterable by app and
  status.
- `PATCH /reports/:id` — status changes: triaged, fixed, wontfix.
- `GET /embed.js` — the client, served from the same origin so there is one thing
  to deploy.

**D1**, not KV: "every open report for app X, newest first" is a query.

**The embed**, which is the whole public API:

```html
<script src="https://feedback.<account>.workers.dev/embed.js" data-app="example-app" defer></script>
```

It injects a button and a modal. **Nothing else changes in the host app.** That
constraint is real: Example App is a static site with no backend, and this must
not give it one.

## The identity problem — verify this first

The reporter's identity should come from Cloudflare Access, so nobody has to type
their name and nobody can be confused about who reported what.

The catch: **the Access JWT lives on the app's origin.** A cross-origin POST from
`example-app…workers.dev` to `feedback…workers.dev` will not carry it. The
alternative — giving each app a backend to proxy through — is exactly what
constraint above forbids.

**The intended answer:** the embed fetches `/cdn-cgi/access/get-identity`
**same-origin** on the host app, and includes the email in the payload.

Probed on 2026-08-20 against Example App: that endpoint answers `400` rather
than redirecting to login, which means Access handles it and it should return
identity JSON in a real session.

> **Do this before writing anything else:** open Example App in a browser where
> you are signed in, hit `/cdn-cgi/access/get-identity`, and see what comes back.
> The whole identity design rests on it, and the fallback is different work.

**If it does not return an email**, fall back to an optional name field in the
modal. Apps not behind Access fall back to anonymous regardless — this service
must work for a public app too.

**Self-reported identity can be spoofed**, since the client supplies it. For a
small private bug tracker that is fine. It is worth writing down rather than implying
otherwise, and worth revisiting if this is ever used somewhere that matters.

## Privacy — the constraint that outranks the others

Example App's brief says nothing should phone home. A feedback button phones
home by definition, and that exception was taken deliberately: it fires only when
a person taps it.

But **a report carries the page URL — which contains a trip slug — and whatever
the person typed, which could be any part of an itinerary.** Booking references.
Addresses. Where someone is on a given night.

**The database is therefore as private as the trips**, and is protected on the
same terms:

- No public read path, ever. `GET /reports` requires a token; there is no "share
  this report" link and no public issue tracker.
- No third-party analytics, error reporting, or logging service in the Worker.
- The repo is public (DECISIONS.md, 2026-12-20), so it holds no hostnames of a private deployment, no account ids
  and no allowlists; `scripts/check-private.mjs` enforces the generic part.

## Abuse

A public `POST` endpoint invites spam. **A per-app key plus Cloudflare rate
limiting to start.** Turnstile is the escalation if it is ever actually abused,
not the opening move — a bot check in front of a button a non-technical person is trying
to press has a cost of its own.

## What "done" looks like for v1

- A person on a phone can tap the button in Example App, type a
  sentence, send it, and see that it worked.
- The report lands with their email attached.
- `npm run bugs` lists it, and can mark it fixed.
- A report filed from a second app id is clearly separate.
- `GET /reports` refuses without the token.

## Deliberately not in v1

Screenshots. Console-error capture. Email notifications. A web admin UI. Attaching
reports to git commits. Any of these might earn their way in later; none of them
is needed to find out whether people use the button at all.

> **2026-09-13 — one of these earned its way in, and not as written.** Being told
> a report arrived shipped as M15. It is not email: sending needs SPF and DKIM on
> a zone the sender controls, and the service uses its workers.dev URL with no custom domain. It is a
> GitHub issue carrying counts, plus `npm run nag`. The rest of this list stands.
> See `TODO.md` and `DECISIONS.md`. This paragraph above is left as written.
