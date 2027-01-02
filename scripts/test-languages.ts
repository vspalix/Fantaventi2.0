// Le due lingue: la scelta giusta per ogni persona, nessun testo rimasto solo in italiano nelle schermate già
// tradotte, nessun messaggio del server senza inglese. Chi traduce una schermata la aggiunge a SCREENS.
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import { chooseLanguage, deviceLanguage, translator } from "@/lib/i18n/language";
import { hasEnglish, messageIn } from "@/lib/i18n/messages";
import { gameFaqMarkdown } from "@/lib/faq";
import { parseRegulation } from "@/lib/rules/regulation-blocks";
import { gameRegulationMarkdown } from "@/lib/survivor/regulation";
import { cleanRegistration } from "@/lib/registration";
import { pathName } from "@/lib/survivor/labels";
import { LAST_REBUY_TURN, rebuyProblem } from "@/lib/survivor/rules";
import { untilText } from "@/lib/survivor/when";

/** Schermate già in due lingue. */
const SCREENS = [
  "app/error.tsx",
  "app/giochi/page.tsx",
  "app/not-found.tsx",
  "app/page.tsx",
  "app/privacy/page.tsx",
  "app/termini/page.tsx",
  "components/AnnounceModal.tsx",
  "components/InboxBell.tsx",
  "components/MaintenanceBanner.tsx",
  "components/TelegramGroupCard.tsx",
  "components/games/GameCard.tsx",
  "components/games/GameChooser.tsx",
  "components/games/GameFaqPage.tsx",
  "components/games/GameRegulationPage.tsx",
  "components/rules/RegulationReader.tsx",
  "components/serie-a/MatchDays.tsx",
  "components/survivor/Ambassador.tsx",
  "components/survivor/Countdown.tsx",
  "components/survivor/GameInfo.tsx",
  "components/survivor/NameGate.tsx",
  "components/survivor/PayCard.tsx",
  "components/survivor/PlayerPage.tsx",
  "components/survivor/PronosticoCard.tsx",
  "components/survivor/SurvivorBoard.tsx",
  "components/survivor/SurvivorGame.tsx",
  "components/survivor/SurvivorPlayers.tsx",
  "components/survivor/SurvivorSections.tsx",
  "components/survivor/SurvivorStats.tsx",
  "app/accesso/page.tsx",
  "app/accesso/nuova-password/page.tsx",
  "components/LegalLinks.tsx",
  "components/account/LanguageCard.tsx",
  "components/auth/AuthForm.tsx",
  "components/auth/NewPasswordForm.tsx",
];
/** File del server i cui messaggi arrivano a quelle schermate. */
const MESSAGES = [
  "app/api/survivor/route.ts",
  "lib/survivor/engine.ts",
  "lib/survivor/rules.ts",
  "lib/registration.ts",
  "lib/moderation.ts",
  "lib/server/error-text.ts",
  "lib/server/player-name.ts",
  "lib/server/register-account.ts",
  "lib/server/session.ts",
  "app/api/account/language/route.ts",
];
/** File con messaggi anche per l'admin, che restano in italiano: si guardano solo le funzioni usate da chi gioca. */
const PLAYER_FUNCTIONS: Record<string, string[]> = {
  "lib/server/survivor/service.ts": ["enterTournament", "claimPayment", "claimRebuy", "addSecondPath", "writePick", "savePick", "readableCode", "assertShown", "playerPathHistory"],
  "lib/server/survivor/ambassador.ts": ["requestAmbassador", "assertCodeFree"],
  "lib/server/pronostico.ts": ["saveAnswer"],
};
/** Parole uguali nelle due lingue. */
const SAME = new Set([
  "Email", "Password", "Privacy", "Username", "Kickoff Community", "FAQ", "Telegram", "Logo", "Coming soon", "ok",
  "Survivor", "FantaVenti", "Player Survivor", "Ambassador", "MARCOBAR", "MARIOROSSI-1",
]);
const VISIBLE_ATTRIBUTES = new Set(["alt", "aria-label", "placeholder", "title"]);
/** Chiamate che mettono un testo a schermo. */
const SHOWING = new Set(["setError", "setNotice", "readableError", "pushToast"]);
/** Tra queste, quelle in cui il testo è il secondo valore. */
const SECOND = new Set(["readableError", "pushToast"]);

