// Guided setup: deploys this server to your Vercel account and connects it to Google Health.
// Windows: double-click setup.bat. Elsewhere: node setup.mjs
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const WIN = process.platform === "win32";
const SCOPES = "activity,metrics,sleep,profile,settings,nutrition";
const rl = createInterface({ input: process.stdin, output: process.stdout });
const ask = async (q) => (await rl.question(q)).trim();
const pause = () => ask("   Press Enter when done... ");
const step = (n, title) => console.log(`\n=== ${n}. ${title} ===`);

function vercel(args, { input, capture, allowFail } = {}) {
  rl.pause();
  const r = spawnSync("npx", ["--yes", "vercel@latest", ...args], {
    cwd: ROOT,
    shell: WIN,
    input,
    encoding: "utf8",
    stdio: [input === undefined ? "inherit" : "pipe", capture ? "pipe" : "inherit", capture ? "pipe" : "inherit"],
  });
  rl.resume();
  if (r.status !== 0 && !allowFail) throw new Error(`"vercel ${args[0]}" failed.${capture ? "\n" + r.stderr : ""}`);
  return { ok: r.status === 0, out: `${r.stdout ?? ""}\n${r.stderr ?? ""}` };
}

function setEnv(name, value) {
  vercel(["env", "add", name, "production", "--force"], { input: value });
}

function copy(text) {
  const tool = WIN ? "clip" : process.platform === "darwin" ? "pbcopy" : "xclip";
  const args = tool === "xclip" ? ["-selection", "clipboard"] : [];
  return spawnSync(tool, args, { input: text }).status === 0;
}

function offerCopy(label, value) {
  if (copy(value)) console.log(`   ${label} is copied to your clipboard.`);
  else console.log(`   ${label}: ${value}`);
}

function open(url) {
  console.log(`   Opening ${url}`);
  const [cmd, args] = WIN ? ["cmd", ["/c", "start", '""', url.replaceAll("&", "^&")]] : [process.platform === "darwin" ? "open" : "xdg-open", [url]];
  spawn(cmd, args, { stdio: "ignore", detached: true, windowsVerbatimArguments: WIN }).on("error", () => {}).unref();
}

function newestClientFile() {
  const dir = join(homedir(), "Downloads");
  if (!existsSync(dir)) return undefined;
  return readdirSync(dir)
    .filter((f) => /^client_secret.*\.json$/.test(f))
    .map((f) => join(dir, f))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
}

