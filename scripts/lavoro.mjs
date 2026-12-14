// I comandi per lavorare da più PC senza perdere niente: npm run stato | inizia | salva | riprendi.
// Non scrive mai su main, non forza niente e non cambia la configurazione di Git.
import { execFileSync } from "node:child_process";

const BRANCH_NAME = /^(feat|fix|docs|chore|refactor|test)\/[a-z0-9][a-z0-9-]*$/;
/** File che non devono mai finire su GitHub, anche se qualcuno toglie la riga da .gitignore. */
const FORBIDDEN = /(^|\/)(\.env(\..+)?|env\.txt|.*\.(dump|pem|p8|keystore))$/i;

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trimEnd();
}

function stop(message) {
  console.error(message);
  process.exit(1);
}

const current = () => git("branch", "--show-current");
const changes = () => git("status", "--porcelain", "--untracked-files=all").split("\n").filter(Boolean);
const count = (range) => Number(git("rev-list", "--count", range));
const hasRef = (ref) => {
  try {
    git("rev-parse", "--verify", "--quiet", ref);
    return true;
  } catch {
    return false;
  }
};

function fetchOrigin() {
  try {
    git("fetch", "--prune", "origin");
  } catch {
    stop("Non riesco a contattare GitHub. Controlla la rete e l'accesso, poi riprova.");
  }
}

function requireClean() {
  if (changes().length > 0) stop(`Hai modifiche non salvate. Prima: npm run salva "cosa ho fatto"\n${changes().join("\n")}`);
}

function status() {
  fetchOrigin();
  const branch = current() || "(nessun ramo)";
  console.log(`Ramo: ${branch}`);
  const open = changes();
  console.log(open.length === 0 ? "Modifiche non salvate: nessuna" : `Modifiche non salvate: ${open.length}\n${open.join("\n")}`);
  console.log(`Novità di main che qui mancano: ${count("HEAD..origin/main")}`);
  if (branch !== "main") {
    if (hasRef(`refs/remotes/origin/${branch}`)) console.log(`Da mandare su GitHub: ${count(`origin/${branch}..HEAD`)}`);
    else console.log("Questo ramo non è ancora su GitHub.");
  }
}

function start(name) {
  if (!BRANCH_NAME.test(name ?? "")) stop("Scrivi il nome così: npm run inizia feat/nome-del-lavoro (minuscole e trattini).");
  requireClean();
  fetchOrigin();
  if (hasRef(`refs/heads/${name}`) || hasRef(`refs/remotes/origin/${name}`)) stop(`Il ramo ${name} esiste già: npm run riprendi ${name}`);
  git("switch", "--no-track", "-c", name, "origin/main");
  console.log(`Sei sul ramo ${name}, partito dall'ultimo main.`);
}

function resume(name) {
  if (!name) stop("Quale ramo? Esempio: npm run riprendi feat/nome-del-lavoro");
  requireClean();
  fetchOrigin();
  if (hasRef(`refs/heads/${name}`)) git("switch", name);
  else if (hasRef(`refs/remotes/origin/${name}`)) git("switch", "--track", "-c", name, `origin/${name}`);
  else stop(`Il ramo ${name} non c'è né qui né su GitHub.`);
  if (hasRef(`refs/remotes/origin/${name}`)) {
    try {
      git("merge", "--ff-only", `origin/${name}`);
    } catch {
      stop("Qui e su GitHub ci sono modifiche diverse sullo stesso ramo. Non ho toccato niente: fatti aiutare a unirle.");
    }
  }
  console.log(`Sei sul ramo ${name}, aggiornato.`);
}

function save(message) {
  const branch = current();
  if (!branch || branch === "main") stop("Sei su main: qui non si salva. Prima: npm run inizia feat/nome-del-lavoro");
  const open = changes();
  const forbidden = open.map((line) => line.slice(3).replaceAll('"', "")).filter((file) => FORBIDDEN.test(file) && !file.endsWith(".env.example"));
  if (forbidden.length > 0) stop(`Mi fermo: questi file possono contenere chiavi o dati.\n${forbidden.join("\n")}`);
  if (open.length > 0) {
    if (!message?.trim()) stop('Scrivi cosa hai fatto: npm run salva "correzione della classifica"');
    for (const key of ["user.name", "user.email"]) {
      try {
        git("config", key);
      } catch {
        stop(`Git non sa chi sei (manca ${key}). Va impostato una volta sola su questo PC, con l'indirizzo «noreply» di GitHub.`);
      }
    }
    console.log(open.join("\n"));
    git("add", "-A");
    git("commit", "-m", message.trim());
  }
  try {
    git("push", "-u", "origin", branch);
  } catch {
    stop("Salvato su questo PC, ma l'invio a GitHub non è riuscito. Prova: npm run stato");
  }
  console.log(`Ramo ${branch} salvato su GitHub. Il sito vero non è cambiato.`);
}

const [command, ...rest] = process.argv.slice(2);
if (command === "stato") status();
else if (command === "inizia") start(rest[0]);
else if (command === "riprendi") resume(rest[0]);
else if (command === "salva") save(rest.join(" "));
else stop("Comandi: stato, inizia, salva, riprendi.");
