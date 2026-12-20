/**
 * Feedback — the embed.
 *
 * This runs in someone else's page. It has its own tsconfig (DOM types, no
 * Workers types), its own byte budget enforced by `scripts/check-embed.ts`, and
 * it must never import from `src/lib/` — see DECISIONS.md, 2026-08-20.
 *
 * The whole public API is the tag:
 *
 *   <script src="…/embed.js" data-app="example-app" defer></script>
 *
 * and optionally `data-build`. Nothing else: no configuration attributes, no
 * global, no callbacks. The smallest interface is the one that stays stable,
 * since every host page depends on it.
 */

// Read first, at top level: `document.currentScript` is null by the time any
// callback runs, and it is the only way to find both the app id and the origin
// to report to.
const script = document.currentScript as HTMLScriptElement | null;

/** The slug shape `isValidAppId` enforces server-side, restated rather than
 * imported: crossing from the browser bundle into `src/lib/` is deliberately
 * impossible, and a wrong value here only costs a button that does not appear. */
const APP_ID = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;

/** Matches `LIMITS.body` in `src/lib/schema.ts`. Checked in bytes, not
 * characters: a message of emoji is four bytes a glyph, and a `maxlength` in
 * characters would let one through at four times its apparent size — refused by
 * the server after somebody pressed send, which is the worst possible moment. */
const MAX_BODY_BYTES = 4096;

/** An app not behind Access answers this with a 404 or a login redirect. Either
 * way the modal must be usable immediately, so the wait is short and the result
 * is "anonymous". */
const IDENTITY_TIMEOUT_MS = 1500;

const CSS = `
:host{all:initial;color-scheme:light dark}
/* The margin reset has to spare <dialog>: showModal() centres it with the
   user-agent's own \`margin:auto\`, and zeroing that pins the modal to the
   top-left corner. Found by opening it in a browser, not by a test. */
*{box-sizing:border-box;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
h2,p,label,div{margin:0}
.fab{position:fixed;z-index:2147483000;right:max(16px,env(safe-area-inset-right));bottom:max(16px,env(safe-area-inset-bottom));display:grid;place-items:center;width:48px;height:48px;padding:0;border:0;border-radius:50%;background:#1f2937;color:#fff;cursor:pointer;box-shadow:0 2px 10px rgb(0 0 0/.35);transition:transform .15s ease}
.fab:hover{transform:scale(1.06)}
.fab:focus-visible{outline:3px solid #2563eb;outline-offset:3px}
dialog{margin:auto;width:min(92vw,26rem);max-height:80dvh;padding:1.25rem;border:0;border-radius:14px;background:#fff;color:#111827;box-shadow:0 10px 40px rgb(0 0 0/.3)}
dialog::backdrop{background:rgb(0 0 0/.45)}
h2{font-size:1.05rem;line-height:1.3}
label{display:block;margin:.75rem 0 .35rem;font-size:.9rem;color:#4b5563}
textarea{width:100%;min-height:7rem;padding:.6rem;font-size:1rem;border:1px solid #9ca3af;border-radius:8px;background:#fff;color:inherit;resize:vertical}
textarea:focus-visible{outline:2px solid #2563eb;outline-offset:1px}
.msg{min-height:1.25rem;margin-top:.5rem;font-size:.875rem;color:#b91c1c}
.row{display:flex;gap:.5rem;justify-content:flex-end;margin-top:.75rem}
button.act{min-height:44px;padding:0 1rem;font-size:1rem;border:0;border-radius:8px;background:#1f2937;color:#fff;cursor:pointer}
button.ghost{background:transparent;color:#4b5563;border:1px solid #9ca3af}
button.act:disabled{opacity:.6;cursor:default}
button.act:focus-visible{outline:3px solid #2563eb;outline-offset:2px}
p{margin-top:.5rem;font-size:.9rem;color:#4b5563}
@media(prefers-color-scheme:dark){
dialog{background:#111827;color:#f3f4f6}
label,p,button.ghost{color:#d1d5db}
textarea{background:#1f2937;color:#f3f4f6;border-color:#6b7280}
.fab{background:#f3f4f6;color:#111827}
.msg{color:#fca5a5}
}
@media(prefers-reduced-motion:reduce){.fab{transition:none}}
`;

/**
 * What the modal says, per kind.
 *
 * The tag a host page ships is unchanged — example-app needs no edit and
 * gets `bug`, which is what it has always sent. A host that wants another kind
 * puts `data-feedback-kind` on a control of its own, and the delegated
 * listener in `mount` picks it up; placement is the host's decision, because
 * an embed cannot guess where a "suggest a place" button belongs on a page it
 * has never seen.
 */
type Kind = 'bug' | 'recommend' | 'praise' | 'complaint';

