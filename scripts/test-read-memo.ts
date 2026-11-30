// Velocità senza dati vecchi: la stessa lettura va al database una volta sola dentro una
// richiesta, mai tra richieste diverse, e dopo un salvataggio si rilegge. Nessuna rete.
import { pathToFileURL } from "node:url";
import { forgetRemembered, recall, remember } from "@/lib/client-memory";
import { early } from "@/lib/server/early";
import { throughReadMemo, withReadMemo } from "@/lib/server/read-memo";

export async function runReadMemoChecks() {
  const failures: string[] = [];
  let total = 0;
  const check = (name: string, ok: boolean, detail = "") => {
    total += 1;
    if (!ok) failures.push(detail ? `${name}: ${detail}` : name);
  };

  let sent = 0;
  let status = 200;
  const send = async () => {
    sent += 1;
    return new Response(status === 204 ? null : JSON.stringify({ giro: sent }), { status, headers: { "content-range": "0-0/7" } });
  };
  const url = "http://finto.invalid/rest/v1/private_leagues?id=eq.1";
  const read = (init?: RequestInit, address = url) => throughReadMemo(address, init, send);
  const turn = async (response: Promise<Response>) => ((await (await response).json()) as { giro: number }).giro;

  sent = 0;
  await read();
  await read();
  check("Fuori da una schermata ogni lettura va al database", sent === 2, String(sent));

  sent = 0;
  await withReadMemo(async () => {
    const [first, second] = await Promise.all([turn(read()), turn(read())]);
    const third = await turn(read());
    check("Dentro una schermata la stessa lettura parte una volta sola", sent === 1 && first === 1 && second === 1 && third === 1, `${sent} ${first} ${second} ${third}`);
    check("Anche le intestazioni della risposta tornano uguali", (await read()).headers.get("content-range") === "0-0/7");
    await read(undefined, `${url}&altro=1`);
    await read({ headers: { Range: "1000-1999" } });
    await read({ method: "HEAD" });
    check("Indirizzo, pagina o metodo diversi sono letture diverse", sent === 4, String(sent));
    await read({ method: "PATCH", body: "{}" });
    const after = await turn(read());
    check("Dopo un salvataggio si rilegge il dato nuovo", sent === 6 && after === 6, `${sent} ${after}`);
    await withReadMemo(async () => {
      await read();
    });
    check("Una schermata dentro l'altra condivide le letture", sent === 6, String(sent));
  });

  sent = 0;
  await Promise.all([withReadMemo(async () => { await read(); await read(); }), withReadMemo(async () => { await read(); })]);
  check("Due richieste insieme non si passano i dati", sent === 2, String(sent));
  await withReadMemo(async () => { await read(); });
  check("La richiesta dopo rilegge tutto", sent === 3, String(sent));

  sent = 0;
  await withReadMemo(async () => {
    status = 503;
    const failed = await read();
    status = 200;
    const again = await read();
    check("Un errore non resta in memoria", failed.status === 503 && again.status === 200 && sent === 2, `${failed.status} ${again.status} ${sent}`);
    status = 204;
    const empty = await read(undefined, `${url}&vuoto=1`);
    check("Una risposta senza contenuto resta valida", empty.status === 204 && (await empty.text()) === "");
    status = 200;
  });

  let calls = 0;
  const broken = async () => {
    calls += 1;
    throw new Error("rete");
  };
  await withReadMemo(async () => {
    const first = await throughReadMemo(url, undefined, broken).then(() => "", (error: Error) => error.message);
    const second = await throughReadMemo(url, undefined, broken).then(() => "", (error: Error) => error.message);
    check("Se la rete cade l'errore arriva, e si può riprovare", first === "rete" && second === "rete" && calls === 2, `${first} ${calls}`);
  });

  const late = early(Promise.reject(new Error("letta prima")));
  await new Promise((resolve) => setTimeout(resolve, 5));
  check("Una lettura partita in anticipo non perde il suo errore", await late.then(() => false, (error: Error) => error.message === "letta prima"));

  forgetRemembered();
  for (let index = 0; index < 61; index += 1) remember(`k${index}`, index);
  check("Sul dispositivo si tengono solo le ultime schermate", recall("k0") === null && recall<number>("k60") === 60 && recall<number>("k1") === 1);
  forgetRemembered();
  check("Al cambio utente non resta niente", recall("k60") === null);

  return { total, passed: total - failures.length, failures };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void runReadMemoChecks().then((result) => {
    console.log(`${result.failures.length === 0 ? "PASSED" : "FAILED"} ${result.passed}/${result.total}`);
    for (const failure of result.failures) console.log(`- ${failure}`);
    process.exit(result.failures.length === 0 ? 0 : 1);
  });
}
