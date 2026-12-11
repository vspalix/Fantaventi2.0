// Finto Supabase locale per provare il sito su una COPIA del database (vedi docs/COPIA_LOCALE.md): /rest/v1 va a PostgREST, /auth/v1 imita gli accessi.
import http from "node:http";
import crypto from "node:crypto";
import { spawn } from "node:child_process";

const SECRET = "copia-locale-segreto-lungo-almeno-32-caratteri!!";
const PORT = 54321, REST = 54331, DBPORT = process.env.COPIA_DB_PORT || "6543";
const PGBIN = process.env.COPIA_PSQL || "psql";
const TEST_PASSWORD = "prova1234";
const passwords = new Map(); // email -> password scelta in questa sessione di prova
const b64 = (b) => Buffer.from(b).toString("base64url");
const sign = (payload) => { const h = b64(JSON.stringify({ alg: "HS256", typ: "JWT" })), p = b64(JSON.stringify(payload)); return `${h}.${p}.${crypto.createHmac("sha256", SECRET).update(`${h}.${p}`).digest("base64url")}`; };
const verify = (t) => { try { const [h, p, s] = t.split("."); if (crypto.createHmac("sha256", SECRET).update(`${h}.${p}`).digest("base64url") !== s) return null; const x = JSON.parse(Buffer.from(p, "base64url")); return x.exp && x.exp < Date.now() / 1000 ? null : x; } catch { return null; } };
if (process.argv[2] === "keys") { const far = 4102444800; console.log(JSON.stringify({ anon: sign({ role: "anon", iss: "supabase", exp: far }), service: sign({ role: "service_role", iss: "supabase", exp: far }), secret: SECRET })); process.exit(0); }

function sql(text) {
  return new Promise((resolve, reject) => {
    const p = spawn(PGBIN, ["-h", "127.0.0.1", "-p", DBPORT, "-U", "postgres", "-d", "copia", "-At", "-q", "-v", "ON_ERROR_STOP=1", "-f", "-"], { windowsHide: true });
    let out = "", err = ""; p.stdout.on("data", (d) => out += d); p.stderr.on("data", (d) => err += d);
    p.on("close", (c) => c === 0 ? resolve(out.replace(/\r/g, "").trim()) : reject(new Error(err.trim() || "psql " + c)));
    p.stdin.end(text);
  });
}
const lit = (v) => { const tag = "q" + crypto.randomBytes(4).toString("hex"); return `$${tag}$${v}$${tag}$`; };
const COLS = `id,aud,role,email,email_confirmed_at,phone,confirmed_at,last_sign_in_at,raw_app_meta_data as app_metadata,raw_user_meta_data as user_metadata,created_at,updated_at,coalesce(is_anonymous,false) as is_anonymous`;
const one = async (where) => { const r = await sql(`select row_to_json(t) from (select ${COLS} from auth.users where ${where} limit 1) t;`); return r ? shape(JSON.parse(r)) : null; };
const shape = (u) => ({ ...u, identities: [], factors: [] });
const sessionFor = (u) => { const now = Math.floor(Date.now() / 1000), exp = now + 3600; const access = sign({ aud: "authenticated", exp, iat: now, iss: "http://127.0.0.1:54321/auth/v1", sub: u.id, email: u.email, phone: u.phone || "", app_metadata: u.app_metadata, user_metadata: u.user_metadata, role: "authenticated", aal: "aal1", amr: [{ method: "password", timestamp: now }], session_id: crypto.randomUUID(), is_anonymous: false }); return { access_token: access, token_type: "bearer", expires_in: 3600, expires_at: exp, refresh_token: "rt." + b64(u.id + ":" + crypto.randomBytes(6).toString("hex")), user: u }; };

const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS", "access-control-expose-headers": "*" };
const send = (res, code, body) => { res.writeHead(code, { "content-type": "application/json", ...CORS }); res.end(body === undefined ? "" : JSON.stringify(body)); };
const err = (res, code, msg) => send(res, code, { code, error_code: "error", msg, message: msg });
const readBody = (req) => new Promise((r) => { const c = []; req.on("data", (d) => c.push(d)); req.on("end", () => { const t = Buffer.concat(c).toString(); try { r(t ? JSON.parse(t) : {}); } catch { r({}); } }); });
const bearer = (req) => (req.headers.authorization || "").replace(/^Bearer /i, "");
const isService = (req) => verify(bearer(req))?.role === "service_role";