const COPY: Record<Kind, [string, string]> = {
  bug: ['Something wrong, or missing?', 'Tell me what happened. It comes straight to me.'],
  recommend: ['Somewhere we should add?', "What is it, and why is it worth someone's time?"],
  praise: ['Something you loved?', 'Tell me what worked — it helps me know what to keep.'],
  complaint: ['Something not worth it?', "Tell me what disappointed. I'd rather know."],
};

const isKind = (v: string | null): v is Kind => v !== null && v in COPY;

const HTML = `
<button class="fab" type="button" aria-label="Send feedback" aria-haspopup="dialog">
<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9.9 9.9 0 0 1-4.3-.9L3 21l1.9-4.3A8.4 8.4 0 0 1 3 11.5 8.4 8.4 0 0 1 12 3a8.4 8.4 0 0 1 9 8.5Z"/></svg>
</button>
<dialog aria-labelledby="ttl">
<div id="ask">
<h2 id="ttl">Something wrong, or missing?</h2>
<label for="txt">Tell me what happened. It comes straight to me.</label>
<textarea id="txt"></textarea>
<div class="msg" role="status"></div>
<div class="row">
<button type="button" class="act ghost" id="cancel">Cancel</button>
<button type="button" class="act" id="send">Send</button>
</div>
</div>
<div id="done" hidden>
<h2 tabindex="-1">Sent — thank you.</h2>
<p>It's with me now.</p>
<div class="row"><button type="button" class="act" id="close">Close</button></div>
</div>
</dialog>
`;

/** The origin to report to is the one this script was served from. Nothing is
 * baked in, so the same bundle works from localhost and from production — and
 * no deployment's hostname is committed to the repo. */
function serviceOrigin(src: string): string | null {
  try {
    const url = new URL(src, location.href);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : null;
  } catch {
    return null;
  }
}

/**
 * Every reason not to render, in one place. A browser without `<dialog>` or
 * shadow DOM gets nothing at all rather than a button that opens a broken box:
 * missing data disappears, it never renders an empty box.
 */
function refuse(app: string | undefined, origin: string | null): boolean {
  return (
    typeof app !== 'string' ||
    !APP_ID.test(app) ||
    origin === null ||
    typeof Element.prototype.attachShadow !== 'function' ||
    typeof window.HTMLDialogElement !== 'function' ||
    typeof HTMLDialogElement.prototype.showModal !== 'function'
  );
}