async function readClient() {
  let file = newestClientFile();
  for (;;) {
    if (file) {
      const answer = await ask(`   Use ${file}? [Y/n] `);
      if (answer.toLowerCase() === "n") file = undefined;
    }
    file ??= (await ask("   Drag the downloaded client_secret JSON file here, then press Enter: ")).replace(/^["']|["']$/g, "");
    try {
      const { web } = JSON.parse(readFileSync(file, "utf8"));
      if (web?.client_id && web?.client_secret) return web;
      console.log('   That file is not a "Web application" client. Create one of that type and download it again.');
    } catch {
      console.log("   Could not read that file.");
    }
    file = undefined;
  }
}

async function main() {
  console.log("This sets up your own private Google Health server. It takes about 10 minutes.");

  step(1, "Sign in to Vercel (free account)");
  if (!vercel(["whoami"], { capture: true, allowFail: true }).ok) vercel(["login"]);

  step(2, "Create the project");
  let name;
  for (;;) {
    name = (await ask("   Project name [google-health-mcp]: ")) || "google-health-mcp";
    if (!/^[a-z0-9-]{1,60}$/.test(name)) {
      console.log("   Use lower-case letters, numbers and dashes only.");
      continue;
    }
    if (!vercel(["project", "inspect", name], { capture: true, allowFail: true }).ok) {
      vercel(["project", "add", name]);
      break;
    }
    const again = await ask(`   "${name}" already exists. Replace its token and Google keys? [y/N] `);
    if (again.toLowerCase() === "y") break;
  }
  vercel(["link", "--yes", "--project", name]);

  if (!vercel(["env", "ls", "production"], { capture: true }).out.includes("BLOB_STORE_ID")) {
    vercel(["blob", "create-store", `${name}-blob`, "--access", "private", "--yes"]);
  }

  const token = randomBytes(32).toString("hex");
  setEnv("MCP_HTTP_TOKEN", token);
  offerCopy("Your new access token", token);
  console.log("   Save it in a password manager NOW. Vercel will not show it again.");
  await pause();

  step(3, "First deploy");
  const deployed = vercel(["deploy", "--prod", "--yes"], { capture: true }).out;
  const deploymentUrl = deployed.match(/https:\/\/[a-z0-9-]+\.vercel\.app/i)?.[0];
  let domain;
  if (deploymentUrl) {
    const info = vercel(["inspect", deploymentUrl], { capture: true, allowFail: true }).out;
    const aliases = (info.match(/https:\/\/[a-z0-9-]+\.vercel\.app/gi) ?? []).filter((u) => u !== deploymentUrl);
    domain = aliases.sort((a, b) => a.length - b.length)[0];
  }
  const typed = await ask(`   Your app's address${domain ? ` [${domain}]` : " (see the Vercel dashboard, under Domains)"}: `);
  if (typed) domain = `https://${typed.replace(/^https?:\/\//, "").split("/")[0]}`;
  if (!domain) throw new Error("No address given. Run the setup again.");

  step(4, "Create your Google sign-in");
  console.log("   a) Create or pick a Google Cloud project, then click Enable for the Google Health API.");
  open("https://console.cloud.google.com/apis/library/health.googleapis.com");
  await pause();
  console.log("   b) Set up the app: any name, audience External, your email for both contacts.");
  console.log(`      Home page: ${domain}   Privacy policy: ${domain}/privacy`);
  open("https://console.cloud.google.com/auth/overview");
  await pause();
  console.log("   c) Audience page: click Publish app. (Otherwise the sign-in expires every 7 days.)");
  open("https://console.cloud.google.com/auth/audience");
  await pause();
  console.log("   d) Data access > Add or remove scopes. Tick the .readonly scopes of Google Health for:");
  console.log("      activity_and_fitness, health_metrics_and_measurements, sleep, profile, settings, nutrition");
  console.log("      Then Update and Save.");
  open("https://console.cloud.google.com/auth/scopes");
  await pause();
  console.log('   e) Create a client: type "Web application". Under Authorised redirect URIs add:');
  console.log(`      ${domain}/oauth2callback`);
  offerCopy("The redirect URI", `${domain}/oauth2callback`);
  console.log("      Click Create, then Download JSON.");
  open("https://console.cloud.google.com/auth/clients/create");
  await pause();

  step(5, "Send the Google keys to Vercel");
  const client = await readClient();
  setEnv("GOOGLE_CLIENT_ID", client.client_id);
  setEnv("GOOGLE_CLIENT_SECRET", client.client_secret);
  setEnv("GOOGLE_HEALTH_SCOPES", SCOPES);
  vercel(["deploy", "--prod", "--yes"], { capture: true });
  console.log("   Deployed. You can now delete the downloaded JSON file.");

  step(6, "Connect your Google account");
  offerCopy("Your access token", token);
  console.log('   Paste it, click Continue with Google, choose the account your watch syncs with.');
  console.log('   On the "unverified app" warning: Advanced > Go to (your app). Allow the permissions.');
  open(`${domain}/auth`);
  await pause();

  step(7, "Add it to Claude");
  offerCopy("Your connector address", `${domain}/mcp`);
  console.log("   Add custom connector > paste the address > Connect. Enter your token on the page that opens.");
  open("https://claude.ai/settings/connectors");
  await pause();
  console.log('\nDone. Start a new chat in Claude and ask: "How did I sleep last night?"');
}

try {
  await main();
} catch (err) {
  console.error(`\nSetup stopped: ${err.message}\nYou can run it again safely.`);
  process.exitCode = 1;
} finally {
  rl.close();
}
