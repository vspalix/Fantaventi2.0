// Una schermata, costruendosi, richiede più volte la stessa riga (le regole della lega, le
// giornate, i voti). Dentro `withReadMemo` la stessa lettura va al database una volta sola.
// Vale per una richiesta sola: niente passa da una visita all'altra o da un utente all'altro.
// Qualunque scrittura svuota tutto, così dopo un salvataggio si rilegge il dato nuovo.
import { AsyncLocalStorage } from "node:async_hooks";

type Stored = { status: number; statusText: string; headers: [string, string][]; body: ArrayBuffer };
type Memo = Map<string, Promise<Stored>>;

const scope = new AsyncLocalStorage<Memo>();

/** Risposte che per definizione non hanno un contenuto. */
const NO_BODY = new Set([101, 204, 205, 304]);

/** Le letture fatte da `run` si ricordano fino alla sua fine. Dentro un'altra, usa quella di fuori. */
export function withReadMemo<T>(run: () => Promise<T>): Promise<T> {
  return scope.getStore() ? run() : scope.run(new Map(), run);
}

async function keep(response: Response): Promise<Stored> {
  return {
    status: response.status,
    statusText: response.statusText,
    headers: [...response.headers],
    body: await response.arrayBuffer(),
  };
}

function replay(stored: Stored) {
  const empty = NO_BODY.has(stored.status) || stored.body.byteLength === 0;
  return new Response(empty ? null : stored.body.slice(0), {
    status: stored.status,
    statusText: stored.statusText,
    headers: stored.headers,
  });
}

/** Passaggio obbligato delle richieste al database: fuori da `withReadMemo` non cambia niente. */
export async function throughReadMemo(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  send: () => Promise<Response>,
): Promise<Response> {
  const memo = scope.getStore();
  if (!memo) return send();
  const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    // Una lettura partita durante la scrittura potrebbe avere il dato vecchio: si svuota prima e dopo.
    memo.clear();
    try {
      return await send();
    } finally {
      memo.clear();
    }
  }
  const url = input instanceof Request ? input.url : String(input);
  // Le intestazioni contano: la stessa pagina di righe si distingue anche da lì.
  const headers = [...new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))]
    .map(([name, value]) => `${name}:${value}`)
    .join("\n");
  const key = `${method} ${url}\n${headers}`;
  let pending = memo.get(key);
  if (!pending) {
    pending = send().then(keep);
    memo.set(key, pending);
    const mine = pending;
    // Un errore non si ricorda: chi riprova legge di nuovo. L'errore arriva comunque a chi aspetta.
    const drop = () => {
      if (memo.get(key) === mine) memo.delete(key);
    };
    mine.then((stored) => { if (stored.status >= 400) drop(); }, drop);
  }
  return replay(await pending);
}