function pick<T extends Element>(root: ShadowRoot, selector: string): T {
  const found = root.querySelector<T>(selector);
  // Thrown into `mount`'s catch, which takes the whole embed back off the page.
  if (found === null) throw new Error(selector);
  return found;
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

let identity: Promise<string | null> | null = null;

/**
 * The reporter's email, from Cloudflare Access, fetched **when the modal opens
 * and never on page load**. The privacy exception this whole service rests on is
 * that it phones home only when a person taps the button; a fetch on every page
 * view would quietly cancel that.
 *
 * Only `email` leaves the page. The response also carries IP, account id, user
 * UUID, geo and device posture, none of which belongs in a database of what
 * people typed about their trips. And `auth_status` reads "NONE" inside a
 * perfectly valid session — branching on it would send every report anonymously
 * while appearing to work. See DECISIONS.md, 2026-08-20.
 */
async function fetchEmail(): Promise<string | null> {
  try {
    const response = await fetch('/cdn-cgi/access/get-identity', {
      credentials: 'same-origin',
      signal: AbortSignal.timeout(IDENTITY_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { email?: unknown } | null;
    const email = data?.email;
    return typeof email === 'string' && email !== '' ? email : null;
  } catch {
    return null;
  }
}

function mount(app: string, build: string | undefined, origin: string): void {
  // A second copy of the tag, or a re-injection by a router. Checked here rather
  // than at script execution: two tags in <head> both run before either has
  // mounted anything, so a check up there sees nothing and lets both through.
  if (document.querySelector('[data-feedback-embed]') !== null) return;

  const host = document.createElement('div');
  host.setAttribute('data-feedback-embed', app);

  try {
    const root = host.attachShadow({ mode: 'open' });

    // A constructed stylesheet is not inline CSS, so a host app with a strict
    // `style-src` still gets a styled button. The <style> node is the fallback
    // for browsers without one.
    if ('adoptedStyleSheets' in root && typeof CSSStyleSheet === 'function') {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(CSS);
      root.adoptedStyleSheets = [sheet];
    } else {
      const style = document.createElement('style');
      style.textContent = CSS;
      root.append(style);
    }

    // A fixed template with nothing interpolated into it.
    root.innerHTML = HTML;

    const fab = pick<HTMLButtonElement>(root, '.fab');
    const dialog = pick<HTMLDialogElement>(root, 'dialog');
    const ask = pick<HTMLElement>(root, '#ask');
    const done = pick<HTMLElement>(root, '#done');
    const doneTitle = pick<HTMLElement>(root, '#done h2');
    const text = pick<HTMLTextAreaElement>(root, '#txt');
    let current: Kind = 'bug';
    let about: string | null = null;
    const message = pick<HTMLElement>(root, '.msg');
    const sendButton = pick<HTMLButtonElement>(root, '#send');

    const say = (words: string): void => {
      message.textContent = words;
    };

    const title = pick<HTMLElement>(root, '#ttl');
    const label = pick<HTMLElement>(root, 'label');

    const open = (kind: Kind = 'bug', subject: string | null = null): void => {
      current = kind;
      about = subject;
      const [heading, prompt] = COPY[kind];
      title.textContent = heading;
      /* The subject goes in the prompt rather than getting its own element:
         one line of copy is cheaper than a node, and the embed's whole budget
         is 8 KB. */
      label.textContent = subject ? `About ${subject}. ${prompt}` : prompt;
      ask.hidden = false;
      done.hidden = true;
      sendButton.textContent = 'Send';
      say('');
      dialog.showModal();
      text.focus();
      // Warm the email while somebody types, not before they asked for anything.
      identity ??= fetchEmail();
    };

    /* Any control the host page marks, anywhere, now or later — delegated so a
       button rendered after mount still works, and so the host keeps control
       of where these live. */
    document.addEventListener('click', (event) => {
      const target = event.target as Element | null;
      const trigger = target?.closest?.('[data-feedback-kind]');
      if (!trigger) return;
      event.preventDefault();
      const kind = trigger.getAttribute('data-feedback-kind');
      open(isKind(kind) ? kind : 'bug', trigger.getAttribute('data-feedback-subject'));
    });

    /* Revealed only once the embed has actually loaded. A host ships these
       hidden because this script is cross-origin and the service worker never
       caches it — offline, the button would be present
       and dead, which is worse than absent. */
    for (const el of document.querySelectorAll<HTMLElement>('[data-feedback-kind][hidden]')) {
      el.hidden = false;
    }

    const send = async (): Promise<void> => {
      const body = text.value.trim();
      if (body === '') {
        say('Write a sentence first — anything at all.');
        text.focus();
        return;
      }
      if (byteLength(body) > MAX_BODY_BYTES) {
        say('That is longer than I can store. Trim it a little and send again.');
        return;
      }

      say('');
      sendButton.disabled = true;
      sendButton.textContent = 'Sending…';

      try {
        const response = await fetch(`${origin}/report`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            app,
            kind: current,
            subject: about,
            body,
            email: await (identity ??= fetchEmail()),
            pageUrl: location.href,
            userAgent: navigator.userAgent,
            viewport: `${innerWidth}x${innerHeight}`,
            buildId: build,
          }),
        });

        if (response.ok) {
          ask.hidden = true;
          done.hidden = false;
          doneTitle.focus();
          text.value = '';
          return;
        }

        // Every refusal for a registered origin carries CORS headers precisely
        // so this line can quote it — "you have sent a few already, give it a
        // minute" instead of "something went wrong". See src/lib/cors.ts.
        const problem = (await response.json().catch(() => null)) as { error?: unknown } | null;
        say(
          typeof problem?.error === 'string'
            ? `That did not send: ${problem.error}.`
            : 'That did not send. Try again in a moment.',
        );
      } catch {
        say('That did not send — check your connection and try again.');
      } finally {
        // Whatever happened, what they typed is still in the box and the button
        // invites another go. A lost report is one that never gets retyped.
        sendButton.disabled = false;
        sendButton.textContent = done.hidden ? 'Try again' : 'Send';
      }
    };

    fab.addEventListener('click', () => open());
    pick<HTMLButtonElement>(root, '#cancel').addEventListener('click', () => {
      dialog.close();
    });
    pick<HTMLButtonElement>(root, '#close').addEventListener('click', () => {
      dialog.close();
    });
    sendButton.addEventListener('click', () => {
      void send();
    });

    document.body.append(host);
  } catch {
    // Anything at all went wrong building the UI — a page enforcing Trusted
    // Types, a shadow root refused. Leave the page exactly as it was.
    host.remove();
  }
}

const origin = serviceOrigin(script?.src ?? '');
const app = script?.dataset.app;

if (!refuse(app, origin) && app !== undefined && origin !== null) {
  const build = script?.dataset.build;
  if (document.readyState === 'loading') {
    // `defer` in the tag makes this the uncommon path, but a tag added without
    // it would otherwise find no <body> to append to.
    document.addEventListener('DOMContentLoaded', () => {
      mount(app, build, origin);
    });
  } else {
    mount(app, build, origin);
  }
}

export {};