async function createUser(b) {
  const email = String(b.email || "").trim().toLowerCase();
  if (!email) throw Object.assign(new Error("Email mancante"), { status: 422 });
  if (await one(`email=${lit(email)}`)) throw Object.assign(new Error("User already registered"), { status: 422 });
  if (b.password) passwords.set(email, b.password);
  const meta = JSON.stringify(b.user_metadata || b.data || {}), app = JSON.stringify({ provider: "email", providers: ["email"], ...(b.app_metadata || {}) });
  const r = await sql(`insert into auth.users (instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values ('00000000-0000-0000-0000-000000000000',gen_random_uuid(),'authenticated','authenticated',${lit(email)},'x',now(),${lit(app)}::jsonb,${lit(meta)}::jsonb,now(),now()) returning id;`);
  return one(`id=${lit(r.split("\n")[0])}`);
}
async function patchUser(id, b) {
  const sets = [];
  if (b.app_metadata) sets.push(`raw_app_meta_data = coalesce(raw_app_meta_data,'{}'::jsonb) || ${lit(JSON.stringify(b.app_metadata))}::jsonb`);
  if (b.user_metadata || b.data) sets.push(`raw_user_meta_data = coalesce(raw_user_meta_data,'{}'::jsonb) || ${lit(JSON.stringify(b.user_metadata || b.data))}::jsonb`);
  if (b.email) sets.push(`email = ${lit(String(b.email).toLowerCase())}`);
  if (b.phone !== undefined) sets.push(`phone = ${b.phone ? lit(b.phone) : "null"}`);
  if (b.password) { const u = await one(`id=${lit(id)}`); if (u) passwords.set(u.email, b.password); }
  if (sets.length) await sql(`update auth.users set ${sets.join(",")}, updated_at=now() where id=${lit(id)};`);
  return one(`id=${lit(id)}`);
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x"), path = url.pathname;
  if (req.method === "OPTIONS") { res.writeHead(204, CORS); return res.end(); }
  try {
    if (path.startsWith("/rest/v1")) {
      const headers = { ...req.headers, host: "127.0.0.1:" + REST };
      const up = http.request({ host: "127.0.0.1", port: REST, path: path.slice("/rest/v1".length) + url.search, method: req.method, headers }, (r) => { res.writeHead(r.statusCode, { ...r.headers, ...CORS }); r.pipe(res); });
      up.on("error", (e) => err(res, 502, "PostgREST: " + e.message)); return req.pipe(up);
    }
    if (path.startsWith("/storage/v1")) return err(res, 501, "Storage non disponibile nella copia");
    if (!path.startsWith("/auth/v1")) return err(res, 404, "non trovato");
    const p = path.slice("/auth/v1".length), body = req.method === "GET" || req.method === "DELETE" ? {} : await readBody(req);
    if (p === "/settings") return send(res, 200, { external: { email: true }, disable_signup: false, mailer_autoconfirm: true });
    if (p === "/.well-known/jwks.json") return send(res, 200, { keys: [] });
    if (p === "/token" && req.method === "POST") {
      const grant = url.searchParams.get("grant_type");
      if (grant === "password") {
        const email = String(body.email || "").trim().toLowerCase(), u = await one(`email=${lit(email)}`);
        const ok = u && (body.password === TEST_PASSWORD || body.password === passwords.get(email));
        if (!ok) return send(res, 400, { code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials", message: "Invalid login credentials" });
        await sql(`update auth.users set last_sign_in_at=now() where id=${lit(u.id)};`);
        return send(res, 200, sessionFor(u));
      }
      if (grant === "refresh_token") {
        const rt = String(body.refresh_token || ""), id = rt.startsWith("rt.") ? Buffer.from(rt.slice(3), "base64url").toString().split(":")[0] : "", u = id && await one(`id=${lit(id)}`);
        return u ? send(res, 200, sessionFor(u)) : send(res, 400, { code: 400, error_code: "refresh_token_not_found", msg: "Invalid Refresh Token", message: "Invalid Refresh Token" });
      }
    }
    if (p === "/signup" && req.method === "POST") { const u = await createUser(body); return send(res, 200, sessionFor(u)); }
    if (p === "/logout") return send(res, 204);
    if (p === "/recover" || p === "/otp" || p === "/resend") return send(res, 200, {});
    if (p === "/verify") return err(res, 400, "Verifica non disponibile nella copia");
    if (p === "/user") {
      const claims = verify(bearer(req)); if (!claims?.sub) return send(res, 401, { code: 401, error_code: "bad_jwt", msg: "invalid JWT", message: "invalid JWT" });
      const u = await one(`id=${lit(claims.sub)}`); if (!u) return send(res, 404, { code: 404, error_code: "user_not_found", msg: "User not found", message: "User not found" });
      return req.method === "PUT" ? send(res, 200, await patchUser(claims.sub, body)) : send(res, 200, u);
    }
    if (p.startsWith("/admin/")) {
      if (!isService(req)) return err(res, 403, "not_admin");
      if (p === "/admin/users" && req.method === "GET") {
        const page = Math.max(1, +url.searchParams.get("page") || 1), per = Math.min(1000, +url.searchParams.get("per_page") || 50);
        const rows = await sql(`select coalesce(json_agg(t),'[]') from (select ${COLS} from auth.users order by created_at limit ${per} offset ${(page - 1) * per}) t;`), total = +(await sql("select count(*) from auth.users;"));
        return send(res, 200, { users: JSON.parse(rows).map(shape), aud: "authenticated", total, nextPage: page * per < total ? page + 1 : null, lastPage: Math.max(1, Math.ceil(total / per)) });
      }
      if (p === "/admin/users" && req.method === "POST") return send(res, 200, await createUser(body));
      const m = p.match(/^\/admin\/users\/([0-9a-f-]{36})$/);
      if (m) {
        if (req.method === "GET") { const u = await one(`id=${lit(m[1])}`); return u ? send(res, 200, u) : err(res, 404, "User not found"); }
        if (req.method === "PUT") return send(res, 200, await patchUser(m[1], body));
        if (req.method === "DELETE") { await sql(`delete from auth.users where id=${lit(m[1])};`); return send(res, 200, {}); }
      }
      if (p === "/admin/generate_link") { const u = await one(`email=${lit(String(body.email || "").toLowerCase())}`); return send(res, 200, { properties: { action_link: "http://localhost:3951/accesso/nuova-password?prova=1", hashed_token: "prova", email_otp: "000000", redirect_to: "", verification_type: body.type || "recovery" }, user: u, action_link: "http://localhost:3951/accesso/nuova-password?prova=1" }); }
    }
    return err(res, 404, "non trovato: " + p);
  } catch (e) { err(res, e.status || 500, e.message); }
}).listen(PORT, "127.0.0.1", () => console.log("shim su " + PORT));