function parse(file: string) {
  return ts.createSourceFile(file, readFileSync(path.join(process.cwd(), file), "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
}

/** I testi visibili scritti senza passare da t(). */
function untranslated(source: ts.SourceFile) {
  const found: string[] = [];
  const note = (text: string) => {
    const clean = text.replace(/&\w+;/g, "'").replace(/\s+/g, " ").trim();
    if (/\p{L}{2,}/u.test(clean) && !SAME.has(clean)) found.push(clean);
  };
  /** Un testo dentro un'espressione mostrata, tranne quelli passati a una funzione (t compresa). */
  const shown = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node)) note(node.text);
    else if (ts.isTemplateExpression(node)) note([node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join(" "));
    else if (ts.isConditionalExpression(node)) { shown(node.whenTrue); shown(node.whenFalse); }
    else if (ts.isParenthesizedExpression(node)) shown(node.expression);
    else if (ts.isBinaryExpression(node) && ["||", "??", "&&", "+"].includes(node.operatorToken.getText())) { shown(node.left); shown(node.right); }
  };
  const visit = (node: ts.Node): void => {
    if (ts.isJsxText(node)) note(node.text);
    if (ts.isJsxExpression(node) && node.expression && !ts.isJsxAttribute(node.parent)) shown(node.expression);
    if (ts.isJsxAttribute(node) && VISIBLE_ATTRIBUTES.has(node.name.getText()) && node.initializer) {
      shown(ts.isJsxExpression(node.initializer) && node.initializer.expression ? node.initializer.expression : node.initializer);
    }
    if (ts.isCallExpression(node) && SHOWING.has(node.expression.getText())) {
      node.arguments.forEach((argument, index) => { if (!SECOND.has(node.expression.getText()) || index === 1) shown(argument); });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** Lo scheletro di un regolamento, capitolo per capitolo: quanti punti e righe ha e quali numeri contiene. */
function skeleton(markdown: string) {
  const chapters: string[][] = [[]];
  for (const block of parseRegulation(markdown)) {
    if (block.type === "h2") chapters.push([]);
    const parts = block.type === "ul" || block.type === "ol" ? block.items : block.type === "table" ? block.rows.map((row) => row.join(" ")) : [block.text];
    chapters[chapters.length - 1].push(`${block.type}:${parts.map((part) => (part.match(/\d+/g) ?? []).sort().join(",")).join("/")}`);
  }
  // Prima del primo capitolo l'inglese ha una riga in più: «in caso di dubbi vale l'italiano».
  return chapters.slice(1).map((chapter) => chapter.join(" "));
}

/** I messaggi per chi usa l'app: frasi intere, con la maiuscola e il punto. */
function serverMessages(source: ts.Node) {
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node) && /^\p{Lu}.* .*\.$/u.test(node.text)) found.push(node.text);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** Messaggi che non arrivano alle schermate tradotte. */
const ELSEWHERE = /immagin|PNG|Errore senza dettaglio|pagina di errore|^Operazione non riuscita\.$/i;

export function runLanguageChecks() {
  const failures: string[] = [];
  let total = 0;
  const check = (name: string, ok: boolean, detail = "") => {
    total += 1;
    if (!ok) failures.push(detail ? `${name}: ${detail}` : name);
  };

  check("Telefono in italiano", deviceLanguage("it-IT,it;q=0.9,en-US;q=0.8") === "it");
  check("Telefono in inglese, anche se capisce l'italiano", deviceLanguage("en-GB,en;q=0.9,it;q=0.8") === "en");
  check("Telefono in un'altra lingua: inglese", deviceLanguage("es-ES,es;q=0.9") === "en");
  check("Conta la preferenza, non l'ordine", deviceLanguage("en;q=0.5,it;q=0.9") === "it");
  check("Chi non dice la lingua vede l'italiano", deviceLanguage(null) === "it" && deviceLanguage("") === "it" && deviceLanguage("*") === "it");

  check("Chi era già iscritto resta in italiano anche col telefono in inglese", chooseLanguage({ signedIn: true, header: "en-GB" }) === "it");
  check("La scelta dell'account vale su ogni telefono", chooseLanguage({ signedIn: true, account: "en", cookie: "it", header: "it-IT" }) === "en");
  check("Prima di entrare vale la scelta fatta sulla pagina", chooseLanguage({ signedIn: false, cookie: "it", header: "en-GB" }) === "it");
  check("Una lingua sconosciuta non si usa", chooseLanguage({ signedIn: true, account: "xx", cookie: "zz" }) === "it");

  const basic = { username: "Mister_7", firstName: "Anna", lastName: "Rossi", email: "a@prova.test", emailConfirm: "a@prova.test", password: "password-lunga", acceptRules: true };
  check("La lingua scelta si salva con l'account", cleanRegistration({ ...basic, language: "en" }).language === "en");
  check("Una lingua non valida diventa italiano", cleanRegistration({ ...basic, language: "xx" }).language === "it" && cleanRegistration(basic).language === "it");

  const mistakes = [
    { username: "a b" }, { username: "stronzo" }, { email: "no" }, { emailConfirm: "" }, { emailConfirm: "b@prova.test" }, { password: "corta" },
    { passwordConfirm: "altra-password" }, { firstName: "A" }, { lastName: "B" }, { firstName: "" }, { phone: "12" }, { acceptRules: false },
  ];
  for (const mistake of mistakes) {
    let message = "";
    try { cleanRegistration({ ...basic, ...mistake }); } catch (error) { message = (error as Error).message; }
    check(`Registrazione, errore in inglese per ${JSON.stringify(mistake)}`, message !== "" && messageIn("en", message) !== message && messageIn("it", message) === message, message || "nessun errore");
  }

  // Chi cambia una regola in italiano deve cambiarla anche in inglese.
  for (const competition of ["serie-a", "premier"] as const) {
    for (const [name, text] of [["Regolamento", gameRegulationMarkdown], ["FAQ", gameFaqMarkdown]] as const) {
      const italian = skeleton(text(competition));
      const english = skeleton(text(competition, "en"));
      const different = italian.findIndex((chapter, index) => chapter !== english[index]);
      check(`${name} ${competition}: inglese e italiano hanno gli stessi punti e gli stessi numeri`, italian.length > 5 && italian.length === english.length && different === -1, `capitolo ${different + 1}: ${italian[different]} / ${english[different]}`);
    }
  }
  check("Il regolamento inglese dice che vale l'italiano", gameRegulationMarkdown("serie-a", "en").includes("the Italian version applies"));

  for (const file of SCREENS) {
    const left = untranslated(parse(file));
    check(`${file}: tutti i testi in due lingue`, left.length === 0, left.join(" | "));
  }
  for (const file of MESSAGES) {
    const left = serverMessages(parse(file)).filter((message) => !ELSEWHERE.test(message) && !hasEnglish(message));
    check(`${file}: tutti i messaggi hanno l'inglese`, left.length === 0, left.join(" | "));
  }
  for (const [file, names] of Object.entries(PLAYER_FUNCTIONS)) {
    const bodies = parse(file).statements.filter((item): item is ts.FunctionDeclaration => ts.isFunctionDeclaration(item) && names.includes(item.name?.text ?? ""));
    check(`${file}: le funzioni da controllare ci sono tutte`, bodies.length === names.length, bodies.map((item) => item.name?.text).join(", "));
    const left = bodies.flatMap(serverMessages).filter((message) => !hasEnglish(message));
    check(`${file}: i messaggi per chi gioca hanno l'inglese`, left.length === 0, left.join(" | "));
  }
  // I messaggi composti con un numero o un nome, scritti come escono davvero.
  const rebuy = { excluded: false, pathAlive: false, pastRebuys: [], now: 0, nextDeadline: 1 };
  const composed = [
    rebuyProblem({ ...rebuy, eliminatedTurn: LAST_REBUY_TURN + 1 }),
    rebuyProblem({ ...rebuy, eliminatedTurn: LAST_REBUY_TURN, pastRebuys: [LAST_REBUY_TURN - 1] }),
    "Survivor non è ancora aperto.",
    "Il gioco bonus è per chi partecipa a Survivor: iscriviti e premi «Ho pagato».",
  ];
  check("I messaggi composti hanno l'inglese", composed.every((message) => message !== null && hasEnglish(message)), composed.filter((message) => message === null || !hasEnglish(message)).join(" | "));
  check("Scadenza in inglese", untilText(Date.UTC(2027, 0, 15, 17, 30), Date.UTC(2027, 0, 15, 8), "en") === "18:30 today (Italian time)", untilText(Date.UTC(2027, 0, 15, 17, 30), Date.UTC(2027, 0, 15, 8), "en"));
  check("Il percorso cambia nome solo a schermo", pathName("Percorso 2 · referral", translator("en")) === "Entry 2 · referral" && pathName("Percorso 2", translator("it")) === "Percorso 2");

  // La prova deve saper trovare un testo dimenticato, altrimenti non protegge.
  const sample = ts.createSourceFile("x.tsx", 'const a = <p title="Ciao a tutti">Testo {ok ? "Salva" : t("Invia", "Send")}</p>; setError("Non va");', ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  check("Un testo dimenticato viene trovato", untranslated(sample).sort().join("|") === "Ciao a tutti|Non va|Salva|Testo", untranslated(sample).join("|"));

  return { passed: total - failures.length, total, failures };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = runLanguageChecks();
  for (const failure of result.failures) console.log(`- ${failure}`);
  console.log(`Italiano e inglese: ${result.passed}/${result.total}`);
  if (result.failures.length > 0) process.exit(1);
}
